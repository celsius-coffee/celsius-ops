-- Per-outlet Stripe settlement split & paid tracker.
-- Pickup-app Stripe payouts settle into Celsius Coffee Sdn. Bhd. (Shah Alam).
-- Tamarind and Conezion are separate Sdn. Bhd. entities; this schema caches
-- exact Stripe fees/refunds and records HQ → outlet intercompany transfers.
--
-- Captured for reproducibility per docs/database-migrations.md (never auto-run).
-- NOT YET APPLIED to production. Apply only after owner approval.
-- This file is the never-executed audit trail CI's migration-guard checks.
-- RLS enabled: server-only via Prisma / service role. No policies needed.

DO $$ BEGIN
  CREATE TYPE "StripeOutletSettlementStatus" AS ENUM ('PENDING', 'PAID', 'VOID');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "StripeOutletEntity" (
  "storeId"           text PRIMARY KEY,
  "outletCode"        text NOT NULL,
  "displayName"       text NOT NULL,
  "legalName"         text NOT NULL,
  "registrationNo"    text NOT NULL,
  "maybankAccount"    text NOT NULL,
  "isHqPayoutAccount" boolean NOT NULL DEFAULT false,
  "updatedAt"         timestamptz NOT NULL DEFAULT now(),
  "updatedBy"         text
);

CREATE TABLE IF NOT EXISTS "StripeOrderFeeCache" (
  "orderId"           text PRIMARY KEY,
  "paymentIntentId"   text NOT NULL UNIQUE,
  "storeId"           text NOT NULL,
  "stripeFeeRm"       numeric(10, 2) NOT NULL,
  "stripeNetRm"       numeric(10, 2) NOT NULL,
  "refundedRm"        numeric(10, 2) NOT NULL DEFAULT 0,
  "paymentMethodType" text,
  "payoutId"          text,
  "exchangeRate"      numeric(12, 6),
  "syncedAt"          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "StripeOrderFeeCache_storeId_idx" ON "StripeOrderFeeCache" ("storeId");
CREATE INDEX IF NOT EXISTS "StripeOrderFeeCache_syncedAt_idx" ON "StripeOrderFeeCache" ("syncedAt");

CREATE TABLE IF NOT EXISTS "StripeOutletSettlement" (
  "id"            text PRIMARY KEY,
  "storeId"       text NOT NULL,
  "periodStart"   timestamptz NOT NULL,
  "periodEnd"     timestamptz NOT NULL,
  "orderCount"    integer NOT NULL,
  "grossAmountRm" numeric(10, 2) NOT NULL,
  "stripeFeesRm"  numeric(10, 2) NOT NULL,
  "refundsRm"     numeric(10, 2) NOT NULL,
  "netAmountRm"   numeric(10, 2) NOT NULL,
  "status"        "StripeOutletSettlementStatus" NOT NULL DEFAULT 'PAID',
  "paidAt"        timestamptz,
  "bankReference" text,
  "paidToAccount" text,
  "notes"         text,
  "createdBy"     text NOT NULL,
  "paidBy"        text,
  "createdAt"     timestamptz NOT NULL DEFAULT now(),
  "updatedAt"     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "StripeOutletSettlement_storeId_periodStart_idx"
  ON "StripeOutletSettlement" ("storeId", "periodStart");
CREATE INDEX IF NOT EXISTS "StripeOutletSettlement_status_idx"
  ON "StripeOutletSettlement" ("status");

ALTER TABLE "StripeOutletEntity" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StripeOrderFeeCache" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StripeOutletSettlement" ENABLE ROW LEVEL SECURITY;

INSERT INTO "StripeOutletEntity" (
  "storeId", "outletCode", "displayName", "legalName", "registrationNo",
  "maybankAccount", "isHqPayoutAccount"
) VALUES
  (
    'shah-alam', 'CC002', 'Shah Alam',
    'CELSIUS COFFEE SDN. BHD.', '202101024485 (1424785-A)',
    '562263574384', true
  ),
  (
    'tamarind', 'CC003', 'Tamarind',
    'CELSIUS COFFEE TAMARIND SDN. BHD.', '202501036872 (1638282-K)',
    '562263659345', false
  ),
  (
    'conezion', 'CC001', 'Conezion (Putrajaya)',
    'CELSIUS COFFEE CONEZION SDN. BHD.', '202501044958 (1646366-U)',
    '562263662644', false
  )
ON CONFLICT ("storeId") DO NOTHING;
