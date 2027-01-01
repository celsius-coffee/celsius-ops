import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { bridgeAllowed } from "@/lib/supplier-groups/bridge";
import { parseSync } from "@/lib/supplier-groups/sync";

export const dynamic = "force-dynamic";

// POST /api/inventory/supplier-groups/sync: the Mac that reads 019-785 1512
// posts what was said in the supplier groups. Only a group already linked to a
// supplier is kept: anything else (Gosamē's groups above all) is dropped here
// too, whatever the reader sends. Posting the same messages again adds nothing.
export async function POST(req: NextRequest) {
  // the sender's Mac puts in the older exported chats (tools/supplier-whatsapp/import_exports.py)
  if (!(await bridgeAllowed(req.headers, "reader")) && !(await bridgeAllowed(req.headers, "phone"))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const data = parseSync(await req.json().catch(() => null));
  if (!data) return NextResponse.json({ error: "groups and messages (2,000 at most) required" }, { status: 400 });

  const linked = await prisma.supplier.findMany({ where: { waGroupJid: { not: null } }, select: { id: true, waGroupJid: true, waGroupName: true } });
  const byJid = new Map(linked.map((s) => [s.waGroupJid!, s]));

  for (const g of data.groups) {
    const s = byJid.get(g.jid);
    if (s && s.waGroupName !== g.name) await prisma.supplier.update({ where: { id: s.id }, data: { waGroupName: g.name } });
  }
  const keep = data.messages.filter((m) => byJid.has(m.group));
  const { count } = await prisma.supplierGroupMessage.createMany({
    data: keep.map((m) => ({
      id: m.id, supplierId: byJid.get(m.group)!.id, fromUs: m.fromUs, senderId: m.senderId, sender: m.sender,
      type: m.type, body: m.body, fileName: m.fileName, sentAt: new Date(m.at),
    })),
    skipDuplicates: true,
  });
  return NextResponse.json({
    added: count, alreadyIn: keep.length - count, dropped: data.messages.length - keep.length + data.skipped,
    // a new supplier group to link: its name is all that is reported
    notLinked: data.groups.filter((g) => !byJid.has(g.jid) && !/gosam/i.test(g.name)).map((g) => g.name),
  });
}
