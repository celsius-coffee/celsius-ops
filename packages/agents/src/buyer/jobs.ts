// The Buyer's jobs on the runtime (docs/agents/buyer/birth-kit.md § 2),
// Malaysia time:
//   B1  daily 10 AM: orders past their delivery day with nothing received
//   B2  Mondays 9 AM: last week's price rises on the order lines, typing slips, items up twice in 90 days
//   B3  daily 7 PM: today's short deliveries worth RM 50 or more
//   B4  the 1st, 9 AM: last month's supplier scorecard
//   B5  the 1st, 9 AM: items bought from one supplier only
//   B6  daily 10 AM: a message to the supplier's WhatsApp group about its late orders, for a person to send
//   B7  daily 8 AM: draft orders for what is running low, for the approver to change, approve or delete
//   B8  every 30 minutes, 8 AM to 9 PM: read the supplier groups that have something new, keep where each
//       conversation stands, and draft a reply when a supplier waits on us
import type { PrismaClient } from "@prisma/client";
import type { JobDef } from "../core/run";
import { proposalsByJob } from "../core/store";
import { lastWeekStart, mytDay, mytHour, mytStart, weekKey } from "../core/time";
import { loadDeliveries, loadItemSpend, loadMonthOrders, loadOpenOrders, loadPriceLines, ourSenders } from "./load";
import { chatsProposal, checkReading, loadReadings, loadThreads, replyProposal, saveReading, verifyReply, type ReadThread } from "./read-chats";
import { askProposals, verifyAsk } from "./ask-supplier";
import { SCORECARD_KEY, chaseProposal, verifyChase, priceChanges, priceProposal, scoreSuppliers, scorecardProposal, shortProposal, singleSourceProposal } from "./watch";

/** Office works out and writes the drafts (apps/backoffice lib/inventory/buyer-suggestions.ts). */
export type SuggestOrders = (now: Date) => Promise<{ items: number; note: string; issues: string[] }>;
type Ctx = { db: PrismaClient; suggestOrders?: SuggestOrders; readThread?: ReadThread };
const DAY = 86_400_000;
const firstOfMonth = (now: Date) => mytDay(now).endsWith("-01");
/** "2026-12" → "2026-11" */
export const prevMonth = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};

export const B1_JOB: JobDef<Ctx> = {
  agent: "buyer", id: "B1",
  verify: verifyChase,
  due: (now) => mytHour(now) === 10,
  run: async ({ db }, now) => {
    const orders = await loadOpenOrders(db, now);
    const p = chaseProposal(orders, mytDay(now));
    return { proposals: p ? [p] : [], items: orders.length, note: p ? p.summary : "Every order past its day was received" };
  },
};

export const B2_JOB: JobDef<Ctx> = {
  agent: "buyer", id: "B2",
  due: (now) => mytHour(now) === 9 && new Date(now.getTime() + 8 * 3_600_000).getUTCDay() === 1,
  run: async ({ db }, now) => {
    const start = lastWeekStart(now);
    const end = new Date(start.getTime() + 7 * DAY);
    // 90 days of lines, plus enough before to know each item's price going in
    const changes = priceChanges(await loadPriceLines(db, new Date(start.getTime() - 120 * DAY))).filter((c) => Date.parse(c.at) < end.getTime() && Date.parse(c.at) >= start.getTime() - 83 * DAY);
    const p = priceProposal(weekKey(start), start.toISOString(), changes);
    return { proposals: p ? [p] : [], items: changes.length, note: p ? p.summary : "No price rose 10% or more last week" };
  },
};

export const B3_JOB: JobDef<Ctx> = {
  agent: "buyer", id: "B3",
  due: (now) => mytHour(now) === 19,
  run: async ({ db }, now) => {
    const deliveries = await loadDeliveries(db, mytStart(mytDay(now)));
    const proposals = deliveries.map(shortProposal).filter((p) => p !== null);
    return { proposals, items: deliveries.length, note: `${proposals.length} short of ${deliveries.length} deliveries today` };
  },
};

export const B4_JOB: JobDef<Ctx> = {
  agent: "buyer", id: "B4",
  due: (now) => mytHour(now) === 9 && firstOfMonth(now),
  run: async ({ db }, now) => {
    const month = prevMonth(mytDay(now).slice(0, 7));
    const today = mytDay(now);
    const scores = scoreSuppliers(await loadMonthOrders(db, month), today);
    // who was below target the month before: last month's card, as it was kept
    const before = (await proposalsByJob(db, "buyer", "B4", new Date(now.getTime() - 62 * DAY)))?.find((p) => p.key === SCORECARD_KEY(prevMonth(month)));
    const missed = new Set(((before?.payload as { below?: string[] } | undefined)?.below) ?? []);
    const p = scorecardProposal(month, scores, missed);
    return { proposals: p ? [p] : [], items: scores.length, note: p?.summary ?? "No supplier orders last month" };
  },
};

export const B5_JOB: JobDef<Ctx> = {
  agent: "buyer", id: "B5",
  due: (now) => mytHour(now) === 9 && firstOfMonth(now),
  run: async ({ db }, now) => {
    const items = await loadItemSpend(db, now);
    const p = singleSourceProposal(mytDay(now).slice(0, 7), items);
    return { proposals: p ? [p] : [], items: items.length, note: p?.summary ?? "Every big item has a second supplier listed" };
  },
};

export const B6_JOB: JobDef<Ctx> = {
  agent: "buyer", id: "B6",
  verify: verifyAsk,
  due: (now) => mytHour(now) === 10,
  run: async ({ db }, now) => {
    const orders = await loadOpenOrders(db, now);
    const proposals = askProposals(orders, mytDay(now));
    return { proposals, items: orders.length, note: proposals.length ? `${proposals.length} supplier ${proposals.length === 1 ? "message" : "messages"} to approve` : "No supplier to ask" };
  },
};

// No card: each suggestion is a draft PO, and it waits in the Inbox and under "To approve".
export const B7_JOB: JobDef<Ctx> = {
  agent: "buyer", id: "B7",
  due: (now) => mytHour(now) === 8,
  run: async ({ suggestOrders }, now) => {
    if (!suggestOrders) return { proposals: [], status: "failed", issues: ["Office did not hand over its stock and orders"] };
    const { items, note, issues } = await suggestOrders(now);
    return { proposals: [], items, note, issues, exceptions: issues.length, status: issues.length ? "failed" : "ok" };
  },
};

/** Conversations read at once; the rest wait for the next run, so one wake never runs long. */
export const READ_PER_RUN = 6;

export const B8_JOB: JobDef<Ctx> = {
  agent: "buyer", id: "B8", everyMinutes: 30,
  verify: (p) => (p.label === "Reply to supplier" ? verifyReply(p) : []),
  due: (now) => mytHour(now) >= 8 && mytHour(now) <= 21,
  run: async ({ db, readThread }, now) => {
    if (!readThread) return { proposals: [], note: "Reading is off: Office has no AI key" };
    const readings = await loadReadings(db);
    const waiting = await loadThreads(db, await ourSenders(db), readings, now);
    const issues: string[] = [];
    const replies = (await Promise.all(waiting.slice(0, READ_PER_RUN).map(async (t) => {
      try {
        const { shown, answer, profile } = await readThread(t, now);
        const r = checkReading(t, shown, answer, profile);
        await saveReading(db, r);
        readings.set(t.supplierId, r);
        const p = replyProposal(r, t.orders.map((o) => o.orderNumber), t.chat, now);
        // the conversation moved on: an older draft for this supplier no longer fits
        await db.$executeRaw`update agent_proposal set status = 'expired', updated_at = now()
          where agent = 'buyer' and status in ('open', 'held') and starts_with(key, ${`buyer:reply:${t.supplierId}:`}) and key <> ${p?.key ?? ""}`;
        return p;
      } catch (e) {
        issues.push(`${t.supplier}'s group could not be read: ${(e as Error)?.message ?? e}`);
        return null;
      }
    }))).filter((p) => p !== null);
    const news = waiting.length ? chatsProposal([...readings.values()], now) : null;
    const read = Math.min(waiting.length, READ_PER_RUN) - issues.length;
    return {
      proposals: news ? [...replies, news] : replies, items: read, issues, exceptions: issues.length, status: issues.length ? "failed" : "ok",
      note: waiting.length ? `${read} supplier ${read === 1 ? "group" : "groups"} read, ${replies.length} ${replies.length === 1 ? "reply" : "replies"} drafted` : "Nothing new in the supplier groups",
    };
  },
};

export const BUYER_JOBS = [B1_JOB, B2_JOB, B3_JOB, B4_JOB, B5_JOB, B6_JOB, B7_JOB, B8_JOB];
