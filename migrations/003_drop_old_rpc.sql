-- ============================================================
-- 003_drop_old_rpc.sql
-- PURPOSE : Remove the legacy verify_student_login RPC once all
--           students have logged in successfully via Supabase Auth.
-- WHEN TO RUN : Only after:
--   1. 001 + 002 are live in production.
--   2. Every student has completed at least one login via the new flow.
--   3. No fallback-login attempts have been logged for >= 1 week.
-- ============================================================

DROP FUNCTION IF EXISTS public.verify_student_login(text, text);

-- Optionally clean up the password_hash column from profiles once you're
-- satisfied no rollback will be needed.  Uncomment when ready:
-- ALTER TABLE public.profiles DROP COLUMN IF EXISTS password_hash;
