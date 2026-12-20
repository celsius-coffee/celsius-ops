-- Coffee-cart bookings: dynamic deposit vs full payment, PDF invoice fields,
-- and 1-week-before-event balance reminder tracking.
-- Captured for reproducibility per docs/database-migrations.md (never auto-run).
-- NOT YET APPLIED to production. Apply only after owner approval.
-- This file is the never-executed audit trail CI's migration-guard checks.
-- Backward-compatible: new columns are nullable or have defaults. Existing
-- RM 100 deposit rows keep status='paid' and can be treated as paymentType=deposit.

ALTER TABLE "CartBooking" ADD COLUMN IF NOT EXISTS "paymentType" text;
ALTER TABLE "CartBooking" ADD COLUMN IF NOT EXISTS "amountDueNowRm" numeric(10, 2);
ALTER TABLE "CartBooking" ADD COLUMN IF NOT EXISTS "amountPaidRm" numeric(10, 2) NOT NULL DEFAULT 0;
ALTER TABLE "CartBooking" ADD COLUMN IF NOT EXISTS "invoiceNumber" text;
ALTER TABLE "CartBooking" ADD COLUMN IF NOT EXISTS "invoiceIssuedAt" timestamptz;
ALTER TABLE "CartBooking" ADD COLUMN IF NOT EXISTS "balanceReminderSentAt" timestamptz;
ALTER TABLE "CartBooking" ADD COLUMN IF NOT EXISTS "balancePaidAt" timestamptz;
ALTER TABLE "CartBooking" ADD COLUMN IF NOT EXISTS "balanceCheckoutUrl" text;
ALTER TABLE "CartBooking" ADD COLUMN IF NOT EXISTS "stripeBalanceCheckoutSessionId" text;

CREATE UNIQUE INDEX IF NOT EXISTS "CartBooking_invoiceNumber_key" ON "CartBooking" ("invoiceNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "CartBooking_stripeBalanceCheckoutSessionId_key" ON "CartBooking" ("stripeBalanceCheckoutSessionId");
CREATE INDEX IF NOT EXISTS "CartBooking_eventDate_idx" ON "CartBooking" ("eventDate");
