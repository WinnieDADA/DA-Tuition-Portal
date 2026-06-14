CREATE TABLE IF NOT EXISTS public.school_result_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id text NOT NULL REFERENCES public.profiles(student_id) ON DELETE CASCADE,
  title text NOT NULL,
  subject text,
  percentage numeric(5,2) NOT NULL CHECK (percentage >= 0 AND percentage <= 100),
  file_path text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewer_note text,
  approved_by uuid REFERENCES auth.users(id),
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS school_result_evidence_student_idx
  ON public.school_result_evidence(student_id, created_at DESC);

CREATE INDEX IF NOT EXISTS school_result_evidence_status_idx
  ON public.school_result_evidence(status);

ALTER TABLE public.school_result_evidence ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Students can view own school evidence" ON public.school_result_evidence;
CREATE POLICY "Students can view own school evidence"
  ON public.school_result_evidence
  FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.student_id = school_result_evidence.student_id
      AND p.auth_user_id = auth.uid()
  ) OR EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.student_id = school_result_evidence.student_id
      AND p.tutor_id = auth.uid()
  ) OR EXISTS (
    SELECT 1 FROM public.staff_roles sr
    WHERE sr.id = auth.uid()
      AND sr.role IN ('admin', 'teacher')
  ));

DROP POLICY IF EXISTS "Students can submit own school evidence" ON public.school_result_evidence;
CREATE POLICY "Students can submit own school evidence"
  ON public.school_result_evidence
  FOR INSERT
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.student_id = school_result_evidence.student_id
      AND p.auth_user_id = auth.uid()
  ));

DROP POLICY IF EXISTS "Staff can review school evidence" ON public.school_result_evidence;
CREATE POLICY "Staff can review school evidence"
  ON public.school_result_evidence
  FOR UPDATE
  USING (EXISTS (
    SELECT 1 FROM public.staff_roles sr
    WHERE sr.id = auth.uid()
      AND sr.role IN ('admin', 'teacher')
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.staff_roles sr
    WHERE sr.id = auth.uid()
      AND sr.role IN ('admin', 'teacher')
  ));

INSERT INTO storage.buckets (id, name, public)
VALUES ('exam-evidence', 'exam-evidence', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Students upload own exam evidence files" ON storage.objects;
CREATE POLICY "Students upload own exam evidence files"
  ON storage.objects
  FOR INSERT
  WITH CHECK (
    bucket_id = 'exam-evidence'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.student_id = (storage.foldername(name))[1]
        AND p.auth_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Students and staff read exam evidence files" ON storage.objects;
CREATE POLICY "Students and staff read exam evidence files"
  ON storage.objects
  FOR SELECT
  USING (
    bucket_id = 'exam-evidence'
    AND (
      EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.student_id = (storage.foldername(name))[1]
          AND p.auth_user_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.staff_roles sr
        WHERE sr.id = auth.uid()
          AND sr.role IN ('admin', 'teacher')
      )
    )
  );
