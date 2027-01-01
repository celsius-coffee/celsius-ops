-- Remove public write access that no app uses.
--
-- The public (anon) key is shipped inside the apps, so anything it may do,
-- anyone may do. These policies let it write where every real write already
-- goes through a server route with the service key (which ignores policies):
--
--   * POS promotions, register layouts and kitchen stations: written only from
--     Office. The POS and the apps only read them; the read policies stay.
--   * Printer settings: the POS and table ordering only read them. The
--     "manage" policy becomes read-only.
--   * File uploads to checklist-photos, hr-photos, invoices and product-images:
--     every upload goes through an Office or Staff server route.
--
-- Checked on 1 Jan 2027 against pos-native, pickup-native, staff-native,
-- apps/order, apps/staff and apps/backoffice: no client code inserts, updates
-- or uploads to any of these with the public key.
--
-- NOT touched here (the POS still needs them until a POS release): reading
-- orders and order_items, the print claim on orders, and the pos_orders,
-- pos_order_items, pos_order_payments and pos_shifts policies.
--
-- One server route did upload with the public key: the Staff app's /api/upload
-- (checklist photos). The same pull request moves it to the service key, so
-- run this AFTER that code is deployed.
--
-- Apply by hand after the owner's go (CLAUDE.md hard rule 6). No data changes.
--
-- Revert this migration: run the block at the bottom of this file.

begin;

drop policy if exists "service_full_pos_promotions" on public.pos_promotions;
drop policy if exists "service_full_pos_register_layouts" on public.pos_register_layouts;
drop policy if exists "service_full_pos_kitchen_stations" on public.pos_kitchen_stations;

drop policy if exists "Users can manage printer config" on public.pos_printer_config;
create policy "public read printer config" on public.pos_printer_config
  for select to public using (true);

drop policy if exists "allow_uploads" on storage.objects;
drop policy if exists "allow_updates" on storage.objects;
drop policy if exists "hr_photos_insert" on storage.objects;
drop policy if exists "invoices_public_insert" on storage.objects;
drop policy if exists "invoices_public_update" on storage.objects;
drop policy if exists "product_images_public_insert" on storage.objects;
drop policy if exists "product_images_public_update" on storage.objects;

commit;

-- ─── Undo ─────────────────────────────────────────────────────────────────
-- begin;
-- create policy "service_full_pos_promotions" on public.pos_promotions for all to public using (true) with check (true);
-- create policy "service_full_pos_register_layouts" on public.pos_register_layouts for all to public using (true) with check (true);
-- create policy "service_full_pos_kitchen_stations" on public.pos_kitchen_stations for all to public using (true) with check (true);
-- drop policy if exists "public read printer config" on public.pos_printer_config;
-- create policy "Users can manage printer config" on public.pos_printer_config for all to public using (true) with check (true);
-- create policy "allow_uploads" on storage.objects for insert to public with check (bucket_id = 'checklist-photos');
-- create policy "allow_updates" on storage.objects for update to public using (bucket_id = 'checklist-photos');
-- create policy "hr_photos_insert" on storage.objects for insert to public with check (bucket_id = 'hr-photos');
-- create policy "invoices_public_insert" on storage.objects for insert to public with check (bucket_id = 'invoices');
-- create policy "invoices_public_update" on storage.objects for update to public using (bucket_id = 'invoices');
-- create policy "product_images_public_insert" on storage.objects for insert to public with check (bucket_id = 'product-images');
-- create policy "product_images_public_update" on storage.objects for update to public using (bucket_id = 'product-images');
-- commit;
