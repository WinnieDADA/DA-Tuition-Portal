-- ── Exam difficulty presets ────────────────────────────────────────────────────
-- Per-tutor saved difficulty distributions for live exams.
-- Built-in presets are hardcoded in ExamHall.jsx and never stored here.

CREATE TABLE IF NOT EXISTS exam_difficulty_presets (
  id                uuid        DEFAULT gen_random_uuid() PRIMARY KEY,
  tutor_id          uuid        NOT NULL,
  name              text        NOT NULL,
  total_questions   int         NOT NULL DEFAULT 10,
  distribution      jsonb       NOT NULL DEFAULT '{}',
  created_at        timestamptz DEFAULT now()
);

ALTER TABLE exam_difficulty_presets ENABLE ROW LEVEL SECURITY;

-- Each tutor can only see and manage their own presets
CREATE POLICY "Tutors manage own presets"
  ON exam_difficulty_presets
  FOR ALL
  USING  (tutor_id = auth.uid())
  WITH CHECK (tutor_id = auth.uid());

-- ── Add difficulty_distribution to live_exams ──────────────────────────────────
-- Stores the active distribution when an exam is started with a difficulty preset.
-- NULL means random question selection (existing behaviour).

ALTER TABLE live_exams
  ADD COLUMN IF NOT EXISTS difficulty_distribution jsonb;
