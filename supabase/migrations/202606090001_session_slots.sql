-- Canonical session time slots — single source of truth for valid time strings.
-- All tables with a session_time column get a FK to this table, preventing
-- ad-hoc formats and making overlapping-slot manipulation impossible at the DB level.

CREATE TABLE IF NOT EXISTS public.session_slots (
  session_time  text    PRIMARY KEY,
  display_order integer NOT NULL DEFAULT 0
);

ALTER TABLE public.session_slots ENABLE ROW LEVEL SECURITY;

CREATE POLICY "session_slots: authenticated read"
  ON public.session_slots FOR SELECT
  USING (auth.role() = 'authenticated');

CREATE POLICY "session_slots: admin manages"
  ON public.session_slots FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ── Normalise "Day X to Y" → "Day X-Y" across all tables ────────────────────

UPDATE public.profiles
  SET session_time = regexp_replace(session_time, '\s+to\s+', '-', 'gi')
  WHERE session_time ~ '\sto\s';

UPDATE public.class_records
  SET session_time = regexp_replace(session_time, '\s+to\s+', '-', 'gi')
  WHERE session_time ~ '\sto\s';

UPDATE public.tutor_student_enrollments
  SET session_time = regexp_replace(session_time, '\s+to\s+', '-', 'gi')
  WHERE session_time IS NOT NULL AND session_time ~ '\sto\s';

-- Convert stray empty strings to NULL so FK allows them
UPDATE public.profiles SET session_time = NULL WHERE session_time = '';
UPDATE public.tutor_student_enrollments SET session_time = NULL WHERE session_time = '';

-- ── Seed canonical slots from all existing data ───────────────────────────────

INSERT INTO public.session_slots (session_time, display_order)
SELECT DISTINCT session_time, 0
FROM (
  SELECT session_time FROM public.profiles               WHERE session_time IS NOT NULL
  UNION
  SELECT session_time FROM public.class_records          WHERE session_time IS NOT NULL AND session_time <> ''
  UNION
  SELECT session_time FROM public.tutor_student_enrollments WHERE session_time IS NOT NULL
) combined
ON CONFLICT DO NOTHING;

-- Order by day of week then start hour so dropdowns sort sensibly
UPDATE public.session_slots SET display_order =
  CASE
    WHEN session_time ILIKE 'Mon%' THEN 100
    WHEN session_time ILIKE 'Tue%' THEN 200
    WHEN session_time ILIKE 'Wed%' THEN 300
    WHEN session_time ILIKE 'Thu%' THEN 400
    WHEN session_time ILIKE 'Fri%' THEN 500
    WHEN session_time ILIKE 'Sat%' THEN 600
    WHEN session_time ILIKE 'Sun%' THEN 700
    ELSE 900
  END
  + COALESCE(
      (regexp_match(session_time, '(\d+)(?::\d+)?\s*-'))[1]::integer,
      0
    );

-- ── FK constraints: session_time must come from session_slots ────────────────

ALTER TABLE public.class_records
  DROP CONSTRAINT IF EXISTS class_records_session_time_fk;
ALTER TABLE public.class_records
  ADD CONSTRAINT class_records_session_time_fk
  FOREIGN KEY (session_time) REFERENCES public.session_slots(session_time);

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_session_time_fk;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_session_time_fk
  FOREIGN KEY (session_time) REFERENCES public.session_slots(session_time);

ALTER TABLE public.tutor_student_enrollments
  DROP CONSTRAINT IF EXISTS tutor_student_enrollments_session_time_fk;
ALTER TABLE public.tutor_student_enrollments
  ADD CONSTRAINT tutor_student_enrollments_session_time_fk
  FOREIGN KEY (session_time) REFERENCES public.session_slots(session_time);
