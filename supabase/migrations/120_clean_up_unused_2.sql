-- Data clean-up, second round: put away 22 more tables nothing uses.
--
-- They move to the "archive" schema, which the apps and the public API can't see.
-- Nothing is deleted. Checked on 29 Dec 2026 against the back office, the Staff
-- app, the till (pos-native), the customer app (pickup-native), the manager app
-- (staff-native), table ordering (apps/order), the agents, and every database
-- function, view, trigger and scheduled job. No till, app or table-order code
-- reads any of them.
--
-- Run this AFTER the code in the same pull request is deployed: the version
-- before it still reads some of these tables and Invoice.claimBatchId.
--
-- APPLIED 30 Dec 2026, about 1:10 AM MYT. Copy kept at supabase/migrations/120_clean_up_unused_2.sql.
-- Undo: undo.sql beside this file.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- Stops if anything thought to be empty has been used since.
DO $$
DECLARE t text; used boolean;
BEGIN
  FOREACH t IN ARRAY ARRAY['HrClaimBatch', 'OpsInstruction', 'OpsInstructionRecipient', 'OpsReminder', 'RmPayout', 'RmPayoutLine', 'ads_keyword_metric', 'fin_bank_transactions', 'fin_matches', 'hr_claims', 'hr_payslips', 'hr_performance_overrides', 'indeed_ads_invoice', 'indeed_ads_job', 'indeed_ads_metric_daily'] LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I)', t) INTO used;
    IF used THEN RAISE EXCEPTION '% is no longer empty. Nothing moved.', t; END IF;
  END LOOP;
  SELECT EXISTS (SELECT 1 FROM "Invoice" WHERE "claimBatchId" IS NOT NULL) INTO used;
  IF used THEN RAISE EXCEPTION 'A bill is in a claim batch. Nothing moved.'; END IF;
END $$;

-- Combo suggestions read SalesTransaction, which stopped on 11 Apr 2026, so they
-- had gone blank. They now read live sales.
CREATE OR REPLACE FUNCTION public.get_combo_recommendations(min_baskets integer DEFAULT 30, max_per_round integer DEFAULT 5)
 RETURNS TABLE(round_key text, round_label text, category_a text, category_b text, category_a_label text, category_b_label text, basket_count integer, avg_basket_value numeric, round_avg_basket_value numeric, uplift_rm numeric, example_product_a text, example_product_b text, already_has_combo boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
WITH
  -- Drink and food categories. Only pairs that mix the two raise the order value.
  kinds(category, kind) AS (
    VALUES ('artisan-choc','drink'), ('artisan-matcha','drink'), ('classic','drink'), ('flavoured','drink'),
           ('fruit-tea','drink'), ('gourmet-tea','drink'), ('mocha','drink'), ('mocktails','drink'), ('bottles','drink'),
           ('cakes','food'), ('cookies','food'), ('croissant','food'), ('fries','food'), ('nasi-lemak','food'),
           ('noodle','food'), ('pasta','food'), ('roti-bakar','food'), ('sandwiches','food')
  ),
  -- Live sales: the till (Grab included) and the customer app. Money is in sen.
  sold AS (
    SELECT 'pos-' || i.order_id AS basket_id, i.product_id,
           COALESCE(i.item_total, i.unit_price * i.quantity) / 100.0 AS line_value, o.created_at
    FROM pos_order_items i JOIN pos_orders o ON o.id = i.order_id
    WHERE o.status = 'completed' AND o.refund_of_order_id IS NULL
      AND o.created_at > now() - interval '180 days'
    UNION ALL
    SELECT 'app-' || i.order_id, i.product_id,
           COALESCE(i.item_total, i.unit_price * i.quantity) / 100.0, o.created_at
    FROM order_items i JOIN orders o ON o.id = i.order_id
    WHERE o.status IN ('paid','preparing','ready','collected','completed')
      AND o.created_at > now() - interval '180 days'
  ),
  basket_lines AS (
    SELECT s.basket_id, p.id AS product_id, p.name AS product_name, p.category, s.line_value,
           EXTRACT(HOUR FROM s.created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::int AS myt_hour
    FROM sold s
    JOIN products p ON p.id = s.product_id AND p.brand_id = 'brand-celsius' AND p.is_available = true
  ),
  basket_with_round AS (
    SELECT basket_id, basket_value,
      CASE
        WHEN h >=  8 AND h < 10 THEN 'breakfast'
        WHEN h >= 10 AND h < 12 THEN 'brunch'
        WHEN h >= 12 AND h < 15 THEN 'lunch'
        WHEN h >= 15 AND h < 17 THEN 'midday'
        WHEN h >= 17 AND h < 19 THEN 'evening'
        WHEN h >= 19 AND h < 21 THEN 'dinner'
        WHEN h >= 21 AND h < 23 THEN 'supper'
      END AS round_key
    FROM (
      SELECT basket_id, MIN(myt_hour) AS h, SUM(line_value) AS basket_value
      FROM basket_lines GROUP BY basket_id HAVING COUNT(DISTINCT product_id) >= 2
    ) b
  ),
  round_baseline AS (
    SELECT round_key, AVG(basket_value)::numeric(10,2) AS avg_value
    FROM basket_with_round WHERE round_key IS NOT NULL GROUP BY round_key
  ),
  basket_category_pairs AS (
    SELECT DISTINCT b.basket_id, b.round_key, b.basket_value, x.category AS cat_a, y.category AS cat_b
    FROM basket_with_round b
    JOIN basket_lines x ON x.basket_id = b.basket_id
    JOIN basket_lines y ON y.basket_id = b.basket_id AND x.category < y.category
    WHERE b.round_key IS NOT NULL
  ),
  pair_stats AS (
    SELECT c.round_key, c.cat_a, c.cat_b, COUNT(*)::int AS baskets, AVG(c.basket_value)::numeric(10,2) AS avg_basket_value
    FROM basket_category_pairs c
    JOIN kinds ka ON ka.category = c.cat_a
    JOIN kinds kb ON kb.category = c.cat_b
    WHERE ka.kind <> kb.kind
    GROUP BY 1, 2, 3
  ),
  product_top_per_cat AS (
    SELECT b.round_key, l.category AS cat, l.product_name,
           ROW_NUMBER() OVER (PARTITION BY b.round_key, l.category ORDER BY COUNT(*) DESC, l.product_name) AS rn
    FROM basket_with_round b JOIN basket_lines l ON l.basket_id = b.basket_id
    WHERE b.round_key IS NOT NULL
    GROUP BY 1, 2, 3
  ),
  existing_combos AS (
    SELECT DISTINCT LEAST(p.combo_category_ids[1], p.combo_category_ids[2]) AS cat_a,
                    GREATEST(p.combo_category_ids[1], p.combo_category_ids[2]) AS cat_b
    FROM promotions p
    WHERE p.brand_id = 'brand-celsius' AND p.is_active = true AND array_length(p.combo_category_ids, 1) >= 2
  ),
  ranked AS (
    SELECT ps.*, rb.avg_value AS round_avg, (ps.avg_basket_value - rb.avg_value)::numeric(10,2) AS uplift,
           ROW_NUMBER() OVER (PARTITION BY ps.round_key ORDER BY ps.baskets DESC) AS rn,
           EXISTS (SELECT 1 FROM existing_combos e WHERE e.cat_a = ps.cat_a AND e.cat_b = ps.cat_b) AS already
    FROM pair_stats ps LEFT JOIN round_baseline rb ON rb.round_key = ps.round_key
    WHERE ps.baskets >= min_baskets
  )
SELECT r.round_key, initcap(r.round_key), r.cat_a, r.cat_b, ca.name, cb.name, r.baskets,
       r.avg_basket_value, r.round_avg, r.uplift, pa.product_name, pb.product_name, r.already
FROM ranked r
LEFT JOIN categories ca ON ca.id = r.cat_a
LEFT JOIN categories cb ON cb.id = r.cat_b
LEFT JOIN product_top_per_cat pa ON pa.round_key = r.round_key AND pa.cat = r.cat_a AND pa.rn = 1
LEFT JOIN product_top_per_cat pb ON pb.round_key = r.round_key AND pb.cat = r.cat_b AND pb.rn = 1
WHERE r.rn <= max_per_round
ORDER BY r.round_key, r.baskets DESC;
$function$;

-- Always empty: every one of the bills has it blank.
ALTER TABLE "Invoice" DROP COLUMN "claimBatchId";

-- Empty
ALTER TABLE public."HrClaimBatch" SET SCHEMA archive;
ALTER TABLE public."OpsInstruction" SET SCHEMA archive;
ALTER TABLE public."OpsInstructionRecipient" SET SCHEMA archive;
ALTER TABLE public."OpsReminder" SET SCHEMA archive;
ALTER TABLE public."RmPayout" SET SCHEMA archive;
ALTER TABLE public."RmPayoutLine" SET SCHEMA archive;
ALTER TABLE public.ads_keyword_metric SET SCHEMA archive;
ALTER TABLE public.fin_bank_transactions SET SCHEMA archive;
ALTER TABLE public.fin_matches SET SCHEMA archive;
ALTER TABLE public.hr_claims SET SCHEMA archive;
ALTER TABLE public.hr_payslips SET SCHEMA archive;
ALTER TABLE public.hr_performance_overrides SET SCHEMA archive;
ALTER TABLE public.indeed_ads_invoice SET SCHEMA archive;
ALTER TABLE public.indeed_ads_job SET SCHEMA archive;
ALTER TABLE public.indeed_ads_metric_daily SET SCHEMA archive;

-- Old feeds and settings no longer read (SalesTransaction: StoreHub sales to 11 Apr 2026,
-- also held in storehub_sales, which stays)
ALTER TABLE public."SalesTransaction" SET SCHEMA archive;
ALTER TABLE public."StorehubSync" SET SCHEMA archive;
ALTER TABLE public.app_config SET SCHEMA archive;
ALTER TABLE public.hr_payroll_cycles SET SCHEMA archive;
ALTER TABLE public.indeed_ads_sync_log SET SCHEMA archive;
ALTER TABLE public.product_overrides SET SCHEMA archive;
ALTER TABLE public.sms_credits SET SCHEMA archive;

COMMIT;

NOTIFY pgrst, 'reload schema';
