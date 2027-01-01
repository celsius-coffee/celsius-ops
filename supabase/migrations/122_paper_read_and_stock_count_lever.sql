-- Two empty additions for the staff app changes of 1 Jan 2027.
--
-- APPLIED to production 1 Jan 2027, 11:20 PM MYT (owner's go), before the code: it reads both
-- columns wherever it loads a delivery or the HR settings.
--
-- 1. "Receiving"."paperRead": what the system read off a delivery's photos.
-- 2. hr_company_settings.perf_lever_stock_count: the Sunday stock count's share
--    of the performance allowance. It starts at 0, so pay is the same as today
--    until after-deploy.sql moves RM40 from checklists (owner, 1 Jan 2027:
--    "RM40, taken from checklists").

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE "Receiving" ADD COLUMN "paperRead" jsonb;
ALTER TABLE public.hr_company_settings ADD COLUMN perf_lever_stock_count numeric NOT NULL DEFAULT 0;

COMMIT;
