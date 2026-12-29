import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { loadColony } from "@/lib/agents/colony";

export const dynamic = "force-dynamic";

// GET /api/agents/colony — the agents as a company, for /agents › Overview,
// Team, Jobs and Performance. Owners and admins only, like the rest of
// /agents. Reads only.
export async function GET() {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "OWNER" && user.role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    return NextResponse.json(await loadColony());
  } catch (e) {
    console.error("[agents/colony]", e);
    return NextResponse.json({ error: "Could not load the colony." }, { status: 500 });
  }
}
