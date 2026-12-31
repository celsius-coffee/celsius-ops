// The procurement WhatsApp (019-785 1512) and Office. One Mac reads the
// supplier groups and posts them in; one phone sends what a person approved.
// Both sign in with a key made on that machine: Office keeps only its SHA-256
// (app_settings "supplier_groups": { readerKeySha256, phoneKeySha256, sending }).
import { createHash, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { buyer } from "@celsius/agents";

export type BridgeRole = "reader" | "phone";

export const keyMatches = (key: string, sha256: unknown): boolean => {
  if (typeof sha256 !== "string" || !/^[0-9a-f]{64}$/i.test(sha256) || key.length < 32) return false;
  return timingSafeEqual(createHash("sha256").update(key).digest(), Buffer.from(sha256, "hex"));
};

export async function bridgeAllowed(headers: Headers, role: BridgeRole): Promise<boolean> {
  const key = /^Bearer\s+(\S+)$/i.exec(headers.get("authorization") ?? "")?.[1];
  if (!key) return false;
  const rows = await prisma.$queryRaw<{ value: Record<string, unknown> | null }[]>`select value from app_settings where key = ${buyer.GROUP_SETTINGS_KEY}`;
  return keyMatches(key, rows[0]?.value?.[`${role}KeySha256`]);
}
