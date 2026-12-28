-- Stock history: every change to a stock balance leaves a row saying what moved,
-- why, from what to what, and who did it.
--
-- APPLIED to production (kqdcdhpnyuwrxqhbuyfl) 29 Dec 2026, 01:06 MYT, on Ammar's go.
-- Read back after: table, index, function, access closed to the public keys, balances unchanged.
-- Copy kept at supabase/migrations/115_stock_history.sql.
--
-- Apply BEFORE the code that goes with it: that
-- code writes to this table on every delivery, transfer, waste entry and count.
-- The code running today is unaffected by this file.
--
-- Additive for the apps: one enum, one table, one index on "StockBalance". The
-- till's stock function is replaced with one that takes stock off exactly as
-- before, and also (a) writes the history row and (b) finds the recipe by the
-- till item's id ("Menu"."storehubId" = products.id, true for all 93 items on
-- 28 Dec 2026), with the name only as a fallback.
--
-- A sale is never blocked: it waits at most 3 seconds in all for another stock change,
-- the two trigger functions already swallow any error, and a failure to write
-- history does not undo the stock change either.
--
-- Undo: restore the previous code first, then run undo.sql in this folder.

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TYPE "StockMoveReason" AS ENUM (
  'RECEIVED', 'SOLD', 'SALE_CANCELLED', 'USED', 'WASTED', 'COUNTED',
  'TRANSFER_OUT', 'TRANSFER_IN', 'TRANSFER_RETURNED'
);

CREATE TABLE "StockMovement" (
  "id"            bigserial NOT NULL,
  "outletId"      text NOT NULL,
  "productId"     text NOT NULL,
  "reason"        "StockMoveReason" NOT NULL,
  "delta"         numeric(65, 30) NOT NULL,
  "balanceBefore" numeric(65, 30) NOT NULL,
  "balanceAfter"  numeric(65, 30) NOT NULL,
  "refType"       text NOT NULL,
  "refId"         text,
  "actorId"       text,
  "note"          text,
  "createdAt"     timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StockMovement_outletId_fkey" FOREIGN KEY ("outletId")
    REFERENCES "Outlet" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StockMovement_productId_fkey" FOREIGN KEY ("productId")
    REFERENCES "Product" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "StockMovement_actorId_fkey" FOREIGN KEY ("actorId")
    REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "StockMovement_outletId_createdAt_idx" ON "StockMovement" ("outletId", "createdAt" DESC);
CREATE INDEX "StockMovement_productId_outletId_createdAt_idx" ON "StockMovement" ("productId", "outletId", "createdAt" DESC);
CREATE INDEX "StockMovement_refId_idx" ON "StockMovement" ("refId");

-- Server-side access only, like "StockBalance": RLS on, no policies.
ALTER TABLE "StockMovement" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "StockMovement" FROM anon, authenticated;
REVOKE ALL ON SEQUENCE "StockMovement_id_seq" FROM anon, authenticated;

-- One balance row per outlet and item. The existing unique key doesn't stop two,
-- because Postgres treats empty packages as different. No duplicates on 28 Dec.
CREATE UNIQUE INDEX "StockBalance_one_row_per_item"
  ON "StockBalance" ("outletId", "productId") WHERE "productPackageId" IS NULL;

CREATE FUNCTION public.pos_apply_item_stock(
  p_product_id text, p_product_name text, p_outlet_ref text, p_quantity integer, p_order_id text
)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
 SET lock_timeout TO '3s'
AS $function$
declare
  v_outlet_id text;
  v_name      text;
  v_menu_id   text;
  v_delta     numeric;
  v_row_id    text;
  v_before    numeric;
  v_after     numeric;
  r           record;
begin
  if p_quantity is null or p_quantity = 0 then
    return;
  end if;

  select id into v_outlet_id from "Outlet" where "loyaltyOutletId" = p_outlet_ref limit 1;
  if v_outlet_id is null then
    select id into v_outlet_id from "Outlet" where id = p_outlet_ref limit 1;
  end if;
  if v_outlet_id is null then
    return;
  end if;

  select m.id into v_menu_id from "Menu" m where m."storehubId" = p_product_id;
  if v_menu_id is null then
    select p.name into v_name from products p where p.id = p_product_id;
    v_name := coalesce(v_name, p_product_name);
    select m.id into v_menu_id
    from "Menu" m
    where lower(btrim(m.name)) = lower(btrim(v_name))
    order by m."isActive" desc, m."updatedAt" desc
    limit 1;
  end if;
  if v_menu_id is null then
    return;
  end if;

  -- One stock writer per outlet at a time (packages/db/src/stock-moves.ts takes
  -- the same lock), so a sale and a count can't block each other for good.
  perform pg_advisory_xact_lock(hashtextextended('stock:' || v_outlet_id, 0));

  for r in
    select mi."productId" as ingredient_id, sum(mi."quantityUsed") as qty_used
    from "MenuIngredient" mi
    where mi."menuId" = v_menu_id
      and mi.modifier is null
    group by mi."productId"
    order by mi."productId"
  loop
    v_delta := -(r.qty_used * p_quantity);
    if v_delta = 0 then
      continue;
    end if;

    select id, quantity into v_row_id, v_before
    from "StockBalance"
    where "outletId" = v_outlet_id
      and "productId" = r.ingredient_id
      and "productPackageId" is null
    for update;

    if found then
      v_after := greatest(0, v_before + v_delta);
      update "StockBalance" set quantity = v_after, "lastUpdated" = now() where id = v_row_id;
    elsif v_delta > 0 then
      v_before := 0;
      v_after := v_delta;
      insert into "StockBalance"(id, "outletId", "productId", "productPackageId", quantity, "lastUpdated")
      values ('sb-' || replace(gen_random_uuid()::text, '-', ''),
              v_outlet_id, r.ingredient_id, null, v_after, now());
    else
      -- Never stocked here, so there is no balance to change.
      continue;
    end if;

    begin
      insert into "StockMovement"("outletId", "productId", reason, delta, "balanceBefore", "balanceAfter", "refType", "refId", note)
      values (v_outlet_id, r.ingredient_id,
              case when p_quantity > 0 then 'SOLD' else 'SALE_CANCELLED' end::"StockMoveReason",
              v_delta, v_before, v_after, 'pos_orders', p_order_id,
              abs(p_quantity) || ' x ' || coalesce(p_product_name, p_product_id));
    exception when others then
      raise warning 'pos_apply_item_stock: no history row for order % item %: %', p_order_id, r.ingredient_id, sqlerrm;
    end;
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.trg_pos_order_item_stock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_outlet_ref text;
begin
  select outlet_id into v_outlet_ref from pos_orders where id = NEW.order_id;
  if v_outlet_ref is null then
    return NEW;
  end if;
  -- An earlier line of this sale already waited the full 3 seconds. Don't wait
  -- again per line: the till gives up on a sale after 8 seconds.
  if current_setting('celsius.stock_busy', true) = '1' then
    raise warning 'pos_order_items_stock_ins: depletion skipped for item % (order %): stock busy', NEW.id, NEW.order_id;
    return NEW;
  end if;
  perform public.pos_apply_item_stock(NEW.product_id, NEW.product_name, v_outlet_ref, NEW.quantity, NEW.order_id::text);
  return NEW;
exception when others then
  if sqlstate = '55P03' then
    perform set_config('celsius.stock_busy', '1', true); -- this sale only
  end if;
  raise warning 'pos_order_items_stock_ins: depletion skipped for item % (order %): %',
    NEW.id, NEW.order_id, sqlerrm;
  return NEW;
end;
$function$;

CREATE OR REPLACE FUNCTION public.trg_pos_order_cancel_restore()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  it record;
begin
  if NEW.status = 'cancelled' and coalesce(OLD.status, '') <> 'cancelled' then
    for it in
      select product_id, product_name, quantity
      from pos_order_items
      where order_id = NEW.id
    loop
      perform public.pos_apply_item_stock(it.product_id, it.product_name, NEW.outlet_id, -it.quantity, NEW.id::text);
    end loop;
  end if;
  return NEW;
exception when others then
  raise warning 'pos_orders_cancel_restore: restore skipped for order %: %', NEW.id, sqlerrm;
  return NEW;
end;
$function$;

DROP FUNCTION public.pos_apply_item_stock(text, text, text, integer);
REVOKE ALL ON FUNCTION public.pos_apply_item_stock(text, text, text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_apply_item_stock(text, text, text, integer, text) TO service_role;

COMMIT;
