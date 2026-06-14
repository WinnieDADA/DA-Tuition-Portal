-- Migration 009: Flagged questions + QOTD gen storage + QOTD stability fix
-- Run in Supabase SQL editor

-- 1. Add gen column to qotd_attempts so we can replay the exact parameterisation
ALTER TABLE public.qotd_attempts
  ADD COLUMN IF NOT EXISTS gen JSONB;

-- 2. Allow correct to be NULL so we can store a "pending" record when the question
--    is first shown, before the student answers. This prevents the question changing
--    on re-login (the same question_id is loaded back from the pending record).
ALTER TABLE public.qotd_attempts
  ALTER COLUMN correct DROP NOT NULL;

-- 2. Create flagged_questions table
--    Students can flag any question they want to revisit or ask their tutor about.
--    gen stores the exact variable values so we can render what they actually saw.
--    source = 'free_practice' | 'exam' | 'qotd'
CREATE TABLE IF NOT EXISTS public.flagged_questions (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id    TEXT        NOT NULL,
  question_id   TEXT        NOT NULL,
  gen           JSONB,
  source        TEXT        NOT NULL DEFAULT 'free_practice',
  note          TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (student_id, question_id, source)
);

-- No RLS (consistent with the rest of the app)
