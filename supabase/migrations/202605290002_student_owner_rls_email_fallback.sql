-- Makes student-owned RLS policies tolerate all current auth shapes:
-- 1. profiles.auth_user_id matches auth.uid()
-- 2. auth email is the student_id, used by older/email-based student accounts
-- 3. auth email is the synthetic student login email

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
          or lower(coalesce(auth.jwt() ->> 'email', '')) = lower(p.student_id)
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
          or lower(coalesce(auth.jwt() ->> 'email', '')) = lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
            lower(p.student_id) || '@students.datuition.local'
        )
    )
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
          or lower(coalesce(auth.jwt() ->> 'email', '')) = lower(p.student_id)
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
          or lower(coalesce(auth.jwt() ->> 'email', '')) = lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
            lower(p.student_id) || '@students.datuition.local'
        )
    )
  );
