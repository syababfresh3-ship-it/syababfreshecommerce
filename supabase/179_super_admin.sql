-- 179: Super admin — pemilik boleh sorok page tertentu (Products, POS admin, Team) daripada admin biasa / team sale.
-- Tambah profiles.is_super_admin. Hanya 3 akaun jadi super admin (lihat bawah); selebihnya admin biasa. Pemilik boleh ubah
-- kemudian di Admin › Team (togol Super admin). Admin baharu = bukan super.
-- Jalankan SEKALI (menetapkan semula peranan awal; jangan ulang selepas ubah peranan di Admin › Team). Kod toleran bila lajur belum wujud: semua admin dianggap super (tiada sekatan) sehingga migration dijalankan.
alter table public.profiles add column if not exists is_super_admin boolean not null default false;

-- Super admin awal (pemilik 4 Dis 2026): hasbi test (= anas.syabab@gmail.com, akaun pemilik), Mamat, Said. Admin lain = admin biasa.
update public.profiles set is_super_admin = false where is_admin = true;
update public.profiles set is_super_admin = true
where is_admin = true
  and lower(email) in ('anas.syabab@gmail.com', 'muhd.badiuzzaman@gmail.com', 'heysaidramadhan0@gmail.com');

comment on column public.profiles.is_super_admin is
  'Super admin (179): nampak & boleh guna page terhad (lib/admin-access SUPER_ONLY). Admin biasa (is_admin sahaja) tak boleh. Hanya super admin boleh ubah lajur ini (Admin › Team).';
