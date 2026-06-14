-- Persisted student achievements.
-- Badge eligibility is still calculated by the application, but earned badges are
-- stored here so unlock state survives across sessions and can power future rewards.

create table if not exists public.student_achievements (
  student_id text not null references public.profiles(student_id) on delete cascade,
  achievement_id text not null,
  earned_at timestamptz not null default now(),
  source text not null default 'auto',
  metadata jsonb not null default '{}'::jsonb,
  primary key (student_id, achievement_id)
);

create index if not exists student_achievements_student_id_idx
  on public.student_achievements (student_id);

create index if not exists student_achievements_earned_at_idx
  on public.student_achievements (earned_at desc);

alter table public.student_achievements enable row level security;

drop policy if exists "student_achievements: admin all"
  on public.student_achievements;
drop policy if exists "student_achievements: staff select assigned"
  on public.student_achievements;
drop policy if exists "student_achievements: staff insert assigned"
  on public.student_achievements;
drop policy if exists "student_achievements: student select own"
  on public.student_achievements;
drop policy if exists "student_achievements: student insert own"
  on public.student_achievements;

create policy "student_achievements: admin all"
  on public.student_achievements for all
  using (public.is_admin())
  with check (public.is_admin());

create policy "student_achievements: staff select assigned"
  on public.student_achievements for select
  using (
    public.is_staff()
    and (
      exists (
        select 1
        from public.profiles p
        where p.student_id = student_achievements.student_id
          and p.tutor_id::text = auth.uid()::text
      )
      or exists (
        select 1
        from public.tutor_student_enrollments tse
        where tse.student_id = student_achievements.student_id
          and tse.tutor_id::text = auth.uid()::text
      )
    )
  );

create policy "student_achievements: staff insert assigned"
  on public.student_achievements for insert
  with check (
    public.is_staff()
    and source = 'auto'
    and (
      exists (
        select 1
        from public.profiles p
        where p.student_id = student_achievements.student_id
          and p.tutor_id::text = auth.uid()::text
      )
      or exists (
        select 1
        from public.tutor_student_enrollments tse
        where tse.student_id = student_achievements.student_id
          and tse.tutor_id::text = auth.uid()::text
      )
    )
  );

create policy "student_achievements: student select own"
  on public.student_achievements for select
  using (student_id = public.my_student_id());

create policy "student_achievements: student insert own"
  on public.student_achievements for insert
  with check (
    student_id = public.my_student_id()
    and source = 'auto'
  );
