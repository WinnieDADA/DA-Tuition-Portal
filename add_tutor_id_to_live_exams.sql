-- Migration: add tutor_id to live_exams
-- Run this once in the Supabase SQL Editor.
--
-- Purpose: scope each live exam row to the tutor who started it, so that two
-- tutors with students in the same session slot (e.g. "Sun 3-5") don't
-- accidentally fire each other's exams.
--
-- Safe to run multiple times (IF NOT EXISTS / IF EXISTS guards).

ALTER TABLE live_exams
  ADD COLUMN IF NOT EXISTS tutor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL;

-- Drop the old single-column unique constraint (it was backed by an index, so
-- we must drop the constraint, not the index directly).
ALTER TABLE live_exams
  DROP CONSTRAINT IF EXISTS live_exams_session_time_key;

CREATE UNIQUE INDEX IF NOT EXISTS live_exams_tutor_session_unique
  ON live_exams (tutor_id, session_time);

-- Clear out any stale rows that have no tutor assigned (legacy data).
-- Remove this line if you want to keep old rows.
DELETE FROM live_exams WHERE tutor_id IS NULL;
