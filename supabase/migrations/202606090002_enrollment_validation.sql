-- Enrollment validation trigger on class_records.
-- Before a row is inserted or updated with present=TRUE, confirms the student
-- is either (a) permanently enrolled in that tutor's session slot, or
-- (b) has an active/approved walk-in session_enrollment for that date.
-- Admins bypass the check so they can make manual corrections.
-- Records with no tutor_id (legacy admin entries) are also bypassed.

CREATE OR REPLACE FUNCTION public.validate_class_record_enrollment()
RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  -- Only enforce when marking a student present
  IF NEW.present IS NOT TRUE THEN
    RETURN NEW;
  END IF;

  -- Admins can mark any student present (corrections, imports, etc.)
  IF public.is_admin() THEN
    RETURN NEW;
  END IF;

  -- Legacy/admin-created records with no tutor scoping are allowed through
  IF NEW.tutor_id IS NULL OR NEW.tutor_id = '' THEN
    RETURN NEW;
  END IF;

  -- (a) Permanent enrollment: student must be on this tutor's roster
  --     AND enrolled specifically in this session time slot
  IF EXISTS (
    SELECT 1 FROM public.tutor_student_enrollments
    WHERE tutor_id    = NEW.tutor_id
      AND student_id  = NEW.student_id
      AND session_time = NEW.session_time
  ) THEN
    RETURN NEW;
  END IF;

  -- (b) Walk-in: tutor added this student for the specific session date
  IF EXISTS (
    SELECT 1 FROM public.session_enrollments
    WHERE tutor_id::text = NEW.tutor_id
      AND student_id     = NEW.student_id
      AND session_date   = NEW.date
      AND status IN ('active', 'approved')
  ) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION
    'Student % is not enrolled in session "%" with this tutor. '
    'Add them as a walk-in first.',
    NEW.student_id, NEW.session_time
  USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS class_records_enrollment_check ON public.class_records;
CREATE TRIGGER class_records_enrollment_check
  BEFORE INSERT OR UPDATE ON public.class_records
  FOR EACH ROW EXECUTE FUNCTION public.validate_class_record_enrollment();
