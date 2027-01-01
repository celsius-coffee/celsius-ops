-- After the code is reverted.
UPDATE public.hr_company_settings SET perf_lever_checklist = perf_lever_checklist + perf_lever_stock_count;
ALTER TABLE public.hr_company_settings DROP COLUMN perf_lever_stock_count;
ALTER TABLE "Receiving" DROP COLUMN "paperRead";
