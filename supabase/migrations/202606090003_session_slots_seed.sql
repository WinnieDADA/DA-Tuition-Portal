-- Add the 6 canonical weekday slots that were missing from the initial seed.
-- Full intended list: Tue-Fri (5-7, 7-9), Sat (9-11, 11-1, 2-4, 4-6), Sun (10-12, 1-3, 3-5, 5-7).
-- Sat 12-2 is retained because 10 student profiles currently reference it.

INSERT INTO public.session_slots (session_time, display_order) VALUES
  ('Tue 5-7', 205),
  ('Tue 7-9', 207),
  ('Wed 5-7', 305),
  ('Thu 5-7', 405),
  ('Thu 7-9', 407),
  ('Fri 5-7', 505)
ON CONFLICT DO NOTHING;
