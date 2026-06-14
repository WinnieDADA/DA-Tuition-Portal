/**
 * checkAnswer.js — shared answer-equivalence checker for DA Tuition Portal.
 *
 * Single export: checkAnswer({ studentAnswer, question, gen })
 * Returns: { correct: boolean, reason: "mc" | "numeric" | "alternate" | "none" }
 *
 * For Multiple choice: string comparison only.
 * For Short answer (numeric mode):
 *   1. Evaluate the correct answer via question.logic + gen.
 *   2. Normalise the student's LaTeX string.
 *   3. Parse to number; compare with tolerance.
 *   4. If parse fails, string-compare against accepted_alternates.
 *
 * Pure JS — no browser APIs — fully testable with vitest/jest.
 */

import * as math from "mathjs";
import { evalFormula, evalJSExpr } from "./evalFormula.js";

// ── LaTeX → number parser ─────────────────────────────────────────────────────

/**
 * Find the index of the closing brace matching the opening brace at `openIdx`.
 * Returns -1 if not found.
 */
function matchingBrace(s, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < s.length; i++) {
    if      (s[i] === '{') depth++;
    else if (s[i] === '}') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

/**
 * Recursively convert a LaTeX expression string to a JS-evaluable expression.
 * Handles: \frac{}{}, \sqrt{}, ^{}, \pi, e, \times, \cdot, \left/\right.
 */
function latexToJSExpr(s) {
  s = s.trim();

  // ── 1. \frac{numerator}{denominator} ──────────────────────────────────────
  const fracIdx = s.indexOf('\\frac');
  if (fracIdx !== -1) {
    const nb = s.indexOf('{', fracIdx + 5);
    if (nb !== -1) {
      const ne = matchingBrace(s, nb);
      if (ne !== -1) {
        const db = s.indexOf('{', ne + 1);
        if (db !== -1) {
          const de = matchingBrace(s, db);
          if (de !== -1) {
            const num = latexToJSExpr(s.slice(nb + 1, ne));
            const den = latexToJSExpr(s.slice(db + 1, de));
            const rep  = `((${num})/(${den}))`;
            return latexToJSExpr(s.slice(0, fracIdx) + rep + s.slice(de + 1));
          }
        }
      }
    }
  }

  // ── 2. \sqrt[optional]{radicand} ──────────────────────────────────────────
  const sqrtIdx = s.indexOf('\\sqrt');
  if (sqrtIdx !== -1) {
    let after = sqrtIdx + 5;
    // Skip optional nth-root indicator [n]
    if (s[after] === '[') {
      const end = s.indexOf(']', after);
      if (end !== -1) after = end + 1;
    }
    const sb = s.indexOf('{', after);
    if (sb !== -1) {
      const se = matchingBrace(s, sb);
      if (se !== -1) {
        const inner = latexToJSExpr(s.slice(sb + 1, se));
        const rep   = `Math.sqrt(${inner})`;
        return latexToJSExpr(s.slice(0, sqrtIdx) + rep + s.slice(se + 1));
      }
    }
  }

  // ── 3. Simple replacements (applied once all recursive LaTeX is resolved) ──
  let r = s;

  // Absolute value: \left|...\right| → Math.abs(...)
  r = r.replace(/\\left\s*\|([^|]*?)\\right\s*\|/g, 'Math.abs($1)');

  // Delimiter wrappers: \left( → (, \right) → ), etc.
  r = r
    .replace(/\\left\s*\(/g, '(').replace(/\\right\s*\)/g, ')')
    .replace(/\\left\s*\[/g, '(').replace(/\\right\s*\]/g, ')')
    .replace(/\\left\s*\{/g, '(').replace(/\\right\s*\}/g, ')')
    .replace(/\\left\s*/g,   '').replace(/\\right\s*/g,   '');

  // Operators
  r = r
    .replace(/\\times\s*/g, '*')
    .replace(/\\cdot\s*/g,  '*')
    .replace(/\\div\s*/g,   '/');

  // Constants
  r = r.replace(/\\pi\b/g, '(pi)');
  r = r.replace(/\\infty\b/g, 'Infinity');

  // Exponents: keep math.js-friendly ^ syntax while removing LaTeX braces.
  r = r.replace(/\^\{([^{}]*)\}/g, '^($1)');
  r = r.replace(/\^([0-9])/g, '^$1');
  r = r.replace(/\^(-[0-9])/g, '^($1)');

  // Braced groups that remain → strip braces as grouping parens
  r = r.replace(/\{([^{}]*)\}/g, '($1)');

  // Euler's number: lone 'e' not adjacent to digits (so 1e5 stays as-is for JS)
  r = r.replace(/(?<![0-9.A-Za-z])e(?![0-9+\-A-Za-z])/g, '(Math.E)');

  return r;
}

/**
 * Parse a (possibly LaTeX-heavy) string to a number.
 * Returns null if parsing or evaluation fails.
 */
export function latexToNumber(rawLatex) {
  if (rawLatex === null || rawLatex === undefined) return null;

  let s = String(rawLatex).trim();
  if (s === '') return null;

  // Typography normalisation
  s = s
    .replace(/−/g, '-')           // Unicode minus sign → ASCII minus
    .replace(/×/g, '*')           // × MULTIPLICATION SIGN
    .replace(/÷/g, '/')           // ÷ DIVISION SIGN
    .replace(/·/g, '*')           // · MIDDLE DOT
    .replace(/[‘’‚‛]/g, '')  // smart single quotes (strip)
    .replace(/[“”]/g, '')    // smart double quotes (strip)
    .replace(/\s+/g, ' ')
    .trim();

  const result = evalJSExpr(latexToJSExpr(s));
  return result;
}

// ── Alternate-string normalisation ────────────────────────────────────────────

/**
 * Normalise a LaTeX string for inexact string matching:
 * – strip \left/\right
 * – collapse double-backslash → single
 * – remove all whitespace
 * – lowercase
 */
function normalizeAlt(s) {
  return String(s ?? '')
    .replace(/\$/g, '')
    .replace(/\\left\s*/g, '')
    .replace(/\\right\s*/g, '')
    .replace(/\\\\/g, '\\')
    .replace(/\s+/g, '')
    .toLowerCase()
    .trim();
}

// ── Student-input normalisation ───────────────────────────────────────────────

/**
 * Normalise a student's raw LaTeX before attempting numeric parse.
 * Mirrors MathLive's common output quirks.
 */
function normalizeStudentInput(raw) {
  return String(raw ?? '')
    .replace(/\$/g, '')
    .replace(/−/g, '-')   // MathLive uses U+2212 for minus
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/[‘’“”]/g, '') // strip smart quotes
    .replace(/\s+/g, ' ')
    .trim();
}

function latexToMathExpr(raw) {
  let expr = latexToJSExpr(normalizeStudentInput(raw));

  expr = expr
    .replace(/Math\.sqrt/g, 'sqrt')
    .replace(/Math\.abs/g, 'abs')
    .replace(/\(Math\.E\)/g, 'e')
    .replace(/\\sin\b/g, 'sin')
    .replace(/\\cos\b/g, 'cos')
    .replace(/\\tan\b/g, 'tan')
    .replace(/\\ln\b/g, 'log')
    .replace(/\\log\b/g, 'log')
    .replace(/\\,/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Portal variables are single letters. MathLive often serialises products
  // as "kx" or "ab"; math.js reads that as one symbol, so split unknown words.
  const knownWords = new Set(['sqrt', 'abs', 'sin', 'cos', 'tan', 'log', 'pi', 'e', 'Infinity']);
  return expr.replace(/\b[A-Za-z]{2,}\b/g, (word) => {
    if (knownWords.has(word)) return word;
    return word.split('').join('*');
  });
}

function expressionVariables(expr) {
  const knownWords = new Set(['sqrt', 'abs', 'sin', 'cos', 'tan', 'log', 'pi', 'e', 'Infinity']);
  return [...new Set((expr.match(/[A-Za-z]+/g) || []).filter(w => !knownWords.has(w)))];
}

function evalMathExpr(expr, scope) {
  try {
    const value = math.evaluate(expr, new Map(Object.entries(scope || {})));
    return (typeof value === 'number' && isFinite(value)) ? value : null;
  } catch {
    return null;
  }
}

function expressionsEquivalent(studentRaw, correctRaw, tolerance = 0.01) {
  const studentExpr = latexToMathExpr(studentRaw);
  const correctExpr = latexToMathExpr(correctRaw);
  if (!studentExpr || !correctExpr) return false;

  const vars = [...new Set([
    ...expressionVariables(studentExpr),
    ...expressionVariables(correctExpr),
  ])];
  if (vars.length === 0 || vars.length > 4) return false;

  const samples = [-3, -2, -1, 1, 2, 3, 5];
  const tol = Math.max(Number(tolerance) || 0, 1e-7);

  for (let i = 0; i < 6; i++) {
    const scope = {};
    vars.forEach((v, idx) => { scope[v] = samples[(i + idx) % samples.length]; });

    const studentValue = evalMathExpr(studentExpr, scope);
    const correctValue = evalMathExpr(correctExpr, scope);
    if (studentValue === null || correctValue === null) return false;
    if (Math.abs(studentValue - correctValue) > tol) return false;
  }

  return true;
}

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * Check whether a student's answer is correct for a given question attempt.
 *
 * @param {object} params
 * @param {string|number|null} params.studentAnswer — what the student submitted
 * @param {object} params.question — the full question row from Supabase
 * @param {object} params.gen      — the variable roll used for this attempt
 *
 * @returns {{ correct: boolean, reason: "mc"|"numeric"|"alternate"|"none" }}
 */
export function checkAnswer({ studentAnswer, question, gen }) {
  // ── Multiple choice ────────────────────────────────────────────────────────
  if (question.q_type !== 'Short answer') {
    const isCorrect = String(studentAnswer) === String(question.correct);
    return { correct: isCorrect, reason: 'mc' };
  }

  // ── Short answer — step 1: compute the correct numeric value ───────────────
  const correctRaw = evalFormula(question.logic, gen || {});

  // Build correctNum: try number → plain string → LaTeX parse.
  // IMPORTANT: latexToNumber() can legitimately return null, and in JS
  // isFinite(null) === true (null coerces to 0).  We therefore gate every
  // isFinite() call with an explicit !== null guard.
  let correctNum =
    typeof correctRaw === 'number'
      ? (isFinite(correctRaw) ? correctRaw : null)
      : (correctRaw !== null && correctRaw !== undefined)
        ? (Number.isFinite(Number(correctRaw))
            ? Number(correctRaw)
            : latexToNumber(String(correctRaw)))
        : null;

  const tolerance = (typeof question.tolerance === 'number' && isFinite(question.tolerance))
    ? question.tolerance
    : 0.01;

  // ── Step 2: normalise and parse student input ──────────────────────────────
  const normalised = normalizeStudentInput(studentAnswer ?? '');
  // Primary: full LaTeX→number pipeline.  Fallback: bare parseFloat for plain
  // decimals that MathLive might serialise without any LaTeX markup.
  const studentNum = (() => {
    const fromLatex = latexToNumber(normalised);
    if (fromLatex !== null) return fromLatex;
    // Strip every non-numeric character except decimal point and sign
    const plain = normalised.replace(/[^0-9.\-+eE]/g, '');
    const n = parseFloat(plain);
    return isFinite(n) ? n : null;
  })();

  // ── Step 3: numeric comparison ─────────────────────────────────────────────
  // Explicit null checks on both sides — isFinite(null) === true in JS so
  // we must not rely on isFinite() alone to guard against null values.
  if (
    studentNum !== null && isFinite(studentNum) &&
    correctNum !== null && isFinite(correctNum)
  ) {
    const tol = Math.max(tolerance, 1e-9); // 1e-9 floor protects against float noise
    if (Math.abs(studentNum - correctNum) <= tol) {
      return { correct: true, reason: 'numeric' };
    }
  }

  // ── Step 3b: pre-computed correct value fallback ──────────────────────────
  // FreePractice / QuestionEngine may pass question.correct as a pre-evaluated
  // number (e.g. from the live preview).  Use it when the logic formula can't
  // be parsed to a number directly (e.g. complex nested LaTeX).
  if (studentNum !== null && isFinite(studentNum) && (correctNum === null || !isFinite(correctNum))) {
    const precomputed = typeof question.correct === 'number' && isFinite(question.correct)
      ? question.correct
      : latexToNumber(String(question.correct ?? ''));
    if (precomputed !== null && isFinite(precomputed)) {
      const tol = Math.max(tolerance, 1e-9);
      if (Math.abs(studentNum - precomputed) <= tol) {
        return { correct: true, reason: 'numeric' };
      }
    }
  }

  // ── Step 4: alternate-string fallback ─────────────────────────────────────
  const studentNorm  = normalizeAlt(normalised);
  const correctStr   = normalizeAlt(String(correctRaw ?? ''));
  const alternates   = Array.isArray(question.accepted_alternates)
    ? question.accepted_alternates.map(normalizeAlt)
    : [];

  if (studentNorm === correctStr || alternates.includes(studentNorm)) {
    return { correct: true, reason: 'alternate' };
  }

  const expressionCandidates = [
    correctRaw,
    ...(Array.isArray(question.accepted_alternates) ? question.accepted_alternates : []),
  ].filter(v => v !== null && v !== undefined && String(v).trim() !== '');

  if (question.answer_format === 'expression' || correctNum === null || !isFinite(correctNum)) {
    for (const candidate of expressionCandidates) {
      if (expressionsEquivalent(normalised, String(candidate), tolerance)) {
        return { correct: true, reason: 'expression' };
      }
    }
  }

  return { correct: false, reason: 'none' };
}
