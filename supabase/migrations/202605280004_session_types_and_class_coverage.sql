-- Session mode support: private sessions keep per-student coverage manual,
-- class sessions can apply taught subtopics to every present student.

create table if not exists public.tutor_session_settings (
  tutor_id text not null,
  session_time text not null,
  session_type text not null default 'private'
    check (session_type in ('private', 'class')),
  course_year text,
  course_level text,
  updated_at timestamptz not null default now(),
  primary key (tutor_id, session_time)
);

create table if not exists public.class_session_coverage (
  tutor_id text not null,
  session_time text not null,
  date date not null,
  topic text not null,
  subtopic text not null,
  created_at timestamptz not null default now(),
  primary key (tutor_id, session_time, date, topic, subtopic)
);

create index if not exists idx_class_session_coverage_lookup
  on public.class_session_coverage(tutor_id, session_time, date);

alter table public.tutor_session_settings enable row level security;
alter table public.class_session_coverage enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'tutor_session_settings'
      and policyname = 'Tutors and admins can manage session settings'
  ) then
    create policy "Tutors and admins can manage session settings"
      on public.tutor_session_settings
      for all
      using (
        tutor_id = auth.uid()::text
        or exists (
          select 1
          from public.staff_roles sr
          where sr.id = auth.uid()
            and sr.role = 'admin'
        )
      )
      with check (
        tutor_id = auth.uid()::text
        or exists (
          select 1
          from public.staff_roles sr
          where sr.id = auth.uid()
            and sr.role = 'admin'
        )
      );
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'class_session_coverage'
      and policyname = 'Tutors and admins can manage class session coverage'
  ) then
    create policy "Tutors and admins can manage class session coverage"
      on public.class_session_coverage
      for all
      using (
        tutor_id = auth.uid()::text
        or exists (
          select 1
          from public.staff_roles sr
          where sr.id = auth.uid()
            and sr.role = 'admin'
        )
      )
      with check (
        tutor_id = auth.uid()::text
        or exists (
          select 1
          from public.staff_roles sr
          where sr.id = auth.uid()
            and sr.role = 'admin'
        )
      );
  end if;
end $$;
