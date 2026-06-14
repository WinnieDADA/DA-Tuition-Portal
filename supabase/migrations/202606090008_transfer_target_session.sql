-- Require admin transfers to choose a destination session slot.
-- The tutor home page groups students from tutor_student_enrollments.session_time,
-- so a transfer without a slot silently hides the student from the session cards.

DROP FUNCTION IF EXISTS public.execute_transfer(text, uuid, text);

CREATE OR REPLACE FUNCTION public.execute_transfer(
  p_student_id      text,
  p_to_tutor_id     uuid,
  p_target_session  text,
  p_reason          text DEFAULT ''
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
  v_target_session text := NULLIF(BTRIM(p_target_session), '');
  v_result         public.enrollment_requests;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only admins can execute permanent transfers';
  END IF;

  IF v_target_session IS NULL THEN
    RAISE EXCEPTION 'A target session is required for a transfer';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.session_slots
    WHERE session_time = v_target_session
  ) THEN
    RAISE EXCEPTION 'Unknown target session: %', v_target_session;
  END IF;

  SELECT full_name, tutor_id
    INTO v_student_name, v_from_tutor
  FROM public.profiles
  WHERE student_id = p_student_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student not found';
  END IF;

  SELECT tutor_id
    INTO v_from_tutor
  FROM public.tutor_student_enrollments
  WHERE student_id = p_student_id
  LIMIT 1;

  IF v_from_tutor = p_to_tutor_id THEN
    RAISE EXCEPTION 'Student is already enrolled with this tutor';
  END IF;

  DELETE FROM public.tutor_student_enrollments
  WHERE student_id = p_student_id;

  IF v_from_tutor IS NOT NULL THEN
    UPDATE public.session_enrollments
    SET status      = 'rejected',
        admin_note  = 'Student transferred',
        reviewed_by = v_admin,
        reviewed_at = now()
    WHERE student_id = p_student_id
      AND tutor_id   = v_from_tutor
      AND session_date >= current_date
      AND status = 'active';
  END IF;

  INSERT INTO public.tutor_student_enrollments (tutor_id, student_id, session_time)
  VALUES (p_to_tutor_id::text, p_student_id, v_target_session)
  ON CONFLICT DO NOTHING;

  UPDATE public.profiles
  SET tutor_id = p_to_tutor_id,
      session_time = v_target_session
  WHERE student_id = p_student_id;

  INSERT INTO public.enrollment_requests (
    tutor_id, student_id, action, target_tutor_id, target_session, reason,
    status, reviewed_by, reviewed_at
  ) VALUES (
    COALESCE(v_from_tutor, v_admin),
    p_student_id, 'transfer',
    p_to_tutor_id,
    v_target_session,
    NULLIF(p_reason, ''),
    'approved', v_admin, now()
  )
  RETURNING * INTO v_result;

  IF v_from_tutor IS NOT NULL THEN
    INSERT INTO public.staff_notifications (staff_id, type, title, message)
    VALUES (
      v_from_tutor, 'info',
      'Student transferred',
      COALESCE(v_student_name, p_student_id) ||
      ' has been permanently transferred to another tutor. Their data is no longer accessible.'
    );
  END IF;

  INSERT INTO public.staff_notifications (staff_id, type, title, message)
  VALUES (
    p_to_tutor_id, 'success',
    'New student transferred to you',
    COALESCE(v_student_name, p_student_id) ||
    ' has been transferred to your roster for ' || v_target_session || ' with all their progress history.'
  );

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.execute_transfer(text, uuid, text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.execute_transfer(text, uuid, text, text) TO authenticated;
