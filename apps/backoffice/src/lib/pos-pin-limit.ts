// Limits PIN tries on the POS sign-in and the manager override. Both routes
// are reachable without a session (a till has none before the PIN), and had no
// limit at all, so a PIN could be guessed by trying every combination.
//
// Counted per network address. An outlet's tills share one address, so the
// limits sit well above a busy shift: unlocks happen a few times an hour, and
// a manager override is rare. A full guess of a 6-digit PIN at this rate takes
// months from one address.
import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";

const WINDOW_MS = 5 * 60_000;
export const PIN_LIMITS = { pin: 40, manager: 15 } as const;

export function clientAddress(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

/** A 429 response when this address has tried too often, otherwise null. */
export async function pinAttemptsExceeded(
  req: NextRequest,
  kind: keyof typeof PIN_LIMITS,
): Promise<NextResponse | null> {
  const { limited, retryAfterMs } = await checkRateLimit(
    `pos-${kind}:${clientAddress(req)}`,
    PIN_LIMITS[kind],
    WINDOW_MS,
  );
  if (!limited) return null;
  return NextResponse.json(
    { error: "Too many PIN attempts. Please try again in a few minutes." },
    { status: 429, headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) } },
  );
}
