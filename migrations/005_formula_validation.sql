-- ============================================================
-- 005_formula_validation.sql
-- PURPOSE : Server-side validation of question formulas before
--           they are stored, preventing stored-XSS via new Function().
-- ============================================================

-- ── 1. Validator function ─────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.validate_question_formula(p_formula text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  -- Dangerous substrings (JS code injection vectors)
  banned_substrings text[] := ARRAY[
    'Function', 'eval(', 'import(', 'require(', 'globalThis',
    'window.', 'document.', 'localStorage', 'sessionStorage',
    'fetch(', 'XMLHttpRequest', 'WebSocket', 'new Worker',
    'postMessage', 'parent.', 'top.', 'self.', 'process.',
    'child_process', '__proto__', 'constructor', 'prototype',
    '<script', 'javascript:', 'data:text'
  ];
  sub text;
BEGIN
  -- NULL / empty formulas are valid (optional fields)
  IF p_formula IS NULL OR TRIM(p_formula) = '' THEN
    RETURN true;
  END IF;

  -- Check for banned substrings (case-sensitive where it matters)
  FOREACH sub IN ARRAY banned_substrings LOOP
    IF POSITION(sub IN p_formula) > 0 THEN
      RAISE EXCEPTION 'Formula contains forbidden pattern: %', sub;
    END IF;
  END LOOP;

  -- Allowlist: backtick templates, JS arithmetic, LaTeX math, common math functions.
  -- Rejects control characters and other unexpected chars.
  -- Allowed: A-Z a-z 0-9 _ + - * / ( ) . , $ { } \ ^ < > = ! & | ? : ' " ` [ ] space tab newline
  IF p_formula ~ E'[^\x09\x0A\x0D\x20-\x7E]' THEN
    RAISE EXCEPTION 'Formula contains non-ASCII or control characters';
  END IF;

  RETURN true;
END;
$$;

-- ── 2. Trigger function ───────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.trig_validate_question_formula()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  dist jsonb;
BEGIN
  -- Validate the logic formula
  PERFORM public.validate_question_formula(NEW.logic);

  -- Validate each distractor formula
  IF NEW.dists IS NOT NULL AND jsonb_array_length(NEW.dists) > 0 THEN
    FOR dist IN SELECT * FROM jsonb_array_elements(NEW.dists) LOOP
      PERFORM public.validate_question_formula(dist ->> 'formula');
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;

-- ── 3. Attach trigger to questions ───────────────────────────────────────────

DROP TRIGGER IF EXISTS validate_formulas_before_write ON public.questions;

CREATE TRIGGER validate_formulas_before_write
  BEFORE INSERT OR UPDATE ON public.questions
  FOR EACH ROW EXECUTE FUNCTION public.trig_validate_question_formula();
