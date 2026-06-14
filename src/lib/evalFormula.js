/**
 * evalFormula.js — sandboxed formula evaluator for DA Tuition Portal.
 *
 * Replaces every `new Function(...)` call in StudentQuiz, FreePractice,
 * ReviewMode, QuestionOfTheDay, QuestionEngine, and checkAnswer.
 *
 * All formula strings come from the `questions` table and follow the pattern:
 *   • Backtick template:  `` `\frac{${a * b}}{z^{${b - 1}}}` ``
 *   • Bare JS expression: `a * b + c`
 *   • Plain LaTeX string: `\frac{a}{b}` (no interpolation needed)
 *
 * The evaluator parses template literals manually, so no code is ever
 * handed to a JS Function constructor or eval.  Variable expressions inside
 * ${…} blocks are evaluated with math.js.
 */

import * as math from "mathjs";

function toMathScope(scope = {}) {
  return new Map(Object.entries(scope || {}));
}

// ── JS → math.js syntax conversion ──────────────────────────────────────────

/**
 * Convert common JavaScript / Gemini-style expressions to math.js-compatible syntax.
 *
 *   Math.sqrt(x)           → sqrt(x)
 *   Math.abs(x)            → abs(x)
 *   (x).toFixed(n)         → round(x, n)
 *   Math.PI                → pi
 *   math.combinations(n,k) → combinations(n, k)   ← Gemini uses lowercase math.xxx()
 *   math.permutations(n,k) → permutations(n, k)
 *   math.factorial(n)      → factorial(n)
 *
 * NOTE: math.js's evaluate() scope exposes combinations, permutations,
 * factorial, gcd, lcm etc. as top-level functions — we just strip the
 * "math." or "Math." object prefix that Gemini emits.
 */
function jsToMathjs(expr) {
  let e = String(expr)
    // ── LaTeX backslash function names inside JS/template expressions ─────
    // DB formulas sometimes store \sin, \cos etc. (LaTeX notation) inside
    // ${…} blocks where plain function names are required by math.js.
    .replace(/\\(sin|cos|tan|asin|acos|atan|sinh|cosh|tanh|asinh|acosh|atanh|sqrt|abs|ln|log|exp|ceil|floor|round|pi)\b/g, '$1')
    // Bare PI (uppercase) -> math.js lowercase pi. Leave Math.PI for the
    // dedicated constant rewrite below.
    .replace(/(?<!\.)\bPI\b/g, 'pi')
    // ── uppercase Math.xxx (standard JS) ──────────────────────────────────
    .replace(/Math\.sqrt\s*\(/g,   "sqrt(")
    .replace(/Math\.cbrt\s*\(/g,   "cbrt(")
    .replace(/Math\.abs\s*\(/g,    "abs(")
    .replace(/Math\.floor\s*\(/g,  "floor(")
    .replace(/Math\.ceil\s*\(/g,   "ceil(")
    .replace(/Math\.round\s*\(/g,  "round(")
    .replace(/Math\.pow\s*\(/g,    "pow(")
    .replace(/Math\.log2\s*\(/g,   "log2(")
    .replace(/Math\.log10\s*\(/g,  "log10(")
    .replace(/Math\.log\s*\(/g,    "log(")
    .replace(/Math\.sin\s*\(/g,    "sin(")
    .replace(/Math\.cos\s*\(/g,    "cos(")
    .replace(/Math\.tan\s*\(/g,    "tan(")
    .replace(/Math\.asin\s*\(/g,   "asin(")
    .replace(/Math\.acos\s*\(/g,   "acos(")
    .replace(/Math\.atan2\s*\(/g,  "atan2(")
    .replace(/Math\.atan\s*\(/g,   "atan(")
    .replace(/Math\.hypot\s*\(/g,   "hypot(")
    .replace(/Math\.max\s*\(/g,     "max(")
    .replace(/Math\.min\s*\(/g,     "min(")
    .replace(/Math\.trunc\s*\(/g,   "fix(")
    .replace(/Math\.sign\s*\(/g,    "sign(")
    .replace(/Math\.sinh\s*\(/g,    "sinh(")
    .replace(/Math\.cosh\s*\(/g,    "cosh(")
    .replace(/Math\.tanh\s*\(/g,    "tanh(")
    .replace(/Math\.asinh\s*\(/g,   "asinh(")
    .replace(/Math\.acosh\s*\(/g,   "acosh(")
    .replace(/Math\.atanh\s*\(/g,   "atanh(")
    .replace(/Math\.expm1\s*\(/g,   "expm1(")
    .replace(/Math\.log1p\s*\(/g,   "log1p(")
    .replace(/Math\.clz32\s*\(/g,   "floor(log2(")   // best-effort; clz32 not in math.js
    .replace(/Math\.PI\b/g,         "pi")
    .replace(/Math\.E\b/g,          "e")
    .replace(/Math\.SQRT2\b/g,      "sqrt(2)")
    .replace(/Math\.LN2\b/g,        "log(2)")
    .replace(/Math\.LN10\b/g,       "log(10)")
    .replace(/Math\.LOG2E\b/g,      "log2(e)")
    .replace(/Math\.LOG10E\b/g,     "log10(e)")
    .replace(/\bInfinity\b/g,       "(1/0)")
    // ── Alternative combinatorics notation ────────────────────────────────
    // nCr(n,k) / C(n,k) / choose(n,k)  → combinations(n, k)
    // nPr(n,k)                          → permutations(n, k)
    .replace(/\bnCr\s*\(/g,         "combinations(")
    .replace(/\bC\s*\(/g,           "combinations(")
    .replace(/\bchoose\s*\(/g,      "combinations(")
    .replace(/\bnPr\s*\(/g,         "permutations(")
    .replace(/\bP\s*\(/g,           "permutations(")
    // ── lowercase math.xxx (Gemini output style) ──────────────────────────
    // Strip the "math." prefix — math.js evaluate() exposes all functions
    // (combinations, permutations, factorial, gcd, lcm, nthRoot, etc.)
    // as top-level names inside the evaluate() scope.
    .replace(/\bmath\.([a-zA-Z_]\w*)\s*\(/g, "$1(");

  // (expr).toFixed(n)  →  round(expr, n)
  e = e.replace(/\(([^()]+)\)\.toFixed\s*\((\d+)\)/g, "round($1, $2)");
  e = e.replace(/(\w+)\.toFixed\s*\((\d+)\)/g, "round($1, $2)");

  return e;
}

// ── normalizeFormula ─────────────────────────────────────────────────────────

/**
 * Converts {{var}} / {{{var}}} template syntax so we can identify
 * interpolation blocks while reconstructing the string.
 *
 * After this transform, every interpolation is in ${…} form and every
 * backslash is doubled (so we can later undo the doubling when we output
 * the reconstructed string without going through a JS template literal).
 */
function normalizeFormula(formulaStr) {
  if (!formulaStr) return formulaStr;
  const trimmed = String(formulaStr).trim();
  if (!trimmed.startsWith("`") || !trimmed.endsWith("`")) return trimmed;

  const inner = trimmed.slice(1, -1);
  let result = "";
  let i = 0;

  while (i < inner.length) {
    // Existing ${…} interpolation block — fix {{var}} references inside it
    if (inner[i] === "$" && inner[i + 1] === "{") {
      let depth = 1, j = i + 2;
      while (j < inner.length && depth > 0) {
        if      (inner[j] === "{") depth++;
        else if (inner[j] === "}") depth--;
        j++;
      }
      const expr = inner.slice(i + 2, j - 1)
        .replace(/\{\{([a-zA-Z_]\w*)\}\}/g, "$1");
      result += "${" + expr + "}";
      i = j;
    }
    // {{{var}}} — LaTeX-brace-wrapped variable
    else if (inner[i] === "{" && inner[i + 1] === "{" && inner[i + 2] === "{") {
      const end = inner.indexOf("}}}", i + 3);
      if (end !== -1) {
        result += "{${" + inner.slice(i + 3, end) + "}}";
        i = end + 3;
      } else { result += inner[i++]; }
    }
    // {{var}} — plain template variable
    else if (inner[i] === "{" && inner[i + 1] === "{") {
      const end = inner.indexOf("}}", i + 2);
      if (end !== -1) {
        result += "${" + inner.slice(i + 2, end) + "}";
        i = end + 2;
      } else { result += inner[i++]; }
    }
    // Backslash → double it (mirroring how new Function worked)
    else if (inner[i] === "\\") {
      result += "\\\\";
      i++;
    }
    else { result += inner[i++]; }
  }

  return "`" + result + "`";
}

// ── Template literal evaluator ───────────────────────────────────────────────

/**
 * Manually reconstruct a normalised template literal string, evaluating each
 * ${…} block with math.js instead of a JS Function constructor.
 *
 * @param {string} normalised  — output of normalizeFormula(), starts/ends with `
 * @param {object} scope       — variable map { varName: value, ... }
 * @returns {string}
 */
function evalTemplateLiteral(normalised, scope) {
  const inner = normalised.slice(1, -1); // strip backticks
  let result = "";
  let i = 0;

  while (i < inner.length) {
    // ${…} interpolation block
    if (inner[i] === "$" && inner[i + 1] === "{") {
      let depth = 1, j = i + 2;
      while (j < inner.length && depth > 0) {
        if      (inner[j] === "{") depth++;
        else if (inner[j] === "}") depth--;
        j++;
      }
      const expr = inner.slice(i + 2, j - 1);
      try {
        const val = math.evaluate(jsToMathjs(expr), toMathScope(scope));
        // Round long decimals that arise from floating-point arithmetic
        if (typeof val === "number") {
          result += String(parseFloat(val.toFixed(10)));
        } else {
          result += String(val);
        }
      } catch {
        // Leave the interpolation block as-is if evaluation fails
        result += inner.slice(i, j);
      }
      i = j;
    }
    // Doubled backslash from normalizeFormula → output single backslash
    else if (inner[i] === "\\" && inner[i + 1] === "\\") {
      result += "\\";
      i += 2;
    }
    else { result += inner[i++]; }
  }

  return result;
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * evalFormula(formulaStr, gen)
 *
 * Evaluate a DB formula string against a variable set.  Returns the raw
 * result — a number for bare expressions, a string for template literals.
 *
 * @param {string} formulaStr  — e.g. `` `\frac{${a*b}}{z}` `` or `"a * b"`
 * @param {object} gen         — e.g. { a: 3, b: 4 }
 * @returns {number|string|null}
 */
export function evalFormula(formulaStr, gen) {
  if (!formulaStr) return null;
  try {
    const f     = normalizeFormula(String(formulaStr).trim());
    const scope = { ...gen };

    if (f.startsWith("`") && f.endsWith("`")) {
      const str = evalTemplateLiteral(f, scope);

      // If the template returned a plain string with no LaTeX content, try to
      // convert it to a number.  This handles two cases:
      //   1. Pure numeric strings like "0.0533333333" — direct Number() conversion.
      //   2. Arithmetic expressions like "4/75+1" — re-evaluated via math.js.
      // Strings that start with "\" (LaTeX) or contain "$" (math delimiters) are
      // left as-is so downstream LaTeX rendering still works.
      if (typeof str === "string" && !str.includes("$") && !str.startsWith("\\")) {
        // Case 1: plain number string (integers, decimals, scientific notation)
        const direct = Number(str.trim());
        if (isFinite(direct)) return direct;

        // Case 2: arithmetic expression string — try math.js evaluation
        if (/[+\-*/]|sqrt|abs|pow/.test(str)) {
          try {
            const n = math.evaluate(jsToMathjs(str), toMathScope(scope));
            if (typeof n === "number" && isFinite(n)) return n;
          } catch { /* fall through */ }
        }
      }

      return str;
    }

    // Bare expression
    const val = math.evaluate(jsToMathjs(f), toMathScope(scope));
    if (typeof val === "number") return isFinite(val) ? val : null;
    return val ?? null;
  } catch {
    return null;
  }
}

/**
 * evalFormulaStr(formulaStr, gen)
 *
 * Like evalFormula but always returns a display-ready string.
 * Numbers are rounded to 4 decimal places.
 * Returns "?" on error.
 */
export function evalFormulaStr(formulaStr, gen) {
  const r = evalFormula(formulaStr, gen);
  if (r === null || r === undefined) return "?";
  if (typeof r === "number") {
    return isFinite(r) ? String(Math.round(r * 10000) / 10000) : "?";
  }
  // Trim long floating-point noise from string results
  return String(r).replace(
    /-?\d+\.\d{5,}/g,
    (m) => String(Math.round(parseFloat(m) * 10000) / 10000),
  );
}

/**
 * evalPreview(formulaStr, vars)
 *
 * Evaluate a formula using the min value of each variable.
 * Used in admin previews where no live gen object is available.
 *
 * @param {string} formulaStr
 * @param {Array<{name:string, min:string|number, ...}>} vars
 * @returns {number|string|null}
 */
export function evalPreview(formulaStr, vars) {
  try {
    const gen = {};
    (vars || []).forEach((v) => { gen[v.name] = parseFloat(v.min) || 1; });
    return evalFormula(formulaStr, gen);
  } catch { return null; }
}

/**
 * evalJSExpr(jsExpr)
 *
 * Evaluate a plain arithmetic expression (no template syntax, no variables).
 * Used by latexToNumber in checkAnswer.js to replace its last new Function call.
 *
 * @param {string} jsExpr  — e.g. "((3)/(4))" or "Math.sqrt(2)"
 * @returns {number|null}
 */
export function evalJSExpr(jsExpr) {
  try {
    const val = math.evaluate(jsToMathjs(String(jsExpr)));
    if (typeof val === "number" && isFinite(val)) return val;
    return null;
  } catch { return null; }
}

/**
 * evalTemplateExprs(text, gen)
 *
 * Replace every {{expr}} placeholder in a display template string.
 * Used by QuestionEngine's evalTemplateExprs (admin question builder).
 *
 * @param {string} text   — e.g. "The answer is {{a + b}} units."
 * @param {object} gen    — e.g. { a: 3, b: 4 }
 * @returns {string}
 */
export function evalTemplateExprs(text, gen) {
  if (!text) return text;
  const scope = { ...gen };
  return text.replace(/\{\{([^}]+)\}\}/g, (match, expr) => {
    expr = expr.trim();
    try {
      const result = math.evaluate(jsToMathjs(expr), toMathScope(scope));
      if (result === null || result === undefined) return match;
      if (typeof result === "number") {
        return isFinite(result)
          ? String(parseFloat(result.toFixed(4)))
          : match;
      }
      return String(result);
    } catch {
      return match; // leave raw if expression fails
    }
  });
}
