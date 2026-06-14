-- Fix bulk_import_students to also write tutor_student_enrollments rows.
-- Without this, students transferred via roster sync never appear in the
-- sessions tab because fetchDashboardData reads the junction table first.

CREATE OR REPLACE FUNCTION bulk_import_students(p_students jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  s       jsonb;
  v_id    text;
  v_pwd   text;
  v_tutor uuid;
  v_sess  text;
BEGIN
  FOR s IN SELECT * FROM jsonb_array_elements(p_students)
  LOOP
    v_id    := s->>'student_id';
    v_pwd   := s->>'password';
    v_tutor := NULLIF(s->>'tutor_id', '')::uuid;
    v_sess  := NULLIF(s->>'session_time', '');

    -- Upsert the profile row
    INSERT INTO profiles (
      student_id, full_name, year_group, level,
      school, session_time, tutor_id
    ) VALUES (
      v_id,
      s->>'full_name',
      NULLIF(s->>'year_group',   ''),
      NULLIF(s->>'level',        ''),
      NULLIF(s->>'school',       ''),
      v_sess,
      v_tutor
    )
    ON CONFLICT (student_id) DO UPDATE SET
      full_name    = EXCLUDED.full_name,
      year_group   = EXCLUDED.year_group,
      level        = EXCLUDED.level,
      school       = EXCLUDED.school,
      session_time = EXCLUDED.session_time,
      tutor_id     = EXCLUDED.tutor_id;

    -- Set password only for new students (v_pwd is NULL for re-imports)
    IF v_pwd IS NOT NULL THEN
      UPDATE profiles
      SET password_hash = crypt(v_pwd, gen_salt('bf'))
      WHERE student_id = v_id;
    END IF;

    -- Always upsert into junction table so the student appears in the
    -- tutor's sessions tab regardless of whether they were transferred
    -- from another tutor or are brand new.
    IF v_tutor IS NOT NULL THEN
      INSERT INTO tutor_student_enrollments (tutor_id, student_id, session_time)
      VALUES (v_tutor, v_id, v_sess)
      ON CONFLICT (tutor_id, student_id) DO UPDATE SET
        session_time = EXCLUDED.session_time;
    END IF;

  END LOOP;
END;
$$;
