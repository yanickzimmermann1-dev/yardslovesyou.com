-- 34-hide-storage-path.sql
-- Ziel: public.shop_products.storage_path (Pfad der bezahlten Datei im privaten Bucket) darf fuer
-- anon und authenticated (jeder kann sich registrieren) nicht mehr per PostgREST lesbar sein.
-- Edge Functions (service_role) und Admins (per RPC) behalten Zugriff.
--
-- REIHENFOLGE: 1) TEIL 1 ausfuehren  2) Website pushen (Spaltenlisten im JS)  3) TEIL 2 ausfuehren.
-- Teil 1 ist rein additiv und aendert nichts am Verhalten. Teil 2 sperrt die Spalte.

-- =====================================================================
-- TEIL 1 (vor dem Push): neue Spalte + Admin-Funktion, nichts wird gesperrt
-- =====================================================================

-- Dateityp fuer die Produktseite ("PDF"/"ZIP"), damit der Browser den Pfad nicht mehr braucht.
alter table public.shop_products
  add column if not exists file_kind text
  generated always as (case when storage_path ~* '\.pdf$' then 'pdf' else 'zip' end) stored;

-- Admin-Editor liest die Pfade ueber diese Funktion (id von shop_products ist uuid).
create or replace function public.admin_product_paths()
returns table(id uuid, storage_path text)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query select p.id, p.storage_path from public.shop_products p;
end;
$$;

revoke execute on function public.admin_product_paths() from public, anon;
grant execute on function public.admin_product_paths() to authenticated;

-- =====================================================================
-- TEIL 2 (nach dem Push): storage_path fuer anon/authenticated sperren
-- =====================================================================
-- Spaltenrechte: erst alles Lesen entziehen, dann alle Spalten AUSSER storage_path freigeben.
-- INSERT/UPDATE bleiben unveraendert (UPDATE mit storage_path im SET geht auch ohne SELECT darauf,
-- solange RETURNING / .select() die Spalte nicht anfordert). service_role ist nicht betroffen.
-- ACHTUNG: Neue Spalten spaeter explizit freigeben, sonst bricht select=* / jede Abfrage darauf:
--   grant select (neue_spalte) on public.shop_products to anon, authenticated;
--   (und die Spalte in den Spaltenlisten im JS ergaenzen: product.js, shop.js, quickview.js, product-admin.js)

revoke select on public.shop_products from anon, authenticated;

grant select (
  id, title, description, price_cents, currency, cover_emoji, published, created_at, image_url,
  long_description, features, gallery, video_urls, preview_audio, badge, specs, compare_at_cents,
  royalty_free, preview_tracks, category, guide, model3d, sound_preview, file_kind
) on public.shop_products to anon, authenticated;

-- ---------------------------------------------------------------------
-- Pruefen (im SQL-Editor):
--   set role anon;          select storage_path from public.shop_products;   -- muss fehlschlagen (permission denied)
--   set role anon;          select id, title, file_kind from public.shop_products;  -- muss gehen
--   set role authenticated; select storage_path from public.shop_products;   -- muss fehlschlagen
--   set role authenticated; select public.admin_product_paths();             -- Nicht-Admin: 'not allowed'
--   reset role;
--   select has_column_privilege('anon','public.shop_products','storage_path','select');  -- false
-- Im Browser: shop.html, eine Produktseite und /product-admin.html laden, speichern, duplizieren.
-- ---------------------------------------------------------------------

-- ROLLBACK (bei Problemen, auskommentiert):
-- grant select on public.shop_products to anon, authenticated;
-- (Funktion/Spalte koennen bleiben; zum Entfernen:)
-- drop function if exists public.admin_product_paths();
-- alter table public.shop_products drop column if exists file_kind;
