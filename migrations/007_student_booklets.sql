-- migrations/007_student_booklets.sql
-- Creates the student_booklets join table that tracks which booklets
-- a student has completed (the "checklist" in TutorStudentProfile).
--
-- Follows the same pattern as student_exams_migration.sql —
-- simple authenticated-user RLS, no dependency on helper functions.

CREATE TABLE IF NOT EXISTS public.student_booklets (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id   TEXT        NOT NULL REFERENCES public.profiles(student_id) ON DELETE CASCADE,
  booklet_id   UUID        NOT NULL REFERENCES public.booklets(id)          ON DELETE CASCADE,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- Each student can only complete a given booklet once
  UNIQUE (student_id, booklet_id)
);

-- Fast lookup of all completed booklets for one student
CREATE INDEX IF NOT EXISTS student_booklets_student_idx
  ON public.student_booklets (student_id);

-- RLS: any authenticated user (tutor or student) can read/write
ALTER TABLE public.student_booklets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow all for authenticated"
  ON public.student_booklets FOR ALL
  USING (auth.role() = 'authenticated');
