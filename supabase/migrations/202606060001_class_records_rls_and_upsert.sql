-- Normalize legacy NULL tutor_id rows so the unique constraint below can cover them
UPDATE public.class_records SET tutor_id = '' WHERE tutor_id IS NULL;

-- Add natural-key unique constraint to enable safe upsert (eliminates delete-then-insert)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'class_records_natural_key'
      AND conrelid = 'public.class_records'::regclass
  ) THEN
    ALTER TABLE public.class_records
      ADD CONSTRAINT class_records_natural_key
      UNIQUE (student_id, session_time, date, tutor_id);
  END IF;
END $$;

-- Enable RLS
ALTER TABLE public.class_records ENABLE ROW LEVEL SECURITY;

-- Drop old broad policies
DROP POLICY IF EXISTS "Staff can manage class records" ON public.class_records;
DROP POLICY IF EXISTS "Tutors can manage class records"  ON public.class_records;
DROP POLICY IF EXISTS "class_records: staff select own"  ON public.class_records;
DROP POLICY IF EXISTS "class_records: staff write own"   ON public.class_records;

-- SELECT: tutor sees own rows; admin sees all
CREATE POLICY "class_records: staff select own"
  ON public.class_records
  FOR SELECT
  USING (
    tutor_id = auth.uid()::text
    OR EXISTS (
      SELECT 1 FROM public.staff_roles sr
      WHERE sr.id = auth.uid() AND sr.role = 'admin'
    )
  );

-- ALL (insert/update/delete): WITH CHECK mirrors USING so a tutor cannot
-- write records scoped to another tutor even with a crafted payload.
CREATE POLICY "class_records: staff write own"
  ON public.class_records
  FOR ALL
  USING (
    tutor_id = auth.uid()::text
    OR EXISTS (
      SELECT 1 FROM public.staff_roles sr
      WHERE sr.id = auth.uid() AND sr.role = 'admin'
    )
  )
  WITH CHECK (
    tutor_id = auth.uid()::text
    OR EXISTS (
      SELECT 1 FROM public.staff_roles sr
      WHERE sr.id = auth.uid() AND sr.role = 'admin'
    )
  );
