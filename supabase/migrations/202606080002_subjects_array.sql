-- Add multi-subject support to staff_roles
ALTER TABLE staff_roles
  ADD COLUMN IF NOT EXISTS subjects text[] DEFAULT '{}';

-- Migrate any existing single-subject values into the new array
UPDATE staff_roles
SET    subjects = ARRAY[subject]
WHERE  subject IS NOT NULL
  AND  subject <> ''
  AND  (subjects IS NULL OR subjects = '{}');
