-- RLS policies for student_results.
-- Students insert/read their own rows; staff can read all.

alter table public.student_results enable row level security;

-- ── Students: insert own results ─────────────────────────────────────────────
drop policy if exists "Students can insert own results" on public.student_results;
create policy "Students can insert own results"
  on public.student_results
  for insert
  with check (
    exists (
      select 1
      from public.profiles p
      where p.student_id = student_results.student_id
        and (
          p.auth_user_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
            lower(p.student_id) || '@students.datuition.local'
        )
    )
  );

-- ── Students: read own results ───────────────────────────────────────────────
drop policy if exists "Students can read own results" on public.student_results;
create policy "Students can read own results"
  on public.student_results
  for select
  using (
    exists (
      select 1
      from public.profiles p
      where p.student_id = student_results.student_id
        and (
          p.auth_user_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
            lower(p.student_id) || '@students.datuition.local'
        )
    )
  );

-- ── Staff: read all results ───────────────────────────────────────────────────
drop policy if exists "Staff can read all results" on public.student_results;
create policy "Staff can read all results"
  on public.student_results
  for select
  using (
    exists (
      select 1
      from public.staff_roles sr
      where sr.id = auth.uid()
        and sr.status = 'active'
    )
  );
