-- 177: Stok Buah — shop sebagai stok induk per JENIS BUAH (kg/biji), dikemas kini setiap pagi.
-- Pelan: docs/plan-stok-buah.md (diluluskan pemilik 2 Dis 2026). Lapisan BARU & additive:
-- stok pek checkout (inventory_batches / product_variants.stock), RPC deduct/restore, stok outlet POS dan
-- lejar app ops (manage) TIDAK disentuh. Kod toleran bila migration ini belum dijalankan (503 + mesej).
--
--   fruit_types            senarai kanonik jenis buah (seed = kategori lib/fruitCategory manage) + regex auto-padan
--   fruit_product_map      produk/varian shop → jenis buah + kuantiti setiap unit jualan (2KG = 2 kg; 6 Biji = 6 biji)
--   fruit_aliases          nama item Hermes / kategori manage / nama produk → jenis buah (bila regex tak kena)
--   fruit_stock_movements  lejar: in_hermes | out_web | out_lp | out_pos | out_manage | waste | adjust (dedupe_key unik)
--   fruit_stock_counts     kiraan fizikal = baki PAGI hari itu (sebelum jualan hari itu) → garis dasar
--   fruit_stock_days       snapshot harian (cron 07:00 MYT) untuk sejarah & laporan pantas
--   fruit_stock_balance    view baki semasa (security_invoker)
-- Kuantiti disimpan dalam TIGA lajur (kg / biji / pek) tanpa tukar — penukaran ke unit asas buah dibuat semasa
-- baca (kg_per_piece bila diketahui); yang tak boleh ditukar dipapar berasingan, bukan dianggap 0.

create table if not exists public.fruit_types (
  id            uuid primary key default gen_random_uuid(),
  key           text not null unique,                                  -- 'harumanis', 'cherry_usa' …
  label         text not null,                                         -- 'Harumanis' (= label categorizeFruit manage)
  base_unit     text not null default 'kg' check (base_unit in ('kg','biji')),
  kg_per_piece  numeric(10,4),                                         -- null = tiada nisbah sah → jangan tukar
  match_regex   text,                                                  -- sumber regex JS (flag i) untuk auto-padan nama
  sort          integer not null default 100,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.fruit_product_map (
  id            uuid primary key default gen_random_uuid(),
  product_id    uuid not null references public.products(id) on delete cascade,
  variant_id    uuid references public.product_variants(id) on delete cascade,
  fruit_type_id uuid references public.fruit_types(id) on delete set null,
  qty_per_unit  numeric(12,3) not null default 1 check (qty_per_unit >= 0),
  unit          text not null default 'kg' check (unit in ('kg','biji')),
  source        text not null default 'auto' check (source in ('auto','manual','ignored')),   -- ignored = bukan buah (kurma, kacang)
  note          text,
  updated_by    uuid,
  updated_at    timestamptz not null default now()
);
create unique index if not exists fruit_product_map_uq
  on public.fruit_product_map (product_id, coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid));

create table if not exists public.fruit_aliases (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in ('hermes_item','hermes_category','manage_category','product_name')),
  name_lc       text not null,                                         -- nama dalam huruf kecil, trim
  fruit_type_id uuid references public.fruit_types(id) on delete cascade,  -- null = abaikan nama ini (bukan buah)
  created_at    timestamptz not null default now(),
  unique (kind, name_lc)
);

create table if not exists public.fruit_stock_movements (
  id            uuid primary key default gen_random_uuid(),
  day           date not null,                                         -- tarikh MYT
  fruit_type_id uuid not null references public.fruit_types(id) on delete cascade,
  kind          text not null check (kind in ('in_hermes','out_web','out_lp','out_pos','out_manage','waste','adjust')),
  qty_kg        numeric(12,3) not null default 0,                      -- magnitud; arah ikut kind (adjust boleh negatif)
  qty_pcs       numeric(12,3) not null default 0,
  qty_packs     numeric(12,3) not null default 0,                      -- pek/ctn tanpa berat diketahui
  ref_kind      text,                                                  -- 'hermes' | 'orders' | 'lp' | 'pos' | 'manage' | 'manual'
  ref_id        text,
  dedupe_key    text not null unique,
  meta          jsonb,
  created_by    uuid,
  created_at    timestamptz not null default now()
);
create index if not exists fruit_stock_movements_fruit_day_idx on public.fruit_stock_movements (fruit_type_id, day);
create index if not exists fruit_stock_movements_day_kind_idx  on public.fruit_stock_movements (day, kind);

create table if not exists public.fruit_stock_counts (
  id            uuid primary key default gen_random_uuid(),
  day           date not null,                                         -- baki PAGI hari ini (sebelum pergerakan hari ini)
  fruit_type_id uuid not null references public.fruit_types(id) on delete cascade,
  qty           numeric(12,3) not null check (qty >= 0),
  unit          text not null check (unit in ('kg','biji')),
  pic           text,
  note          text,
  created_by    uuid,
  created_at    timestamptz not null default now()
);
create index if not exists fruit_stock_counts_fruit_day_idx on public.fruit_stock_counts (fruit_type_id, day desc, created_at desc);

create table if not exists public.fruit_stock_days (
  day            date not null,
  fruit_type_id  uuid not null references public.fruit_types(id) on delete cascade,
  unit           text not null,
  opening        numeric(12,3),                                        -- null = belum ada kiraan garis dasar
  in_qty         numeric(12,3) not null default 0,
  out_web        numeric(12,3) not null default 0,
  out_lp         numeric(12,3) not null default 0,
  out_pos        numeric(12,3) not null default 0,
  out_manage     numeric(12,3) not null default 0,
  waste          numeric(12,3) not null default 0,
  adjust         numeric(12,3) not null default 0,
  closing        numeric(12,3),
  unconv_pcs     numeric(12,3) not null default 0,                     -- biji yang tak dapat ditukar ke unit asas
  unconv_packs   numeric(12,3) not null default 0,
  cover_days     numeric(8,1),                                         -- baki ÷ purata keluar 7 hari
  computed_at    timestamptz not null default now(),
  primary key (day, fruit_type_id)
);

-- Garis dasar import Hermes: hanya baris invois pada/selepas tarikh ini masuk lejar (elak banjir sejarah).
insert into public.app_settings (key, value) values ('fruit_stock_start_day', to_char((now() at time zone 'Asia/Kuala_Lumpur')::date - 7, 'YYYY-MM-DD'))
on conflict (key) do nothing;

-- Baki semasa per jenis buah: kiraan terakhir + pergerakan sejak hari kiraan (termasuk hari itu).
create or replace view public.fruit_stock_balance as
with last_count as (
  select distinct on (fruit_type_id) fruit_type_id, day, qty, unit, pic, created_at
  from public.fruit_stock_counts
  order by fruit_type_id, day desc, created_at desc
),
mv as (
  select m.fruit_type_id,
         sum(case when m.kind = 'in_hermes' then m.qty_kg  else 0 end) in_kg,
         sum(case when m.kind = 'in_hermes' then m.qty_pcs else 0 end) in_pcs,
         sum(case when m.kind = 'in_hermes' then m.qty_packs else 0 end) in_packs,
         sum(case when m.kind in ('out_web','out_lp','out_pos','out_manage','waste') then m.qty_kg  else 0 end) out_kg,
         sum(case when m.kind in ('out_web','out_lp','out_pos','out_manage','waste') then m.qty_pcs else 0 end) out_pcs,
         sum(case when m.kind in ('out_web','out_lp','out_pos','out_manage','waste') then m.qty_packs else 0 end) out_packs,
         sum(case when m.kind = 'adjust' then m.qty_kg  else 0 end) adj_kg,
         sum(case when m.kind = 'adjust' then m.qty_pcs else 0 end) adj_pcs
  from public.fruit_stock_movements m
  left join last_count c on c.fruit_type_id = m.fruit_type_id
  where c.day is null or m.day >= c.day
  group by m.fruit_type_id
)
select t.id as fruit_type_id, t.key, t.label, t.base_unit, t.kg_per_piece, t.is_active, t.sort,
       c.day as count_day, c.qty as count_qty, c.unit as count_unit, c.pic as count_pic,
       coalesce(mv.in_kg, 0) in_kg, coalesce(mv.in_pcs, 0) in_pcs, coalesce(mv.in_packs, 0) in_packs,
       coalesce(mv.out_kg, 0) out_kg, coalesce(mv.out_pcs, 0) out_pcs, coalesce(mv.out_packs, 0) out_packs,
       coalesce(mv.adj_kg, 0) adj_kg, coalesce(mv.adj_pcs, 0) adj_pcs
from public.fruit_types t
left join last_count c on c.fruit_type_id = t.id
left join mv on mv.fruit_type_id = t.id;
alter view public.fruit_stock_balance set (security_invoker = on);

-- RLS admin sahaja (corak 155/157); cron & API tulis melalui service role.
do $$
declare t text;
begin
  foreach t in array array['fruit_types','fruit_product_map','fruit_aliases','fruit_stock_movements','fruit_stock_counts','fruit_stock_days']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t || '_admin', t);
  end loop;
end $$;

-- Seed jenis buah = label categorizeFruit (syababfresh-app lib/fruitCategory.ts) supaya angka manage sepadan terus.
-- Susunan PENTING (sort): rule spesifik dahulu (Limau Bali sebelum Oren; cherry ikut negara). Regex = sintaks JS, flag i.
-- is_active=false untuk barang bukan buah segar (kurma, kismis, saffron …) — boleh dihidupkan di admin.
insert into public.fruit_types (key, label, base_unit, match_regex, sort, is_active) values
  ('harumanis',        'Harumanis',        'kg',   'harumanis|harum\s*manis|arumanis|arumamnis|aruman', 10, true),   -- ejaan LP: Arumanis / Arumamnis
  ('cherry_usa',       'Cherry USA',       'kg',   '(cherry|ceri).*(usa|amerika|america|washington)|(usa|amerika|america|washington).*(cherry|ceri)', 20, true),
  ('cherry_turki',     'Cherry Turki',     'kg',   '(cherry|ceri).*(turki|turkey|turkiye)|(turki|turkey|turkiye).*(cherry|ceri)', 21, true),
  ('cherry_uzbek',     'Cherry Uzbekistan','kg',   '(cherry|ceri).*uzbek|uzbek.*(cherry|ceri)', 22, true),
  ('cherry_lain',      'Cherry (lain)',    'kg',   'cherry|ceri', 23, true),
  ('durian',           'Durian',           'kg',   'durian|musang\s*king|udang\s*merah|black\s*thorn|tempoyak|\bd13\b|\bd24\b', 30, true),
  ('donut_peach',      'Donut Peach',      'kg',   'donut\s*peach|peach|\bpic\b', 40, true),
  ('kiwi',             'Kiwi',             'kg',   'kiwi', 50, true),
  ('aprikot',          'Aprikot',          'kg',   'aprikot|apricot', 60, true),
  ('lychee',           'Lychee',           'kg',   'lychee|laici|leci', 70, true),
  ('kismis',           'Kismis',           'kg',   'kismis|raisin', 80, false),
  ('saffron',          'Saffron',          'kg',   'saffron', 90, false),
  ('prune',            'Prune',            'kg',   'prune', 100, false),
  ('fig',              'Fig',              'kg',   '\bfig\b|figs|buah\s*tin', 110, true),
  ('delima',           'Delima',           'biji', 'delima|pomegranate', 120, true),
  ('limau_bali',       'Limau Bali',       'biji', 'limau\s*bali|pomelo|tabtim', 130, true),
  ('oren',             'Oren',             'kg',   'orange|oren|mandarin|citrus|limau', 140, true),
  ('anggur',           'Anggur',           'kg',   'anggur|grape|sweet\s*globe|shine\s*muscat|muscat|adora|autumn\s*crisp|crimson|midnight\s*beauty|sugar\s*crunch|starlight|sweet\s*celebration|red\s*globe|thompson|cotton\s*candy|sable|jack\s*salute|candy\s*heart|ruby\s*rush|red\s*fingers?|jari\s*hitam|black\s*fingers?|finger\s*grape|witch\s*finger', 150, true),
  ('strawberry',       'Strawberry',       'kg',   'strawberr(?!y\s*apple)|strawberi', 160, true),   -- 'Strawberry Apple' = epal
  ('blueberry',        'Blueberry',        'kg',   'blueberr|blueberi', 170, true),
  ('manggis',          'Manggis',          'kg',   'manggis|mangosteen', 180, true),
  ('kurma',            'Kurma',            'kg',   'kurma|\bdates?\b|ajwa|safawi|mariami|medjou?l|sukkari|mabroom|tunisia|rotab|deglet|khalas|khudri|segai|sagai|ambar|anbara|barhi|piarom|kalmi|\bsukari\b|kurma\s*muda|libya\s*(fresh|gred)|\brotab\b', 190, false),   -- jenama kurma supaya produk kurma terpeta (tidak aktif = tersembunyi)
  ('longan',           'Longan',           'kg',   'longan|mata\s*kucing', 200, true),
  ('pear',             'Pear',             'kg',   'pear|\bpir\b', 210, true),
  ('epal',             'Epal',             'kg',   'epal|apple', 220, true),
  ('melon',            'Melon',            'biji', 'melon|tembikai|watermelon', 230, true),
  ('mangga',           'Mangga',           'kg',   'mangga|mango', 240, true),
  ('pisang',           'Pisang',           'kg',   'pisang|banana', 250, true),
  ('betik',            'Betik',            'biji', 'betik|papaya', 260, true),
  ('nanas',            'Nanas',            'biji', 'nanas|pineapple', 270, true),
  ('jambu',            'Jambu',            'kg',   'jambu|guava', 280, true),
  ('rambutan',         'Rambutan',         'kg',   'rambutan', 290, true),
  ('avocado',          'Avocado',          'biji', 'avocado|avokado', 300, true),
  ('plum',             'Plum',             'kg',   '\bplum\b', 310, true),
  ('jujube',           'Jujube',           'kg',   'jujube', 320, true),
  ('lemon',            'Lemon',            'kg',   '\blemon\b', 330, true),
  ('pulasan',          'Pulasan',          'kg',   'pulasan', 340, true),
  ('dragon_fruit',     'Dragon Fruit',     'kg',   'dragon\s*fruit|buah\s*naga|pitaya', 350, true),
  ('sweet_potato',     'Sweet Potato',     'kg',   'sweet\s*potato|keledek|\bubi\b', 360, false),
  ('kuah_rojak',       'Kuah Rojak',       'kg',   'kuah\s*rojak|\brojak\b', 370, false),
  ('persimmon',        'Persimmon',        'kg',   'persimmon|kesemek|pisang\s*kaki', 380, true),
  ('lain_lain',        'Lain-lain',        'kg',   null, 999, true)
on conflict (key) do nothing;

comment on table public.fruit_stock_movements is 'Lejar stok buah (177): qty_kg/qty_pcs/qty_packs disimpan asal; arah ikut kind. dedupe_key: hermes:<row>, web|lp|pos:<day>:<fruit>, manage:<day>:<kategori>, waste|adjust:<uuid>.';
comment on table public.fruit_stock_counts is 'Kiraan fizikal = baki PAGI hari `day` (sebelum pergerakan hari itu). Baki semasa = kiraan terakhir + pergerakan dengan day >= hari kiraan.';
