-- 183: migration 182 tak menutup app_settings kerana ada polisi baca lain dalam DB live (bukan dari repo,
-- kemungkinan dibuat di dashboard). Buang polisi SELECT/ALL yang bukan milik 182 dan tidak menyebut is_admin.
-- Tidak menyentuh polisi INSERT/UPDATE/DELETE, atau polisi admin (qual mengandungi is_admin).
-- Selamat dijalankan berulang kali.

alter table public.app_settings enable row level security;

do $$
declare p record;
begin
  for p in
    select policyname, cmd, qual
    from pg_policies
    where schemaname = 'public' and tablename = 'app_settings'
      and cmd in ('SELECT', 'ALL')
      and policyname not in ('app_settings_read_public', 'app_settings_read_admin')
      and coalesce(qual, 'true') not ilike '%is_admin%'
  loop
    raise notice 'drop policy % (cmd=%, qual=%)', p.policyname, p.cmd, p.qual;
    execute format('drop policy %I on public.app_settings', p.policyname);
  end loop;
end $$;

-- Semak selepas jalan: hanya dua polisi 182 (dan mungkin polisi tulis admin) patut tinggal.
select policyname, cmd, qual from pg_policies where schemaname = 'public' and tablename = 'app_settings';
