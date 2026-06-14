-- ── Academic Intervention System ────────────────────────────────────────────
-- Run this in Supabase → SQL Editor

-- 1. Interventions table
CREATE TABLE IF NOT EXISTS interventions (
  id            uuid        DEFAULT gen_random_uuid() PRIMARY KEY,
  student_id    text        NOT NULL REFERENCES profiles(student_id) ON DELETE CASCADE,
  tutor_id      uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  trigger_type  text        NOT NULL DEFAULT 'manual',
  trigger_data  jsonb       NOT NULL DEFAULT '{}',
  status        text        NOT NULL DEFAULT 'open',
  goals         jsonb       NOT NULL DEFAULT '[]',
  review_date   date,
  notes         text,
  outcome_notes text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  resolved_at   timestamptz,
  created_by    uuid        REFERENCES auth.users(id) ON DELETE SET NULL,

  CONSTRAINT interventions_status_check
    CHECK (status IN ('open', 'in_progress', 'resolved')),
  CONSTRAINT interventions_trigger_check
    CHECK (trigger_type IN ('low_accuracy', 'inactive', 'manual'))
);

-- 2. Intervention actions table
CREATE TABLE IF NOT EXISTS intervention_actions (
  id               uuid        DEFAULT gen_random_uuid() PRIMARY KEY,
  intervention_id  uuid        NOT NULL REFERENCES interventions(id) ON DELETE CASCADE,
  description      text        NOT NULL,
  completed        boolean     NOT NULL DEFAULT false,
  completed_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- 3. Indexes
CREATE INDEX IF NOT EXISTS interventions_student_id_idx ON interventions(student_id);
CREATE INDEX IF NOT EXISTS interventions_tutor_id_idx   ON interventions(tutor_id);
CREATE INDEX IF NOT EXISTS interventions_status_idx     ON interventions(status);
CREATE INDEX IF NOT EXISTS interventions_trigger_data_gin_idx ON interventions USING gin(trigger_data);
CREATE INDEX IF NOT EXISTS intervention_actions_ivn_idx ON intervention_actions(intervention_id);

-- Prevent duplicate open interventions for the same student/tutor/trigger.
-- Resolved interventions are kept as history and do not block future support.
CREATE UNIQUE INDEX IF NOT EXISTS interventions_open_unique_idx
  ON interventions (
    student_id,
    COALESCE(tutor_id, '00000000-0000-0000-0000-000000000000'::uuid),
    trigger_type
  )
  WHERE status <> 'resolved';

-- 4. RLS
ALTER TABLE interventions        ENABLE ROW LEVEL SECURITY;
ALTER TABLE intervention_actions ENABLE ROW LEVEL SECURITY;

-- Authenticated users can read and write (app layer scopes by tutor_id)
DROP POLICY IF EXISTS "Authenticated users manage interventions" ON interventions;
CREATE POLICY "Authenticated users manage interventions"
  ON interventions FOR ALL TO authenticated
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Authenticated users manage intervention actions" ON intervention_actions;
CREATE POLICY "Authenticated users manage intervention actions"
  ON intervention_actions FOR ALL TO authenticated
  USING (true) WITH CHECK (true);
