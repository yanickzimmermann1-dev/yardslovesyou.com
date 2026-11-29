-- 37-bundle-savings-short.sql
-- Bundle-Beschreibung auf eine Zeile: "Save CHF 33 vs. buying separately." -> "Save CHF 33."

update public.shop_products
set description = replace(description, ' vs. buying separately.', '.')
where id = 'c2acae2f-390c-4af5-b7b9-1023c8e994fa';
