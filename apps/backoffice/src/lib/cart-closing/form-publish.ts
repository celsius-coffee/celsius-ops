/**
 * Publishes the coffee-cart WhatsApp form through Meta's Flows API, so a merged
 * change to CART_BOOKING_FLOW_JSON goes live without WhatsApp Manager.
 *
 * Each version of the form is handled once. The outcome is kept in AppConfig,
 * so a later edit made by hand in WhatsApp Manager is never overwritten.
 * If Meta rejects the new form, the previous one is put back and published.
 */
import { createHash } from "node:crypto";
import type { Prisma } from "@celsius/db";
import { CART_BOOKING_FLOW_JSON } from "@celsius/shared";
import { prisma } from "@/lib/prisma";

export const CART_FORM_PUBLISH_KEY = "cart-closer:form-publish";
const GRAPH = "https://graph.facebook.com/v23.0";

type Outcome = "published" | "already_live" | "rejected_restored" | "rejected_not_restored" | "blocked";
export type CartFormPublishResult = { outcome: Outcome | "done_before" | "not_configured"; detail?: string };

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export function cartFormVersion(form: unknown = CART_BOOKING_FLOW_JSON): string {
  return createHash("sha256").update(canonical(form)).digest("hex").slice(0, 16);
}

export async function publishCartForm(): Promise<CartFormPublishResult> {
  const flowId = process.env.WHATSAPP_CART_BOOKING_FLOW_ID;
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!flowId || !token) return { outcome: "not_configured" };

  const version = cartFormVersion();
  const saved = await prisma.appConfig.findUnique({ where: { key: CART_FORM_PUBLISH_KEY } });
  if ((saved?.value as { version?: string } | null)?.version === version) return { outcome: "done_before" };

  const graph = async (path: string, init?: RequestInit) => {
    const res = await fetch(`${GRAPH}/${flowId}${path}`, {
      ...init,
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}` },
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const error = json.error as { message?: string; error_user_msg?: string; code?: number } | undefined;
    return {
      ok: res.ok && !error,
      json,
      error: error ? `${error.code ?? res.status}: ${error.error_user_msg || error.message}` : `HTTP ${res.status}`,
    };
  };

  /** `final` stops this version from being tried again. */
  const finish = async (outcome: Outcome, detail: string | undefined, final: boolean): Promise<CartFormPublishResult> => {
    const value = {
      ...(final ? { version } : { triedVersion: version }),
      outcome,
      detail: detail ?? null,
      flowId,
      at: new Date().toISOString(),
    } satisfies Prisma.InputJsonObject;
    await prisma.appConfig.upsert({
      where: { key: CART_FORM_PUBLISH_KEY },
      create: { key: CART_FORM_PUBLISH_KEY, value },
      update: { value },
    });
    return { outcome, detail };
  };

  // Read everything needed to undo before changing anything.
  const info = await graph("?fields=status");
  if (!info.ok) return finish("blocked", `Could not read the form. ${info.error}`, false);
  if (info.json.status !== "PUBLISHED") {
    return finish("blocked", `The form is ${String(info.json.status)}, not PUBLISHED.`, false);
  }
  const assets = await graph("/assets");
  const url = (assets.json.data as Array<{ asset_type?: string; download_url?: string }> | undefined)?.find(
    (a) => a.asset_type === "FLOW_JSON",
  )?.download_url;
  const live = url ? await fetch(url, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null;
  if (!live) return finish("blocked", `Could not download the live form. ${assets.ok ? "" : assets.error}`.trim(), false);
  if (cartFormVersion(live) === version) return finish("already_live", undefined, true);

  const put = async (form: unknown): Promise<string | null> => {
    const body = new FormData();
    body.set("name", "flow.json");
    body.set("asset_type", "FLOW_JSON");
    body.set("file", new Blob([JSON.stringify(form)], { type: "application/json" }), "flow.json");
    const upload = await graph("/assets", { method: "POST", body });
    if (!upload.ok) return upload.error;
    const problems = upload.json.validation_errors as unknown[] | undefined;
    if (problems?.length) return `Validation: ${JSON.stringify(problems).slice(0, 500)}`;
    const publish = await graph("/publish", { method: "POST" });
    return publish.ok ? null : publish.error;
  };

  const attempt = (form: unknown) => put(form).catch((e) => String(e));
  const problem = await attempt(CART_BOOKING_FLOW_JSON);
  if (!problem) return finish("published", undefined, true);

  // The upload may have been refused outright, leaving the live form untouched.
  const after = await graph("?fields=status").catch(() => null);
  const undo = await attempt(live);
  if (!undo) return finish("rejected_restored", problem, true);
  return finish(
    "rejected_not_restored",
    `${problem} Restore: ${undo} Status before restore: ${String(after?.json.status)}`,
    true,
  );
}
