-- ============================================================
-- fix_bugs.sql
-- Fixes two issues:
--   1. Tutor invite code → "Could not verify code" (missing RPC)
--   2. Student leaderboard broken + codenames not shown (missing
--      004_leaderboard.sql content)
--
-- SAFE TO RUN MULTIPLE TIMES — all statements are idempotent.
-- Run in Supabase → SQL Editor
-- ============================================================


-- ── 0. Helper functions (required by RLS policies below) ─────────────────────
-- These are idempotent (CREATE OR REPLACE) — safe to run even if they already
-- exist from 002_rls_policies.sql.

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.staff_roles
    WHERE id = auth.uid() AND role = 'admin' AND status = 'active'
  )
$$;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.is_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.staff_roles
    WHERE id = auth.uid() AND role IN ('admin','teacher') AND status = 'active'
  )
$$;
REVOKE ALL ON FUNCTION public.is_staff() FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.is_staff() TO authenticated;

-- Returns the student_id for the currently-authenticated student, or NULL.
CREATE OR REPLACE FUNCTION public.my_student_id()
RETURNS text LANGUAGE sql SECURITY DEFINER STABLE SET search_path = public AS $$
  SELECT student_id FROM public.profiles WHERE auth_user_id = auth.uid() LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.my_student_id() FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.my_student_id() TO authenticated;


-- ── 1. verify_tutor_invite_code ───────────────────────────────────────────────
-- SECURITY DEFINER so anon callers can verify the code without being able to
-- read app_settings directly.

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


-- ── 2. profiles.codename column ───────────────────────────────────────────────

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS codename text;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_codename_idx ON public.profiles (codename);


-- ── 3. Backfill codenames for existing students (djb2 hash, mirrors client) ───

DO $$
DECLARE
  rec       RECORD;
  adj_arr   text[] := ARRAY[
    'Azure','Bold','Calm','Dark','Epic','Fast','Gold','Iron','Jade','Keen',
    'Lunar','Mystic','Nova','Onyx','Pure','Quick','Royal','Steel','Teal',
    'Ultra','Vivid','Wild','Xenon','Young','Zinc'
  ];
  noun_arr  text[] := ARRAY[
    'Bear','Crane','Drake','Eagle','Fox','Ghost','Hawk','Iris','Jaguar',
    'Kite','Lynx','Moth','Orca','Puma','Quail','Raven','Shark','Tiger',
    'Umbra','Viper','Wolf','Xerus','Yak','Zeal','Apex'
  ];
  h         bigint;
  abs_h     bigint;
  adj_len   int := 25;
  noun_len  int := 25;
  candidate text;
  suffix    int;
BEGIN
  FOR rec IN SELECT student_id FROM public.profiles WHERE codename IS NULL ORDER BY student_id
  LOOP
    h := 5381;
    FOR i IN 1..length(rec.student_id) LOOP
      h := ((h * 33) # ascii(substr(rec.student_id, i, 1)))::bigint;
      h := ((h + 2147483648) % 4294967296) - 2147483648;
    END LOOP;
    abs_h := abs(h);

    candidate := adj_arr[(abs_h % adj_len)::int + 1]
              || noun_arr[((abs_h >> 4) % noun_len)::int + 1]
              || ((abs_h >> 8) % 90 + 10)::text;

    suffix := 0;
    WHILE EXISTS (SELECT 1 FROM public.profiles WHERE codename = candidate) LOOP
      suffix := suffix + 1;
      candidate := adj_arr[(abs_h % adj_len)::int + 1]
                || noun_arr[((abs_h >> 4) % noun_len)::int + 1]
                || ((abs_h >> 8) % 90 + 10)::text
                || '_' || suffix::text;
    END LOOP;

    UPDATE public.profiles SET codename = candidate WHERE student_id = rec.student_id;
  END LOOP;
END $$;


-- ── 4. Trigger: auto-assign codename to new profiles ─────────────────────────
-- Without this, students added after the backfill would have NULL codenames.

CREATE OR REPLACE FUNCTION public.assign_codename()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  adj_arr   text[] := ARRAY[
    'Azure','Bold','Calm','Dark','Epic','Fast','Gold','Iron','Jade','Keen',
    'Lunar','Mystic','Nova','Onyx','Pure','Quick','Royal','Steel','Teal',
    'Ultra','Vivid','Wild','Xenon','Young','Zinc'
  ];
  noun_arr  text[] := ARRAY[
    'Bear','Crane','Drake','Eagle','Fox','Ghost','Hawk','Iris','Jaguar',
    'Kite','Lynx','Moth','Orca','Puma','Quail','Raven','Shark','Tiger',
    'Umbra','Viper','Wolf','Xerus','Yak','Zeal','Apex'
  ];
  h         bigint;
  abs_h     bigint;
  adj_len   int := 25;
  noun_len  int := 25;
  candidate text;
  suffix    int := 0;
BEGIN
  IF NEW.codename IS NOT NULL THEN
    RETURN NEW;
  END IF;

  h := 5381;
  FOR i IN 1..length(NEW.student_id) LOOP
    h := ((h * 33) # ascii(substr(NEW.student_id, i, 1)))::bigint;
    h := ((h + 2147483648) % 4294967296) - 2147483648;
  END LOOP;
  abs_h := abs(h);

  candidate := adj_arr[(abs_h % adj_len)::int + 1]
            || noun_arr[((abs_h >> 4) % noun_len)::int + 1]
            || ((abs_h >> 8) % 90 + 10)::text;

  WHILE EXISTS (SELECT 1 FROM public.profiles WHERE codename = candidate) LOOP
    suffix := suffix + 1;
    candidate := adj_arr[(abs_h % adj_len)::int + 1]
              || noun_arr[((abs_h >> 4) % noun_len)::int + 1]
              || ((abs_h >> 8) % 90 + 10)::text
              || '_' || suffix::text;
  END LOOP;

  NEW.codename := candidate;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assign_codename ON public.profiles;
CREATE TRIGGER trg_assign_codename
  BEFORE INSERT ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.assign_codename();


-- ── 5. student_rivals table ───────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.student_rivals (
  student_id       text NOT NULL REFERENCES public.profiles(student_id) ON DELETE CASCADE,
  rival_student_id text NOT NULL REFERENCES public.profiles(student_id) ON DELETE CASCADE,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (student_id, rival_student_id),
  CONSTRAINT no_self_rival CHECK (student_id <> rival_student_id)
);

ALTER TABLE public.student_rivals ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'student_rivals' AND policyname = 'rivals: student own'
  ) THEN
    CREATE POLICY "rivals: student own"
      ON public.student_rivals FOR ALL
      USING  (student_id = public.my_student_id())
      WITH CHECK (student_id = public.my_student_id());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'student_rivals' AND policyname = 'rivals: staff read'
  ) THEN
    CREATE POLICY "rivals: staff read"
      ON public.student_rivals FOR SELECT
      USING (public.is_staff());
  END IF;
END $$;


-- ── 6. RPC: get_leaderboard ───────────────────────────────────────────────────
-- Returns {codename, mmr, is_me} — never exposes student_id to the client.

CREATE OR REPLACE FUNCTION public.get_leaderboard(p_scope text DEFAULT 'class')
RETURNS TABLE (codename text, mmr bigint, is_me boolean)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT
    p.codename,
    COALESCE(SUM(tm.points), 0)::bigint AS mmr,
    (p.auth_user_id = auth.uid())        AS is_me
  FROM public.profiles p
  LEFT JOIN public.topic_mastery tm ON tm.student_id = p.student_id
  WHERE p.codename IS NOT NULL
    AND p.archived_at IS NULL
  GROUP BY p.codename, p.auth_user_id
  ORDER BY mmr DESC;
$$;

REVOKE ALL ON FUNCTION public.get_leaderboard(text) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.get_leaderboard(text) TO authenticated;


-- ── 7. RPC: find_student_by_codename ─────────────────────────────────────────
-- Used by "Add rival" feature. Returns student_id without exposing the roster.

CREATE OR REPLACE FUNCTION public.find_student_by_codename(p_codename text)
RETURNS text
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT student_id FROM public.profiles
  WHERE LOWER(codename) = LOWER(TRIM(p_codename))
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.find_student_by_codename(text) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.find_student_by_codename(text) TO authenticated;
