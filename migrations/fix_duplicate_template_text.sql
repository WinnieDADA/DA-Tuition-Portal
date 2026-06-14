-- ── fix_duplicate_template_text.sql ─────────────────────────────────────────
-- These two AI-generated questions have templates where every LaTeX block is
-- immediately followed by a plain-text duplicate of the same expression.
-- e.g.  $$\frac{dy}{dx} = 3\cos^2(y)$$dxdy = 3 cos2(y)
-- This SQL removes the duplicates so only the LaTeX version remains.
--
-- HOW TO USE
--   1. Run the SELECT block first to verify the titles match and review the
--      current template text before making any changes.
--   2. Run each UPDATE individually and confirm 1 row was affected each time.
-- ─────────────────────────────────────────────────────────────────────────────

-- STEP 1 ── Verify the rows exist and inspect the current templates ───────────
SELECT id, title, template
FROM questions
WHERE title IN (
  'Separation of Variables with Trigonometry',
  'Kinematics: Velocity as a Function of Time'
)
ORDER BY title;


-- STEP 2 ── Fix "Separation of Variables with Trigonometry" ──────────────────
-- Bad template had LaTeX blocks followed by plain-text repeats:
--   $$\frac{dy}{dx}…$$  →  dxdy = 3 cos2(y)         (plain-text dupe)
--   $y(0)=\frac{\pi}{4}$  →  y(0) = 4π               (plain-text dupe)
--   $f(x)$f(x)                                        (variable dupe)
--   $\tan(y)=f(x)$tan(y) = f(x)                       (expression dupe)
UPDATE questions
SET template =
  'Solve the differential equation $$\frac{dy}{dx} = 3\cos^2(y)$$ with the '
  'initial condition $y(0) = \frac{\pi}{4}$. '
  'Express your answer in the form $f(x)$ such that $\tan(y) = f(x)$.'
WHERE title = 'Separation of Variables with Trigonometry';


-- STEP 3 ── Fix "Kinematics: Velocity as a Function of Time" ─────────────────
-- Bad template had:
--   $\frac{dv}{dt} = -2v$  →  dtdv = −2v             (plain-text dupe)
--   $v$v   $t$t                                       (variable dupes)
--   Initial velocity shown as "3030" (likely {{a}}{{a}} or "$30$30")
--
-- Adjust {{a}} below if the question uses a fixed value instead of a variable.
-- If the initial velocity is always 30 m/s, replace {{a}} with 30.
UPDATE questions
SET template =
  'A particle moves in a straight line experiencing a retardation proportional '
  'to its velocity, given by the differential equation $\frac{dv}{dt} = -2v$. '
  'If its initial velocity is {{a}} m/s, write the explicit expression for '
  'velocity $v$ in terms of time $t$.'
WHERE title = 'Kinematics: Velocity as a Function of Time';


-- STEP 4 ── Verify the fixes ──────────────────────────────────────────────────
SELECT id, title, template
FROM questions
WHERE title IN (
  'Separation of Variables with Trigonometry',
  'Kinematics: Velocity as a Function of Time'
)
ORDER BY title;
