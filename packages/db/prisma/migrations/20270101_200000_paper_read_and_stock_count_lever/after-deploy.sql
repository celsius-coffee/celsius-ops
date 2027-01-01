-- Run AFTER the code is live. Moves RM40 from checklists to the stock count.
-- The old code would read this as "checklists are worth RM40" and pay RM40 less.
-- December 2026 and earlier still score checklists at RM80.
UPDATE public.hr_company_settings
SET perf_lever_checklist = 40, perf_lever_stock_count = 40
WHERE perf_lever_checklist = 80 AND perf_lever_stock_count = 0;
