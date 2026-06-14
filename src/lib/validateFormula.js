/**
 * validateFormula.js — client-side formula safety checker.
 *
 * Mirrors the banned-pattern list in migrations/005_formula_validation.sql.
 * Use this before saving a question formula to the database so the user gets
 * an immediate error rather than a silent DB trigger rejection.
 *
 * The SQL trigger is the authoritative gate; this is a UX-layer pre-check.
 */

const BANNED = [
  "Function",         // catches new Function, Function.prototype
  "eval(",
  "import(",
  "require(",
  "globalThis",
  "window.",
  "document.",
  "localStorage",
  "sessionStorage",
  "fetch(",
  "XMLHttpRequest",
  "WebSocket",
  "new Worker",
  "postMessage",
  "parent.",
  "top.",
  "self.",
  "process.",
  "child_process",
  "__proto__",
  "constructor",
  "prototype",
  "<script",
  "javascript:",
  "data:text",
];

/**
 * Returns true if the formula string is safe to store.
 *
 * @param {string|null|undefined} formulaStr
 * @returns {boolean}
 */
export function validateFormula(formulaStr) {
  if (!formulaStr) return true; // empty / null is fine

  const s = String(formulaStr);

  for (const pattern of BANNED) {
    if (s.includes(pattern)) return false;
  }

  // Reject non-ASCII control characters (tab and newline are allowed)
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(s)) return false;

  return true;
}

/**
 * Returns the first banned pattern found in the formula, or null if clean.
 * Useful for showing a specific error message.
 *
 * @param {string|null|undefined} formulaStr
 * @returns {string|null}
 */
export function findBannedPattern(formulaStr) {
  if (!formulaStr) return null;
  const s = String(formulaStr);
  return BANNED.find((p) => s.includes(p)) ?? null;
}
