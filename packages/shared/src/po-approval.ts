/**
 * Who may approve a purchase order, and what may go to a supplier.
 *
 * Ammar, 31 Dec 2026: "tito approve first before sending any po." Every route
 * that approves or sends a PO (Office, the staff app, the 019-785 1512 outbox)
 * asks this file. The people are in app_settings `po_approvers`:
 *   { "approvers": ["<user id>"], "owners": true, "since": "<ISO time>" }
 * `since` lets a PO approved before the rule still be marked as sent. With no
 * setting, or one that can't be read, only an owner may approve.
 */
export const PO_APPROVERS_KEY = "po_approvers";

export type PoApprovalRule = { approvers: string[]; names: string[]; owners: boolean; since: string | null };
export type PoPerson = { id: string; role: string };
export type PoApproval = { approvedById: string | null; approvedByRole: string | null; approvedAt: Date | string | null };

type Db = { $queryRaw: <T = unknown>(query: TemplateStringsArray, ...values: unknown[]) => PromiseLike<T> };

const OWNERS_ONLY: PoApprovalRule = { approvers: [], names: [], owners: true, since: null };

/** The setting as saved, or owners only when it isn't usable. */
export function readPoApprovalRule(value: unknown): PoApprovalRule {
  const v = (value && typeof value === "object" ? value : {}) as { approvers?: unknown; owners?: unknown; since?: unknown };
  const approvers = Array.isArray(v.approvers) ? v.approvers.filter((x): x is string => typeof x === "string" && !!x) : [];
  if (!approvers.length) return OWNERS_ONLY;
  const since = typeof v.since === "string" && !Number.isNaN(Date.parse(v.since)) ? v.since : null;
  return { approvers, names: [], owners: v.owners !== false, since };
}

export async function loadPoApprovalRule(db: Db): Promise<PoApprovalRule> {
  const rows = await db.$queryRaw<{ value: unknown }[]>`select value from app_settings where key = ${PO_APPROVERS_KEY}`;
  const rule = readPoApprovalRule(rows[0]?.value);
  if (!rule.approvers.length) return rule;
  const people = await db.$queryRaw<{ id: string; name: string }[]>`select id, name from "User" where id = any(${rule.approvers})`;
  return { ...rule, names: rule.approvers.map((id) => people.find((p) => p.id === id)?.name).filter((n): n is string => !!n) };
}

export const canApprovePo = (rule: PoApprovalRule, by: PoPerson): boolean =>
  rule.approvers.includes(by.id) || (rule.owners && by.role === "OWNER");

/** "Tito", "Tito or Ariff", or "an owner" when nobody is named. */
export const poApproverWords = (rule: PoApprovalRule): string => rule.names.join(" or ") || "an owner";

/** Approved before the rule started, so the rule leaves it as it was. */
export const approvedBeforeRule = (rule: PoApprovalRule, a: PoApproval): boolean =>
  !!rule.since && !!a.approvedAt && new Date(a.approvedAt).getTime() < Date.parse(rule.since);

/** Whether the approval on an APPROVED order counts. */
export const poApprovalCounts = (rule: PoApprovalRule, a: PoApproval): boolean =>
  approvedBeforeRule(rule, a) || (!!a.approvedById && canApprovePo(rule, { id: a.approvedById, role: a.approvedByRole ?? "" }));

const NOT_SENT = ["DRAFT", "PENDING_APPROVAL", "APPROVED"];
const WITH_SUPPLIER = ["SENT", "CONFIRMED", "AWAITING_DELIVERY"];

/** Why this person may not move this PO from one status to another, or null when they may. */
export function poApprovalError(rule: PoApprovalRule, m: { from: string; to: string; by: PoPerson; approval: PoApproval }): string | null {
  if (m.from === m.to) return null;
  const who = poApproverWords(rule);
  if (m.to === "APPROVED") return canApprovePo(rule, m.by) ? null : `This order waits for ${who} to approve it.`;
  if (WITH_SUPPLIER.includes(m.to) && NOT_SENT.includes(m.from)) {
    if (m.from !== "APPROVED") return `Not sent. This order needs approval from ${who} first.`;
    if (!poApprovalCounts(rule, m.approval)) return `Not sent. Ask ${who} to approve this order first.`;
  }
  return null;
}
