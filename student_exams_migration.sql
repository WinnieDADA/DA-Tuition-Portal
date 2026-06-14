-- Run this in the Supabase SQL editor

create table if not exists student_exams (
  id          uuid primary key default gen_random_uuid(),
  student_id  text not null references profiles(student_id) on delete cascade,
  exam_name   text not null,
  exam_date   date not null,
  subject     text,
  notes       text,
  created_at  timestamptz default now()
);

-- Index for fast per-student lookups
create index if not exists student_exams_student_id_idx on student_exams(student_id);

-- Index for fast date range queries (used by dashboard + calendar)
create index if not exists student_exams_date_idx on student_exams(exam_date);

-- RLS: allow authenticated users to read/write (same pattern as other tables)
alter table student_exams enable row level security;

create policy "Allow all for authenticated" on student_exams
  for all using (auth.role() = 'authenticated');
