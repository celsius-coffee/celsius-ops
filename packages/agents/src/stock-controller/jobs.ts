// The Stock controller's jobs on the runtime (docs/agents/stock-controller/birth-kit.md § 2),
// Malaysia time:
//   S1  9 AM, 1 PM, 5 PM and 9 PM: each count of the last 3 days checked against the records
//   S2  daily 10 AM: counts to put right (overdue, counted alone, finalised by staff, no reasons)
//   S3  Mondays 8 AM: last week's recorded losses
//   S4  daily 10 AM: transfers not received at the other end
//   S5  daily 8 AM: deliveries to use first, from the use-by dates recorded at receiving
// Prices and recipe use are Office's (ctx.stock); without them S1, S3 and S4 do not run.
import type { JobDef } from "../core/run";
import type { AgentsCtx } from "../jobs";
import { lastWeekStart, mytDay, mytHour, weekKey } from "../core/time";
import { USE_FIRST_DAYS, countProposal, disciplineProposal, lossProposal, transferProposal, useFirstProposals } from "./checks";
import { loadCountChecks, loadCountHabits, loadDueLots, loadLosses, loadOpenTransfers } from "./load";

const DAY = 86_400_000;
const noReads = { proposals: [], status: "failed" as const, issues: ["The runner gave the Stock controller no prices or recipe use."] };
const dayWords = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short" }).format(d);

export const S1_JOB: JobDef<AgentsCtx> = {
  agent: "stock-controller", id: "S1",
  due: (now) => [9, 13, 17, 21].includes(mytHour(now)),
  run: async ({ db, stock }, now) => {
    if (!stock) return noReads;
    const counts = await loadCountChecks(db, stock, now);
    const proposals = counts.map((c) => countProposal(c.info, c.items)).filter((p) => p !== null);
    const first = counts.filter((c) => !c.info.lastCountDate).map((c) => c.info.outlet);
    return {
      proposals, items: counts.length,
      note: `${proposals.length} of ${counts.length} recent counts checked${first.length ? `; first count at ${first.join(", ")}, nothing to compare yet` : ""}`,
    };
  },
};

export const S2_JOB: JobDef<AgentsCtx> = {
  agent: "stock-controller", id: "S2",
  due: (now) => mytHour(now) === 10,
  run: async ({ db }, now) => {
    const outlets = await loadCountHabits(db, now);
    const p = disciplineProposal(mytDay(now), outlets);
    return { proposals: p ? [p] : [], items: outlets.length, note: p?.summary ?? "Every outlet's counts are in order" };
  },
};

export const S3_JOB: JobDef<AgentsCtx> = {
  agent: "stock-controller", id: "S3",
  due: (now) => mytHour(now) === 8 && new Date(now.getTime() + 8 * 3_600_000).getUTCDay() === 1,
  run: async ({ db, stock }, now) => {
    if (!stock) return noReads;
    const start = lastWeekStart(now);
    const rows = await loadLosses(db, stock, start);
    const p = lossProposal(weekKey(start), `week of ${dayWords(start)} to ${dayWords(new Date(start.getTime() + 6 * DAY))}`, rows);
    return { proposals: p ? [p] : [], items: rows.length, note: p?.summary ?? "No losses recorded last week" };
  },
};

export const S4_JOB: JobDef<AgentsCtx> = {
  agent: "stock-controller", id: "S4",
  due: (now) => mytHour(now) === 10,
  run: async ({ db, stock }, now) => {
    if (!stock) return noReads;
    const open = await loadOpenTransfers(db, stock);
    const p = transferProposal(mytDay(now), now, open);
    return { proposals: p ? [p] : [], items: open.length, note: p?.summary ?? "Every transfer was received" };
  },
};

export const S5_JOB: JobDef<AgentsCtx> = {
  agent: "stock-controller", id: "S5",
  due: (now) => mytHour(now) === 8,
  run: async ({ db }, now) => {
    const lots = await loadDueLots(db, now, USE_FIRST_DAYS);
    const proposals = useFirstProposals(mytDay(now), lots);
    return { proposals, items: lots.length, note: lots.length ? `${lots.length} deliveries near their use-by` : "No use-by dates due (few are recorded at receiving)" };
  },
};

export const STOCK_JOBS = [S1_JOB, S2_JOB, S3_JOB, S4_JOB, S5_JOB];
