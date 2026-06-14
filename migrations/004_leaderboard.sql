-- ============================================================
-- 004_leaderboard.sql
-- PURPOSE : Codename column, student_rivals table, server-side
--           leaderboard RPCs.  Fixes student-roster enumeration.
-- PREREQUISITE: 001 + 002 must be live first.
-- ============================================================

-- ── 1. Add codename column to profiles ───────────────────────────────────────

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS codename text;

CREATE UNIQUE INDEX IF NOT EXISTS profiles_codename_idx ON public.profiles (codename);

-- ── 2. Backfill codenames using the same djb2 hash as the client,
--       with server-side collision detection. ──────────────────────────────────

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
    -- djb2 hash (matches client getCodename)
    h := 5381;
    FOR i IN 1..length(rec.student_id) LOOP
      h := ((h * 33) # ascii(substr(rec.student_id, i, 1)))::bigint;
      -- Keep within 32-bit signed range (mirrors JS |0 operator)
      h := ((h + 2147483648) % 4294967296) - 2147483648;
    END LOOP;
    abs_h := abs(h);

    candidate := adj_arr[(abs_h % adj_len)::int + 1]
              || noun_arr[((abs_h >> 4) % noun_len)::int + 1]
              || ((abs_h >> 8) % 90 + 10)::text;

    -- Collision detection: append incrementing suffix until unique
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

-- ── 3. student_rivals table ───────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.student_rivals (
  student_id       text NOT NULL REFERENCES public.profiles(student_id) ON DELETE CASCADE,
  rival_student_id text NOT NULL REFERENCES public.profiles(student_id) ON DELETE CASCADE,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (student_id, rival_student_id),
  CONSTRAINT no_self_rival CHECK (student_id <> rival_student_id)
);

ALTER TABLE public.student_rivals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "rivals: student own"
  ON public.student_rivals FOR ALL
  USING  (student_id = public.my_student_id())
  WITH CHECK (student_id = public.my_student_id());

CREATE POLICY "rivals: staff read"
  ON public.student_rivals FOR SELECT
  USING (public.is_staff());

-- ── 4. RPC: get_leaderboard ───────────────────────────────────────────────────
-- Returns {codename, mmr, is_me} — never exposes student_id to the client.
-- p_scope: 'class' (all students) — extend for tutor-scoped boards later.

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
    (p.auth_user_id = auth.uid())       AS is_me
  FROM public.profiles p
  LEFT JOIN public.topic_mastery tm ON tm.student_id = p.student_id
  WHERE p.codename IS NOT NULL
    AND p.archived_at IS NULL
  GROUP BY p.codename, p.auth_user_id
  ORDER BY mmr DESC;
$$;

REVOKE ALL ON FUNCTION public.get_leaderboard(text) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.get_leaderboard(text) TO authenticated;

-- ── 5. RPC: find_student_by_codename ─────────────────────────────────────────
-- Used by "Add rival" feature. Returns the student_id so the caller can
-- write to student_rivals.  The returned ID is the caller's own data — they
-- need it to create the (student_id, rival_student_id) pair server-side.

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
