-- ── 010: Assignment reason (structured) + tutor points system ────────────────
--
-- Adds a required structured reason to admin-executed transfers, plus a
-- tutor points/score-history system so point awards can be audited.

-- ── 1. Extend enrollment_requests with structured reason columns ───────────

ALTER TABLE public.enrollment_requests
  ADD COLUMN IF NOT EXISTS assignment_reason text
    CHECK (assignment_reason IN (
      'parent_requested',
      'student_requested',
      'extra_student',
      'other'
    )),
  ADD COLUMN IF NOT EXISTS other_reason text,
  ADD COLUMN IF NOT EXISTS admin_id uuid REFERENCES auth.users(id);

-- ── 2. Tutor points ledger ─────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.tutor_points (
  tutor_id     uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  total_points integer NOT NULL DEFAULT 0,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.tutor_points ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tutor_points: admin all"
  ON public.tutor_points FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "tutor_points: tutor select own"
  ON public.tutor_points FOR SELECT
  USING (public.is_staff() AND tutor_id = auth.uid());

-- ── 3. Tutor point transactions (audit trail) ──────────────────────────────

CREATE TABLE IF NOT EXISTS public.tutor_point_transactions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tutor_id         uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  points_delta     integer NOT NULL,
  reason_type      text NOT NULL,   -- mirrors assignment_reason value
  context          text,            -- human-readable summary of the event
  related_student  text,            -- student_id for cross-reference
  admin_id         uuid REFERENCES auth.users(id),
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS tutor_point_transactions_tutor_idx
  ON public.tutor_point_transactions(tutor_id, created_at DESC);

ALTER TABLE public.tutor_point_transactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "tutor_point_transactions: admin all"
  ON public.tutor_point_transactions FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "tutor_point_transactions: tutor select own"
  ON public.tutor_point_transactions FOR SELECT
  USING (public.is_staff() AND tutor_id = auth.uid());

-- ── 4. award_tutor_points helper ──────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.award_tutor_points(
  p_tutor_id      uuid,
  p_points_delta  integer,
  p_reason_type   text,
  p_context       text DEFAULT NULL,
  p_related_student text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_points_delta = 0 THEN RETURN; END IF;

  INSERT INTO public.tutor_points (tutor_id, total_points, updated_at)
  VALUES (p_tutor_id, p_points_delta, now())
  ON CONFLICT (tutor_id)
  DO UPDATE SET
    total_points = tutor_points.total_points + EXCLUDED.total_points,
    updated_at   = now();

  INSERT INTO public.tutor_point_transactions
    (tutor_id, points_delta, reason_type, context, related_student, admin_id)
  VALUES
    (p_tutor_id, p_points_delta, p_reason_type, p_context, p_related_student, auth.uid());
END;
$$;

-- ── 5. Replace execute_transfer — now requires structured reason ───────────

DROP FUNCTION IF EXISTS public.execute_transfer(text, uuid, text, text);

CREATE OR REPLACE FUNCTION public.execute_transfer(
  p_student_id        text,
  p_to_tutor_id       uuid,
  p_target_session    text,
  p_assignment_reason text,
  p_other_reason      text DEFAULT NULL
)
RETURNS public.enrollment_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin          uuid := auth.uid();
  v_from_tutor     uuid;
  v_student_name   text;
  v_tutor_name     text;
  v_target_session text := NULLIF(BTRIM(p_target_session), '');
  v_points         integer;
  v_result         public.enrollment_requests;
BEGIN
  -- Auth guard
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only admins can execute permanent transfers';
  END IF;

  -- Validate required fields
  IF v_target_session IS NULL THEN
    RAISE EXCEPTION 'A target session is required for a transfer';
  END IF;

  IF p_assignment_reason IS NULL OR p_assignment_reason NOT IN (
      'parent_requested', 'student_requested', 'extra_student', 'other'
  ) THEN
    RAISE EXCEPTION 'A valid assignment reason is required';
  END IF;

  IF p_assignment_reason = 'other' AND (p_other_reason IS NULL OR BTRIM(p_other_reason) = '') THEN
    RAISE EXCEPTION 'An explanation is required when reason is "Other"';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.session_slots WHERE session_time = v_target_session
  ) THEN
    RAISE EXCEPTION 'Unknown target session: %', v_target_session;
  END IF;

  -- Resolve student
  SELECT full_name INTO v_student_name
  FROM public.profiles WHERE student_id = p_student_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student not found';
  END IF;

  -- Resolve previous tutor
  SELECT tutor_id INTO v_from_tutor
  FROM public.tutor_student_enrollments WHERE student_id = p_student_id LIMIT 1;

  IF v_from_tutor = p_to_tutor_id THEN
    RAISE EXCEPTION 'Student is already enrolled with this tutor';
  END IF;

  -- Resolve receiving tutor name for context
  SELECT full_name INTO v_tutor_name
  FROM public.staff_roles WHERE id = p_to_tutor_id;

  -- Points mapping
  v_points := CASE p_assignment_reason
    WHEN 'parent_requested'  THEN 10
    WHEN 'student_requested' THEN 8
    WHEN 'extra_student'     THEN 5
    ELSE 0
  END;

  -- Move enrollment
  DELETE FROM public.tutor_student_enrollments WHERE student_id = p_student_id;

  IF v_from_tutor IS NOT NULL THEN
    UPDATE public.session_enrollments
    SET status      = 'rejected',
        admin_note  = 'Student transferred',
        reviewed_by = v_admin,
        reviewed_at = now()
    WHERE student_id  = p_student_id
      AND tutor_id    = v_from_tutor
      AND session_date >= current_date
      AND status = 'active';
  END IF;

  INSERT INTO public.tutor_student_enrollments (tutor_id, student_id, session_time)
  VALUES (p_to_tutor_id::text, p_student_id, v_target_session)
  ON CONFLICT DO NOTHING;

  UPDATE public.profiles
  SET tutor_id     = p_to_tutor_id,
      session_time = v_target_session
  WHERE student_id = p_student_id;

  -- Audit record in enrollment_requests
  INSERT INTO public.enrollment_requests (
    tutor_id, student_id, action, target_tutor_id, target_session,
    reason, assignment_reason, other_reason, admin_id,
    status, reviewed_by, reviewed_at
  ) VALUES (
    COALESCE(v_from_tutor, v_admin),
    p_student_id, 'transfer',
    p_to_tutor_id, v_target_session,
    -- keep legacy reason field as human-readable summary
    CASE p_assignment_reason
      WHEN 'parent_requested'  THEN 'Parent requested this tutor'
      WHEN 'student_requested' THEN 'Student requested this tutor'
      WHEN 'extra_student'     THEN 'Taking an extra student'
      ELSE COALESCE(BTRIM(p_other_reason), 'Other')
    END,
    p_assignment_reason,
    NULLIF(BTRIM(COALESCE(p_other_reason, '')), ''),
    v_admin,
    'approved', v_admin, now()
  )
  RETURNING * INTO v_result;

  -- Award points to receiving tutor
  PERFORM public.award_tutor_points(
    p_to_tutor_id,
    v_points,
    p_assignment_reason,
    COALESCE(v_student_name, p_student_id) || ' assigned (' ||
      CASE p_assignment_reason
        WHEN 'parent_requested'  THEN 'parent requested'
        WHEN 'student_requested' THEN 'student requested'
        WHEN 'extra_student'     THEN 'taking extra student'
        ELSE 'other: ' || COALESCE(BTRIM(p_other_reason), '')
      END || ')',
    p_student_id
  );

  -- Notify previous tutor
  IF v_from_tutor IS NOT NULL THEN
    INSERT INTO public.staff_notifications (staff_id, type, title, message)
    VALUES (
      v_from_tutor, 'info',
      'Student transferred',
      COALESCE(v_student_name, p_student_id) ||
      ' has been permanently transferred to another tutor. Their data is no longer accessible.'
    );
  END IF;

  -- Notify receiving tutor
  INSERT INTO public.staff_notifications (staff_id, type, title, message)
  VALUES (
    p_to_tutor_id, 'success',
    'New student transferred to you' || CASE WHEN v_points > 0 THEN ' (+' || v_points || ' pts)' ELSE '' END,
    COALESCE(v_student_name, p_student_id) ||
    ' has been transferred to your roster for ' || v_target_session || ' with all their progress history.'
  );

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.execute_transfer(text, uuid, text, text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.execute_transfer(text, uuid, text, text, text) TO authenticated;
