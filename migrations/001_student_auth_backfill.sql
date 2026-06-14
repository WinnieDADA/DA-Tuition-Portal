-- ============================================================
-- 001_student_auth_backfill.sql
-- PURPOSE : Give every student a real Supabase Auth user.
-- RUN VIA : Supabase dashboard → SQL editor (as postgres / service-role).
-- SAFE TO RE-RUN: Yes — the loop skips students already backfilled.
-- ============================================================

-- ── 1. Extend profiles table ──────────────────────────────────────────────────

-- Link each profile to its auth.users row.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS auth_user_id uuid UNIQUE REFERENCES auth.users(id);

-- Flag to force a password change on first login after migration.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;

-- ── 2. Backfill auth.users for every existing profile ─────────────────────────
-- Strategy: create one auth.users row per student using the synthetic email
-- format  <student_id>@students.datuition.local  and REUSE the existing
-- bcrypt password hash so students can log in immediately with their current password.
--
-- The loop is idempotent: if auth_user_id is already set it skips the row.
-- New students created after this migration are handled by the enrol RPC (separate PR).

DO $$
DECLARE
  rec        RECORD;
  new_uid    uuid;
  syn_email  text;
BEGIN
  FOR rec IN
    SELECT student_id, password_hash
    FROM   public.profiles
    WHERE  auth_user_id IS NULL
    ORDER  BY student_id
  LOOP
    syn_email := rec.student_id || '@students.datuition.local';

    -- Check whether an auth user already exists for this synthetic email
    -- (handles partial re-runs or manual backfills).
    SELECT id INTO new_uid
    FROM   auth.users
    WHERE  email = syn_email;

    IF new_uid IS NULL THEN
      new_uid := gen_random_uuid();

      INSERT INTO auth.users (
        id,
        instance_id,
        aud,
        role,
        email,
        encrypted_password,     -- reuse existing bcrypt-10 hash
        email_confirmed_at,     -- mark confirmed so login works immediately
        confirmation_token,
        recovery_token,
        email_change_token_new,
        email_change_token_current,
        email_change,
        raw_app_meta_data,
        raw_user_meta_data,
        is_super_admin,
        created_at,
        updated_at,
        is_sso_user
      ) VALUES (
        new_uid,
        '00000000-0000-0000-0000-000000000000',
        'authenticated',
        'authenticated',
        syn_email,
        rec.password_hash,
        now(),                  -- email_confirmed_at
        '',
        '',
        '',
        '',
        '',
        '{"provider":"email","providers":["email"]}'::jsonb,
        '{}'::jsonb,
        false,
        now(),
        now(),
        false
      );

      -- auth.identities is required for signInWithPassword to work.
      INSERT INTO auth.identities (
        id,
        user_id,
        provider_id,
        identity_data,
        provider,
        last_sign_in_at,
        created_at,
        updated_at
      ) VALUES (
        gen_random_uuid(),
        new_uid,
        syn_email,
        jsonb_build_object(
          'sub',   new_uid::text,
          'email', syn_email
        ),
        'email',
        now(),
        now(),
        now()
      );
    END IF;

    -- Link the profile to its auth user and flag for password change.
    UPDATE public.profiles
    SET
      auth_user_id          = new_uid,
      must_change_password  = true
    WHERE student_id = rec.student_id;

  END LOOP;
END $$;

-- ── 3. Index for fast auth_user_id → student_id lookups ──────────────────────

CREATE UNIQUE INDEX IF NOT EXISTS profiles_auth_user_id_idx
  ON public.profiles (auth_user_id);

-- ── 4. SECURITY DEFINER helper: resolve student_id from auth.uid() ────────────
-- Used by the client after login to confirm who is logged in.

CREATE OR REPLACE FUNCTION public.student_id_for_auth_uid(p_uid uuid DEFAULT auth.uid())
RETURNS text
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT student_id FROM public.profiles WHERE auth_user_id = p_uid LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.student_id_for_auth_uid(uuid) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.student_id_for_auth_uid(uuid) TO authenticated;

-- ── 5. SECURITY DEFINER RPC: verify tutor invite code ────────────────────────
-- The invite-code check moves server-side so app_settings.tutor_invite_code
-- is no longer readable by anon clients.

CREATE OR REPLACE FUNCTION public.verify_tutor_invite_code(p_code text)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.app_settings
    WHERE  key   = 'tutor_invite_code'
    AND    UPPER(TRIM(value)) = UPPER(TRIM(p_code))
  )
$$;

REVOKE ALL ON FUNCTION public.verify_tutor_invite_code(text) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.verify_tutor_invite_code(text) TO anon, authenticated;

-- ── 6. Enforce minimum password length in Supabase Auth ──────────────────────
-- Run this in the Supabase dashboard → Auth → Settings → Minimum password length
-- and set it to 8.  The SQL below sets it via the config table if your project
-- uses auth.config (not all Supabase versions expose this).
-- If the table does not exist this statement is a no-op.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema = 'auth' AND table_name = 'config') THEN
    UPDATE auth.config SET value = '8'
    WHERE  parameter = 'password_min_length';
  END IF;
END $$;
