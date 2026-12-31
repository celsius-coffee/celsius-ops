-- Supplier WhatsApp groups on 019-785 1512, linked to suppliers and their orders.
--
-- APPLIED to production 31 Dec 2026 (owner's go), before the code
-- was deployed. It had to come first: the code in the same pull request
-- reads the two new "Supplier" columns everywhere it loads a supplier.
-- Additive: two empty columns and two new tables. The code running today is unaffected.
-- Undo: undo.sql beside this file, after the code is reverted.

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE "Supplier" ADD COLUMN "waGroupJid" text, ADD COLUMN "waGroupName" text;
CREATE UNIQUE INDEX "Supplier_waGroupJid_key" ON "Supplier" ("waGroupJid");

CREATE TABLE "SupplierGroupMessage" (
  "id"         text NOT NULL,
  "supplierId" text NOT NULL,
  "fromUs"     boolean NOT NULL,
  "senderId"   text,
  "sender"     text,
  "type"       text NOT NULL DEFAULT 'text',
  "body"       text,
  "fileName"   text,
  "sentAt"     timestamptz(3) NOT NULL,
  "createdAt"  timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SupplierGroupMessage_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SupplierGroupMessage_supplierId_fkey" FOREIGN KEY ("supplierId")
    REFERENCES "Supplier" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "SupplierGroupMessage_supplierId_sentAt_idx" ON "SupplierGroupMessage" ("supplierId", "sentAt" DESC);

CREATE TABLE "SupplierOutbox" (
  "id"           text NOT NULL,
  "supplierId"   text NOT NULL,
  "orderIds"     text[] DEFAULT ARRAY[]::text[],
  "source"       text NOT NULL,
  "proposalKey"  text,
  "body"         text NOT NULL,
  "status"       text NOT NULL DEFAULT 'QUEUED',
  "approvedById" text NOT NULL,
  "approvedAt"   timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "startedAt"    timestamptz(3),
  "sentAt"       timestamptz(3),
  "note"         text,
  CONSTRAINT "SupplierOutbox_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SupplierOutbox_status_check" CHECK ("status" IN ('QUEUED', 'SENDING', 'SENT', 'FAILED', 'CANCELLED')),
  CONSTRAINT "SupplierOutbox_supplierId_fkey" FOREIGN KEY ("supplierId")
    REFERENCES "Supplier" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SupplierOutbox_proposalKey_key" ON "SupplierOutbox" ("proposalKey");
CREATE INDEX "SupplierOutbox_status_approvedAt_idx" ON "SupplierOutbox" ("status", "approvedAt");
CREATE INDEX "SupplierOutbox_supplierId_approvedAt_idx" ON "SupplierOutbox" ("supplierId", "approvedAt");

-- Server-side access only: RLS on, no policies.
ALTER TABLE "SupplierGroupMessage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SupplierOutbox" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "SupplierGroupMessage", "SupplierOutbox" FROM anon, authenticated;

-- The 25 Celsius supplier groups on 019-785 1512, read from WhatsApp on 31 Dec 2026.
-- Names are for reading only (the reader refreshes them); the link is the group id.
UPDATE "Supplier" s SET "waGroupJid" = g.jid, "waGroupName" = g.name
FROM (VALUES
  ('120363422745434926@g.us', '6c2d87d5-68bd-4e43-8602-fa3c1612d2c0', '300-C197 UGS X CELSIUS COFFEE'),
  ('120363436783631493@g.us', '05329edc-03aa-41f5-bca8-9a5a0d35e3dc', 'Aryzta x Celsius Coffee'),
  ('120363198403098768@g.us', 'ae91faf7-3e07-48e4-a67f-bf924c7b004e', 'Blancoz x Celsius Coffee'),
  ('120363417788361777@g.us', '4b50ecb4-e0cc-425b-bfbe-7b46bffb29e2', 'CATELUX x Celsius Coffee'),
  ('120363378875687821@g.us', '855a47ec-f696-4144-8d3c-2045d9b43045', 'Celsius Coffee - Xora 2025K'),
  ('120363425998650957@g.us', '029aeb76-0c62-4f14-9385-0cc90006d12f', 'Celsius Coffee X GCR'),
  ('120363046840308923@g.us', '1ed0b19a-1f25-488b-b79c-cb13a00de346', 'Celsius Coffee x BBM'),
  ('120363023866450015@g.us', '7dfa7611-dae7-42ae-bcde-e26bf0bd3d1f', 'BGS Trading group'),
  ('120363246660879109@g.us', 'ecd42999-0687-4baf-b0be-0420c32f8437', 'Celsius Coffee x Cake Discovery'),
  ('120363412944104310@g.us', '0116e576-42ad-4901-bde5-c741c2ce8230', 'Celsius Coffee x Carrie'),
  ('120363043323894615@g.us', 'b69f4b64-2137-4e3a-a8fc-548b8fc6a877', 'Celsius Coffee x Dankoff'),
  ('120363282894275899@g.us', 'fe92d8b0-c3e2-429c-9c1a-36c3229b7795', 'Celsius Coffee x JG Pacific'),
  ('120363325612932848@g.us', 'ddeff090-b407-48df-b467-8a309650c0b1', 'Celsius Coffee x JS Breadserie'),
  ('120363402507240771@g.us', 'ac34a710-fb19-49cb-afa3-8270e7000099', 'Celsius Coffee x Jiju''s'),
  ('120363372794215983@g.us', 'de1b7bdf-366f-472b-8303-df8b18a581c5', 'Celsius Coffee x Milk Moka'),
  ('120363024884513059@g.us', '2c3eb47d-1bbe-44e9-8048-636c3af85d89', 'Celsius Coffee x Unique'),
  ('120363030678932864@g.us', 'b0607ca3-8d20-4630-b116-eb420c296845', 'Celsius x The Milk Ministry'),
  ('120363432485557450@g.us', '79e14aad-32b8-42c4-8ba8-ff2f6f3dd686', 'Erul Food x Celsius Coffee'),
  ('120363405591886192@g.us', '297a2c91-fd18-44c3-b029-a839c7867e97', 'Feast x Celcius'),
  ('120363406506141054@g.us', 'fa5467ed-188a-4b70-94a9-fa7435c8ecee', 'HNJ x Celsius Coffee'),
  ('120363416004694087@g.us', 'f8825159-9cfc-4919-a5d5-29aeff587fc7', 'KLFC x Celsius Coffee'),
  ('120363416270300000@g.us', 'e05a1e3f-8b2e-4d1b-bdf7-c12283d25eb2', 'PTS x Celsius Coffee'),
  ('120363415610248097@g.us', '16574fb6-d877-438e-86c8-3b6243f31769', 'Pastryworld x Celsius Coffee'),
  ('120363434599636364@g.us', '0e6c2ae2-7e8c-4a66-87de-30fd78aa33e7', 'RICH x Celsius Coffee'),
  ('120363421738692114@g.us', '2a44069d-930d-49ad-8168-ae04b4259b45', 'Yow Seng X Celsius')
) AS g(jid, supplier_id, name)
WHERE s."id" = g.supplier_id;

DO $$ BEGIN
  IF (SELECT count(*) FROM "Supplier" WHERE "waGroupJid" IS NOT NULL) <> 25 THEN
    RAISE EXCEPTION 'Expected 25 suppliers with a group. Nothing changed.';
  END IF;
END $$;

COMMIT;
