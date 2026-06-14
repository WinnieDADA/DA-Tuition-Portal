-- Data visibility blackout for transferred students.
--
-- Before this migration, any active staff member could read every student's
-- results, mastery, QOTD attempts, and homework regardless of enrollment.
-- After transfer, the previous tutor's access must be revoked immediately.
--
-- Enforcement rule (applied to all four tables):
--   Admin  → sees everything
--   Tutor  → sees only students they have an active permanent enrollment for,
--             OR an active/approved session enrollment for today
--
-- class_records is excluded: it already scopes by tutor_id on the row itself.

-- ── student_results ────────────────────────────────────────────────────────

drop policy if exists "Staff can read all results" on public.student_results;

create policy "staff: read enrolled student results"
  on public.student_results
  for select
  using (
    public.is_admin()
    or (
      public.is_staff()
      and (
        exists (
          select 1 from public.tutor_student_enrollments tse
          where tse.student_id = student_results.student_id
            and tse.tutor_id   = auth.uid()::text
        )
        or exists (
          select 1 from public.session_enrollments se
          where se.student_id   = student_results.student_id
            and se.tutor_id     = auth.uid()
            and se.session_date = current_date
            and se.status      != 'rejected'
        )
      )
    )
  );

-- ── topic_mastery ──────────────────────────────────────────────────────────

alter table public.topic_mastery enable row level security;

drop policy if exists "Students can read own mastery"              on public.topic_mastery;
drop policy if exists "Students can insert own mastery"            on public.topic_mastery;
drop policy if exists "Students can update own mastery"            on public.topic_mastery;
drop policy if exists "staff: read enrolled student mastery"       on public.topic_mastery;
drop policy if exists "staff: admin write mastery"                 on public.topic_mastery;

create policy "Students can read own mastery"
  on public.topic_mastery for select
  using (
    exists (
      select 1 from public.profiles p
      where p.student_id = topic_mastery.student_id
        and (
          p.auth_user_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
             lower(p.student_id) || '@students.datuition.local'
        )
    )
  );

create policy "Students can insert own mastery"
  on public.topic_mastery for insert
  with check (
    exists (
      select 1 from public.profiles p
      where p.student_id = topic_mastery.student_id
        and (
          p.auth_user_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
             lower(p.student_id) || '@students.datuition.local'
        )
    )
  );

create policy "Students can update own mastery"
  on public.topic_mastery for update
  using (
    exists (
      select 1 from public.profiles p
      where p.student_id = topic_mastery.student_id
        and (
          p.auth_user_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
             lower(p.student_id) || '@students.datuition.local'
        )
    )
  );

create policy "staff: read enrolled student mastery"
  on public.topic_mastery for select
  using (
    public.is_admin()
    or (
      public.is_staff()
      and (
        exists (
          select 1 from public.tutor_student_enrollments tse
          where tse.student_id = topic_mastery.student_id
            and tse.tutor_id   = auth.uid()::text
        )
        or exists (
          select 1 from public.session_enrollments se
          where se.student_id   = topic_mastery.student_id
            and se.tutor_id     = auth.uid()
            and se.session_date = current_date
            and se.status      != 'rejected'
        )
      )
    )
  );

create policy "staff: admin write mastery"
  on public.topic_mastery for all
  using  (public.is_admin())
  with check (public.is_admin());

-- ── qotd_attempts ──────────────────────────────────────────────────────────

alter table public.qotd_attempts enable row level security;

drop policy if exists "Students can read own qotd attempts"              on public.qotd_attempts;
drop policy if exists "Students can insert own qotd attempts"            on public.qotd_attempts;
drop policy if exists "Students can update own qotd attempts"            on public.qotd_attempts;
drop policy if exists "staff: read enrolled student qotd attempts"       on public.qotd_attempts;
drop policy if exists "staff: admin write qotd attempts"                 on public.qotd_attempts;

create policy "Students can read own qotd attempts"
  on public.qotd_attempts for select
  using (
    exists (
      select 1 from public.profiles p
      where p.student_id = qotd_attempts.student_id
        and (
          p.auth_user_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
             lower(p.student_id) || '@students.datuition.local'
        )
    )
  );

create policy "Students can insert own qotd attempts"
  on public.qotd_attempts for insert
  with check (
    exists (
      select 1 from public.profiles p
      where p.student_id = qotd_attempts.student_id
        and (
          p.auth_user_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
             lower(p.student_id) || '@students.datuition.local'
        )
    )
  );

create policy "Students can update own qotd attempts"
  on public.qotd_attempts for update
  using (
    exists (
      select 1 from public.profiles p
      where p.student_id = qotd_attempts.student_id
        and (
          p.auth_user_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
             lower(p.student_id) || '@students.datuition.local'
        )
    )
  );

create policy "staff: read enrolled student qotd attempts"
  on public.qotd_attempts for select
  using (
    public.is_admin()
    or (
      public.is_staff()
      and (
        exists (
          select 1 from public.tutor_student_enrollments tse
          where tse.student_id = qotd_attempts.student_id
            and tse.tutor_id   = auth.uid()::text
        )
        or exists (
          select 1 from public.session_enrollments se
          where se.student_id   = qotd_attempts.student_id
            and se.tutor_id     = auth.uid()
            and se.session_date = current_date
            and se.status      != 'rejected'
        )
      )
    )
  );

create policy "staff: admin write qotd attempts"
  on public.qotd_attempts for all
  using  (public.is_admin())
  with check (public.is_admin());

-- ── homework_completions ───────────────────────────────────────────────────

alter table public.homework_completions enable row level security;

drop policy if exists "Students can read own homework"                        on public.homework_completions;
drop policy if exists "Students can insert own homework"                      on public.homework_completions;
drop policy if exists "staff: read enrolled student homework completions"     on public.homework_completions;
drop policy if exists "staff: admin write homework"                           on public.homework_completions;

create policy "Students can read own homework"
  on public.homework_completions for select
  using (
    exists (
      select 1 from public.profiles p
      where p.student_id = homework_completions.student_id
        and (
          p.auth_user_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
             lower(p.student_id) || '@students.datuition.local'
        )
    )
  );

create policy "Students can insert own homework"
  on public.homework_completions for insert
  with check (
    exists (
      select 1 from public.profiles p
      where p.student_id = homework_completions.student_id
        and (
          p.auth_user_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
             lower(p.student_id) || '@students.datuition.local'
        )
    )
  );

create policy "staff: read enrolled student homework completions"
  on public.homework_completions for select
  using (
    public.is_admin()
    or (
      public.is_staff()
      and (
        exists (
          select 1 from public.tutor_student_enrollments tse
          where tse.student_id = homework_completions.student_id
            and tse.tutor_id   = auth.uid()::text
        )
        or exists (
          select 1 from public.session_enrollments se
          where se.student_id   = homework_completions.student_id
            and se.tutor_id     = auth.uid()
            and se.session_date = current_date
            and se.status      != 'rejected'
        )
      )
    )
  );

create policy "staff: admin write homework"
  on public.homework_completions for all
  using  (public.is_admin())
  with check (public.is_admin());
