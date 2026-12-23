import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { cartCloser } from "@celsius/agents";

export const dynamic = "force-dynamic";

// GET /api/agents/cart-lessons — what the Cart closer has learned: in use,
// seen once, and removed. POST { id, action: "undo" | "use" } — stop using a
// lesson, or put a removed one back. A lesson waiting for approval is answered
// on its card (/api/agents/proposals). Owners and admins only.
async function ownerOrAdmin() {
  const user = await getSession();
  if (!user) return { user: null, res: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (user.role !== "OWNER" && user.role !== "ADMIN") return { user: null, res: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return { user, res: null };
}

export async function GET() {
  const { res } = await ownerOrAdmin();
  if (res) return res;
  const { lessons } = await cartCloser.readCartLessons(prisma);
  return NextResponse.json({
    lessons: lessons.map((l) => ({
      id: l.id, when: l.when, tip: l.tip, why: l.why, status: l.status, by: l.by ?? null,
      chats: l.chats.length, fromTeam: l.chats.some((c) => c.source === "person"), at: l.activeAt ?? l.createdAt,
    })).sort((a, b) => b.at.localeCompare(a.at)),
  });
}

export async function POST(req: NextRequest) {
  const { user, res } = await ownerOrAdmin();
  if (res || !user) return res!;
  const { id, action } = (await req.json().catch(() => ({}))) as { id?: string; action?: string };
  if (!id || (action !== "undo" && action !== "use")) return NextResponse.json({ error: "id and action (undo or use) required" }, { status: 400 });
  const found = (await cartCloser.readCartLessons(prisma)).lessons.find((l) => l.id === id);
  if (!found) return NextResponse.json({ error: "No such lesson" }, { status: 404 });
  if (found.status === "waiting") return NextResponse.json({ error: "This one waits for your answer on its card" }, { status: 409 });
  if (action === "use" && cartCloser.lessonBlocks(found).length) return NextResponse.json({ error: "This lesson fails the safety checks" }, { status: 409 });
  await cartCloser.setCartLesson(prisma, id, action === "undo" ? "removed" : "active", user.name ?? user.id);
  return NextResponse.json({ ok: true });
}
