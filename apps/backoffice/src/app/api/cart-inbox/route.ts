import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listCartThreads } from "@/lib/cart-closing/inbox";

const ALLOWED = ["OWNER", "ADMIN", "MANAGER"];

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ALLOWED.includes(session.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    const threads = await listCartThreads(new Date());
    return NextResponse.json({ threads });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return NextResponse.json(
      { error: "Cart inbox unavailable. Apply the cart bookings migration first.", detail: message },
      { status: 503 },
    );
  }
}
