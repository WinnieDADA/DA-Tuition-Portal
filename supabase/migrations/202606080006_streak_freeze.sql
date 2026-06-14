create table if not exists public.cosmetic_items (
  id text primary key,
  category text not null check (category in ('palette', 'avatar_frame', 'title', 'icon', 'consumable')),
  display_name text not null,
  description text not null default '',
  unlock_type text not null check (unlock_type in ('default', 'mmr', 'rank', 'achievement', 'tutor_grant', 'event')),
  unlock_value text,
  sort_order integer not null default 0,
  is_active boolean not null default true
);

do $$
begin
  if exists (
    select 1
    from pg_constraint
    where conrelid = 'public.cosmetic_items'::regclass
      and conname = 'cosmetic_items_category_check'
  ) then
    alter table public.cosmetic_items
      drop constraint cosmetic_items_category_check;
  end if;

  alter table public.cosmetic_items
    add constraint cosmetic_items_category_check
    check (category in ('palette', 'avatar_frame', 'title', 'icon', 'consumable'));
end $$;

insert into public.cosmetic_items (id, category, display_name, description, unlock_type, unlock_value, sort_order, is_active)
values ('streak_freeze', 'consumable', 'Streak Freeze', 'Protects your streak for one missed day', 'mmr', '600', 0, true)
on conflict (id) do update set
  category = excluded.category,
  display_name = excluded.display_name,
  description = excluded.description,
  unlock_type = excluded.unlock_type,
  unlock_value = excluded.unlock_value,
  sort_order = excluded.sort_order,
  is_active = excluded.is_active;

create table if not exists public.streak_freeze_uses (
  id uuid primary key default gen_random_uuid(),
  student_id text not null references public.profiles(student_id) on delete cascade,
  used_on date not null,
  created_at timestamptz not null default now(),
  unique (student_id, used_on)
);

alter table public.streak_freeze_uses enable row level security;

drop policy if exists "streak_freeze_uses: student own"
  on public.streak_freeze_uses;
drop policy if exists "streak_freeze_uses: admin all"
  on public.streak_freeze_uses;

create policy "streak_freeze_uses: student own"
  on public.streak_freeze_uses for all
  using (student_id = public.my_student_id())
  with check (student_id = public.my_student_id());

create policy "streak_freeze_uses: admin all"
  on public.streak_freeze_uses for all
  using (public.is_admin())
  with check (public.is_admin());
