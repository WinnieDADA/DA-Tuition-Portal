/**
 * checkAnswer.test.js — 30+ unit tests for checkAnswer.js
 * Run with:  npx vitest run src/lib/checkAnswer.test.js
 */

import { describe, it, expect } from 'vitest';
import { checkAnswer, latexToNumber } from './checkAnswer.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Build a short-answer question with sensible defaults. */
function saQuestion(overrides = {}) {
  return {
    q_type:   'Short answer',
    logic:    '`${a}`',          // correct answer = gen.a
    tolerance: 0.01,
    sig_figs:  3,
    accepted_alternates: [],
    ...overrides,
  };
}

/** Build a simple MC question. */
function mcQuestion(correct) {
  return { q_type: 'Multiple choice', correct };
}

// ── latexToNumber unit tests ──────────────────────────────────────────────────

describe('latexToNumber', () => {
  // Integers
  it('parses a positive integer', () => {
    expect(latexToNumber('5')).toBe(5);
  });
  it('parses a negative integer (ASCII minus)', () => {
    expect(latexToNumber('-3')).toBe(-3);
  });
  it('parses a negative integer (Unicode minus U+2212)', () => {
    expect(latexToNumber('−3')).toBe(-3);
  });
  it('parses zero', () => {
    expect(latexToNumber('0')).toBe(0);
  });

  // Decimals
  it('parses a decimal', () => {
    expect(latexToNumber('3.14')).toBeCloseTo(3.14, 10);
  });
  it('parses a negative decimal', () => {
    expect(latexToNumber('-2.5')).toBe(-2.5);
  });
  it('parses a small decimal', () => {
    expect(latexToNumber('0.001')).toBeCloseTo(0.001, 10);
  });

  // Fractions
  it('parses \\frac{1}{2}', () => {
    expect(latexToNumber('\\frac{1}{2}')).toBeCloseTo(0.5, 10);
  });
  it('parses \\frac{3}{4}', () => {
    expect(latexToNumber('\\frac{3}{4}')).toBeCloseTo(0.75, 10);
  });
  it('parses negative fraction \\frac{-1}{2}', () => {
    expect(latexToNumber('\\frac{-1}{2}')).toBeCloseTo(-0.5, 10);
  });
  it('parses nested fraction \\frac{\\frac{1}{2}}{2}', () => {
    expect(latexToNumber('\\frac{\\frac{1}{2}}{2}')).toBeCloseTo(0.25, 10);
  });

  // Square roots
  it('parses \\sqrt{4}', () => {
    expect(latexToNumber('\\sqrt{4}')).toBeCloseTo(2, 10);
  });
  it('parses \\sqrt{2}', () => {
    expect(latexToNumber('\\sqrt{2}')).toBeCloseTo(Math.SQRT2, 10);
  });
  it('parses \\sqrt{\\frac{1}{4}}', () => {
    expect(latexToNumber('\\sqrt{\\frac{1}{4}}')).toBeCloseTo(0.5, 10);
  });

  // Constants
  it('parses \\pi', () => {
    expect(latexToNumber('\\pi')).toBeCloseTo(Math.PI, 10);
  });
  it('parses lone e (Euler)', () => {
    expect(latexToNumber('e')).toBeCloseTo(Math.E, 10);
  });

  // Operators
  it('parses \\times as multiplication', () => {
    expect(latexToNumber('2 \\times 3')).toBe(6);
  });
  it('parses \\cdot as multiplication', () => {
    expect(latexToNumber('4 \\cdot 5')).toBe(20);
  });
  it('parses × (Unicode) as multiplication', () => {
    expect(latexToNumber('3×4')).toBe(12);
  });

  // Powers / scientific notation
  it('parses 2^{3}', () => {
    expect(latexToNumber('2^{3}')).toBe(8);
  });
  it('parses 10^{-2}', () => {
    expect(latexToNumber('10^{-2}')).toBeCloseTo(0.01, 10);
  });
  it('parses 1.5 \\times 10^{3} (scientific notation)', () => {
    expect(latexToNumber('1.5 \\times 10^{3}')).toBeCloseTo(1500, 5);
  });

  // Whitespace tolerance
  it('handles extra whitespace', () => {
    expect(latexToNumber('  5  ')).toBe(5);
  });
  it('handles internal spaces in fractions', () => {
    expect(latexToNumber('\\frac{ 1 }{ 2 }')).toBeCloseTo(0.5, 10);
  });

  // Smart-quote stripping
  it('strips smart double quotes', () => {
    // “ and ” are left/right double quotes
    expect(latexToNumber('“5”')).toBe(5);
  });
  it('strips smart single quotes', () => {
    expect(latexToNumber('‘5’')).toBe(5);
  });

  // Edge cases
  it('returns null for empty string', () => {
    expect(latexToNumber('')).toBeNull();
  });
  it('returns null for pure text', () => {
    expect(latexToNumber('hello')).toBeNull();
  });
  it('returns null for undefined', () => {
    expect(latexToNumber(undefined)).toBeNull();
  });
});

// ── checkAnswer — Multiple Choice ─────────────────────────────────────────────

describe('checkAnswer — Multiple Choice', () => {
  it('returns correct + reason:"mc" for matching string', () => {
    const result = checkAnswer({ studentAnswer: '42', question: mcQuestion('42'), gen: {} });
    expect(result).toEqual({ correct: true, reason: 'mc' });
  });

  it('returns incorrect + reason:"mc" for mismatching string', () => {
    const result = checkAnswer({ studentAnswer: '7', question: mcQuestion('42'), gen: {} });
    expect(result).toEqual({ correct: false, reason: 'mc' });
  });

  it('coerces to string for MC comparison', () => {
    const result = checkAnswer({ studentAnswer: 42, question: mcQuestion(42), gen: {} });
    expect(result.correct).toBe(true);
  });
});

// ── checkAnswer — Short Answer: numeric mode ──────────────────────────────────

describe('checkAnswer — Short answer numeric', () => {
  it('accepts exact integer match', () => {
    const r = checkAnswer({ studentAnswer: '5', question: saQuestion({ logic: '5', tolerance: 0.01 }), gen: {} });
    expect(r).toEqual({ correct: true, reason: 'numeric' });
  });

  it('accepts answer within tolerance', () => {
    // correct = 5, student = 5.005, tol = 0.01 → |diff| = 0.005 ≤ 0.01
    const r = checkAnswer({ studentAnswer: '5.005', question: saQuestion({ logic: '5', tolerance: 0.01 }), gen: {} });
    expect(r.correct).toBe(true);
    expect(r.reason).toBe('numeric');
  });

  it('rejects answer just outside tolerance', () => {
    // correct = 5, student = 5.02, tol = 0.01 → |diff| = 0.02 > 0.01
    const r = checkAnswer({ studentAnswer: '5.02', question: saQuestion({ logic: '5', tolerance: 0.01 }), gen: {} });
    expect(r.correct).toBe(false);
  });

  it('accepts answer just inside tolerance (boundary)', () => {
    // correct = 5, student = 5.01, tol = 0.01 → |diff| = 0.01 ≤ 0.01
    const r = checkAnswer({ studentAnswer: '5.01', question: saQuestion({ logic: '5', tolerance: 0.01 }), gen: {} });
    expect(r.correct).toBe(true);
  });

  it('handles float noise: 0.1+0.2 correct, student types 0.3', () => {
    // evalFormula('0.1+0.2', {}) = 0.30000000000000004  (float noise)
    // With 1e-9 floor: |0.3 - 0.30000000000000004| ≈ 4e-17 ≤ 1e-9
    const r = checkAnswer({ studentAnswer: '0.3', question: saQuestion({ logic: '0.1+0.2', tolerance: 0 }), gen: {} });
    expect(r.correct).toBe(true);
  });

  it('evaluates logic with gen variables', () => {
    // logic = "`${a+b}`", gen = {a:3, b:5} → correct = 8
    const r = checkAnswer({
      studentAnswer: '8',
      question: saQuestion({ logic: '`${a+b}`' }),
      gen: { a: 3, b: 5 },
    });
    expect(r.correct).toBe(true);
  });

  it('accepts a fraction answer \\frac{1}{2} against 0.5 correct', () => {
    const r = checkAnswer({
      studentAnswer: '\\frac{1}{2}',
      question: saQuestion({ logic: '0.5', tolerance: 0.01 }),
      gen: {},
    });
    expect(r.correct).toBe(true);
  });

  it('accepts decimal input when the correct logic returns numeric LaTeX', () => {
    const r = checkAnswer({
      studentAnswer: '0.5',
      question: saQuestion({ logic: '`\\frac{1}{2}`', tolerance: 0.01 }),
      gen: {},
    });
    expect(r.correct).toBe(true);
    expect(r.reason).toBe('numeric');
  });

  it('accepts Unicode minus for negative answer', () => {
    // Correct = -3, student types U+2212 3
    const r = checkAnswer({
      studentAnswer: '−3',
      question: saQuestion({ logic: '-3', tolerance: 0.01 }),
      gen: {},
    });
    expect(r.correct).toBe(true);
  });

  it('accepts \\pi within tolerance 0.01 for a question with answer pi', () => {
    // correct ≈ 3.14159..., student types 3.14, tolerance 0.01
    const r = checkAnswer({
      studentAnswer: '3.14',
      question: saQuestion({ logic: 'Math.PI', tolerance: 0.01 }),
      gen: {},
    });
    expect(r.correct).toBe(true);
  });

  it('accepts \\sqrt{2} within tolerance', () => {
    // correct = Math.sqrt(2) ≈ 1.41421..., student types \\sqrt{2}, tol = 0.01
    const r = checkAnswer({
      studentAnswer: '\\sqrt{2}',
      question: saQuestion({ logic: 'Math.sqrt(2)', tolerance: 0.001 }),
      gen: {},
    });
    expect(r.correct).toBe(true);
  });

  it('handles \\times in student input', () => {
    // student types 2 \times 3, correct = 6
    const r = checkAnswer({
      studentAnswer: '2 \\times 3',
      question: saQuestion({ logic: '6', tolerance: 0.001 }),
      gen: {},
    });
    expect(r.correct).toBe(true);
  });

  it('handles × (Unicode) in student input', () => {
    const r = checkAnswer({
      studentAnswer: '2×3',
      question: saQuestion({ logic: '6', tolerance: 0.001 }),
      gen: {},
    });
    expect(r.correct).toBe(true);
  });

  it('handles \\cdot in student input', () => {
    const r = checkAnswer({
      studentAnswer: '4 \\cdot 5',
      question: saQuestion({ logic: '20', tolerance: 0.001 }),
      gen: {},
    });
    expect(r.correct).toBe(true);
  });

  it('rejects clearly wrong answer', () => {
    const r = checkAnswer({
      studentAnswer: '99',
      question: saQuestion({ logic: '5', tolerance: 0.01 }),
      gen: {},
    });
    expect(r.correct).toBe(false);
  });

  it('treats blank/null student answer as incorrect', () => {
    const r = checkAnswer({
      studentAnswer: '',
      question: saQuestion({ logic: '5', tolerance: 0.01 }),
      gen: {},
    });
    expect(r.correct).toBe(false);
  });

  it('returns reason:"numeric" for numeric match', () => {
    const r = checkAnswer({ studentAnswer: '5', question: saQuestion({ logic: '5' }), gen: {} });
    expect(r.reason).toBe('numeric');
  });

  it('uses the supplied generated variables for numeric marking', () => {
    const r = checkAnswer({
      studentAnswer: '2.0741',
      question: saQuestion({ logic: '`${k}`', tolerance: 0.01 }),
      gen: { k: 2.0741 },
    });
    expect(r.correct).toBe(true);
  });
});

describe('checkAnswer — Short answer expressions', () => {
  it('accepts equivalent single-letter-variable products', () => {
    const r = checkAnswer({
      studentAnswer: '2 x + 1',
      question: saQuestion({ logic: '`2x+1`', answer_format: 'expression' }),
      gen: {},
    });
    expect(r.correct).toBe(true);
  });

  it('accepts equivalent fractional algebraic forms', () => {
    const r = checkAnswer({
      studentAnswer: '\\frac{1}{2}x',
      question: saQuestion({ logic: '`x/2`', answer_format: 'expression' }),
      gen: {},
    });
    expect(r.correct).toBe(true);
    expect(r.reason).toBe('expression');
  });
});

// ── checkAnswer — Short Answer: alternate-string fallback ─────────────────────

describe('checkAnswer — Short answer alternates', () => {
  it('accepts an alternate string match', () => {
    const q = saQuestion({
      logic: '0.5',
      tolerance: 0.001,
      accepted_alternates: ['1/2', '\\frac{1}{2}', '0.5'],
    });
    // Force numeric parse to fail by making the student input unparseable as a number
    // but matching an alternate exactly (after normalisation)
    const r = checkAnswer({
      studentAnswer: '1/2',
      question: q,
      gen: {},
    });
    // '1/2' → latexToNumber returns 0.5, which IS numeric parseable
    // so this tests numeric path, but accepted_alternates handles the case where
    // the student types something unparseable like "\\frac{1}{2}" and numeric fails
    expect(r.correct).toBe(true);
  });

  it('alternate fallback: student types something unparseable that matches an alternate', () => {
    const q = saQuestion({
      logic: '`${a}`', // correct = 5 numerically
      tolerance: 0.01,
      accepted_alternates: ['five'],
    });
    const r = checkAnswer({
      studentAnswer: 'five',
      question: { ...q, logic: '5' },
      gen: {},
    });
    // 'five' is not parseable numerically; it matches the alternate 'five'
    expect(r.correct).toBe(true);
    expect(r.reason).toBe('alternate');
  });

  it('returns reason:"alternate" for alternate match', () => {
    const q = saQuestion({
      logic: '5',
      accepted_alternates: ['five'],
    });
    const r = checkAnswer({ studentAnswer: 'five', question: q, gen: {} });
    expect(r.reason).toBe('alternate');
  });

  it('returns reason:"none" when nothing matches', () => {
    const q = saQuestion({ logic: '5', accepted_alternates: ['six'] });
    const r = checkAnswer({ studentAnswer: 'seven', question: q, gen: {} });
    expect(r).toEqual({ correct: false, reason: 'none' });
  });

  it('alternate match is case-insensitive', () => {
    const q = saQuestion({ logic: '0', accepted_alternates: ['Zero'] });
    const r = checkAnswer({ studentAnswer: 'zero', question: q, gen: {} });
    expect(r.correct).toBe(true);
  });

  it('alternate match ignores whitespace', () => {
    const q = saQuestion({ logic: '0', accepted_alternates: ['\\frac{1}{2}'] });
    // student types with different spacing
    const r = checkAnswer({ studentAnswer: '\\frac{ 1 }{ 2 }', question: q, gen: {} });
    // The numeric parse of '\\frac{1}{2}' = 0.5, but correct numeric = 0, so numeric fails
    // Then alternate: normalise('\\frac{1}{2}') vs normalise('\\frac{1}{2}') → match
    // Actually '\\frac{1}{2}' parses numerically to 0.5 ≠ 0, so numeric fails
    // But the alternate normalisation of both is '\frac{1}{2}' (after \left/\right strip)
    expect(r.correct).toBe(true);
  });
});

// ── Tolerance boundary edge cases ─────────────────────────────────────────────

describe('checkAnswer — tolerance edge cases', () => {
  it('tolerance = 0: exact match only (modulo float noise floor)', () => {
    const q = saQuestion({ logic: '5', tolerance: 0 });
    expect(checkAnswer({ studentAnswer: '5', question: q, gen: {} }).correct).toBe(true);
    // 5.001 → |diff| = 0.001 > 1e-9 → false
    expect(checkAnswer({ studentAnswer: '5.001', question: q, gen: {} }).correct).toBe(false);
  });

  it('tolerance = 0.05: wider window', () => {
    const q = saQuestion({ logic: '5', tolerance: 0.05 });
    expect(checkAnswer({ studentAnswer: '5.04', question: q, gen: {} }).correct).toBe(true);
    expect(checkAnswer({ studentAnswer: '5.06', question: q, gen: {} }).correct).toBe(false);
  });

  it('uses 1e-9 floor even when tolerance is 0', () => {
    // correct = 1/3, student types 0.3333333333 (close to 1/3 within float noise)
    const q = saQuestion({ logic: '1/3', tolerance: 0 });
    const r = checkAnswer({ studentAnswer: '0.333333333', question: q, gen: {} });
    // |1/3 - 0.333333333| ≈ 3.3e-10 < 1e-9 → correct
    expect(r.correct).toBe(true);
  });
});
