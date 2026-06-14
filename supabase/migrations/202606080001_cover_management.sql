-- Cover management system — formal job-tracking layer on top of the existing
-- peer-to-peer cover_requests table.
--
-- New tables:
--   tutor_cover_prefs       — up to 3 preferred covering tutors per tutor
--   tutor_unavailability    — date-specific opt-out blocks
--   cover_jobs              — a session that needs a cover (absent tutor initiates)
--   cover_job_candidates    — pipeline of tutors being considered / approved
--
-- New columns on staff_roles:
--   subject          — subject specialisation for candidate matching
--   is_head_tutor    — can initiate cascade pulls

-- ── Schema additions ───────────────────────────────────────────────────────────

ALTER TABLE public.staff_roles
  ADD COLUMN IF NOT EXISTS subject       text,
  ADD COLUMN IF NOT EXISTS is_head_tutor boolean NOT NULL DEFAULT false;

-- ── tutor_cover_prefs ─────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.tutor_cover_prefs (
  tutor_id           uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  preferred_tutor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rank               int  NOT NULL CHECK (rank BETWEEN 1 AND 3),
  PRIMARY KEY (tutor_id, rank),
  UNIQUE (tutor_id, preferred_tutor_id),
  CHECK (tutor_id <> preferred_tutor_id)
);

ALTER TABLE public.tutor_cover_prefs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cover_prefs: own tutor"  ON public.tutor_cover_prefs;
DROP POLICY IF EXISTS "cover_prefs: staff read" ON public.tutor_cover_prefs;
DROP POLICY IF EXISTS "cover_prefs: admin"      ON public.tutor_cover_prefs;

CREATE POLICY "cover_prefs: own tutor"
  ON public.tutor_cover_prefs FOR ALL
  USING  (public.is_staff() AND tutor_id = auth.uid())
  WITH CHECK (public.is_staff() AND tutor_id = auth.uid());

CREATE POLICY "cover_prefs: staff read"
  ON public.tutor_cover_prefs FOR SELECT
  USING (public.is_staff());

CREATE POLICY "cover_prefs: admin"
  ON public.tutor_cover_prefs FOR ALL
  USING  (public.is_admin())
  WITH CHECK (public.is_admin());

-- ── tutor_unavailability ──────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.tutor_unavailability (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tutor_id     uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  date         date        NOT NULL,
  session_time text,           -- NULL = entire day unavailable
  reason       text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS tutor_unavail_tutor_date_idx
  ON public.tutor_unavailability(tutor_id, date);

ALTER TABLE public.tutor_unavailability ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "unavail: own tutor"  ON public.tutor_unavailability;
DROP POLICY IF EXISTS "unavail: staff read" ON public.tutor_unavailability;
DROP POLICY IF EXISTS "unavail: admin"      ON public.tutor_unavailability;

CREATE POLICY "unavail: own tutor"
  ON public.tutor_unavailability FOR ALL
  USING  (public.is_staff() AND tutor_id = auth.uid())
  WITH CHECK (public.is_staff() AND tutor_id = auth.uid());

CREATE POLICY "unavail: staff read"
  ON public.tutor_unavailability FOR SELECT
  USING (public.is_staff());

CREATE POLICY "unavail: admin"
  ON public.tutor_unavailability FOR ALL
  USING  (public.is_admin())
  WITH CHECK (public.is_admin());

-- ── cover_jobs ────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.cover_jobs (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  absent_tutor_id     uuid        NOT NULL REFERENCES auth.users(id),
  session_time        text        NOT NULL,
  cover_date          date        NOT NULL,
  subject             text,
  urgency             text        NOT NULL DEFAULT 'planned'
                                  CHECK (urgency IN ('planned','emergency')),
  cover_type          text        NOT NULL DEFAULT 'standard'
                                  CHECK (cover_type IN ('standard','offload','cascade','admin_direct')),
  status              text        NOT NULL DEFAULT 'open'
                                  CHECK (status IN ('open','self_organising','pending_approval','approved','failed','cancelled')),
  notes               text,
  cascade_from_job_id uuid        REFERENCES public.cover_jobs(id),
  created_by          uuid        NOT NULL REFERENCES auth.users(id),
  admin_approved_by   uuid        REFERENCES auth.users(id),
  admin_approved_at   timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS cover_jobs_absent_idx ON public.cover_jobs(absent_tutor_id);
CREATE INDEX IF NOT EXISTS cover_jobs_status_idx ON public.cover_jobs(status);
CREATE INDEX IF NOT EXISTS cover_jobs_date_idx   ON public.cover_jobs(cover_date);

ALTER TABLE public.cover_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cover_jobs: admin"           ON public.cover_jobs;
DROP POLICY IF EXISTS "cover_jobs: absent read own" ON public.cover_jobs;
DROP POLICY IF EXISTS "cover_jobs: absent create"   ON public.cover_jobs;
DROP POLICY IF EXISTS "cover_jobs: absent cancel"   ON public.cover_jobs;

CREATE POLICY "cover_jobs: admin"
  ON public.cover_jobs FOR ALL
  USING  (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "cover_jobs: absent read own"
  ON public.cover_jobs FOR SELECT
  USING (public.is_staff() AND absent_tutor_id = auth.uid());

CREATE POLICY "cover_jobs: absent create"
  ON public.cover_jobs FOR INSERT
  WITH CHECK (public.is_staff() AND absent_tutor_id = auth.uid());

CREATE POLICY "cover_jobs: absent cancel"
  ON public.cover_jobs FOR UPDATE
  USING  (public.is_staff() AND absent_tutor_id = auth.uid() AND status IN ('open','self_organising'))
  WITH CHECK (status = 'cancelled');

-- ── cover_job_candidates ──────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.cover_job_candidates (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id          uuid        NOT NULL REFERENCES public.cover_jobs(id) ON DELETE CASCADE,
  tutor_id        uuid        NOT NULL REFERENCES auth.users(id),
  status          text        NOT NULL DEFAULT 'notified'
                              CHECK (status IN ('notified','accepted','declined','approved','rejected_by_admin')),
  source          text        NOT NULL DEFAULT 'system'
                              CHECK (source IN ('system','preference','admin','self_nominated')),
  preference_rank int,
  notified_at     timestamptz DEFAULT now(),
  responded_at    timestamptz,
  UNIQUE (job_id, tutor_id)
);

CREATE INDEX IF NOT EXISTS cover_cand_tutor_idx ON public.cover_job_candidates(tutor_id);
CREATE INDEX IF NOT EXISTS cover_cand_job_idx   ON public.cover_job_candidates(job_id);

ALTER TABLE public.cover_job_candidates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cover_cand: admin"          ON public.cover_job_candidates;
DROP POLICY IF EXISTS "cover_cand: tutor read own" ON public.cover_job_candidates;
DROP POLICY IF EXISTS "cover_cand: tutor respond"  ON public.cover_job_candidates;
DROP POLICY IF EXISTS "cover_cand: absent read"    ON public.cover_job_candidates;

CREATE POLICY "cover_cand: admin"
  ON public.cover_job_candidates FOR ALL
  USING  (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "cover_cand: tutor read own"
  ON public.cover_job_candidates FOR SELECT
  USING (public.is_staff() AND tutor_id = auth.uid());

CREATE POLICY "cover_cand: tutor respond"
  ON public.cover_job_candidates FOR UPDATE
  USING  (public.is_staff() AND tutor_id = auth.uid() AND status = 'notified')
  WITH CHECK (status IN ('accepted','declined'));

CREATE POLICY "cover_cand: absent read"
  ON public.cover_job_candidates FOR SELECT
  USING (
    public.is_staff()
    AND EXISTS (
      SELECT 1 FROM public.cover_jobs cj
      WHERE cj.id = cover_job_candidates.job_id
        AND cj.absent_tutor_id = auth.uid()
    )
  );

-- ── RPCs ──────────────────────────────────────────────────────────────────────

-- find_cover_candidates
CREATE OR REPLACE FUNCTION public.find_cover_candidates(
  p_absent_tutor_id uuid,
  p_session_time    text,
  p_cover_date      date,
  p_subject         text DEFAULT NULL
)
RETURNS TABLE (
  tutor_id           uuid,
  full_name          text,
  subject            text,
  is_free            boolean,
  preference_rank    int,
  active_cover_count int
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    sr.id AS tutor_id,
    sr.full_name,
    sr.subject,
    NOT EXISTS (
      SELECT 1 FROM public.tutor_session_settings tss
      WHERE tss.tutor_id    = sr.id::text
        AND tss.session_time = p_session_time
    ) AND NOT EXISTS (
      SELECT 1 FROM public.tutor_unavailability tu
      WHERE tu.tutor_id = sr.id
        AND tu.date     = p_cover_date
        AND (tu.session_time IS NULL OR tu.session_time = p_session_time)
    ) AS is_free,
    tcp.rank AS preference_rank,
    (
      SELECT COUNT(*)::int
      FROM public.cover_job_candidates cjc
      JOIN public.cover_jobs cj ON cj.id = cjc.job_id
      WHERE cjc.tutor_id = sr.id
        AND cjc.status   = 'approved'
        AND cj.cover_date >= date_trunc('month', p_cover_date)::date
    ) AS active_cover_count
  FROM public.staff_roles sr
  LEFT JOIN public.tutor_cover_prefs tcp
    ON tcp.tutor_id            = p_absent_tutor_id
    AND tcp.preferred_tutor_id = sr.id
  WHERE sr.status = 'active'
    AND sr.id    <> p_absent_tutor_id
    AND (
      p_subject IS NULL OR p_subject = ''
      OR sr.subject IS NULL OR sr.subject = ''
      OR sr.subject = p_subject
    )
  ORDER BY
    CASE WHEN tcp.rank IS NOT NULL THEN tcp.rank ELSE 999 END,
    CASE WHEN NOT EXISTS (
      SELECT 1 FROM public.tutor_session_settings tss2
      WHERE tss2.tutor_id = sr.id::text AND tss2.session_time = p_session_time
    ) THEN 0 ELSE 1 END,
    (
      SELECT COUNT(*) FROM public.cover_job_candidates cjc2
      JOIN public.cover_jobs cj2 ON cj2.id = cjc2.job_id
      WHERE cjc2.tutor_id = sr.id AND cjc2.status = 'approved'
        AND cj2.cover_date >= date_trunc('month', p_cover_date)::date
    ),
    sr.full_name
$$;

REVOKE ALL ON FUNCTION public.find_cover_candidates(uuid, text, date, text) FROM public;
GRANT EXECUTE ON FUNCTION public.find_cover_candidates(uuid, text, date, text) TO authenticated;


-- create_cover_job
CREATE OR REPLACE FUNCTION public.create_cover_job(
  p_session_time       text,
  p_cover_date         date,
  p_urgency            text DEFAULT 'planned',
  p_cover_type         text DEFAULT 'standard',
  p_notes              text DEFAULT '',
  p_absent_tutor_id    uuid DEFAULT NULL,
  p_nominated_tutor_id uuid DEFAULT NULL
)
RETURNS public.cover_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller  uuid := auth.uid();
  v_absent  uuid;
  v_subject text;
  v_job     public.cover_jobs;
BEGIN
  IF p_absent_tutor_id IS NOT NULL THEN
    IF NOT public.is_admin() THEN
      RAISE EXCEPTION 'Only admins can create cover jobs on behalf of another tutor';
    END IF;
    v_absent := p_absent_tutor_id;
  ELSE
    IF NOT (public.is_staff() OR public.is_admin()) THEN
      RAISE EXCEPTION 'Only staff can create cover jobs';
    END IF;
    v_absent := v_caller;
  END IF;

  IF p_cover_type = 'cascade' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.staff_roles WHERE id = v_caller AND is_head_tutor = true
    ) AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Only head tutors or admins can initiate a cascade cover';
    END IF;
  END IF;

  SELECT subject INTO v_subject FROM public.staff_roles WHERE id = v_absent;

  INSERT INTO public.cover_jobs (
    absent_tutor_id, session_time, cover_date, subject,
    urgency, cover_type, status, notes, created_by
  ) VALUES (
    v_absent, p_session_time, p_cover_date, v_subject,
    p_urgency, p_cover_type,
    CASE WHEN p_nominated_tutor_id IS NOT NULL THEN 'self_organising' ELSE 'open' END,
    NULLIF(TRIM(p_notes), ''),
    v_caller
  )
  RETURNING * INTO v_job;

  IF p_nominated_tutor_id IS NOT NULL THEN
    INSERT INTO public.cover_job_candidates (job_id, tutor_id, status, source, preference_rank)
    VALUES (
      v_job.id,
      p_nominated_tutor_id,
      'notified',
      CASE
        WHEN EXISTS (
          SELECT 1 FROM public.tutor_cover_prefs
          WHERE tutor_id = v_absent AND preferred_tutor_id = p_nominated_tutor_id
        ) THEN 'preference'
        ELSE 'self_nominated'
      END,
      (SELECT rank FROM public.tutor_cover_prefs
       WHERE tutor_id = v_absent AND preferred_tutor_id = p_nominated_tutor_id)
    )
    ON CONFLICT (job_id, tutor_id) DO NOTHING;
  END IF;

  RETURN v_job;
END;
$$;

REVOKE ALL ON FUNCTION public.create_cover_job(text, date, text, text, text, uuid, uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.create_cover_job(text, date, text, text, text, uuid, uuid) TO authenticated;


-- add_cover_candidate (admin nominates or tutor self-nominates)
CREATE OR REPLACE FUNCTION public.add_cover_candidate(
  p_job_id   uuid,
  p_tutor_id uuid,
  p_source   text DEFAULT 'admin'
)
RETURNS public.cover_job_candidates
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_job  public.cover_jobs;
  v_cand public.cover_job_candidates;
BEGIN
  IF NOT (public.is_admin() OR auth.uid() = p_tutor_id) THEN
    RAISE EXCEPTION 'Not authorised';
  END IF;

  SELECT * INTO v_job FROM public.cover_jobs WHERE id = p_job_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cover job not found'; END IF;
  IF v_job.status IN ('approved','cancelled','failed') THEN
    RAISE EXCEPTION 'Cover job is no longer accepting candidates';
  END IF;

  INSERT INTO public.cover_job_candidates (job_id, tutor_id, status, source, preference_rank)
  VALUES (
    p_job_id, p_tutor_id, 'notified', p_source,
    (SELECT rank FROM public.tutor_cover_prefs
     WHERE tutor_id = v_job.absent_tutor_id AND preferred_tutor_id = p_tutor_id)
  )
  ON CONFLICT (job_id, tutor_id) DO UPDATE
    SET status      = EXCLUDED.status,
        source      = EXCLUDED.source,
        notified_at = now()
  RETURNING * INTO v_cand;

  UPDATE public.cover_jobs
  SET status = 'self_organising'
  WHERE id = p_job_id AND status = 'open';

  RETURN v_cand;
END;
$$;

REVOKE ALL ON FUNCTION public.add_cover_candidate(uuid, uuid, text) FROM public;
GRANT EXECUTE ON FUNCTION public.add_cover_candidate(uuid, uuid, text) TO authenticated;


-- respond_to_cover_job
CREATE OR REPLACE FUNCTION public.respond_to_cover_job(
  p_candidate_id uuid,
  p_accept       boolean
)
RETURNS public.cover_job_candidates
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cand public.cover_job_candidates;
  v_job  public.cover_jobs;
BEGIN
  SELECT * INTO v_cand
  FROM public.cover_job_candidates
  WHERE id = p_candidate_id AND tutor_id = auth.uid() AND status = 'notified';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Candidate record not found or already responded';
  END IF;

  SELECT * INTO v_job FROM public.cover_jobs WHERE id = v_cand.job_id;

  UPDATE public.cover_job_candidates
  SET status       = CASE WHEN p_accept THEN 'accepted' ELSE 'declined' END,
      responded_at = now()
  WHERE id = p_candidate_id
  RETURNING * INTO v_cand;

  IF p_accept THEN
    UPDATE public.cover_jobs
    SET status = 'pending_approval'
    WHERE id = v_job.id AND status IN ('open','self_organising');
  END IF;

  RETURN v_cand;
END;
$$;

REVOKE ALL ON FUNCTION public.respond_to_cover_job(uuid, boolean) FROM public;
GRANT EXECUTE ON FUNCTION public.respond_to_cover_job(uuid, boolean) TO authenticated;


-- admin_approve_cover
CREATE OR REPLACE FUNCTION public.admin_approve_cover(p_candidate_id uuid)
RETURNS public.cover_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cand public.cover_job_candidates;
  v_job  public.cover_jobs;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only admins can approve covers';
  END IF;

  SELECT * INTO v_cand
  FROM public.cover_job_candidates
  WHERE id = p_candidate_id AND status = 'accepted';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Candidate not found or not in accepted state';
  END IF;

  UPDATE public.cover_job_candidates SET status = 'approved' WHERE id = p_candidate_id;

  UPDATE public.cover_job_candidates SET status = 'rejected_by_admin'
  WHERE job_id = v_cand.job_id
    AND id    <> p_candidate_id
    AND status IN ('notified','accepted');

  UPDATE public.cover_jobs
  SET status            = 'approved',
      admin_approved_by = auth.uid(),
      admin_approved_at = now()
  WHERE id = v_cand.job_id
  RETURNING * INTO v_job;

  RETURN v_job;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_approve_cover(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.admin_approve_cover(uuid) TO authenticated;


-- admin_reject_cover
CREATE OR REPLACE FUNCTION public.admin_reject_cover(p_candidate_id uuid)
RETURNS public.cover_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cand public.cover_job_candidates;
  v_job  public.cover_jobs;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only admins can reject cover candidates';
  END IF;

  SELECT * INTO v_cand
  FROM public.cover_job_candidates
  WHERE id = p_candidate_id AND status IN ('notified','accepted');

  IF NOT FOUND THEN RAISE EXCEPTION 'Candidate not found'; END IF;

  UPDATE public.cover_job_candidates SET status = 'rejected_by_admin' WHERE id = p_candidate_id;

  UPDATE public.cover_jobs SET status = 'open'
  WHERE id = v_cand.job_id
  RETURNING * INTO v_job;

  RETURN v_job;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_reject_cover(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.admin_reject_cover(uuid) TO authenticated;


-- cancel_cover_job
CREATE OR REPLACE FUNCTION public.cancel_cover_job(p_job_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_job public.cover_jobs;
BEGIN
  SELECT * INTO v_job FROM public.cover_jobs WHERE id = p_job_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cover job not found'; END IF;

  IF NOT public.is_admin() AND v_job.absent_tutor_id <> auth.uid() THEN
    RAISE EXCEPTION 'Not authorised to cancel this cover job';
  END IF;

  IF v_job.status = 'approved' AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Approved covers can only be cancelled by admin';
  END IF;

  UPDATE public.cover_jobs SET status = 'cancelled' WHERE id = p_job_id;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_cover_job(uuid) FROM public;
GRANT EXECUTE ON FUNCTION public.cancel_cover_job(uuid) TO authenticated;
