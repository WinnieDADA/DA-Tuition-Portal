-- Add level column to booklets for Year 11/12 course differentiation
-- e.g. "Standard", "Advanced", "Extension 1", "Extension 2"
ALTER TABLE booklets ADD COLUMN IF NOT EXISTS level text;
