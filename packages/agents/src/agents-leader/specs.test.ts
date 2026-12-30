import { describe, expect, it } from "vitest";
import { JOBS as RUNNING } from "../jobs";
import { JOBS, startLevel } from "./jobs";
import { KIT_JOBS } from "./kit-jobs";

// Every job the runner runs has written rules for its next level (Ammar, 30 Dec 2026: "continue"), and writing them
// moved no job's live level: only a job with a hard check may start above its agent's birth level.
describe("each running job's rules", () => {
  it("every running job has a spec", () => {
    const missing = RUNNING.filter((j) => !JOBS.some((s) => s.agent === j.agent && s.id === j.id)).map((j) => `${j.agent}/${j.id}`);
    expect(missing).toEqual([]);
  });
  it("each spec's ceiling is its birth kit's", () => {
    const off = JOBS.filter((s) => KIT_JOBS[s.agent]?.[s.id] && KIT_JOBS[s.agent][s.id].ceiling !== s.ceiling).map((s) => `${s.agent}/${s.id}`);
    expect(off).toEqual([]);
  });
  it("no job without a hard check starts above its birth level", () => {
    const raised = JOBS.filter((s) => !s.verifier && startLevel(s) !== null).map((s) => `${s.agent}/${s.id}`);
    expect(raised).toEqual([]);
  });
});
