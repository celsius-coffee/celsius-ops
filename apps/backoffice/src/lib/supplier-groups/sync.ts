// What the reader posts, checked. Pure.
export type SyncMessage = {
  id: string; group: string; at: string; fromUs: boolean;
  senderId: string | null; sender: string | null; type: "text" | "image" | "document" | "other";
  body: string | null; fileName: string | null;
};
export type SyncGroup = { jid: string; name: string };

const TYPES = ["text", "image", "document", "other"] as const;
export const MAX_MESSAGES = 2000;

const str = (v: unknown, max: number): string | null => {
  // Postgres text can't hold a null character
  const s = typeof v === "string" ? v.replaceAll("\u0000", "").trim() : "";
  return s ? s.slice(0, max) : null;
};

export function parseSync(input: unknown): { groups: SyncGroup[]; messages: SyncMessage[]; skipped: number } | null {
  const b = input as { groups?: unknown; messages?: unknown } | null;
  if (!b || !Array.isArray(b.groups) || !Array.isArray(b.messages) || b.messages.length > MAX_MESSAGES) return null;
  const groups = b.groups.flatMap((g: Record<string, unknown> | null) => {
    const jid = str(g?.jid, 80), name = str(g?.name, 200);
    return jid?.endsWith("@g.us") && name ? [{ jid, name }] : [];
  });
  const messages = b.messages.flatMap((m: Record<string, unknown> | null): SyncMessage[] => {
    const id = str(m?.id, 200), group = str(m?.group, 80), at = new Date(Number(m?.at) * 1000);
    if (!m || !id || !group || !Number(m.at) || Number.isNaN(at.getTime())) return [];
    const body = str(m.body, 8000), fileName = str(m.fileName, 300);
    const type = TYPES.find((t) => t === m.type) ?? "other";
    if (!body && !fileName && type === "text") return [];
    return [{ id, group, at: at.toISOString(), fromUs: m.fromUs === true || m.fromUs === 1, senderId: str(m.senderId, 80), sender: str(m.sender, 120), type, body, fileName }];
  });
  return { groups, messages, skipped: b.messages.length - messages.length };
}
