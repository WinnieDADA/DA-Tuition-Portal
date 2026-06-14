-- ============================================================
-- add_booklet_category.sql
-- Splits the booklets table into Teaching vs Exam Prep.
-- Safe to run multiple times.
-- ============================================================

-- Add category column (defaults to 'teaching' so existing booklets stay as-is)
ALTER TABLE public.booklets
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'teaching';

-- Enforce valid values
ALTER TABLE public.booklets
  DROP CONSTRAINT IF EXISTS booklets_category_check;

ALTER TABLE public.booklets
  ADD CONSTRAINT booklets_category_check
    CHECK (category IN ('teaching', 'exam_prep'));

-- Index for fast tab filtering
CREATE INDEX IF NOT EXISTS booklets_category_idx ON public.booklets (category);
