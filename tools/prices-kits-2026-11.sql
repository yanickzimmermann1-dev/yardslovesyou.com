-- Kit-Preise anheben (Nov 2026): Essentials CHF 12 -> 19, Clouds Vol. 01 CHF 15 -> 24
-- Im Supabase SQL Editor ausfuehren, danach: python3 tools/gen-product-pages.py (statische Produktseiten + JSON-LD aktualisieren)
update shop_products set price_cents = 1900 where id = '11f558ea-9332-4bf3-ad2f-d8327c489445'; -- Essentials CHF 19
update shop_products set price_cents = 2400 where id = 'e51c2139-1190-40c9-bed0-af89cb5cb240'; -- Clouds Vol. 01 CHF 24
select title, price_cents from shop_products where id in ('11f558ea-9332-4bf3-ad2f-d8327c489445','e51c2139-1190-40c9-bed0-af89cb5cb240');
