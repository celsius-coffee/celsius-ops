import { NextResponse, NextRequest } from "next/server";
import { getUserFromHeaders } from "@/lib/auth";
import { actOnStandaloneClaim } from "@/lib/inventory/standalone-claim-actions";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const caller = await getUserFromHeaders(req.headers);
  if (!caller) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  try {
    return await actOnStandaloneClaim(id, await req.json(), caller);
  } catch (err) {
    console.error("[pay-and-claim/[id] PATCH]", err);
    return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to update claim" }, { status: 500 });
  }
}
