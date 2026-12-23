import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { recordOutboundMessage } from "@/lib/whatsapp-store";
import { describeWhatsAppSendError, sendWhatsAppCloudText } from "@celsius/shared";
import { isWhatsAppConfigured } from "@/lib/whatsapp";
import { getCartThread } from "@/lib/cart-closing/inbox";
import { withoutCartNeedsHuman } from "@/lib/cart-closing/handoff";
import { canonicalPhone, isCartWindowOpen } from "@/lib/cart-closing/window";

const ALLOWED = ["OWNER", "ADMIN", "MANAGER"];

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ threadId: string }> },
) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ALLOWED.includes(session.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { threadId } = await params;
  const thread = await getCartThread(decodeURIComponent(threadId), new Date());
  if (!thread) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(thread);
}

const sendSchema = z.object({ text: z.string().trim().min(1).max(4000) });

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ threadId: string }> },
) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ALLOWED.includes(session.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!isWhatsAppConfigured()) {
    return NextResponse.json(
      {
        error: "WhatsApp not configured",
        message: "Set WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ACCESS_TOKEN on backoffice.",
      },
      { status: 503 },
    );
  }

  const { threadId } = await params;
  const phone = canonicalPhone(decodeURIComponent(threadId));

  let body: { text: string };
  try {
    body = sendSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  if (!(await isCartWindowOpen(phone))) {
    return NextResponse.json(
      {
        error: "outside_window",
        message:
          "Outside the 24-hour reply window. WhatsApp only allows free-form replies within 24h of the customer's last message. Ask them to message again, or send an approved template.",
      },
      { status: 409 },
    );
  }

  const result = await sendWhatsAppCloudText(phone, body.text);
  await recordOutboundMessage({
    waMessageId: result.messageId,
    fromNumber: process.env.WHATSAPP_DISPLAY_NUMBER || "",
    toNumber: phone,
    type: "text",
    body: body.text,
    status: result.ok ? "sent" : "failed",
    raw: { human: true, by: session.name, error: result.ok ? undefined : describeWhatsAppSendError(result) },
  });

  const existing = await prisma.cartBookingThread.findUnique({ where: { phone }, select: { collected: true } });
  await prisma.cartBookingThread.upsert({
    where: { phone },
    create: { phone, aiPaused: true, status: "open" },
    update: {
      aiPaused: true,
      ...(result.ok && existing ? { collected: withoutCartNeedsHuman(existing.collected) } : {}),
    },
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: "send_failed", message: describeWhatsAppSendError(result) },
      { status: 502 },
    );
  }
  return NextResponse.json({ ok: true, messageId: result.messageId, aiPaused: true });
}

const patchSchema = z.object({ aiPaused: z.boolean() });

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ threadId: string }> },
) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!ALLOWED.includes(session.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { threadId } = await params;
  const phone = canonicalPhone(decodeURIComponent(threadId));
  let body: { aiPaused: boolean };
  try {
    body = patchSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  const existing = await prisma.cartBookingThread.findUnique({ where: { phone }, select: { collected: true } });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const thread = await prisma.cartBookingThread.update({
    where: { phone },
    data: { aiPaused: body.aiPaused, collected: withoutCartNeedsHuman(existing.collected) },
  });
  return NextResponse.json({ ok: true, aiPaused: thread.aiPaused });
}
