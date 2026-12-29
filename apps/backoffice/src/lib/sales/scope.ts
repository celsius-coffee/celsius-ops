import { getAccessibleOutletIds } from "@/lib/hr/scope";
import { sortOutlets } from "@/lib/outlet-order";
import { salesOutlets, type SalesOutlet } from "@/lib/sales/cells";

/**
 * The outlets a person may read sales for, and the ones they asked for. Owners
 * and admins see every outlet; everyone else only the outlets they work at.
 */
export async function outletScope(user: { id: string; role: string; outletId: string | null }, asked: string | null): Promise<{ allowed: SalesOutlet[]; picked: SalesOutlet[] }> {
  const [all, ids] = await Promise.all([salesOutlets(), getAccessibleOutletIds(user)]);
  const mine = ids === null ? all : all.filter((o) => ids.includes(o.id) || o.id === user.outletId);
  const allowed = sortOutlets(mine);
  const one = asked && asked !== "all" ? allowed.filter((o) => o.id === asked) : [];
  return { allowed, picked: one.length ? one : allowed };
}

/** Malaysia's date, hour and time of day now. */
export function clockNow(now = new Date()): { today: string; hour: number; clock: string } {
  const t = new Date(now.getTime() + 8 * 3_600_000).toISOString();
  return { today: t.slice(0, 10), hour: Number(t.slice(11, 13)), clock: t.slice(11, 19) };
}
