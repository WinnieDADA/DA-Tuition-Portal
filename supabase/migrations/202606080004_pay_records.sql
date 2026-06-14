-- Pay records: tuition rates table and pay_status on class_records

-- ── tuition_rates ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.tuition_rates (
  year_group    text            PRIMARY KEY,
  rate_per_hour numeric(10, 2)  NOT NULL DEFAULT 0 CHECK (rate_per_hour >= 0),
  created_at    timestamptz     NOT NULL DEFAULT now(),
  updated_at    timestamptz     NOT NULL DEFAULT now()
);

ALTER TABLE public.tuition_rates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tuition_rates: admin"      ON public.tuition_rates;
DROP POLICY IF EXISTS "tuition_rates: staff read" ON public.tuition_rates;

CREATE POLICY "tuition_rates: admin"
  ON public.tuition_rates FOR ALL
  USING  (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "tuition_rates: staff read"
  ON public.tuition_rates FOR SELECT
  USING (public.is_staff());

-- Default rates (seeded; admin can update via the Pay Records view)
INSERT INTO public.tuition_rates (year_group, rate_per_hour) VALUES
  ('Year 7',  25.00),
  ('Year 8',  25.00),
  ('Year 9',  25.00),
  ('Year 10', 25.00),
  ('Year 11', 35.00),
  ('Year 12', 35.00)
ON CONFLICT (year_group) DO NOTHING;

-- ── pay_status on class_records ───────────────────────────────────────────────

ALTER TABLE public.class_records
  ADD COLUMN IF NOT EXISTS pay_status text NOT NULL DEFAULT 'pending'
  CHECK (pay_status IN ('pending', 'approved', 'paid'));
