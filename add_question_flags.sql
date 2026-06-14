-- Migration: add flagged column to questions
-- Run once in Supabase SQL Editor.
ALTER TABLE questions
  ADD COLUMN IF NOT EXISTS flagged boolean NOT NULL DEFAULT false;
