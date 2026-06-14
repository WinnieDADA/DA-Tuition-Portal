-- ============================================================
-- 002_rls_policies.sql
-- PURPOSE : Rewrite all student-facing RLS policies to use auth.uid()
--           via the new profiles.auth_user_id column.
-- PREREQUISITE: 001_student_auth_backfill.sql must be run first.
-- RUN VIA : Supabase dashboard → SQL editor.
-- ============================================================

-- ── Helper functions (SECURITY DEFINER so policies stay fast) ─────────────────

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

-- ═══════════════════════════════════════════════════════════════════════════════
-- TABLE: profiles
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles: admin all"                ON public.profiles;
DROP POLICY IF EXISTS "profiles: staff select own students" ON public.profiles;
DROP POLICY IF EXISTS "profiles: student select self"       ON public.profiles;
DROP POLICY IF EXISTS "profiles: student update self"       ON public.profiles;
DROP POLICY IF EXISTS "profiles: parent select child"       ON public.profiles;

-- Admins: unrestricted
CREATE POLICY "profiles: admin all"
  ON public.profiles FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Teachers: read / update their assigned students
CREATE POLICY "profiles: staff select own students"
  ON public.profiles FOR SELECT
  USING (
    public.is_staff()
    AND (
      -- direct tutor_id match (legacy)
      tutor_id = auth.uid()
      -- or enrolled via junction table
      OR EXISTS (
        SELECT 1 FROM public.tutor_student_enrollments tse
        WHERE tse.tutor_id  = auth.uid()
          AND tse.student_id = profiles.student_id
      )
    )
  );

CREATE POLICY "profiles: staff update own students"
  ON public.profiles FOR UPDATE
  USING (
    public.is_staff()
    AND (
      tutor_id = auth.uid()
      OR EXISTS (
        SELECT 1 FROM public.tutor_student_enrollments tse
        WHERE tse.tutor_id  = auth.uid()
          AND tse.student_id = profiles.student_id
      )
    )
  )
  WITH CHECK (
    public.is_staff()
  );

-- Teachers: insert new students
CREATE POLICY "profiles: staff insert"
  ON public.profiles FOR INSERT
  WITH CHECK (public.is_staff());

-- Students: read/update only their own row
CREATE POLICY "profiles: student select self"
  ON public.profiles FOR SELECT
  USING (auth_user_id = auth.uid());

CREATE POLICY "profiles: student update self"
  ON public.profiles FOR UPDATE
  USING  (auth_user_id = auth.uid())
  WITH CHECK (auth_user_id = auth.uid());

-- Parents: read their child's row
CREATE POLICY "profiles: parent select child"
  ON public.profiles FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.parent_profiles pp
      WHERE pp.id = auth.uid() AND pp.student_id = profiles.student_id
    )
  );

-- ═══════════════════════════════════════════════════════════════════════════════
-- TABLE: student_results
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.student_results ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "student_results: admin all"    ON public.student_results;
DROP POLICY IF EXISTS "student_results: staff select" ON public.student_results;
DROP POLICY IF EXISTS "student_results: student own"  ON public.student_results;
DROP POLICY IF EXISTS "student_results: parent child" ON public.student_results;

CREATE POLICY "student_results: admin all"
  ON public.student_results FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "student_results: staff select"
  ON public.student_results FOR SELECT
  USING (
    public.is_staff()
    AND EXISTS (
      SELECT 1 FROM public.tutor_student_enrollments tse
      WHERE tse.tutor_id = auth.uid() AND tse.student_id = student_results.student_id
      UNION ALL
      SELECT 1 FROM public.profiles p2
      WHERE p2.tutor_id = auth.uid() AND p2.student_id = student_results.student_id
    )
  );

CREATE POLICY "student_results: student own"
  ON public.student_results FOR ALL
  USING  (student_id = public.my_student_id())
  WITH CHECK (student_id = public.my_student_id());

CREATE POLICY "student_results: parent child"
  ON public.student_results FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.parent_profiles pp
      WHERE pp.id = auth.uid() AND pp.student_id = student_results.student_id
    )
  );

-- ═══════════════════════════════════════════════════════════════════════════════
-- TABLE: student_goals
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.student_goals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "student_goals: admin all"    ON public.student_goals;
DROP POLICY IF EXISTS "student_goals: staff select" ON public.student_goals;
DROP POLICY IF EXISTS "student_goals: student own"  ON public.student_goals;

CREATE POLICY "student_goals: admin all"
  ON public.student_goals FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "student_goals: staff select"
  ON public.student_goals FOR SELECT
  USING (
    public.is_staff()
    AND EXISTS (
      SELECT 1 FROM public.tutor_student_enrollments tse
      WHERE tse.tutor_id = auth.uid() AND tse.student_id = student_goals.student_id
      UNION ALL
      SELECT 1 FROM public.profiles p2
      WHERE p2.tutor_id = auth.uid() AND p2.student_id = student_goals.student_id
    )
  );

CREATE POLICY "student_goals: student own"
  ON public.student_goals FOR ALL
  USING  (student_id = public.my_student_id())
  WITH CHECK (student_id = public.my_student_id());

-- ═══════════════════════════════════════════════════════════════════════════════
-- TABLE: topic_mastery
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.topic_mastery ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "topic_mastery: admin all"    ON public.topic_mastery;
DROP POLICY IF EXISTS "topic_mastery: staff select" ON public.topic_mastery;
DROP POLICY IF EXISTS "topic_mastery: student own"  ON public.topic_mastery;
DROP POLICY IF EXISTS "topic_mastery: parent child" ON public.topic_mastery;

CREATE POLICY "topic_mastery: admin all"
  ON public.topic_mastery FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "topic_mastery: staff select"
  ON public.topic_mastery FOR SELECT
  USING (
    public.is_staff()
    AND EXISTS (
      SELECT 1 FROM public.tutor_student_enrollments tse
      WHERE tse.tutor_id = auth.uid() AND tse.student_id = topic_mastery.student_id
      UNION ALL
      SELECT 1 FROM public.profiles p2
      WHERE p2.tutor_id = auth.uid() AND p2.student_id = topic_mastery.student_id
    )
  );

CREATE POLICY "topic_mastery: student own"
  ON public.topic_mastery FOR ALL
  USING  (student_id = public.my_student_id())
  WITH CHECK (student_id = public.my_student_id());

CREATE POLICY "topic_mastery: parent child"
  ON public.topic_mastery FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.parent_profiles pp
      WHERE pp.id = auth.uid() AND pp.student_id = topic_mastery.student_id
    )
  );

-- ═══════════════════════════════════════════════════════════════════════════════
-- TABLE: class_records
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.class_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "class_records: admin all"    ON public.class_records;
DROP POLICY IF EXISTS "class_records: staff all"    ON public.class_records;
DROP POLICY IF EXISTS "class_records: student read" ON public.class_records;
DROP POLICY IF EXISTS "class_records: parent child" ON public.class_records;

CREATE POLICY "class_records: admin all"
  ON public.class_records FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "class_records: staff all"
  ON public.class_records FOR ALL
  USING (
    public.is_staff()
    AND EXISTS (
      SELECT 1 FROM public.tutor_student_enrollments tse
      WHERE tse.tutor_id = auth.uid() AND tse.student_id = class_records.student_id
      UNION ALL
      SELECT 1 FROM public.profiles p2
      WHERE p2.tutor_id = auth.uid() AND p2.student_id = class_records.student_id
    )
  )
  WITH CHECK (public.is_staff());

CREATE POLICY "class_records: student read"
  ON public.class_records FOR SELECT
  USING (student_id = public.my_student_id());

CREATE POLICY "class_records: parent child"
  ON public.class_records FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.parent_profiles pp
      WHERE pp.id = auth.uid() AND pp.student_id = class_records.student_id
    )
  );

-- ═══════════════════════════════════════════════════════════════════════════════
-- TABLE: qotd_attempts
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.qotd_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "qotd_attempts: admin all"    ON public.qotd_attempts;
DROP POLICY IF EXISTS "qotd_attempts: staff select" ON public.qotd_attempts;
DROP POLICY IF EXISTS "qotd_attempts: student own"  ON public.qotd_attempts;
DROP POLICY IF EXISTS "qotd_attempts: parent child" ON public.qotd_attempts;

CREATE POLICY "qotd_attempts: admin all"
  ON public.qotd_attempts FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "qotd_attempts: staff select"
  ON public.qotd_attempts FOR SELECT
  USING (public.is_staff());

CREATE POLICY "qotd_attempts: student own"
  ON public.qotd_attempts FOR ALL
  USING  (student_id = public.my_student_id())
  WITH CHECK (student_id = public.my_student_id());

CREATE POLICY "qotd_attempts: parent child"
  ON public.qotd_attempts FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.parent_profiles pp
      WHERE pp.id = auth.uid() AND pp.student_id = qotd_attempts.student_id
    )
  );

-- ═══════════════════════════════════════════════════════════════════════════════
-- TABLE: student_access_grants
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.student_access_grants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "student_access_grants: admin all"    ON public.student_access_grants;
DROP POLICY IF EXISTS "student_access_grants: staff all"    ON public.student_access_grants;
DROP POLICY IF EXISTS "student_access_grants: student read" ON public.student_access_grants;

CREATE POLICY "student_access_grants: admin all"
  ON public.student_access_grants FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "student_access_grants: staff all"
  ON public.student_access_grants FOR ALL
  USING  (public.is_staff())
  WITH CHECK (public.is_staff());

CREATE POLICY "student_access_grants: student read"
  ON public.student_access_grants FOR SELECT
  USING (student_id = public.my_student_id());

-- ═══════════════════════════════════════════════════════════════════════════════
-- TABLE: live_exams
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.live_exams ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "live_exams: staff all"    ON public.live_exams;
DROP POLICY IF EXISTS "live_exams: student read" ON public.live_exams;

CREATE POLICY "live_exams: staff all"
  ON public.live_exams FOR ALL
  USING  (public.is_staff())
  WITH CHECK (public.is_staff());

-- Students can read exams they have been granted access to.
CREATE POLICY "live_exams: student read"
  ON public.live_exams FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.student_access_grants sag
      WHERE sag.exam_id   = live_exams.id
        AND sag.student_id = public.my_student_id()
    )
  );

-- ═══════════════════════════════════════════════════════════════════════════════
-- TABLE: exam_papers
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.exam_papers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "exam_papers: staff all"    ON public.exam_papers;
DROP POLICY IF EXISTS "exam_papers: student read" ON public.exam_papers;

CREATE POLICY "exam_papers: staff all"
  ON public.exam_papers FOR ALL
  USING  (public.is_staff())
  WITH CHECK (public.is_staff());

CREATE POLICY "exam_papers: student read"
  ON public.exam_papers FOR SELECT
  USING (
    public.my_student_id() IS NOT NULL
  );

-- ═══════════════════════════════════════════════════════════════════════════════
-- TABLE: questions
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "questions: admin all"            ON public.questions;
DROP POLICY IF EXISTS "questions: teacher own"          ON public.questions;
DROP POLICY IF EXISTS "questions: student read published" ON public.questions;

CREATE POLICY "questions: admin all"
  ON public.questions FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Teachers can read published questions + their own pending_approval ones;
-- they can insert/update/delete their own questions only.
CREATE POLICY "questions: teacher select"
  ON public.questions FOR SELECT
  USING (
    public.is_staff()
    AND (status = 'published' OR created_by = auth.uid())
  );

CREATE POLICY "questions: teacher write"
  ON public.questions FOR INSERT
  WITH CHECK (
    public.is_staff()
    AND (created_by = auth.uid() OR created_by IS NULL)
  );

CREATE POLICY "questions: teacher update own"
  ON public.questions FOR UPDATE
  USING  (public.is_staff() AND (created_by = auth.uid() OR public.is_admin()))
  WITH CHECK (public.is_staff());

CREATE POLICY "questions: teacher delete own"
  ON public.questions FOR DELETE
  USING  (public.is_staff() AND (created_by = auth.uid() OR public.is_admin()));

-- Students can read published questions (needed for quiz/practice).
CREATE POLICY "questions: student read published"
  ON public.questions FOR SELECT
  USING (
    public.my_student_id() IS NOT NULL
    AND status = 'published'
  );

-- ═══════════════════════════════════════════════════════════════════════════════
-- TABLE: staff_roles
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.staff_roles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "staff_roles: admin all"  ON public.staff_roles;
DROP POLICY IF EXISTS "staff_roles: self read"  ON public.staff_roles;
DROP POLICY IF EXISTS "staff_roles: staff read" ON public.staff_roles;

CREATE POLICY "staff_roles: admin all"
  ON public.staff_roles FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Staff can read all staff_roles (needed for tutor directory, cover mode, etc.)
CREATE POLICY "staff_roles: staff read"
  ON public.staff_roles FOR SELECT
  USING (public.is_staff());

-- Each staff member can update their own row (e.g. email sync)
CREATE POLICY "staff_roles: self update"
  ON public.staff_roles FOR UPDATE
  USING  (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- ═══════════════════════════════════════════════════════════════════════════════
-- TABLE: pending_tutors
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.pending_tutors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pending_tutors: admin all" ON public.pending_tutors;
DROP POLICY IF EXISTS "pending_tutors: anon insert" ON public.pending_tutors;

CREATE POLICY "pending_tutors: admin all"
  ON public.pending_tutors FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Unauthenticated users can submit applications.
CREATE POLICY "pending_tutors: anon insert"
  ON public.pending_tutors FOR INSERT
  WITH CHECK (true);

-- ═══════════════════════════════════════════════════════════════════════════════
-- TABLE: app_settings
-- Lock down: only admins can read; invite-code check goes through RPC.
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "app_settings: admin all" ON public.app_settings;
DROP POLICY IF EXISTS "app_settings: anon read" ON public.app_settings;

-- Drop any existing open-read policy (the security gap we're closing).
DO $$
DECLARE pol TEXT;
BEGIN
  FOR pol IN
    SELECT policyname FROM pg_policies
    WHERE tablename = 'app_settings' AND schemaname = 'public'
      AND policyname <> 'app_settings: admin all'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.app_settings', pol);
  END LOOP;
END $$;

CREATE POLICY "app_settings: admin all"
  ON public.app_settings FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ═══════════════════════════════════════════════════════════════════════════════
-- TABLE: parent_profiles
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.parent_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "parent_profiles: admin all"        ON public.parent_profiles;
DROP POLICY IF EXISTS "parent_profiles: staff select"     ON public.parent_profiles;
DROP POLICY IF EXISTS "parent_profiles: parent self read" ON public.parent_profiles;

CREATE POLICY "parent_profiles: admin all"
  ON public.parent_profiles FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "parent_profiles: staff select"
  ON public.parent_profiles FOR SELECT
  USING (public.is_staff());

CREATE POLICY "parent_profiles: staff write"
  ON public.parent_profiles FOR INSERT
  WITH CHECK (public.is_staff());

CREATE POLICY "parent_profiles: staff update"
  ON public.parent_profiles FOR UPDATE
  USING  (public.is_staff())
  WITH CHECK (public.is_staff());

CREATE POLICY "parent_profiles: parent self read"
  ON public.parent_profiles FOR SELECT
  USING (id = auth.uid());

-- ═══════════════════════════════════════════════════════════════════════════════
-- TABLE: tutor_student_enrollments
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.tutor_student_enrollments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tse: admin all"      ON public.tutor_student_enrollments;
DROP POLICY IF EXISTS "tse: tutor own"      ON public.tutor_student_enrollments;
DROP POLICY IF EXISTS "tse: student read"   ON public.tutor_student_enrollments;

CREATE POLICY "tse: admin all"
  ON public.tutor_student_enrollments FOR ALL
  USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "tse: tutor own"
  ON public.tutor_student_enrollments FOR ALL
  USING  (tutor_id = auth.uid() AND public.is_staff())
  WITH CHECK (tutor_id = auth.uid() AND public.is_staff());

CREATE POLICY "tse: student read"
  ON public.tutor_student_enrollments FOR SELECT
  USING (student_id = public.my_student_id());

-- ═══════════════════════════════════════════════════════════════════════════════
-- Ancillary tables referenced in the codebase — conservative policies
-- ═══════════════════════════════════════════════════════════════════════════════

-- flashcard_progress
ALTER TABLE public.flashcard_progress ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "fp: admin all"    ON public.flashcard_progress;
DROP POLICY IF EXISTS "fp: staff select" ON public.flashcard_progress;
DROP POLICY IF EXISTS "fp: student own"  ON public.flashcard_progress;
CREATE POLICY "fp: admin all"    ON public.flashcard_progress FOR ALL    USING (public.is_admin())    WITH CHECK (public.is_admin());
CREATE POLICY "fp: staff select" ON public.flashcard_progress FOR SELECT USING (public.is_staff());
CREATE POLICY "fp: student own"  ON public.flashcard_progress FOR ALL    USING (student_id = public.my_student_id()) WITH CHECK (student_id = public.my_student_id());

-- notifications
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "notif: staff all"    ON public.notifications;
DROP POLICY IF EXISTS "notif: student read" ON public.notifications;
CREATE POLICY "notif: staff all"    ON public.notifications FOR ALL    USING (public.is_staff()) WITH CHECK (public.is_staff());
CREATE POLICY "notif: student read" ON public.notifications FOR SELECT USING (student_id = public.my_student_id());

-- student_exams
ALTER TABLE public.student_exams ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "se: staff all"    ON public.student_exams;
DROP POLICY IF EXISTS "se: student read" ON public.student_exams;
CREATE POLICY "se: staff all"    ON public.student_exams FOR ALL    USING (public.is_staff()) WITH CHECK (public.is_staff());
CREATE POLICY "se: student read" ON public.student_exams FOR SELECT USING (student_id = public.my_student_id());

-- student_booklets
ALTER TABLE public.student_booklets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sb: staff all"    ON public.student_booklets;
DROP POLICY IF EXISTS "sb: student own"  ON public.student_booklets;
CREATE POLICY "sb: staff all"   ON public.student_booklets FOR ALL    USING (public.is_staff()) WITH CHECK (public.is_staff());
CREATE POLICY "sb: student own" ON public.student_booklets FOR ALL    USING (student_id = public.my_student_id()) WITH CHECK (student_id = public.my_student_id());

-- syllabus_coverage
ALTER TABLE public.syllabus_coverage ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "sc: staff all"    ON public.syllabus_coverage;
DROP POLICY IF EXISTS "sc: student read" ON public.syllabus_coverage;
CREATE POLICY "sc: staff all"    ON public.syllabus_coverage FOR ALL    USING (public.is_staff()) WITH CHECK (public.is_staff());
CREATE POLICY "sc: student read" ON public.syllabus_coverage FOR SELECT USING (student_id = public.my_student_id());

-- homework_assignments / homework_completions
ALTER TABLE public.homework_assignments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "ha: staff all"    ON public.homework_assignments;
DROP POLICY IF EXISTS "ha: student read" ON public.homework_assignments;
CREATE POLICY "ha: staff all"    ON public.homework_assignments FOR ALL    USING (public.is_staff()) WITH CHECK (public.is_staff());
CREATE POLICY "ha: student read" ON public.homework_assignments FOR SELECT USING (student_id = public.my_student_id() OR scope = 'class');

ALTER TABLE public.homework_completions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "hc: staff all"   ON public.homework_completions;
DROP POLICY IF EXISTS "hc: student own" ON public.homework_completions;
CREATE POLICY "hc: staff all"   ON public.homework_completions FOR ALL    USING (public.is_staff()) WITH CHECK (public.is_staff());
CREATE POLICY "hc: student own" ON public.homework_completions FOR ALL    USING (student_id = public.my_student_id()) WITH CHECK (student_id = public.my_student_id());

-- flashcards (read-only for students)
ALTER TABLE public.flashcards ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "fc: staff all"      ON public.flashcards;
DROP POLICY IF EXISTS "fc: authed read"    ON public.flashcards;
CREATE POLICY "fc: staff all"   ON public.flashcards FOR ALL    USING (public.is_staff()) WITH CHECK (public.is_staff());
CREATE POLICY "fc: authed read" ON public.flashcards FOR SELECT USING (auth.uid() IS NOT NULL);
