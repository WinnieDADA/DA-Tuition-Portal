# DA Tuition Portal — AI Question Generation Prompt Guide

This document describes the exact rules the AI (Gemini) must follow when generating
or parameterising questions. These rules are embedded verbatim in both Edge Functions:
- `supabase/functions/generate-questions/index.ts`
- `supabase/functions/parameterize-question/index.ts`

Keep this document in sync with those files whenever either is changed.

---

## How the rendering pipeline works

The portal renders question templates using a custom pipeline:

1. `template` text is split on `$...$` and `$$...$$` delimiters.
2. Segments inside delimiters are rendered as typeset math via **KaTeX** (`katex.renderToString`).
3. Segments outside delimiters are rendered as plain text (with `{{var}}` placeholders substituted).

This means **every mathematical expression must appear exactly once**, wrapped in `$...$` or `$$...$$`.
Writing the same expression as LaTeX AND as plain text produces doubled output:

```
WRONG template:  "...equation $$\frac{dy}{dx} = ky$$dydx = ky with..."
                                ↑ KaTeX renders this  ↑ plain text dupe also appears
RENDERED:        "...equation  dy/dx = ky  dydx = ky with..."   ← two copies

RIGHT template:  "...equation $$\frac{dy}{dx} = ky$$ with..."
RENDERED:        "...equation  dy/dx = ky  with..."             ← one clean copy
```

Similarly, single variables must not be written twice:
```
WRONG:  "velocity $v$v in terms of time $t$t"   → renders as "velocity vv in terms of time tt"
RIGHT:  "velocity $v$ in terms of time $t$"     → renders as "velocity v in terms of time t"
```

---

## LaTeX escaping rules

All LaTeX in JSON fields must use **double backslash** (`\\`), because JSON consumes one level
of escaping. The rendering pipeline then uses the remaining single backslash for LaTeX.

| What you want | Write in JSON |
|---|---|
| `\frac{a}{b}` | `\\frac{a}{b}` |
| `\sqrt{x}` | `\\sqrt{x}` |
| `\pi` | `\\pi` |
| `\cos^2(y)` | `\\cos^2(y)` |
| `\vec{v}` | `\\vec{v}` |

In backtick template literals (logic/dists formulas), the same rule applies:

```json
"logic": "`\\frac{${a * b}}{${c}}`"
```

---

## Template field rules

### 1. LaTeX delimiters
- Inline math: `$...$`
- Display (block) math: `$$...$$`
- NEVER use bare LaTeX commands outside delimiters in the template.

### 2. Variable placeholders
- Use `{{varName}}` for values that vary each attempt.
- Use `{{expression}}` for computed values shown in the question text (e.g. `{{r * theta}}`).
- NEVER use `${varName}` in the template — that syntax is only for `logic`/`dists`.
- When a placeholder is inside a LaTeX command argument, keep the command braces separate.
  - WRONG: `$v = \sqrt{{{a}}}$` because the placeholder consumes the `\sqrt{...}` braces and becomes `\sqrta`.
  - RIGHT: `$v = \sqrt{ {{a}} }$` for a generated coefficient.
  - RIGHT: `$v = \sqrt{a}$` when `a` is a symbolic letter, not a generated value.

### 3. No plain-text duplicates (most common AI mistake)
NEVER write a LaTeX expression AND the same expression as plain text:
```
WRONG: "$$\frac{dy}{dx} = 3\cos^2(y)$$dxdy = 3 cos2(y)"
RIGHT: "$$\frac{dy}{dx} = 3\cos^2(y)$$"

WRONG: "in the form $f(x)$f(x) such that"
RIGHT: "in the form $f(x)$ such that"
```

### 4. Currency
- Write dollar amounts as `\$50`, never bare `$50`.
- A bare `$` before a digit is parsed as a LaTeX delimiter.

### 5. Line breaks
- Use `\n` (JSON escape) for step separators, never `\\`.

### 6. Derivative notation
- Never write `d^2x`, `dt^2`, or `dx^2` when you mean second derivatives. KaTeX reads `d^2x` as `d^{2x}`.
- Use explicit exponent braces on the differential operator:
```
WRONG: `$$\frac{d^2x}{dt^2} = -{{a}}e^{-2x}$$`
RIGHT: `$$\frac{d^{2}x}{dt^{2}} = -{{a}}e^{-2x}$$`
```

---

## Logic / Dists formula rules

All `logic` and `dists[].formula` values must be **backtick template literals**:

```
"`${a * b}x^{${b - 1}}`"
"`\\frac{${2 * b}}{${a - 1}}`"
"`No — the sum is irrational`"
```

### Allowed inside `${ }`:
- Arithmetic: `+`, `-`, `*`, `/`, `**`
- Math functions: `Math.sqrt`, `Math.abs`, `Math.pow`, `Math.floor`, `Math.ceil`,
  `Math.round`, `Math.log`, `Math.sin`, `Math.cos`, `Math.tan`
- Single-letter variable names defined in `vars`
- `.toFixed(n)` applied to the whole expression: `${(a / b).toFixed(2)}`

### Forbidden inside `${ }`:
- `function` declarations
- `let` / `const` / `var`
- `if` / `else` / `while` / `for`
- `return` statements
- Ternary `? :` operators
- Block braces `{ ... }`
- Nested `${ }` inside `${ }`

### Fraction answers
Write the fraction inline with both numerator and denominator in braces. Do NOT write a GCD simplification function:
```
WRONG: "`function gcd(x,y){...} let n = ...`"   ← BROKEN
RIGHT: "`\\frac{${2 * b}}{${a * c - 1}}`"        ← correct, checker accepts equivalents
```

Never attach interpolation directly to a LaTeX command:
```
WRONG: "`\\frac${a}{x} + ${b}`"        ← becomes \frac3{x}; KaTeX treats 3 as the numerator token
RIGHT: "`\\frac{${a}}{x} + ${b}`"

WRONG: "`\\frac${a}{\\ln(x^2)} + ${b}`"
RIGHT: "`\\frac{${a}}{\\ln(x^2)} + ${b}`"
```

Use LaTeX function commands for named functions:
```
WRONG: "`3ln(x^2) + 1`"
RIGHT: "`3\\ln(x^2) + 1`"
```

---

## Source-guided generation

When uploaded booklets, pasted extracts, previous questions, lesson notes, or past paper snippets are provided to the generator:

- Use them as a scope boundary for style, notation, and expected techniques.
- Do not copy source questions verbatim.
- Do not introduce later-year methods unless the selected topic is that later topic.
- If the source and selected folder disagree, keep the generated question inside the selected year/topic/subtopic.
- Run a final QA check before returning JSON: in-scope, correct difficulty, solvable from given information, distinct answers/distractors, and aligned to selected sources.

## Variable naming rules

Variable names in `vars` must be **single lowercase letters** from:
```
a  b  c  d  f  g  h  k  m  n  p  q  r  s  t
```

Never use:
- Multi-character names: `rate`, `base`, `speed`, `coeff`, `x0`, `p1`, etc.
- Reserved letters: `e` (Euler's number), `i` (imaginary unit), `j`, `l`, `o`, `x`, `y`, `z`

The **exact same letter** must appear consistently in `vars`, `template` (`{{letter}}`),
`logic`, and all `dists[].formula` entries.

---

## Question archetypes

### Archetype 1 — Parametric
Numbers in the question vary each attempt.

```json
{
  "title": "Differentiate a power function",
  "template": "Find $f'(x)$ if $f(x) = {{a}}x^{{b}}$.",
  "vars": [
    {"name": "a", "min": 2, "max": 9, "step": 1},
    {"name": "b", "min": 2, "max": 6, "step": 1}
  ],
  "logic":       "`${a * b}x^{${b - 1}}`",
  "distractors": [
    "`${a}x^{${b - 1}}`",
    "`${a * b}x^{${b}}`",
    "`${a + b}x^{${b - 1}}`"
  ]
}
```

### Archetype 2 — Conceptual
Answers are explanatory sentences, not computed values.

```json
{
  "title": "Classify sum of two irrationals",
  "template": "A student claims $\\sqrt{2} + \\sqrt{3}$ is rational because both terms are square roots. Is the student correct?",
  "vars": [],
  "logic":       "`No — the sum of two irrational numbers is irrational here, and the student's reasoning is flawed`",
  "distractors": [
    "`Yes — adding two irrational numbers always gives a rational result`",
    "`Yes — square roots always combine to form rational numbers`",
    "`No — but only because \\sqrt{2} and \\sqrt{3} have different radicands`"
  ]
}
```

---

## Common AI mistakes (do not repeat these)

| Mistake | Fix |
|---|---|
| Plain-text after LaTeX: `$$\frac{dy}{dx}$$dydx = …` | Remove plain text: `$$\frac{dy}{dx}$$` |
| Variable doubled: `$v$v`, `$t$t` | Single occurrence: `$v$`, `$t$` |
| `${varName}` in template | Use `{{varName}}` in template |
| `${{varName}}$` in template | Put `{{varName}}` outside `$...$` |
| `\sqrt{{{a}}}` | Keep command braces: `\sqrt{ {{a}} }`, or use symbolic `\sqrt{a}` |
| `\frac{d^2x}{dt^2}` | Use `\frac{d^{2}x}{dt^{2}}` |
| `\frac${a}{x}` or `\frac3{x}` | Use `\frac{${a}}{x}` or `\frac{3}{x}` |
| `ln(x)` in LaTeX | Use `\ln(x)` |
| Multi-char var name: `"rate"` | Single letter: `"r"` |
| `function gcd(…)` in logic | Write fraction directly: `\\frac{${a}}{${b}}` |
| `let x = …` in logic | Not allowed — arithmetic only |
| `if/else` in logic | Not allowed — pick one literal answer |
| Missing backtick wrapper on logic | Wrap: `` `${a * b}` `` |
| Outer `$…$` on logic/dists | Strip delimiters: `\\frac{…}` not `$\\frac{…}$` |
| `\\\\frac` (4 backslashes) in template | Use `\\frac` (2 backslashes) in template |
| Bare `$50` (currency) | Escape: `\$50` |
| `\\` step separator | Use `\n` instead |
