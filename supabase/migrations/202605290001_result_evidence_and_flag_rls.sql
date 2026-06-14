-- RLS repair for student school-result evidence and flagged practice questions.
-- Keeps RLS enabled, but grants only the specific student/staff access paths
-- the app uses.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- School result evidence
-- ---------------------------------------------------------------------------

create table if not exists public.school_result_evidence (
  id uuid primary key default gen_random_uuid(),
  student_id text not null references public.profiles(student_id) on delete cascade,
  title text not null,
  subject text,
  percentage numeric(5,2) not null check (percentage >= 0 and percentage <= 100),
  file_path text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.school_result_evidence
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists student_id text,
  add column if not exists title text,
  add column if not exists subject text,
  add column if not exists percentage numeric(5,2),
  add column if not exists file_path text,
  add column if not exists status text default 'pending',
  add column if not exists approved_by uuid,
  add column if not exists approved_at timestamptz,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();

alter table public.school_result_evidence
  alter column status set default 'pending',
  alter column created_at set default now(),
  alter column updated_at set default now();

create index if not exists idx_school_result_evidence_student
  on public.school_result_evidence(student_id, created_at desc);

alter table public.school_result_evidence enable row level security;

-- ---------------------------------------------------------------------------
-- Flagged questions
-- ---------------------------------------------------------------------------

create table if not exists public.flagged_questions (
  id uuid primary key default gen_random_uuid(),
  student_id text not null references public.profiles(student_id) on delete cascade,
  question_id text not null,
  source text not null default 'free_practice',
  gen jsonb,
  created_at timestamptz not null default now(),
  unique (student_id, question_id, source)
);

alter table public.flagged_questions
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists student_id text,
  add column if not exists question_id text,
  add column if not exists source text default 'free_practice',
  add column if not exists gen jsonb,
  add column if not exists created_at timestamptz default now();

alter table public.flagged_questions
  alter column source set default 'free_practice',
  alter column created_at set default now();

create unique index if not exists flagged_questions_student_question_source_key
  on public.flagged_questions(student_id, question_id, source);

create index if not exists idx_flagged_questions_student_created
  on public.flagged_questions(student_id, created_at desc);

alter table public.flagged_questions enable row level security;

-- ---------------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------------

drop policy if exists "Students can insert own school evidence"
  on public.school_result_evidence;
create policy "Students can insert own school evidence"
  on public.school_result_evidence
  for insert
  with check (
    status = 'pending'
    and exists (
      select 1
      from public.profiles p
      where p.student_id = school_result_evidence.student_id
        and (
          p.auth_user_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
            lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
            lower(p.student_id) || '@students.datuition.local'
        )
    )
  );

drop policy if exists "Students can read own school evidence"
  on public.school_result_evidence;
create policy "Students can read own school evidence"
  on public.school_result_evidence
  for select
  using (
    exists (
      select 1
      from public.profiles p
      where p.student_id = school_result_evidence.student_id
        and (
          p.auth_user_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
            lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
            lower(p.student_id) || '@students.datuition.local'
        )
    )
  );

drop policy if exists "Staff can read assigned school evidence"
  on public.school_result_evidence;
create policy "Staff can read assigned school evidence"
  on public.school_result_evidence
  for select
  using (
    exists (
      select 1
      from public.staff_roles sr
      where sr.id = auth.uid()
        and sr.role = 'admin'
    )
    or exists (
      select 1
      from public.staff_roles sr
      join public.profiles p on p.student_id = school_result_evidence.student_id
      where sr.id = auth.uid()
        and sr.role in ('teacher', 'tutor')
        and p.tutor_id = sr.id
    )
    or exists (
      select 1
      from public.staff_roles sr
      join public.tutor_student_enrollments tse
        on tse.student_id = school_result_evidence.student_id
      where sr.id = auth.uid()
        and sr.role in ('teacher', 'tutor')
        and tse.tutor_id = sr.id
    )
  );

drop policy if exists "Staff can review assigned school evidence"
  on public.school_result_evidence;
create policy "Staff can review assigned school evidence"
  on public.school_result_evidence
  for update
  using (
    exists (
      select 1
      from public.staff_roles sr
      where sr.id = auth.uid()
        and sr.role = 'admin'
    )
    or exists (
      select 1
      from public.staff_roles sr
      join public.profiles p on p.student_id = school_result_evidence.student_id
      where sr.id = auth.uid()
        and sr.role in ('teacher', 'tutor')
        and p.tutor_id = sr.id
    )
    or exists (
      select 1
      from public.staff_roles sr
      join public.tutor_student_enrollments tse
        on tse.student_id = school_result_evidence.student_id
      where sr.id = auth.uid()
        and sr.role in ('teacher', 'tutor')
        and tse.tutor_id = sr.id
    )
  )
  with check (
    status in ('pending', 'approved', 'rejected')
  );

drop policy if exists "Students can manage own flagged questions"
  on public.flagged_questions;
create policy "Students can manage own flagged questions"
  on public.flagged_questions
  for all
  using (
    exists (
      select 1
      from public.profiles p
      where p.student_id = flagged_questions.student_id
        and (
          p.auth_user_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
            lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
            lower(p.student_id) || '@students.datuition.local'
        )
    )
  )
  with check (
    exists (
      select 1
      from public.profiles p
      where p.student_id = flagged_questions.student_id
        and (
          p.auth_user_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
            lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
            lower(p.student_id) || '@students.datuition.local'
        )
    )
  );

drop policy if exists "Staff can read assigned flagged questions"
  on public.flagged_questions;
create policy "Staff can read assigned flagged questions"
  on public.flagged_questions
  for select
  using (
    exists (
      select 1
      from public.staff_roles sr
      where sr.id = auth.uid()
        and sr.role = 'admin'
    )
    or exists (
      select 1
      from public.staff_roles sr
      join public.profiles p on p.student_id = flagged_questions.student_id
      where sr.id = auth.uid()
        and sr.role in ('teacher', 'tutor')
        and p.tutor_id = sr.id
    )
    or exists (
      select 1
      from public.staff_roles sr
      join public.tutor_student_enrollments tse
        on tse.student_id = flagged_questions.student_id
      where sr.id = auth.uid()
        and sr.role in ('teacher', 'tutor')
        and tse.tutor_id = sr.id
    )
  );

drop policy if exists "Staff can remove assigned flagged questions"
  on public.flagged_questions;
create policy "Staff can remove assigned flagged questions"
  on public.flagged_questions
  for delete
  using (
    exists (
      select 1
      from public.staff_roles sr
      where sr.id = auth.uid()
        and sr.role = 'admin'
    )
    or exists (
      select 1
      from public.staff_roles sr
      join public.profiles p on p.student_id = flagged_questions.student_id
      where sr.id = auth.uid()
        and sr.role in ('teacher', 'tutor')
        and p.tutor_id = sr.id
    )
    or exists (
      select 1
      from public.staff_roles sr
      join public.tutor_student_enrollments tse
        on tse.student_id = flagged_questions.student_id
      where sr.id = auth.uid()
        and sr.role in ('teacher', 'tutor')
        and tse.tutor_id = sr.id
    )
  );
