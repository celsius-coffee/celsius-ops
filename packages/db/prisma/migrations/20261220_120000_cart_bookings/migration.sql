-- Coffee-cart WhatsApp closing agent: conversation threads + RM 100 deposit bookings.
-- Captured for reproducibility per docs/database-migrations.md (never auto-run).
-- APPLIED to prod 2026-12-20 as supabase migration 20261220104610.
-- This file is the never-executed audit trail CI's migration-guard checks.
-- RLS enabled: server-only via Prisma (privileged connection). No policies needed.

CREATE TABLE IF NOT EXISTS "CartBookingThread" (
  "id"            text PRIMARY KEY,
  "phone"         text NOT NULL UNIQUE,
  "customerName"  text,
  "aiPaused"      boolean NOT NULL DEFAULT false,
  "lastInboundAt" timestamptz,
  "collected"     jsonb NOT NULL DEFAULT '{}'::jsonb,
  "status"        text NOT NULL DEFAULT 'open',
  "createdAt"     timestamptz NOT NULL DEFAULT now(),
  "updatedAt"     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "CartBookingThread_updatedAt_idx" ON "CartBookingThread" ("updatedAt");
CREATE INDEX IF NOT EXISTS "CartBookingThread_aiPaused_idx" ON "CartBookingThread" ("aiPaused");

ALTER TABLE "CartBookingThread" ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS "CartBooking" (
  "id"                      text PRIMARY KEY,
  "threadId"                text NOT NULL REFERENCES "CartBookingThread"("id"),
  "phone"                   text NOT NULL,
  "customerName"            text,
  "eventDate"               text,
  "eventTime"               text,
  "location"                text,
  "cupSize"                 text,
  "cups"                    integer,
  "packageNotes"            text,
  "perCupRm"                numeric(10, 2),
  "drinksRm"                numeric(10, 2),
  "eventChargeRm"           numeric(10, 2) NOT NULL DEFAULT 300,
  "totalRm"                 numeric(10, 2),
  "depositRm"               numeric(10, 2) NOT NULL DEFAULT 100,
  "stripeCheckoutSessionId" text UNIQUE,
  "stripePaymentIntentId"   text,
  "checkoutUrl"             text,
  "status"                  text NOT NULL DEFAULT 'quoted',
  "paidAt"                  timestamptz,
  "syafiqNotifiedAt"        timestamptz,
  "customerNotifiedAt"      timestamptz,
  "createdAt"               timestamptz NOT NULL DEFAULT now(),
  "updatedAt"               timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "CartBooking_phone_idx" ON "CartBooking" ("phone");
CREATE INDEX IF NOT EXISTS "CartBooking_status_idx" ON "CartBooking" ("status");
CREATE INDEX IF NOT EXISTS "CartBooking_threadId_idx" ON "CartBooking" ("threadId");

ALTER TABLE "CartBooking" ENABLE ROW LEVEL SECURITY;
