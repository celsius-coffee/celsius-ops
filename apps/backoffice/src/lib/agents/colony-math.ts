// The colony's arithmetic the page itself needs: no imports, so it stays out of
// the server code ./colony-rules.ts reads.

/** charter § 4.3: a job still corrected item by item after 8 weeks goes back to design */
export const TRAINING_WEEKS = 8;

/** Agents at nearly the same spot, grouped so their tiles never sit on top of each other. */
export function clusters<T extends { result: number | null; autonomy: number }>(agents: T[], near = 8): { x: number; y: number; agents: T[] }[] {
  const out: { x: number; y: number; agents: T[] }[] = [];
  for (const a of agents) {
    const r = a.result ?? 0;
    const c = out.find((g) => Math.abs(g.x - r) <= near && Math.abs(g.y - a.autonomy) <= near);
    if (!c) { out.push({ x: r, y: a.autonomy, agents: [a] }); continue; }
    c.agents.push(a);
    c.x = c.agents.reduce((s, x) => s + (x.result ?? 0), 0) / c.agents.length;
    c.y = c.agents.reduce((s, x) => s + x.autonomy, 0) / c.agents.length;
  }
  return out.map((c) => ({ ...c, x: Math.min(97, Math.max(3, c.x)), y: Math.min(97, Math.max(3, c.y)) }));
}
