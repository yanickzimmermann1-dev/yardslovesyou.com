-- 38-guide-prices-2026-11.sql
-- Neues Guide-Pricing (30.11.2026): Short Guides CHF 17 -> 9, Bundle 69 -> 29, The Last Yards 39 -> 29.
-- Im Supabase SQL Editor ausfuehren. Statische Seiten wurden von Hand angepasst (gen-product-pages.py NICHT blind ausfuehren).
update public.shop_products set price_cents = 900 where id in (
  '697e8ff1-4278-46e7-bfad-63390932b7e7', -- Beat Business Playbook
  '80dbc815-6313-41bf-8185-aeb150508d6c', -- Trap Mixing Cheat Sheets
  'e79a3d0a-8a26-4876-80cb-9718c85e0c50', -- Vocal Chain Recipes
  '5c25a310-80f3-4685-8103-7f7f146cf347', -- Beat Arrangement Blueprints
  '36f3f7cd-3167-496a-a3b4-f4c036b58e0e', -- Mixing & Mastering Workflow
  '0dfc444f-fd2e-4d1f-9196-0d438769641f'  -- FL Studio Workflow Guide
);
update public.shop_products set price_cents = 2900, description = replace(description, 'Save CHF 33.', 'Save CHF 25.')
  where id = 'c2acae2f-390c-4af5-b7b9-1023c8e994fa'; -- The Short Guides Bundle
update public.shop_products set price_cents = 2900 where id = 'c9ab4f32-e7a1-4ae0-8e93-a421b3225c15'; -- The Last Yards
-- Kits zurueck auf CHF 12 / 15 (Erhoehung aus prices-kits-2026-11.sql rueckgaengig, Entscheid yards 30.11.2026)
update public.shop_products set price_cents = 1200 where id = '11f558ea-9332-4bf3-ad2f-d8327c489445'; -- Essentials CHF 12
update public.shop_products set price_cents = 1500 where id = 'e51c2139-1190-40c9-bed0-af89cb5cb240'; -- Clouds Vol. 01 CHF 15
select title, price_cents, description from public.shop_products where category in ('guides','bundles','sound-kits') order by price_cents;
