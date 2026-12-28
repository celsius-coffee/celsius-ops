-- Undoes migration.sql in this folder. Restore the previous code first.
-- The stock history written so far is deleted; balances are not touched.
-- The function bodies are the ones that were live on 28 Dec 2026.

BEGIN;

CREATE OR REPLACE FUNCTION public.pos_apply_item_stock(p_product_id text, p_product_name text, p_outlet_ref text, p_quantity integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_outlet_id text;
  v_name      text;
  v_menu_id   text;
  v_delta     numeric;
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

  select p.name into v_name from products p where p.id = p_product_id;
  v_name := coalesce(v_name, p_product_name);
  if v_name is null or btrim(v_name) = '' then
    return;
  end if;

  select m.id into v_menu_id
  from "Menu" m
  where lower(btrim(m.name)) = lower(btrim(v_name))
  order by m."isActive" desc, m."updatedAt" desc
  limit 1;
  if v_menu_id is null then
    return;
  end if;

  for r in
    select mi."productId" as ingredient_id, mi."quantityUsed" as qty_used
    from "MenuIngredient" mi
    where mi."menuId" = v_menu_id
      and mi.modifier is null
  loop
    v_delta := -(r.qty_used * p_quantity);
    if v_delta = 0 then
      continue;
    end if;

    update "StockBalance"
       set quantity      = greatest(0, quantity + v_delta),
           "lastUpdated" = now()
     where id = (
       select id from "StockBalance"
        where "outletId"  = v_outlet_id
          and "productId" = r.ingredient_id
          and "productPackageId" is null
        order by "lastUpdated" desc
        limit 1
     );

    if not found and v_delta > 0 then
      insert into "StockBalance"(id, "outletId", "productId", "productPackageId", quantity, "lastUpdated")
      values ('sb-' || replace(gen_random_uuid()::text, '-', ''),
              v_outlet_id, r.ingredient_id, null, v_delta, now());
    end if;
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
  perform public.pos_apply_item_stock(NEW.product_id, NEW.product_name, v_outlet_ref, NEW.quantity);
  return NEW;
exception when others then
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
      perform public.pos_apply_item_stock(it.product_id, it.product_name, NEW.outlet_id, -it.quantity);
    end loop;
  end if;
  return NEW;
exception when others then
  raise warning 'pos_orders_cancel_restore: restore skipped for order %: %', NEW.id, sqlerrm;
  return NEW;
end;
$function$;

REVOKE ALL ON FUNCTION public.pos_apply_item_stock(text, text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_apply_item_stock(text, text, text, integer) TO service_role;
DROP FUNCTION public.pos_apply_item_stock(text, text, text, integer, text);
DROP TABLE "StockMovement";
DROP TYPE "StockMoveReason";
DROP INDEX "StockBalance_one_row_per_item";

COMMIT;
