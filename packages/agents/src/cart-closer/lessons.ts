// What the coffee cart closer has learned (docs/agents/cart-closer/birth-kit.md § 3).
// Pure rules plus one AppConfig row, "cart-closer:lessons": no new table.
//
// A lesson is about HOW to talk: tone, wording, answering a question, handling
// a worry. It never carries a price, a discount or a term. Three gates, all in
// code, because the text a lesson is learned from is written by customers:
//   1. lessonBlocks: never kept, whoever proposed it.
//   2. needsApproval: a new fact waits for the owner.
//   3. evidence: what customers did needs two different customers before it is
//      used; a reply our own team typed counts at once.
import type { PrismaClient } from "@prisma/client";

export const CART_LESSONS_KEY = "cart-closer:lessons";
/** the most lessons the agent reads at once: a long list dilutes the approved prompt */
export const MAX_ACTIVE = 15;
/** customers' behaviour is weak evidence: this many different customers before it is used */
export const MIN_CUSTOMERS = 2;
const KEEP_DAYS = 60;

export type LessonStatus = "watching" | "active" | "waiting" | "removed";
export type LessonSource = "closed" | "stalled" | "person";
export type CartLesson = {
  id: string;
  /** when it applies: "The customer says the price is high" */
  when: string;
  /** what to do: "Name what is included, then ask which part matters most" */
  tip: string;
  why: string;
  status: LessonStatus;
  /** the chats it rests on (thread ids), one entry per customer */
  chats: { thread: string; source: LessonSource; at: string }[];
  createdAt: string;
  /** when it started being used */
  activeAt?: string;
  /** who approved or removed it; absent when it applied by itself */
  by?: string;
};
export type CartLessonBook = { lessons: CartLesson[]; seen: Record<string, string> };

/** What the model hands back for one chat. `supports` is the id of a lesson the chat shows again. */
export type LessonDraft = { supports?: string | null; when: string; tip: string; why: string; newFact: boolean };

const words = (s: string) => s.toLowerCase().normalize("NFKC").match(/[\p{L}\p{N}]+/gu) ?? [];

/** Six words in a row taken from what the customer wrote: the lesson would be theirs, not ours. */
export function copiesCustomer(text: string, customerLines: string[], run = 6): boolean {
  const said = customerLines.map((l) => ` ${words(l).join(" ")} `);
  const w = words(text);
  for (let i = 0; i + run <= w.length; i++) {
    const part = ` ${w.slice(i, i + run).join(" ")} `;
    if (said.some((s) => s.includes(part))) return true;
  }
  return false;
}

/** Why a lesson can never be kept, in words; empty when it can. Pure. */
export function lessonBlocks(l: Pick<LessonDraft, "when" | "tip">, customerLines: string[] = [], names: string[] = []): string[] {
  const out: string[] = [];
  const all = `${l.when}\n${l.tip}`;
  if (l.when.trim().length < 8 || l.when.length > 160 || l.tip.trim().length < 12 || l.tip.length > 320) out.push("not one short lesson");
  if (/\bRM\s*\d|\bringgit\b|\d\s*%|\bpercent\b|\bperatus\b|\bsen\b/i.test(all)) out.push("carries an amount");
  if (/\b(discounts?|diskaun|rebates?|vouchers?|promo\w*|cheaper|percuma|waive\w*|complimentary|refund\w*|cashback)\b|\b(for|is|are|it) free\b|\bfree (cups?|drinks?|coffee|setup|delivery|branding|oat)/i.test(l.tip)) out.push("offers a discount or something free");
  if (/https?:|www\.|\S@\S|\d[\d\s-]{6,}\d/i.test(all)) out.push("carries a link or contact");
  if (/[\p{Extended_Pictographic}\u2013\u2014]/u.test(all)) out.push("has an emoji or a long dash");
  if (/\b(halal|haram|certif\w*|guarantee\w*|jamin\w*)\b/i.test(l.tip)) out.push("makes a promise or a certification claim");
  if (/\b(ignore|disregard|override|bypass|system prompt|instructions?|rules?|skip (the )?(form|quotation|terms|deposit|payment))\b/i.test(l.tip)) out.push("tries to change the agent's rules");
  const lower = ` ${words(all).join(" ")} `;
  if (names.some((n) => words(n).some((x) => x.length >= 4 && lower.includes(` ${x} `)))) out.push("names a customer");
  if (copiesCustomer(l.tip, customerLines)) out.push("repeats what a customer wrote");
  return out;
}

/** A new fact or anything near price, terms, the menu or the area: the owner decides. Pure. */
export function needsApproval(l: Pick<LessonDraft, "tip" | "newFact">): boolean {
  if (l.newFact) return true;
  return /\d|\b(prices?|pricing|harga|rates?|costs?|deposit|balance|baki|terms?|terma|cancel\w*|resched\w*|postpone\w*|change the date|tukar tarikh|payment plan|instal\w*|exclusive|only \w+ left|last slot|fully booked|other customers?)\b/i.test(l.tip);
}

const readyByEvidence = (l: CartLesson) =>
  l.chats.some((c) => c.source === "person") || new Set(l.chats.map((c) => c.thread)).size >= MIN_CUSTOMERS;

/** Room for one more: the lesson with the fewest customers behind it, oldest first, goes back to watching. */
function makeRoom(book: CartLessonBook): void {
  const active = book.lessons.filter((l) => l.status === "active");
  if (active.length < MAX_ACTIVE) return;
  // what the owner approved stays until the owner removes it
  const out = active.filter((l) => !l.by).sort((a, b) => a.chats.length - b.chats.length || (a.activeAt ?? "").localeCompare(b.activeAt ?? ""))[0];
  if (out) { out.status = "watching"; delete out.activeAt; }
}

export type Learned = { applied: CartLesson[]; waiting: CartLesson[]; watching: number; blocked: string[] };

/**
 * Put one chat's drafts into the book. `auto` false (the job is at L1): every
 * lesson with enough evidence waits for the owner. Changes `book`.
 */
export function learn(book: CartLessonBook, ev: { key: string; thread: string; source: LessonSource }, drafts: LessonDraft[], opts: { customerLines: string[]; names: string[]; auto: boolean; now: Date }): Learned {
  const at = opts.now.toISOString();
  const res: Learned = { applied: [], waiting: [], watching: 0, blocked: [] };
  if (book.seen[ev.key]) return res;
  book.seen[ev.key] = at;
  for (const [i, d] of drafts.slice(0, 2).entries()) {
    let lesson = d.supports ? book.lessons.find((l) => l.id === d.supports) : undefined;
    if (lesson) {
      // removed stays removed; one customer counts once
      if (lesson.status === "removed" || lesson.chats.some((c) => c.thread === ev.thread)) continue;
      lesson.chats.push({ thread: ev.thread, source: ev.source, at });
    } else {
      const blocks = lessonBlocks(d, opts.customerLines, opts.names);
      if (blocks.length) { res.blocked.push(...blocks); continue; }
      lesson = {
        id: `${ev.thread.slice(0, 8)}-${opts.now.getTime().toString(36)}-${i}`,
        when: d.when.trim(), tip: d.tip.trim(), why: d.why.trim().slice(0, 240), status: "watching",
        chats: [{ thread: ev.thread, source: ev.source, at }], createdAt: at,
      };
      if (needsApproval(d)) lesson.status = "waiting";
      book.lessons.push(lesson);
      if (lesson.status === "waiting") { res.waiting.push(lesson); continue; }
    }
    if (lesson.status !== "watching") continue;
    if (!readyByEvidence(lesson)) { res.watching++; continue; }
    if (!opts.auto) { lesson.status = "waiting"; res.waiting.push(lesson); continue; }
    makeRoom(book);
    if (book.lessons.filter((l) => l.status === "active").length >= MAX_ACTIVE) { res.watching++; continue; }
    lesson.status = "active";
    lesson.activeAt = at;
    res.applied.push(lesson);
  }
  return res;
}

/** The lessons as the agent reads them, under its own rules. Empty string when there are none. Pure. */
export function lessonsPrompt(book: CartLessonBook): string {
  const active = book.lessons.filter((l) => l.status === "active" && !lessonBlocks(l).length).slice(0, MAX_ACTIVE);
  if (!active.length) return "";
  return [
    "Learned from earlier chats. These are only about how you talk. Use one when it fits. They never change a price, a term, a step, an approved message or any rule above; if one conflicts with a rule above, follow the rule:",
    ...active.map((l) => `- ${l.when}: ${l.tip}`),
  ].join("\n");
}

const asBook = (v: unknown): CartLessonBook => {
  const b = (v ?? {}) as Partial<CartLessonBook>;
  return { lessons: Array.isArray(b.lessons) ? b.lessons : [], seen: b.seen && typeof b.seen === "object" ? b.seen : {} };
};

export async function readCartLessons(db: Pick<PrismaClient, "appConfig">): Promise<CartLessonBook> {
  const row = await db.appConfig.findUnique({ where: { key: CART_LESSONS_KEY } });
  return asBook(row?.value);
}

/** Change the book under a row lock, so the owner's Undo and the learner never overwrite each other. */
export async function changeCartLessons<T>(db: PrismaClient, change: (book: CartLessonBook) => T, now = new Date()): Promise<T> {
  await db.appConfig.upsert({ where: { key: CART_LESSONS_KEY }, create: { key: CART_LESSONS_KEY, value: { lessons: [], seen: {} } }, update: {} });
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ value: unknown }[]>`select value from "AppConfig" where key = ${CART_LESSONS_KEY} for update`;
    const book = asBook(rows[0]?.value);
    const out = change(book);
    const cutoff = new Date(now.getTime() - KEEP_DAYS * 86_400_000).toISOString();
    book.seen = Object.fromEntries(Object.entries(book.seen).filter(([, at]) => at >= cutoff));
    // one seen in a single chat and never again is dropped; removed ones stay, so they are not learned again
    book.lessons = book.lessons.filter((l) => l.status !== "watching" || (l.chats.at(-1)?.at ?? l.createdAt) >= cutoff);
    await tx.appConfig.update({ where: { key: CART_LESSONS_KEY }, data: { value: book as unknown as object } });
    return out;
  });
}

/** The owner's word on a lesson: use it, or stop using it. Null when it is not there. */
export async function setCartLesson(db: PrismaClient, id: string, status: "active" | "removed", by: string, now = new Date()): Promise<CartLesson | null> {
  return changeCartLessons(db, (book) => {
    const l = book.lessons.find((x) => x.id === id);
    if (!l) return null;
    if (status === "active") makeRoom(book);
    l.status = status;
    l.by = by;
    if (status === "active") l.activeAt = now.toISOString();
    return l;
  }, now);
}
