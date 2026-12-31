import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { handleOtpDeliveryStatus, OTP_HEALTH_KEY, otpDeliveryTag, parseOtpDeliveryTag, PROBE_EVERY_MS, type OtpWhatsAppHealth } from "../otp-whatsapp-health";
import { sendOTP } from "../otp";

type Row = Record<string, unknown>;

/** Small in-memory Supabase: real filters, so claims and matches are really tested. */
function memoryDb() {
  const tables: Record<string, Row[]> = {
    app_settings: [{ key: "otp_channel", value: "whatsapp" }, { key: "sms_provider", value: "console" }],
    otp_codes: [],
  };
  const from = (name: string) => {
    const tests: Array<(r: Row) => boolean> = [];
    let op: "select" | "delete" | "update" | "none" = "select";
    let patch: Row = {};
    const run = () => {
      const hit = tables[name].filter((r) => tests.every((t) => t(r)));
      if (op === "delete") tables[name] = tables[name].filter((r) => !hit.includes(r));
      if (op === "update") hit.forEach((r) => Object.assign(r, patch));
      return { data: op === "none" ? null : hit.map((r) => ({ ...r })), error: null };
    };
    const b: Record<string, unknown> = {
      select: () => b, order: () => b, limit: () => b,
      eq: (k: string, v: unknown) => (tests.push((r) => r[k] === v), b),
      gte: (k: string, v: string) => (tests.push((r) => String(r[k]) >= v), b),
      delete: () => ((op = "delete"), b),
      update: (p: Row) => ((op = "update"), (patch = p), b),
      insert: (row: Row) => (tables[name].push({ verified: false, created_at: new Date().toISOString(), ...row }), (op = "none"), b),
      upsert: (row: Row) => {
        tables[name] = [...tables[name].filter((r) => r.key !== row.key), row];
        op = "none";
        return b;
      },
      maybeSingle: async () => ({ data: run().data?.[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => void) => resolve(run()),
    };
    return b;
  };
  const health = () => tables.app_settings.find((r) => r.key === OTP_HEALTH_KEY)?.value as OtpWhatsAppHealth | undefined;
  return { db: { from } as unknown as SupabaseClient, tables, health };
}

const UNPAID = [{ code: 131042, title: "Business eligibility payment issue" }];

describe("login codes when WhatsApp fails", () => {
  const fetchMock = vi.fn();
  const log = vi.fn();
  const sms = () => log.mock.calls.filter((c) => String(c[0]).includes("SMS to")).map((c) => String(c[0]));
  const lastTag = () => JSON.parse(fetchMock.mock.calls.at(-1)![1].body).biz_opaque_callback_data as string;
  const status = (m: ReturnType<typeof memoryDb>, s: string, tag: string, errors?: typeof UNPAID) =>
    handleOtpDeliveryStatus(() => m.db, { status: s, biz_opaque_callback_data: tag, errors });

  beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-12-31T04:00:00Z"), toFake: ["Date"] });
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "123");
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "tok");
    vi.spyOn(console, "log").mockImplementation(log);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    log.mockReset();
    fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200, json: async () => ({ messages: [{ id: "wamid.1" }] }) });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("reads back its own tag and nothing else", () => {
    const at = new Date(1798724706720);
    expect(parseOtpDeliveryTag(otpDeliveryTag("ab-1", at))).toEqual({ id: "ab-1", expiresMs: at.getTime() });
    expect(parseOtpDeliveryTag(undefined)).toBeNull();
    expect(parseOtpDeliveryTag("cart|1|2")).toBeNull();
  });

  it("sends the same code by SMS once, then uses SMS for everyone", async () => {
    const m = memoryDb();
    await sendOTP(m.db, "0123456789");
    const code = String(m.tables.otp_codes[0].code);
    const tag = lastTag();
    vi.advanceTimersByTime(2000);
    await status(m, "failed", tag, UNPAID);
    await status(m, "failed", tag, UNPAID); // Meta repeats webhooks
    expect(sms()).toHaveLength(1);
    expect(sms()[0]).toContain(code);
    expect(m.health()).toMatchObject({ paused: true, reason: "Business eligibility payment issue" });

    expect(await sendOTP(m.db, "0129999999")).toMatchObject({ channel: "sms" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(m.tables.app_settings.find((r) => r.key === "otp_channel")?.value).toBe("whatsapp");
  });

  it("goes back to WhatsApp after one delivered try", async () => {
    const m = memoryDb();
    await sendOTP(m.db, "0123456789");
    const first = lastTag();
    await status(m, "failed", first, UNPAID);

    vi.advanceTimersByTime(PROBE_EVERY_MS + 1000);
    expect(await sendOTP(m.db, "0120000001")).toMatchObject({ channel: "whatsapp" });
    const probe = lastTag();
    expect(await sendOTP(m.db, "0120000002")).toMatchObject({ channel: "sms" }); // one try at a time
    await status(m, "delivered", first); // old news does not count
    expect(m.health()?.paused).toBe(true);
    await status(m, "delivered", probe);
    expect(m.health()?.paused).toBe(false);
    expect(await sendOTP(m.db, "0120000003")).toMatchObject({ channel: "whatsapp" });
    await status(m, "failed", first, UNPAID); // late failure from before the recovery
    expect(m.health()?.paused).toBe(false);
  });

  it("stays on SMS when the try fails, and that customer still gets the code", async () => {
    const m = memoryDb();
    await sendOTP(m.db, "0123456789");
    await status(m, "failed", lastTag(), UNPAID);
    vi.advanceTimersByTime(PROBE_EVERY_MS + 1000);
    await sendOTP(m.db, "0120000001");
    await status(m, "failed", lastTag(), UNPAID);
    expect(sms()).toHaveLength(2);
    expect(m.health()?.paused).toBe(true);
    expect(await sendOTP(m.db, "0120000002")).toMatchObject({ channel: "sms" });
  });

  it("does not move everyone to SMS when one customer has no WhatsApp", async () => {
    const m = memoryDb();
    await sendOTP(m.db, "0123456789");
    await status(m, "failed", lastTag(), [{ code: 131026, title: "Message undeliverable" }]);
    expect(sms()).toHaveLength(1);
    expect(m.health()).toBeUndefined();
  });

  it("does not text a code that was used or replaced", async () => {
    const m = memoryDb();
    await sendOTP(m.db, "0123456789");
    m.tables.otp_codes[0].verified = true;
    await status(m, "failed", lastTag(), UNPAID);
    expect(sms()).toHaveLength(0);
  });

  it("never touches the database for other messages", async () => {
    const getDb = vi.fn();
    await handleOtpDeliveryStatus(getDb, { status: "failed", errors: UNPAID });
    expect(getDb).not.toHaveBeenCalled();
  });
});
