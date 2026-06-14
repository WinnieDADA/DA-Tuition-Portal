-- Add sender metadata to staff notifications so tutors can reply directly to
-- student-originated messages from the notification drawer.

ALTER TABLE public.staff_notifications
  ADD COLUMN IF NOT EXISTS student_id text REFERENCES public.profiles(student_id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS sender_name text,
  ADD COLUMN IF NOT EXISTS session_time text,
  ADD COLUMN IF NOT EXISTS subject text;

CREATE INDEX IF NOT EXISTS staff_notifications_student_idx
  ON public.staff_notifications(student_id);

-- Keep the student-facing notifications shape compatible with direct tutor
-- replies even on databases that were created before these optional columns.
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS sender_name text,
  ADD COLUMN IF NOT EXISTS session_time text,
  ADD COLUMN IF NOT EXISTS subject text;

DROP POLICY IF EXISTS "staff_notifications: authenticated insert" ON public.staff_notifications;

CREATE POLICY "staff_notifications: authenticated insert"
  ON public.staff_notifications FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_staff()
    OR public.is_admin()
    OR (
      student_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.student_id = staff_notifications.student_id
          AND p.tutor_id = staff_notifications.staff_id
          AND (
            p.auth_user_id = auth.uid()
            OR lower(coalesce(auth.jwt() ->> 'email', '')) = lower(p.student_id)
            OR lower(coalesce(auth.jwt() ->> 'email', '')) =
               lower(p.student_id) || '@students.datuition.local'
          )
      )
    )
  );
