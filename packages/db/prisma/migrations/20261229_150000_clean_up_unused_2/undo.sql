-- Undo of 20261229_150000_clean_up_unused_2. Run it BEFORE reverting the code.
-- The combo suggestions function stays: it doesn't read the moved tables, and the
-- version before it returned nothing.
BEGIN;
ALTER TABLE archive."HrClaimBatch" SET SCHEMA public;
ALTER TABLE archive."OpsInstruction" SET SCHEMA public;
ALTER TABLE archive."OpsInstructionRecipient" SET SCHEMA public;
ALTER TABLE archive."OpsReminder" SET SCHEMA public;
ALTER TABLE archive."RmPayout" SET SCHEMA public;
ALTER TABLE archive."RmPayoutLine" SET SCHEMA public;
ALTER TABLE archive.ads_keyword_metric SET SCHEMA public;
ALTER TABLE archive.fin_bank_transactions SET SCHEMA public;
ALTER TABLE archive.fin_matches SET SCHEMA public;
ALTER TABLE archive.hr_claims SET SCHEMA public;
ALTER TABLE archive.hr_payslips SET SCHEMA public;
ALTER TABLE archive.hr_performance_overrides SET SCHEMA public;
ALTER TABLE archive.indeed_ads_invoice SET SCHEMA public;
ALTER TABLE archive.indeed_ads_job SET SCHEMA public;
ALTER TABLE archive.indeed_ads_metric_daily SET SCHEMA public;
ALTER TABLE archive."SalesTransaction" SET SCHEMA public;
ALTER TABLE archive."StorehubSync" SET SCHEMA public;
ALTER TABLE archive.app_config SET SCHEMA public;
ALTER TABLE archive.hr_payroll_cycles SET SCHEMA public;
ALTER TABLE archive.indeed_ads_sync_log SET SCHEMA public;
ALTER TABLE archive.product_overrides SET SCHEMA public;
ALTER TABLE archive.sms_credits SET SCHEMA public;
ALTER TABLE "Invoice" ADD COLUMN "claimBatchId" text
  CONSTRAINT "Invoice_claimBatchId_fkey" REFERENCES "HrClaimBatch"(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS "Invoice_claimBatchId_idx" ON "Invoice"("claimBatchId");
COMMIT;
NOTIFY pgrst, 'reload schema';
