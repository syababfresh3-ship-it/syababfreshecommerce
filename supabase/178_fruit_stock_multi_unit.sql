-- 178: Stok Buah — baki ikut UNIT ASAL tanpa penukaran (pemilik 3 Dis 2026: "kalau invois kg, stok by kg; delima 28 biji,
-- customer beli biji; kiwi pack atau biji"). Setiap buah boleh ada baki kg, biji DAN pek serentak, setiap unit dengan kiraan
-- pembukaannya sendiri. kg_per_piece kekal pilihan (bila diisi, biji dilipat ke kg). Additive; kod toleran bila belum jalan.
--   • fruit_stock_counts.unit / fruit_product_map.unit: + 'pek' (produk dijual ikut pek: "3 pack", "1 Pek")
--   • fruit_stock_days: satu baris setiap (hari, buah, unit)
--   • view fruit_stock_balance: satu baris setiap (buah, unit) — kiraan terakhir unit itu + pergerakan unit itu sejak hari kiraan

alter table public.fruit_stock_counts drop constraint if exists fruit_stock_counts_unit_check;
alter table public.fruit_stock_counts add constraint fruit_stock_counts_unit_check check (unit in ('kg','biji','pek'));
alter table public.fruit_product_map drop constraint if exists fruit_product_map_unit_check;
alter table public.fruit_product_map add constraint fruit_product_map_unit_check check (unit in ('kg','biji','pek'));
alter table public.fruit_types drop constraint if exists fruit_types_base_unit_check;
alter table public.fruit_types add constraint fruit_types_base_unit_check check (base_unit in ('kg','biji','pek'));

alter table public.fruit_stock_days drop constraint if exists fruit_stock_days_pkey;
alter table public.fruit_stock_days add primary key (day, fruit_type_id, unit);

drop view if exists public.fruit_stock_balance;
create view public.fruit_stock_balance as
with units as (select unnest(array['kg','biji','pek']) as unit),
last_count as (
  select distinct on (fruit_type_id, unit) fruit_type_id, unit, day, qty, pic, created_at
  from public.fruit_stock_counts
  order by fruit_type_id, unit, day desc, created_at desc
),
mv as (
  select m.fruit_type_id, u.unit,
         sum(case when m.kind = 'in_hermes' then (case u.unit when 'kg' then m.qty_kg when 'biji' then m.qty_pcs else m.qty_packs end) else 0 end) in_qty,
         sum(case when m.kind in ('out_web','out_lp','out_pos','out_manage','waste') then (case u.unit when 'kg' then m.qty_kg when 'biji' then m.qty_pcs else m.qty_packs end) else 0 end) out_qty,
         sum(case when m.kind = 'adjust' then (case u.unit when 'kg' then m.qty_kg when 'biji' then m.qty_pcs else m.qty_packs end) else 0 end) adj_qty,
         count(*) filter (where (case u.unit when 'kg' then m.qty_kg when 'biji' then m.qty_pcs else m.qty_packs end) <> 0) moves
  from public.fruit_stock_movements m
  cross join units u
  left join last_count c on c.fruit_type_id = m.fruit_type_id and c.unit = u.unit
  where c.day is null or m.day >= c.day
  group by m.fruit_type_id, u.unit
)
select t.id as fruit_type_id, t.key, t.label, t.base_unit, t.kg_per_piece, t.is_active, t.sort,
       u.unit,
       c.day as count_day, c.qty as count_qty, c.pic as count_pic,
       coalesce(mv.in_qty, 0) in_qty, coalesce(mv.out_qty, 0) out_qty, coalesce(mv.adj_qty, 0) adj_qty, coalesce(mv.moves, 0) moves
from public.fruit_types t
cross join units u
left join last_count c on c.fruit_type_id = t.id and c.unit = u.unit
left join mv on mv.fruit_type_id = t.id and mv.unit = u.unit
where c.day is not null or coalesce(mv.moves, 0) > 0 or u.unit = t.base_unit;
alter view public.fruit_stock_balance set (security_invoker = on);

comment on view public.fruit_stock_balance is 'Satu baris setiap (buah, unit) yang ada kiraan/pergerakan atau unit utama buah. Baki unit = count_qty + in_qty − out_qty + adj_qty (null bila tiada kiraan).';
