-- Migration: add parent_contact to profiles
-- Run once in Supabase SQL Editor.
ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS parent_contact text;
