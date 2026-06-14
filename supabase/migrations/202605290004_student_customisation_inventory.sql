create table if not exists public.cosmetic_items (
  id text primary key,
  category text not null check (category in ('palette', 'avatar_frame', 'title', 'icon')),
  display_name text not null,
  description text not null default '',
  unlock_type text not null check (unlock_type in ('default', 'mmr', 'rank', 'achievement', 'tutor_grant', 'event')),
  unlock_value text,
  sort_order integer not null default 0,
  is_active boolean not null default true
);

create table if not exists public.student_inventory (
  student_id text not null references public.profiles(student_id) on delete cascade,
  item_id text not null references public.cosmetic_items(id),
  granted_at timestamptz not null default now(),
  granted_by text not null default 'system',
  primary key (student_id, item_id)
);

create table if not exists public.student_equipped (
  student_id text primary key references public.profiles(student_id) on delete cascade,
  palette_id text references public.cosmetic_items(id),
  avatar_frame_id text references public.cosmetic_items(id),
  title_id text references public.cosmetic_items(id),
  icon_id text references public.cosmetic_items(id),
  updated_at timestamptz not null default now()
);

create index if not exists cosmetic_items_category_sort_idx
  on public.cosmetic_items (category, sort_order);

create index if not exists student_inventory_student_id_idx
  on public.student_inventory (student_id);

insert into public.cosmetic_items
  (id, category, display_name, description, unlock_type, unlock_value, sort_order, is_active)
values
  ('palette_0', 'palette', 'Default', '', 'default', null, 0, true),
  ('palette_1', 'palette', 'Sky', '', 'mmr', '200', 1, true),
  ('palette_2', 'palette', 'Bloom', '', 'mmr', '200', 2, true),
  ('palette_3', 'palette', 'Dusk', '', 'mmr', '600', 3, true),
  ('palette_4', 'palette', 'Mist', '', 'mmr', '600', 4, true),
  ('palette_5', 'palette', 'Aurora', '', 'mmr', '1500', 5, true),
  ('palette_6', 'palette', 'Ember', '', 'mmr', '1500', 6, true),
  ('palette_7', 'palette', 'Prism', '', 'mmr', '3500', 7, true),
  ('frame_default', 'avatar_frame', 'None', '', 'default', null, 0, true),
  ('frame_scholar', 'avatar_frame', 'Scholar', '', 'rank', 'Scholar', 1, true),
  ('frame_expert', 'avatar_frame', 'Expert', '', 'rank', 'Expert', 2, true),
  ('frame_master', 'avatar_frame', 'Master', '', 'rank', 'Master', 3, true),
  ('title_on_fire', 'title', 'On Fire', 'Earned a 3-day streak', 'achievement', 'streak_3', 1, true),
  ('title_week_warrior', 'title', 'Week Warrior', 'Earned a 7-day streak', 'achievement', 'streak_7', 2, true),
  ('title_iron_will', 'title', 'Iron Will', 'Earned a 30-day streak', 'achievement', 'streak_30', 3, true),
  ('title_sharpshooter', 'title', 'Sharpshooter', '80%+ accuracy across 20+ questions', 'achievement', 'sharpshooter', 4, true),
  ('title_century', 'title', 'Century', 'Answered 100 questions', 'achievement', 'century', 5, true),
  ('title_power_user', 'title', 'Power User', 'Answered 500 questions', 'achievement', 'five_hundred', 6, true),
  ('title_topic_master', 'title', 'Topic Master', 'Mastered a subtopic', 'achievement', 'first_mastery', 7, true),
  ('title_diamond', 'title', 'Diamond Student', 'Mastered 5 subtopics', 'achievement', 'five_mastery', 8, true)
on conflict (id) do update set
  category = excluded.category,
  display_name = excluded.display_name,
  description = excluded.description,
  unlock_type = excluded.unlock_type,
  unlock_value = excluded.unlock_value,
  sort_order = excluded.sort_order,
  is_active = excluded.is_active;

alter table public.cosmetic_items enable row level security;
alter table public.student_inventory enable row level security;
alter table public.student_equipped enable row level security;

drop policy if exists "cosmetic_items: admin all"
  on public.cosmetic_items;
drop policy if exists "cosmetic_items: authenticated select active"
  on public.cosmetic_items;

create policy "cosmetic_items: admin all"
  on public.cosmetic_items for all
  using (public.is_admin())
  with check (public.is_admin());

create policy "cosmetic_items: authenticated select active"
  on public.cosmetic_items for select
  to authenticated
  using (is_active = true);

drop policy if exists "student_inventory: admin all"
  on public.student_inventory;
drop policy if exists "student_inventory: staff select assigned"
  on public.student_inventory;
drop policy if exists "student_inventory: staff insert assigned"
  on public.student_inventory;
drop policy if exists "student_inventory: student select own"
  on public.student_inventory;
drop policy if exists "student_inventory: student insert own"
  on public.student_inventory;

create policy "student_inventory: admin all"
  on public.student_inventory for all
  using (public.is_admin())
  with check (public.is_admin());

create policy "student_inventory: staff select assigned"
  on public.student_inventory for select
  using (
    public.is_staff()
    and (
      exists (
        select 1 from public.profiles p
        where p.student_id = student_inventory.student_id
          and p.tutor_id::text = auth.uid()::text
      )
      or exists (
        select 1 from public.tutor_student_enrollments tse
        where tse.student_id = student_inventory.student_id
          and tse.tutor_id::text = auth.uid()::text
      )
    )
  );

create policy "student_inventory: staff insert assigned"
  on public.student_inventory for insert
  with check (
    public.is_staff()
    and granted_by <> 'student'
    and (
      exists (
        select 1 from public.profiles p
        where p.student_id = student_inventory.student_id
          and p.tutor_id::text = auth.uid()::text
      )
      or exists (
        select 1 from public.tutor_student_enrollments tse
        where tse.student_id = student_inventory.student_id
          and tse.tutor_id::text = auth.uid()::text
      )
    )
  );

create policy "student_inventory: student select own"
  on public.student_inventory for select
  using (student_id = public.my_student_id());

create policy "student_inventory: student insert own"
  on public.student_inventory for insert
  with check (
    student_id = public.my_student_id()
    and granted_by = 'system'
  );

drop policy if exists "student_equipped: admin all"
  on public.student_equipped;
drop policy if exists "student_equipped: staff select assigned"
  on public.student_equipped;
drop policy if exists "student_equipped: student select own"
  on public.student_equipped;
drop policy if exists "student_equipped: student insert own"
  on public.student_equipped;
drop policy if exists "student_equipped: student update own"
  on public.student_equipped;

create policy "student_equipped: admin all"
  on public.student_equipped for all
  using (public.is_admin())
  with check (public.is_admin());

create policy "student_equipped: staff select assigned"
  on public.student_equipped for select
  using (
    public.is_staff()
    and (
      exists (
        select 1 from public.profiles p
        where p.student_id = student_equipped.student_id
          and p.tutor_id::text = auth.uid()::text
      )
      or exists (
        select 1 from public.tutor_student_enrollments tse
        where tse.student_id = student_equipped.student_id
          and tse.tutor_id::text = auth.uid()::text
      )
    )
  );

create policy "student_equipped: student select own"
  on public.student_equipped for select
  using (student_id = public.my_student_id());

create policy "student_equipped: student insert own"
  on public.student_equipped for insert
  with check (student_id = public.my_student_id());

create policy "student_equipped: student update own"
  on public.student_equipped for update
  using (student_id = public.my_student_id())
  with check (student_id = public.my_student_id());
