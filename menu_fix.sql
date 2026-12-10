-- Run once in Supabase SQL Editor: makes the `menu` table compatible with the Menu Builder.
alter table public.menu add column if not exists description text;
alter table public.menu add column if not exists original_price numeric;
alter table public.menu add column if not exists image_url text;
alter table public.menu add column if not exists section text;
alter table public.menu add column if not exists category text;
alter table public.menu add column if not exists is_available boolean not null default true;
alter table public.menu add column if not exists is_veg boolean;
alter table public.menu add column if not exists prep_time integer;
-- If `id` is a bigint without auto-increment, make it auto-generate:
do $$ begin
  if (select data_type from information_schema.columns where table_name='menu' and column_name='id') in ('bigint','integer')
     and (select column_default from information_schema.columns where table_name='menu' and column_name='id') is null then
    create sequence if not exists menu_id_seq owned by public.menu.id;
    perform setval('menu_id_seq', coalesce((select max(id) from public.menu),0)+1, false);
    alter table public.menu alter column id set default nextval('menu_id_seq');
  end if;
end $$;

-- Fix items that were saved as veg by mistake (chicken/mutton/egg/fish etc.):
update public.menu set is_veg = false
 where coalesce(is_veg, true) = true
   and (name ~* 'chicken|mutton|murg|egg|anda|fish|prawn|crab|lamb|keema|pomfret|surmai|bombil|seafood|non[ -]?veg|meat'
     or coalesce(category, section, '') ~* 'non[ -]?veg|chicken|meat|sea|gavathi');
