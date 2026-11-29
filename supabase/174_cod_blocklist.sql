-- 174: Senarai sekat COD (pemilik 29 Nov 2026) — nombor telefon / alamat yang pernah MENOLAK pesanan COD semasa
-- penghantaran tidak lagi layak COD (buah segar yang dipulangkan rosak). Kuat kuasa di /api/orders, /api/store/guest-order,
-- /api/lp/[slug]/order (403 COD_BLOCKED) dan endpoint OTP COD. Staf sekat dari page pesanan admin ("COD ditolak semasa hantar")
-- atau manual di /admin/cod-block; nyahsekat bila pelanggan jelaskan. Idempoten.
create table if not exists public.cod_blocklist (
  id            uuid primary key default gen_random_uuid(),
  phone_norm    text,                                   -- 60xxxxxxxxx (null = sekat alamat sahaja)
  address_hash  text,                                   -- sha1(alamat dinormalkan + poskod) (null = sekat telefon sahaja)
  address_text  text,                                   -- rujukan staf
  reason        text not null default 'Ditolak semasa penghantaran COD',
  order_ref     text,                                   -- no. pesanan punca
  created_by    uuid,                                   -- admin (auth.users.id)
  created_at    timestamptz not null default now(),
  unblocked_at  timestamptz,
  unblocked_by  uuid,
  constraint cod_blocklist_target check (phone_norm is not null or address_hash is not null)
);
create index if not exists cod_blocklist_phone_idx on public.cod_blocklist(phone_norm) where unblocked_at is null and phone_norm is not null;
create index if not exists cod_blocklist_addr_idx on public.cod_blocklist(address_hash) where unblocked_at is null and address_hash is not null;
alter table public.cod_blocklist enable row level security;   -- tiada polisi = service_role sahaja
