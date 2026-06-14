-- Structured graph specifications for reusable question-bank visuals.
alter table public.questions
  add column if not exists visual jsonb;
