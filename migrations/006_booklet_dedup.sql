-- migrations/006_booklet_dedup.sql
-- Adds file-level metadata columns for duplicate detection.
--
-- file_hash  : SHA-256 hex string of the raw PDF bytes (computed client-side).
--              A unique partial index means the DB itself will reject an exact
--              byte-for-byte duplicate even if the UI check is bypassed.
-- file_size  : File size in bytes — useful secondary signal alongside hash.
--
-- pg_trgm is enabled so a future server-side fuzzy-name search (similarity())
-- can be run if needed without a separate migration.

-- Enable trigram extension (no-op if already enabled; safe to run again)
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- New columns — both nullable so existing rows are unaffected
ALTER TABLE public.booklets
  ADD COLUMN IF NOT EXISTS file_hash TEXT,
  ADD COLUMN IF NOT EXISTS file_size BIGINT;

-- Unique constraint on file_hash, but only for rows that actually have one.
-- This prevents a second identical PDF from landing even if the client-side
-- check is somehow skipped.
CREATE UNIQUE INDEX IF NOT EXISTS booklets_file_hash_unique
  ON public.booklets (file_hash)
  WHERE file_hash IS NOT NULL;

-- Optional: GIN trigram index on name for fast server-side similarity queries.
CREATE INDEX IF NOT EXISTS booklets_name_trgm_idx
  ON public.booklets
  USING GIN (name gin_trgm_ops);
