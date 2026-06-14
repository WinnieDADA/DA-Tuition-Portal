-- 008_student_auth_columns.sql
-- Adds the auth-related columns to profiles that the student login system needs.

-- Add columns if they don't already exist
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS auth_user_id     UUID    REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS has_password     BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT false;

-- Index so the edge function can look up quickly by auth_user_id
CREATE INDEX IF NOT EXISTS profiles_auth_user_id_idx ON public.profiles (auth_user_id);

-- Helper function: look up a Supabase Auth user's UUID by their synthetic email.
-- Used by the set-student-password edge function as a fallback when auth_user_id
-- is not yet stored in profiles (e.g. accounts created before this migration).
CREATE OR REPLACE FUNCTION get_auth_user_id_by_email(p_email text)
RETURNS uuid
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT id FROM auth.users WHERE email = p_email LIMIT 1;
$$;
