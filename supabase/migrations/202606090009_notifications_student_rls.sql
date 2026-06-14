-- Ensure the student-facing notifications table has correct RLS.
-- Mirrors the staff_notifications pattern:
--   • Students read their own rows + broadcast rows (student_id IS NULL)
--   • Students update/delete their own rows (mark read, dismiss)
--   • Authenticated staff can insert notifications for students
-- Uses the three-way auth fallback that handles all current student account shapes.

alter table public.notifications enable row level security;

-- Admin: full access
drop policy if exists "notifications: admin all" on public.notifications;
create policy "notifications: admin all"
  on public.notifications for all
  using  (public.is_admin())
  with check (public.is_admin());

-- Students: read own rows + global broadcasts
drop policy if exists "notifications: student select" on public.notifications;
create policy "notifications: student select"
  on public.notifications for select
  using (
    student_id is null
    or exists (
      select 1 from public.profiles p
      where p.student_id = notifications.student_id
        and (
          p.auth_user_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
             lower(p.student_id) || '@students.datuition.local'
        )
    )
  );

-- Students: mark notifications read
drop policy if exists "notifications: student update" on public.notifications;
create policy "notifications: student update"
  on public.notifications for update
  using (
    exists (
      select 1 from public.profiles p
      where p.student_id = notifications.student_id
        and (
          p.auth_user_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
             lower(p.student_id) || '@students.datuition.local'
        )
    )
  )
  with check (true);

-- Students: dismiss / delete their own notifications
drop policy if exists "notifications: student delete" on public.notifications;
create policy "notifications: student delete"
  on public.notifications for delete
  using (
    exists (
      select 1 from public.profiles p
      where p.student_id = notifications.student_id
        and (
          p.auth_user_id = auth.uid()
          or lower(coalesce(auth.jwt() ->> 'email', '')) = lower(p.student_id)
          or lower(coalesce(auth.jwt() ->> 'email', '')) =
             lower(p.student_id) || '@students.datuition.local'
        )
    )
  );

-- Staff (tutors + admins): send notifications to students
drop policy if exists "notifications: staff insert" on public.notifications;
create policy "notifications: staff insert"
  on public.notifications for insert
  to authenticated
  with check (public.is_staff() or public.is_admin());
