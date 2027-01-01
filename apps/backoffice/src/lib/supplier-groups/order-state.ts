import { prisma } from "@/lib/prisma";
import { buyer } from "@celsius/agents";

/** For orders on screen: whether the procurement phone is sending, and which orders already wait for it or went. */
export async function orderGroupState(orderIds: string[]): Promise<{ on: boolean; status: Map<string, string> }> {
  if (!orderIds.length) return { on: false, status: new Map() };
  const [on, rows] = await Promise.all([
    buyer.groupSendingOn(prisma),
    prisma.supplierOutbox.findMany({
      where: { source: "order", orderIds: { hasSome: orderIds }, status: { not: "CANCELLED" } },
      orderBy: { approvedAt: "asc" }, select: { orderIds: true, status: true },
    }),
  ]);
  return { on, status: new Map(rows.flatMap((r) => r.orderIds.map((id) => [id, r.status] as const))) };
}
