-- ── find_broken_latex.sql ──────────────────────────────────────────────────
-- Run this in the Supabase SQL Editor to find questions with malformed LaTeX.
-- The symptom is options / templates showing red \fracdydx text in KaTeX.
-- The cause: a formula stored without braces, e.g. \fracdydx instead of \frac{dy}{dx}.
--
-- STEP 1 — Find the broken questions
-- ------------------------------------
SELECT
  id,
  title,
  subtopic,
  logic,
  dists::text   AS dists_raw,
  template
FROM questions
WHERE
  -- bare command run-together (e.g. \fracdydx, \fracd^2ydx^2)
  logic        ~* '[\\]frac[a-z]'
  OR logic     ~* '[\\]frac[0-9]'
  OR dists::text ~* '[\\\\]frac[a-z]'
  OR dists::text ~* '[\\\\]frac[0-9]'
  OR template  ~* '[\\]frac[a-z0-9]'
ORDER BY subtopic, id;


-- ── STEP 2 — After reviewing the results above, fix each broken formula ──────
-- Replace the examples below with the actual IDs and correct values you see.
--
-- Example: if question 42 has logic = '"\fracdydx"' it should be '\frac{dy}{dx}'
--
-- UPDATE questions
-- SET logic = '"`\\\\frac{d}{dx}`"'
-- WHERE id = 42;
--
-- For dists (a JSONB array), use jsonb_set or a full replacement.
-- Example: question 43 has one distractor formula = '\fracd^2ydx^2'
--
-- UPDATE questions
-- SET dists = '[{"desc":"...", "formula":"`\\\\frac{d^2y}{dx^2}`"}]'::jsonb
-- WHERE id = 43;
--
-- Correct backtick-template syntax for LaTeX formulas with no variable parts:
--   `\\\\frac{dy}{dx}`     → renders as \frac{dy}{dx}
--   `\\\\frac{d^2y}{dx^2}` → renders as \frac{d^2y}{dx^2}
--
-- Alternatively, store as a JSON-quoted string (no backticks) — also works:
--   "\\frac{dy}{dx}"     ← note: double-backslash inside JSON quotes
