-- Subtopic-level syllabus coverage for tutor student profiles.
-- Main topic coverage can now be derived from individual subtopic coverage.

create table if not exists public.syllabus_subtopic_coverage (
  student_id text not null references public.profiles(student_id) on delete cascade,
  topic text not null,
  subtopic text not null,
  covered boolean not null default false,
  date_covered date,
  updated_at timestamptz not null default now(),
  primary key (student_id, topic, subtopic)
);

create index if not exists idx_syllabus_subtopic_coverage_student
  on public.syllabus_subtopic_coverage(student_id);

alter table public.syllabus_subtopic_coverage enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'syllabus_subtopic_coverage'
      and policyname = 'Tutors and admins can manage syllabus subtopic coverage'
  ) then
    create policy "Tutors and admins can manage syllabus subtopic coverage"
      on public.syllabus_subtopic_coverage
      for all
      using (
        exists (
          select 1
          from public.staff_roles sr
          where sr.id = auth.uid()
            and sr.role in ('admin', 'tutor')
        )
      )
      with check (
        exists (
          select 1
          from public.staff_roles sr
          where sr.id = auth.uid()
            and sr.role in ('admin', 'tutor')
        )
      );
  end if;
end $$;
