-- 36-bundle-savings-text.sql
-- Bundle-Beschreibung kuerzen: "compared to buying them one by one" -> "vs. buying separately"

update public.shop_products
set description = replace(description, 'compared to buying them one by one.', 'vs. buying separately.')
where id = 'c2acae2f-390c-4af5-b7b9-1023c8e994fa';
