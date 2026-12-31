import { NextRequest, NextResponse } from "next/server";
import { canApprovePo, loadPoApprovalRule, poApproverWords } from "@celsius/shared";
import { prisma } from "@/lib/prisma";
import { getUserFromHeaders } from "@/lib/auth";

export const dynamic = "force-dynamic";

// GET: may the person signed in approve a purchase order, and who may, in words.
export async function GET(req: NextRequest) {
  const caller = await getUserFromHeaders(req.headers);
  if (!caller) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const rule = await loadPoApprovalRule(prisma);
  return NextResponse.json({ canApprove: canApprovePo(rule, caller), approver: poApproverWords(rule) });
}
