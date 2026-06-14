-- ============================================================
-- 202606020002_tutor_archive.sql
-- PURPOSE : Add archived_at column to staff_roles so tutors can
--           be suspended without losing any student data.
--           Archived tutors are banned at the auth level and
--           must re-apply via the invite code to regain access.
-- ============================================================

ALTER TABLE public.staff_roles
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

-- Index for quick filtering of active vs archived tutors
CREATE INDEX IF NOT EXISTS staff_roles_archived_at_idx
  ON public.staff_roles (archived_at)
  WHERE archived_at IS NOT NULL;
