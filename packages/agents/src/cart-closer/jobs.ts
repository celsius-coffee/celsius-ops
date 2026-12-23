// The Cart closer's jobs on the runtime (docs/agents/cart-closer/birth-kit.md § 2):
//   CC1  every 10 minutes, when a chat has closed, gone quiet, or had a reply from a person: learn from it
//   CC2  Mondays 9 AM: the share of enquiries that ended in a payment, and where the rest stopped
// The chat agent itself lives in Office (lib/cart-closing); it reads the lessons before every reply.
import type { PrismaClient } from "@prisma/client";
import type { AgentLevel, Proposal } from "../core/proposal";
import type { JobDef } from "../core/run";
import { recordDecision } from "../core/store";
import { addDays, lastWeekStart, mytDay, mytHour, mytStart, weekKey } from "../core/time";
import { readLevels } from "../agents-leader/levels";
import { learnEvents, loadCartChats, type LearnEvent } from "./chats";
import { changeCartLessons, lessonBlocks, readCartLessons, setCartLesson, learn, type CartLesson, type LessonDraft, type Learned } from "./lessons";
import { closingProposal, funnel } from "./score";

/** Reads one chat and drafts at most two lessons; Office provides it (the model call). */
export type CartCoach = (ev: LearnEvent, known: CartLesson[]) => Promise<LessonDraft[]>;
type Ctx = { db: PrismaClient; cartCoach?: CartCoach };
const DAY = 86_400_000;
/** chats read per wake: a cap on cost and on the runner's time */
export const MAX_CHATS = 4;

async function waitingEvents(db: PrismaClient, now: Date) {
  const [chats, book] = await Promise.all([loadCartChats(db, new Date(now.getTime() - 8 * DAY), "active"), readCartLessons(db)]);
  return { events: learnEvents(chats, book.seen, now), names: chats.flatMap((c) => (c.name ? [c.name] : [])) };
}

export const FACT_KEY = (id: string) => `cart-closer:lesson:${id}`;
export function lessonCard(l: CartLesson): Proposal {
  return {
    key: FACT_KEY(l.id), agent: "cart-closer", job: "CC1", outletId: null, level: "L1",
    title: l.when, label: "New cart reply to approve", summary: l.tip, attention: "info",
    facts: [`Why: ${l.why}`, "It is not used until you approve it. Prices, terms and discounts stay locked either way"],
    decider: "the owner",
    actions: [{ key: "approve", label: "Use it", primary: true }, { key: "reject", label: "Don't use it" }],
    payload: { id: l.id },
  };
}

export const CC1_JOB: JobDef<Ctx> = {
  agent: "cart-closer", id: "CC1", everyMinutes: 10,
  // only wakes when there is something to read, so the run log holds real work
  due: async (now, ctx) => !!ctx.cartCoach && (await waitingEvents(ctx.db, now)).events.length > 0,
  run: async ({ db, cartCoach }, now) => {
    if (!cartCoach) return { proposals: [], items: 0, status: "failed", issues: ["no model to read the chats with"] };
    const { events, names } = await waitingEvents(db, now);
    const level: AgentLevel = (await readLevels(db))["cart-closer/CC1"]?.level ?? "L2";
    const auto = level === "L2" || level === "L3";
    const total: Learned = { applied: [], waiting: [], watching: 0, blocked: [] };
    const failed: string[] = [];
    const batch = events.slice(0, MAX_CHATS);
    for (const ev of batch) {
      try {
        const known = (await readCartLessons(db)).lessons;
        const drafts = await cartCoach(ev, known);
        const customerLines = ev.chat.lines.filter((l) => l.who === "customer").map((l) => l.text);
        const got = await changeCartLessons(db, (book) => learn(book, { key: ev.key, thread: ev.chat.id, source: ev.source }, drafts, { customerLines, names, auto, now }), now);
        total.applied.push(...got.applied); total.waiting.push(...got.waiting);
        total.watching += got.watching; total.blocked.push(...got.blocked);
      } catch (e) {
        // read again on the next wakes, for up to 6 hours, then given up
        await changeCartLessons(db, (book) => {
          const tried = `tried:${ev.key}`;
          book.seen[tried] ??= now.toISOString();
          if (now.getTime() - Date.parse(book.seen[tried]) > 6 * 3_600_000) book.seen[ev.key] = now.toISOString();
        }, now).catch(() => {});
        failed.push(`A chat could not be read: ${(e as Error)?.message ?? e}`);
      }
    }
    return {
      proposals: total.waiting.map(lessonCard), items: batch.length,
      status: batch.length && failed.length === batch.length ? "failed" : undefined,
      exceptions: failed.length + total.blocked.length, issues: [...new Set([...failed, ...total.blocked.map((b) => `Lesson dropped: ${b}`)])],
      note: `${batch.length} chat${batch.length === 1 ? "" : "s"} read: ${total.applied.length} lesson${total.applied.length === 1 ? "" : "s"} in use now, ${total.waiting.length} for approval, ${total.watching} seen once`,
    };
  },
};

export const CC2_JOB: JobDef<Ctx> = {
  agent: "cart-closer", id: "CC2",
  due: (now) => mytHour(now) === 9 && new Date(now.getTime() + 8 * 3_600_000).getUTCDay() === 1,
  run: async ({ db }, now) => {
    const week = weekKey(lastWeekStart(now));
    const end = mytStart(addDays(week, 7)), mid = new Date(end.getTime() - 28 * DAY), start = new Date(mid.getTime() - 28 * DAY);
    const [chats, book] = await Promise.all([loadCartChats(db, start, "started"), readCartLessons(db)]);
    const between = (a: Date, b: Date) => chats.filter((c) => Date.parse(c.startedAt) >= a.getTime() && Date.parse(c.startedAt) < b.getTime());
    const p = closingProposal(week, funnel(between(mid, end)), funnel(between(start, mid)), book, mytStart(addDays(mytDay(now), 6)).toISOString());
    return { proposals: p ? [p] : [], items: chats.length, note: p ? p.summary : "No cart enquiries in 4 weeks" };
  },
};

/** The owner's press on one of the closer's cards: use the reply or not, then record it. */
export async function decideCartCard(db: PrismaClient, p: Proposal, action: string, by: string, now = new Date()): Promise<{ done: string | null; recorded: boolean; error: string | null }> {
  if (!p.actions.some((a) => a.key === action)) return { done: null, recorded: false, error: `No ${action} on this card` };
  let done: string | null = null;
  if (p.job === "CC1") {
    const id = (p.payload as { id?: string } | undefined)?.id ?? "";
    const l = (await readCartLessons(db)).lessons.find((x) => x.id === id);
    if (!l) return { done: null, recorded: false, error: "This lesson is no longer there" };
    const blocks = action === "approve" ? lessonBlocks(l) : [];
    if (blocks.length) return { done: null, recorded: false, error: `Not used: it ${blocks[0]}` };
    await setCartLesson(db, id, action === "approve" ? "active" : "removed", by, now);
    done = action === "approve" ? "The agent uses it from the next message" : "Not used";
  }
  return { done, ...(await recordDecision(db, { key: p.key, action, by, note: done })) };
}

export const CART_JOBS = [CC1_JOB, CC2_JOB];
