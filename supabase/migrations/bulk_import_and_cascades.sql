-- ============================================================
-- Migration: atomic bulk import + cascade deletes
-- Run this once in Supabase SQL editor
-- ============================================================

-- 1. Ensure pgcrypto is available (needed for crypt / gen_salt)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 2. Atomic bulk-import function
--    Takes a JSON array of student objects. Each object has:
--      student_id, full_name, year_group, level, school,
--      session_time, tutor_id, password (present ONLY for new students)
--    The whole thing runs in one transaction — if anything fails,
--    nothing is committed.
CREATE OR REPLACE FUNCTION bulk_import_students(p_students jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  s    jsonb;
  v_id text;
  v_pwd text;
BEGIN
  FOR s IN SELECT * FROM jsonb_array_elements(p_students)
  LOOP
    v_id  := s->>'student_id';
    v_pwd := s->>'password';   -- NULL for existing students (keep their password)

    -- Upsert the profile row
    INSERT INTO profiles (
      student_id, full_name, year_group, level,
      school, session_time, tutor_id
    ) VALUES (
      v_id,
      s->>'full_name',
      NULLIF(s->>'year_group',   ''),
      NULLIF(s->>'level',        ''),
      NULLIF(s->>'school',       ''),
      NULLIF(s->>'session_time', ''),
      NULLIF(s->>'tutor_id',     '')::uuid
    )
    ON CONFLICT (student_id) DO UPDATE SET
      full_name    = EXCLUDED.full_name,
      year_group   = EXCLUDED.year_group,
      level        = EXCLUDED.level,
      school       = EXCLUDED.school,
      session_time = EXCLUDED.session_time,
      tutor_id     = EXCLUDED.tutor_id;

    -- Set password only for new students (v_pwd is NULL for re-imports)
    IF v_pwd IS NOT NULL THEN
      UPDATE profiles
      SET password_hash = crypt(v_pwd, gen_salt('bf'))
      WHERE student_id = v_id;
    END IF;
  END LOOP;
END;
$$;

-- 3. Cascade deletes — any FK referencing profiles.student_id should
--    cascade so deleting a student cleans up all their data automatically.
--    Run each block; ALTER will no-op if the constraint doesn't exist yet.

-- student_results
ALTER TABLE student_results
  DROP CONSTRAINT IF EXISTS student_results_student_id_fkey;
ALTER TABLE student_results
  ADD CONSTRAINT student_results_student_id_fkey
  FOREIGN KEY (student_id) REFERENCES profiles(student_id) ON DELETE CASCADE;

-- topic_mastery
ALTER TABLE topic_mastery
  DROP CONSTRAINT IF EXISTS topic_mastery_student_id_fkey;
ALTER TABLE topic_mastery
  ADD CONSTRAINT topic_mastery_student_id_fkey
  FOREIGN KEY (student_id) REFERENCES profiles(student_id) ON DELETE CASCADE;

-- class_records
ALTER TABLE class_records
  DROP CONSTRAINT IF EXISTS class_records_student_id_fkey;
ALTER TABLE class_records
  ADD CONSTRAINT class_records_student_id_fkey
  FOREIGN KEY (student_id) REFERENCES profiles(student_id) ON DELETE CASCADE;

-- homework_completions
ALTER TABLE homework_completions
  DROP CONSTRAINT IF EXISTS homework_completions_student_id_fkey;
ALTER TABLE homework_completions
  ADD CONSTRAINT homework_completions_student_id_fkey
  FOREIGN KEY (student_id) REFERENCES profiles(student_id) ON DELETE CASCADE;

-- notifications
ALTER TABLE notifications
  DROP CONSTRAINT IF EXISTS notifications_student_id_fkey;
ALTER TABLE notifications
  ADD CONSTRAINT notifications_student_id_fkey
  FOREIGN KEY (student_id) REFERENCES profiles(student_id) ON DELETE CASCADE;

-- qotd_attempts
ALTER TABLE qotd_attempts
  DROP CONSTRAINT IF EXISTS qotd_attempts_student_id_fkey;
ALTER TABLE qotd_attempts
  ADD CONSTRAINT qotd_attempts_student_id_fkey
  FOREIGN KEY (student_id) REFERENCES profiles(student_id) ON DELETE CASCADE;

-- homework_assignments (student-scoped ones)
ALTER TABLE homework_assignments
  DROP CONSTRAINT IF EXISTS homework_assignments_student_id_fkey;
ALTER TABLE homework_assignments
  ADD CONSTRAINT homework_assignments_student_id_fkey
  FOREIGN KEY (student_id) REFERENCES profiles(student_id) ON DELETE CASCADE;

-- ============================================================
-- Migration: quiz topic overrides + shared question DNA
-- ============================================================

-- ============================================================
-- Migration: sig_figs on questions + source on student_results
-- ============================================================

-- Number of significant figures to round computed answers/distractors to (default 3).
ALTER TABLE questions
  ADD COLUMN IF NOT EXISTS sig_figs integer DEFAULT 3;

-- Source of a student result: 'exam' | 'free_practice' | 'qotd'
-- Old rows default to 'exam' which was the only source prior to this migration.
ALTER TABLE student_results
  ADD COLUMN IF NOT EXISTS source text DEFAULT 'exam';

-- ============================================================
-- Migration: quiz topic overrides + shared question DNA
-- ============================================================

-- Per-student topic restriction set by tutor before starting a live exam.
-- Null = all topics from the student's year group.
ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS exam_topics_override jsonb;

-- Pre-selected question IDs per year group, stored on the live exam row.
-- Format: { "Year 10": ["id1","id2",...], "Year 11": [...] }
-- Students in the same year with no topic override all receive these IDs
-- so they get the same question templates (variables are still randomised per student).
ALTER TABLE live_exams
  ADD COLUMN IF NOT EXISTS shared_question_ids jsonb;

-- ============================================================
-- Migration: cover_date on cover_requests
-- ============================================================

-- Optional specific date for a cover request.
-- NULL  = recurring (applies to every week at the given session_time).
-- date  = one-off cover for the specific week containing this date.
ALTER TABLE cover_requests
  ADD COLUMN IF NOT EXISTS cover_date date;
