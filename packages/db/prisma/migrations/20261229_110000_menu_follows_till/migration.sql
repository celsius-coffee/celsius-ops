-- One menu record. The till item (products) is the master; "Menu", which holds
-- the recipe, now follows it by itself: a new till item gets its recipe card, and
-- a changed name, price or category carries over. Until now they were kept the
-- same by hand.
--
-- APPLIED to production (kqdcdhpnyuwrxqhbuyfl) 29 Dec 2026, 01:07 MYT, on Ammar's go.
-- Read back after: trigger on, all 93 pairs still linked.
-- Copy kept at supabase/migrations/116_menu_follows_till.sql.
--
-- Safe before or after the code.
--
-- What it does not do: delete a recipe (a removed till item only turns its
-- recipe inactive), or follow is_available, which is the till's "sold out today".
-- An error here is logged and never blocks the till item from being saved.
-- No existing row changes: on 28 Dec all 93 pairs already agreed.
--
-- Undo:
--   BEGIN;
--   DROP TRIGGER products_menu_sync ON products;
--   DROP FUNCTION public.trg_products_menu_sync();
--   COMMIT;

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION public.trg_products_menu_sync()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_category text;
begin
  if TG_OP = 'DELETE' then
    update "Menu" set "isActive" = false, "updatedAt" = now() where "storehubId" = OLD.id;
    return null;
  end if;

  -- products keeps the category's code, "Menu" and the packaging rules its name.
  select c.name into v_category from categories c where c.slug = NEW.category limit 1;

  insert into "Menu" (id, name, category, "sellingPrice", "storehubId", "isActive", "lastSyncedAt", "updatedAt")
  values (gen_random_uuid()::text, NEW.name, coalesce(v_category, NEW.category), NEW.price, NEW.id, true, now(), now())
  on conflict ("storehubId") do update
    set name           = excluded.name,
        category       = coalesce(v_category, "Menu".category),
        "sellingPrice" = excluded."sellingPrice",
        "lastSyncedAt" = now(),
        "updatedAt"    = now();
  return null;
exception when others then
  raise warning 'products_menu_sync: recipe card not updated for %: %',
    case when TG_OP = 'DELETE' then OLD.id else NEW.id end, sqlerrm;
  return null;
end;
$function$;

REVOKE ALL ON FUNCTION public.trg_products_menu_sync() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER products_menu_sync
  AFTER INSERT OR DELETE OR UPDATE OF name, price, category ON products
  FOR EACH ROW EXECUTE FUNCTION public.trg_products_menu_sync();

COMMIT;
