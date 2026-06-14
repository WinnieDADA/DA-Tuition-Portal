-- ============================================================
-- Soft-Delete for Student Profiles — Supabase Migration
-- Run this in the Supabase SQL editor (Project → SQL Editor → New query)
-- Safe to run multiple times thanks to IF NOT EXISTS / DO $$ blocks.
-- ============================================================

-- 1. Add archived_at column to profiles
--    When non-NULL the student is considered "removed" but their data is intact.
ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

COMMENT ON COLUMN profiles.archived_at IS
  'Set to NOW() when a student is removed by an admin. NULL = active. '
  'Their quiz results, mastery, and other data are preserved in full. '
  'Re-importing / re-enrolling the student un-archives their account.';

-- 2. (Optional) Index so the common .is("archived_at", null) filter stays fast
CREATE INDEX IF NOT EXISTS profiles_archived_at_null_idx
  ON profiles (archived_at)
  WHERE archived_at IS NULL;

-- Done!
-- After running this migration, deploy the updated client code.
-- The admin "Remove student" action will now soft-delete (set archived_at)
-- instead of hard-deleting the profile row and cascading to all student data.
