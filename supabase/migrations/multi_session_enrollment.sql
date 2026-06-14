-- Allow a student to be enrolled in multiple sessions under the same tutor.
--
-- Previously the unique constraint was (tutor_id, student_id), meaning a
-- roster sync for session B would overwrite session A and the student would
-- vanish from the earlier session. The new constraint includes session_time
-- so each (tutor, student, session) triple is independently tracked.
--
-- We use a functional unique index with COALESCE so that null session_time
-- is treated as a single empty-string value rather than allowing unlimited
-- null duplicates (PostgreSQL treats NULL != NULL in unique constraints).

-- 1. Drop the old two-column unique constraint
ALTER TABLE tutor_student_enrollments
  DROP CONSTRAINT IF EXISTS tutor_student_enrollments_tutor_id_student_id_key;

-- 2. Replace with a functional unique index that includes session_time
--    (COALESCE maps NULL → '' so at most one null-session row per tutor+student)
CREATE UNIQUE INDEX IF NOT EXISTS tutor_student_enrollments_unique_enrollment
  ON tutor_student_enrollments (tutor_id, student_id, COALESCE(session_time, ''));


-- 3. Update the bulk_import_students RPC to use the new conflict target.
--    ON CONFLICT DO NOTHING means:
--      - same student, same session → no-op (safe re-import)
--      - same student, different session → inserts a new row (appears in both sessions)
--    To change a student's session use the Edit modal instead of re-importing.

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

    -- Upsert the enrollment row. Conflict is now on (tutor_id, student_id, session_time)
    -- so the same student synced into a second session gets a second row and
    -- will appear in both session groups rather than only the latest one.
    IF v_tutor IS NOT NULL THEN
      INSERT INTO tutor_student_enrollments (tutor_id, student_id, session_time)
      VALUES (v_tutor, v_id, v_sess)
      ON CONFLICT DO NOTHING;
    END IF;

  END LOOP;
END;
$$;
