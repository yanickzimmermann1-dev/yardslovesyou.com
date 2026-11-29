-- 35-bundle-book-3d.sql
-- Ziel: "The Short Guides Bundle" bekommt ein schwebendes 3D-Buch (dickes Buch, alle 6 Guides).
-- Texturen im Web-Root: 3d-bundle-front.jpg (848x1200), 3d-bundle-spine.jpg (336x2400, thickness 0.14).

update public.shop_products
set model3d = '{"type":"book","front":"3d-bundle-front.jpg","spine":"3d-bundle-spine.jpg","thickness":0.14,"back_color":"#6f5a7d","back_line":"Producer Guide Series · Complete"}'::jsonb
where id = 'c2acae2f-390c-4af5-b7b9-1023c8e994fa';

-- ROLLBACK (auskommentiert):
-- update public.shop_products set model3d = null where id = 'c2acae2f-390c-4af5-b7b9-1023c8e994fa';
