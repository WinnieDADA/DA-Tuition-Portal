-- ============================================================
-- Short-Answer Question Type — Supabase Migration
-- Run this in the Supabase SQL editor (Project → SQL Editor → New query)
-- Safe to run multiple times thanks to IF NOT EXISTS / DO $$ blocks.
-- ============================================================

-- 1. questions table — new columns for short-answer support
ALTER TABLE questions
  ADD COLUMN IF NOT EXISTS answer_format text DEFAULT 'numeric',
  ADD COLUMN IF NOT EXISTS tolerance     numeric DEFAULT 0.01,
  ADD COLUMN IF NOT EXISTS accepted_alternates jsonb DEFAULT '[]'::jsonb;

COMMENT ON COLUMN questions.answer_format IS
  'For v1 always "numeric". Future-proofing for symbolic/algebraic modes.';
COMMENT ON COLUMN questions.tolerance IS
  'Absolute tolerance for numeric short-answer comparison. Default 0.01.';
COMMENT ON COLUMN questions.accepted_alternates IS
  'Optional array of raw strings also accepted as correct (e.g. ["0.5","1/2"]). Used as fallback when numeric parsing fails.';

-- 2. student_results table — capture what the student actually typed/selected
ALTER TABLE student_results
  ADD COLUMN IF NOT EXISTS student_answer text,
  ADD COLUMN IF NOT EXISTS gen jsonb;

COMMENT ON COLUMN student_results.student_answer IS
  'For MC: the chosen option string. For short answer: the raw LaTeX the student typed. Nullable for backward compatibility.';
COMMENT ON COLUMN student_results.gen IS
  'The variable roll used for this attempt, e.g. {"a":3,"b":5}. Nullable for backward compatibility with pre-SA rows.';

-- 3. (Optional) back-fill existing MC rows so student_answer is not NULL
--    This sets student_answer to NULL for all existing rows — they will continue
--    to render correctly via the legacy "no student_answer" branch in the UI.
--    Uncomment and edit if you want to mark them differently.
--
-- UPDATE student_results
--   SET student_answer = NULL
-- WHERE student_answer IS NULL;

-- Done!
-- After running this migration, deploy the updated client code.
-- The generate-questions Edge Function also needs updating server-side
-- (see FINAL_SUMMARY notes in the project).
