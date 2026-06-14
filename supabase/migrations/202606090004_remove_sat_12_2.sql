-- Sat 12-2 was not a canonical session slot.
-- Move the 10 affected students (profiles, enrollments, records) to Sat 11-1, then drop the slot.

UPDATE public.profiles                  SET session_time = 'Sat 11-1' WHERE session_time = 'Sat 12-2';
UPDATE public.class_records             SET session_time = 'Sat 11-1' WHERE session_time = 'Sat 12-2';
UPDATE public.tutor_student_enrollments SET session_time = 'Sat 11-1' WHERE session_time = 'Sat 12-2';
DELETE FROM public.session_slots WHERE session_time = 'Sat 12-2';
