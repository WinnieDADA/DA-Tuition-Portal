import { useState, useRef, useEffect, useMemo } from "react";
import { Plus, Trash2, Play, LayoutGrid, Save, CheckCircle, XCircle, ChevronRight, ChevronDown, Copy, AlertCircle, BarChart2, AlertTriangle, TrendingUp, Sparkles, Wand2, RefreshCw, Send, FolderInput, Square, CheckSquare2, Search, Flag, Eye, EyeOff, BookOpen, FileText, Zap } from "lucide-react";
import { InlineMath, BlockMath } from "react-katex";
import { supabase } from "./supabaseClient";
import SubjectTab from "./SubjectTab";
import { useToast }   from "./ui/Toast";
import { useConfirm } from "./ui/Confirm";
import { checkAnswer } from "./lib/checkAnswer";
import { dedupeDisplayValue, renderMathText, sanitizeMathText } from "./lib/mathRender.jsx";
import {
  evalFormula  as _evalFormula,
  evalPreview  as _evalPreview,
  evalTemplateExprs as _evalTemplateExprs,
} from "./lib/evalFormula";
import MathAnswerInput from "./ui/MathAnswerInput";
import MathVisual, { normaliseMathVisual, renderMathVisualToSvg } from "./ui/MathVisual";
import {
  SYLLABUS_DATA, DIFFICULTIES, YEAR_LEVELS,
  isSeniorYear, getLevels, getTopics, getSubtopics,
  getDefaultLevel, getDefaultTopic, getDefaultSubtopic,
} from "./syllabusData";

// Flat index of every (year, level, topic, subtopic) combination — built once
// at module level so the search filter never has to rebuild it.
const SYLLABUS_INDEX = [];
for (const [year, levels] of Object.entries(SYLLABUS_DATA)) {
  for (const [level, topics] of Object.entries(levels)) {
    for (const [topic, subtopics] of Object.entries(topics)) {
      for (const subtopic of subtopics) {
        SYLLABUS_INDEX.push({ year, level, topic, subtopic });
      }
    }
  }
}

/** Select whose displayed value wraps onto multiple lines (native select clips long text). */
function WrapSelect({ value, onChange, options, className = "" }) {
  return (
    <div className={`relative ${className}`}>
      <div className="w-full min-h-[38px] px-3 py-2 pr-7 bg-white border border-slate-200 rounded-xl font-bold text-sm text-slate-700 leading-snug pointer-events-none">
        {value}
      </div>
      <ChevronDown size={13} className="absolute right-2.5 top-3 text-slate-400 pointer-events-none" />
      <select
        value={value}
        onChange={onChange}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
      >
        {options.map(o => <option key={o} value={o}>{o}</option>)}
      </select>
    </div>
  );
}

const TOOLBAR = [
  { label: "\\frac{}{}", display: "\\frac" },
  { label: "^{}", display: "x^n" },
  { label: "\\sqrt{}", display: "√" },
  { label: "\\times", display: "×" },
  { label: "\\pm", display: "±" },
  { label: "\\leq", display: "≤" },
  { label: "\\geq", display: "≥" },
  { label: ">", display: ">" },
  { label: "<", display: "<" },
  { label: "\\frac{d}{dx}", display: "d/dx" },
  { label: "\\int", display: "∫" },
  { label: "\\approx", display: "≈" },
  { label: "$$  $$", display: "$$…$$" },
  { label: "$  $", display: "$…$" },
  { label: "{{}}", display: "{{var}}" }
];

const DEFAULT_VARS = [
  { id: 0, name: "a", min: "2", max: "9", step: "1" },
  { id: 1, name: "b", min: "1", max: "8", step: "1" },
  { id: 2, name: "c", min: "1", max: "6", step: "1" },
  { id: 3, name: "n", min: "2", max: "5", step: "1" }
];

const DEFAULT_DISTS = [
  { id: 0, desc: "Adds exponents instead of collecting like terms", formula: "`${a}x^{${n+1}} + ${b}`" },
  { id: 1, desc: "Forgets to collect like terms", formula: "`${a}x^{${n}} + ${b}x^{${n}}`" },
  { id: 2, desc: "Sign error", formula: "`${a + b}x^{${n}} + ${c}x`" }
];

const DEFAULT_TEMPLATE = "Simplify the following expression:\n\n$${{a}}x^{{n}} + {{b}}x^{{n}} - {{c}}x$$";
const DEFAULT_LOGIC = "`${a + b}x^{${n}} - ${c}x`";
const COUNT_OPTIONS = [5, 10, 15, 20, 30];
const EXAM_DIFFICULTY_ORDER = ["Basic", "Consolidating", "Difficult", "Mastered"];
const DIFFICULTY_MARKS = {
  "Working towards": 1,
  "Basic": 2,
  "Consolidating": 3,
  "Difficult": 4,
  "Mastered": 5,
};

function buildExamDifficultyPlan(count) {
  const basic = Math.round(count * 0.34);
  const consolidating = Math.floor(count * 0.20);
  const difficult = Math.floor(count * 0.20);
  const mastered = count - basic - consolidating - difficult;
  return [
    { difficulty: "Basic", count: basic },
    { difficulty: "Consolidating", count: consolidating },
    { difficulty: "Difficult", count: difficult },
    { difficulty: "Mastered", count: mastered },
  ].filter(entry => entry.count > 0);
}

function distributeQuota(total, buckets) {
  const bucketTotal = buckets.reduce((sum, count) => sum + count, 0);
  if (!bucketTotal) return buckets.map(() => 0);
  const raw = buckets.map(count => total * count / bucketTotal);
  const shares = raw.map(Math.floor);
  let remaining = total - shares.reduce((sum, count) => sum + count, 0);
  raw
    .map((value, index) => ({ index, remainder: value - shares[index] }))
    .sort((a, b) => b.remainder - a.remainder)
    .forEach(({ index }) => {
      if (remaining > 0 && shares[index] < buckets[index]) {
        shares[index] += 1;
        remaining -= 1;
      }
    });
  return shares;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function resolveVars(vars) {
  const resolved = {};
  (vars || []).forEach(v => {
    resolved[v.name] = randV(v.min, v.max, v.step);
  });
  return resolved;
}

function formatPrintAnswer(value) {
  const text = String(value ?? "?").trim();
  if (!text || text === "?") return "?";
  if (text.includes("$")) return text;
  return /[\\^_{}]|^-?[\d.,]+%?$/.test(text) ? `$${text}$` : text;
}

function shuffled(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// ── Payload sanitiser: fix bad variable names from Gemini ────────────────────
// Single-letter safe set (avoids math.js built-ins e, i and visual ambiguities)
const SAFE_VAR_LETTERS = ["a","b","c","d","f","g","h","k","m","n","p","q","r","s","t"];

/**
 * Rename any multi-character (or otherwise unsafe) variable names to the next
 * available safe single letter.  Rewrites template, logic, and every dist formula
 * so the vars array always matches what is referenced in the formulas.
 *
 * Returns { payload, renamed } where `renamed` is a map of { old: new } changes.
 */
// JS keywords + Math identifiers that must never be renamed in formulas
const JS_BUILTINS = new Set([
  "const","let","var","return","if","else","for","while","do","break","continue",
  "switch","case","default","try","catch","finally","throw","typeof","instanceof",
  "in","of","new","this","true","false","null","undefined","NaN","Infinity",
  "Math","Number","String","Boolean","Array","Object","JSON","parseInt","parseFloat",
  "isNaN","isFinite","sqrt","abs","pow","floor","ceil","round","min","max","log",
  "sin","cos","tan","asin","acos","atan","atan2","exp","sign","trunc","hypot",
  "PI","E","LN2","LN10","LOG2E","LOG10E","SQRT2","toFixed","toString","length",
]);

function sanitisePayload(payload) {
  const vars = payload.vars || [];
  const renamed = {};
  const usedLetters = new Set(
    vars.map(v => v.name).filter(n => SAFE_VAR_LETTERS.includes(n))
  );

  // Step 1 — rename vars that aren't already safe single letters
  for (const v of vars) {
    if (!SAFE_VAR_LETTERS.includes(v.name)) {
      const next = SAFE_VAR_LETTERS.find(l => !usedLetters.has(l));
      if (next) {
        renamed[v.name] = next;
        usedLetters.add(next);
      }
    }
  }

  // Step 2 — scan formulas for multi-char identifiers not already covered
  // (Gemini sometimes uses a different name in the formula than in the vars array)
  const allText = [
    payload.template || "",
    payload.logic    || "",
    ...(payload.dists || []).map(d => d.formula || ""),
  ].join(" ");

  const formulaIdents = [...new Set((allText.match(/\b[a-zA-Z_][a-zA-Z0-9_]*\b/g) || []))];
  for (const ident of formulaIdents) {
    if (ident.length <= 1)          continue; // single letter — fine
    if (JS_BUILTINS.has(ident))     continue; // built-in — leave alone
    if (renamed[ident])             continue; // already mapped
    if (SAFE_VAR_LETTERS.includes(ident)) continue; // already a safe letter

    // Check if this ident is a prefix-extension of a var we already renamed
    // e.g. var "beach" → "a", formula uses "beach_dist" → also map to "a"
    const prefixMatch = Object.keys(renamed).find(
      old => ident.startsWith(old + "_") || ident.startsWith(old)
    );
    if (prefixMatch) {
      renamed[ident] = renamed[prefixMatch];
    } else {
      // Unknown multi-char ident — assign the next safe letter
      const next = SAFE_VAR_LETTERS.find(l => !usedLetters.has(l));
      if (next) {
        renamed[ident] = next;
        usedLetters.add(next);
      }
    }
  }

  if (Object.keys(renamed).length === 0) return { payload, renamed };

  // Apply renames inside a formula string.
  // Targets:  {{oldName}}   ${oldName}   and bare identifiers inside ${...} blocks.
  function applyRenames(s) {
    if (!s) return s;
    let r = s;
    for (const [oldName, newName] of Object.entries(renamed)) {
      // {{oldName}} → {{newName}}  (template syntax)
      r = r.replace(new RegExp(`\\{\\{\\s*${oldName}\\s*\\}\\}`, "g"), `{{${newName}}}`);
      // ${oldName}  → ${newName}   (simple single-variable interpolation)
      r = r.replace(new RegExp(`\\$\\{\\s*${oldName}\\s*\\}`, "g"), `\${${newName}}`);
      // Inside ${...expr...}: replace as a word-bounded identifier
      // Rewrite each ${...} block individually to avoid touching LaTeX outside them
      r = r.replace(/\$\{([^}]+)\}/g, (match, expr) => {
        const fixed = expr.replace(
          new RegExp(`(?<![a-zA-Z_])${oldName}(?![a-zA-Z_0-9])`, "g"),
          newName,
        );
        return `\${${fixed}}`;
      });
    }
    return r;
  }

  const newVars = vars.map(v =>
    renamed[v.name] ? { ...v, name: renamed[v.name] } : v
  );

  return {
    payload: {
      ...payload,
      vars:     newVars,
      template: applyRenames(payload.template || ""),
      logic:    applyRenames(payload.logic    || ""),
      dists:    (payload.dists || []).map(d => ({ ...d, formula: applyRenames(d.formula || "") })),
    },
    renamed,
  };
}

// ── Complex-logic detector ────────────────────────────────────────────────────
// The math.js evaluator cannot handle multi-statement JS inside logic/dists.
// Detect and warn so the user knows to simplify the formula manually.
const COMPLEX_JS_RE = /\b(function|let|const|var|return|if\s*\(|while\s*\(|for\s*\()\b/;

// Detect descriptive variable names (2+ chars that aren't known math.js functions).
// Single-letter vars are always fine; short known words (pi, e) are also fine.
const KNOWN_MATHJS_FN = new Set([
  "pi","e","sqrt","cbrt","abs","floor","ceil","round","pow","mod",
  "log","log2","log10","sin","cos","tan","asin","acos","atan","atan2",
  "max","min","hypot","gcd","lcm","factorial","combinations","permutations",
  "nthRoot","sign","exp","and","or","not","xor",
]);
const DESCRIPTIVE_VAR_RE = /\b([a-zA-Z_][a-zA-Z0-9_]{2,})\s*(?![(\s])/g; // word 3+ chars not followed by (

const GENERATOR_HARD_RULES = `

NON-NEGOTIABLE OUTPUT CONTRACT:
- In \`logic\` and every distractor formula, use exactly one backtick template literal string.
- Any computed expression must be inside \${...}.
- Inside \${...}, use ONLY single-letter vars from the vars array and math.js functions.
- Allowed math.js functions include combinations, permutations, factorial, gcd, lcm, sqrt, abs, floor, ceil, round, log, sin, cos, tan, max, min, pow, mod.
- Ordinary symbolic x and y may appear outside \${...} in calculus answer text. Never add x or y to vars.
- NEVER use Number.parseFloat, parseFloat, toPrecision, toFixed, k_val, ans_val, q_display, qdisplay, display, or any helper variable not declared in vars.
- Do not make the unknown answer a variable in vars. Vars are only known values in the question.
- If the answer needs rounding, make the question ask for an exact expression or use round(expression, decimals) inside \${...}.
- In \`template\`, every mathematical expression must appear exactly once, inside $...$ or $$...$$.
- NEVER write duplicated plain text after LaTeX, e.g. WRONG "$P$P", "$M$ = 100M = 100", "$P(3)$P(3)".
- NEVER write malformed fractions such as \\fracdPdt. Use $\\frac{dP}{dt}$.
- NEVER write ambiguous second-derivative notation such as $\\frac{d^2x}{dt^2}$. KaTeX reads d^2x as d^{2x}. Use $\\frac{d^{2}x}{dt^{2}}$.
- NEVER attach interpolation directly to a LaTeX command. WRONG: \`\\frac\${a}{x}\`. RIGHT: \`\\frac{\${a}}{x}\`.

STEP 8 - LATEX TEMPLATE RULES - ABSOLUTE:
- The \`template\` field is display text, not formula code.
- Inline math MUST be wrapped in $...$.
- Display equations MUST be wrapped in $$...$$.
- Bare LaTeX commands are forbidden in \`template\`.
- JavaScript-style arithmetic is forbidden in \`template\`: no *, **, /, (a*a), k*k, or Math syntax.
- Repeated math is forbidden: "$f(x)$f(x)", "$P$P", "$M$ = 100M = 100", "x > 0x > 0".
- Use {{a}}, {{k}}, etc. for variable values inside template LaTeX.
- Keep LaTeX command braces separate from template placeholders. WRONG: "$v=\\sqrt{{{a}}}$". RIGHT for generated values: "$v=\\sqrt{ {{a}} }$". RIGHT for symbolic letters: "$v=\\sqrt{a}$".
- GOOD: "Given $f(x)=2x+\\frac{4{{k}}^2}{ {{a}}^2x^2 }$ for $x>0$, find the minimum value of $f(x)$."
- BAD: "Given the function f(x) = 2x + \\frac{4*k*k / (a*a)}{x^2} for x > 0x > 0, find f(x)f(x)."
- If you cannot format a question cleanly, generate a simpler question.
`;

const FORMULA_ALLOWED_IDENTIFIERS = new Set([
  ...SAFE_VAR_LETTERS,
  ...KNOWN_MATHJS_FN,
  "x", "y",
  "Math", "PI", "E", "Infinity", "NaN",
]);

const FORMULA_BANNED_RE = /\b(Number|parseFloat|parseInt|toPrecision|toFixed|function|return|let|const|var|if|else|while|for|=>|q_?display|display|ans_?\w+|[a-zA-Z]_val)\b/;

function normaliseFormulaLatexShorthand(formula) {
  return String(formula ?? "")
    .replace(/\\frac\s*(\$\{[^}]+\}|-?\d+(?:\.\d+)?|[A-Za-z])\s*\{/g, (_, numerator) => `\\frac{${numerator}}{`)
    .replace(/\\sqrt\s*(\$\{[^}]+\}|-?\d+(?:\.\d+)?|[A-Za-z])(?=\s|[+\-*/^_},.)]|$)/g, (_, radicand) => `\\sqrt{${radicand}}`)
    .replace(/(?<!\\)\b(ln|sin|cos|tan|log)\s*\(/g, "\\$1(");
}

function normalisePayloadFormulaLatex(payload) {
  if (!payload) return payload;
  return {
    ...payload,
    logic: normaliseFormulaLatexShorthand(payload.logic || ""),
    dists: (payload.dists || []).map(d => ({
      ...d,
      formula: normaliseFormulaLatexShorthand(d.formula || ""),
    })),
  };
}

function formulaIssues(formula, vars = []) {
  const issues = [];
  const s = String(formula || "");
  if (!s.trim()) return ["missing formula"];
  if (FORMULA_BANNED_RE.test(s)) issues.push("uses unsupported JavaScript/helper variables");
  if (!/^`[\s\S]*`$/.test(s.trim())) issues.push("formula is not a backtick template literal");
  if (/\\frac(?!\s*\{)|\\sqrt(?!\s*\{)/.test(s)) issues.push("contains malformed LaTeX");

  const allowed = new Set([...FORMULA_ALLOWED_IDENTIFIERS, ...vars.map(v => v.name)]);
  const latexCommandRe = /\\[a-zA-Z]+/g;
  const masked = s
    .replace(latexCommandRe, "")
    .replace(/\b[A-Z][A-Za-z]*\b/g, ""); // text labels/Math object remnants

  for (const ident of masked.match(/\b[a-zA-Z_][a-zA-Z0-9_]*\b/g) || []) {
    if (!allowed.has(ident)) issues.push(`unknown identifier "${ident}"`);
  }

  return [...new Set(issues)];
}

function templateLatexIssues(template) {
  const issues = [];
  const text = String(template || "");
  const dollarCount = (text.match(/(?<!\\)\$/g) || []).length;
  if (dollarCount % 2 !== 0) issues.push("template has unbalanced LaTeX delimiters");
  if (/\\frac(?!\s*\{)/.test(text)) issues.push("template has malformed LaTeX fraction");
  if (/\\sqrt(?!\s*\{)/.test(text)) issues.push("template has malformed LaTeX square root");

  const proseSegments = text.split(/(?<!\\)\$/).filter((_, index) => index % 2 === 0);
  if (proseSegments.some(segment => /\\(?:frac|sqrt|sin|cos|tan|ln|log|pi|alpha|beta|theta)\b/.test(segment))) {
    issues.push("template has LaTeX command outside math delimiters");
  }

  return issues;
}

function syllabusScopeIssues(q, target) {
  if (!target) return [];
  const text = `${q.title || ""} ${q.template || ""}`.toLowerCase();
  const issues = [];
  const selectedTopicIsCalculus = /calculus|differentiat|integrat/.test(String(target.topic || "").toLowerCase());
  const hasOptimisationContext = /optimis|optimiz|(?:maximis|maximiz|minimis|minimiz).{0,100}(?:area|perimeter|volume|profit|cost|revenue|distance|time|surface)/.test(text);

  if (!selectedTopicIsCalculus && (/\\frac\{d|derivative|differentiat|integral|\\int/.test(text) || hasOptimisationContext)) {
    issues.push("uses calculus outside the selected topic");
  }
  if (/^Year (7|8|9|10)$/.test(target.year) && (/\\frac\{d|derivative|differentiat|integral|\\int|limit/.test(text) || hasOptimisationContext)) {
    issues.push("uses later-year calculus content");
  }
  if (target.year === "Year 11" && (/integral|integration|antiderivative|\\int|area under (?:a|the) curve|volume of revolution/.test(text) || hasOptimisationContext)) {
    issues.push("uses Year 12 calculus content");
  }
  if (target.year === "Year 11" && target.level === "Advanced" && /implicit differentiat|related rates|inverse trigonometric|arcsin|arccos|arctan|parametric|newton(?:'s)? method/.test(text)) {
    issues.push("uses Extension 1 content in Year 11 Advanced");
  }

  return issues;
}

function questionGenerationIssues(q, target = null) {
  const issues = [];
  const vars = q.vars || [];
  const template = String(q.template || "");
  if (!q.title?.trim()) issues.push("missing title");
  if (!template.trim()) issues.push("missing question template");
  issues.push(...templateLatexIssues(template));
  issues.push(...syllabusScopeIssues(q, target));
  if (/q_?display|display|\\fracd[A-Za-z]d[A-Za-z]/i.test(template)) {
    issues.push("template contains malformed display placeholder or derivative");
  }
  if (/\$[^$]+\$\s*[A-Za-z0-9_()]+\s*=|\$[A-Za-z](?:_[^$]+)?\$\s*[A-Za-z0-9_()]|\$[A-Za-z]\([^$]+\)\$\s*[A-Za-z]/.test(template)) {
    issues.push("template contains duplicated math text");
  }

  issues.push(...formulaIssues(q.logic, vars).map(i => `logic ${i}`));
  if (!Array.isArray(q.dists) || q.dists.length !== 3) {
    issues.push("question must have exactly 3 diagnostic distractors");
  }
  (q.dists || []).forEach((d, i) => {
    if (!String(d.desc || "").trim()) issues.push(`distractor ${i + 1} missing description`);
    issues.push(...formulaIssues(d.formula, vars).map(issue => `distractor ${i + 1} ${issue}`));
  });
  return [...new Set(issues)];
}

function extractKeywords(text) {
  return [...new Set(String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(w => w.length >= 4)
    .filter(w => !new Set([
      "year", "topic", "subtopic", "question", "find", "given", "with", "from",
      "that", "this", "what", "which", "answer", "using", "show", "solve",
      "expression", "value", "following", "correct", "incorrect",
    ]).has(w)))];
}

function expandTopicMatchText(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/pythag(?:oras)?/g, "pythagoras pythagorean")
    .replace(/\btrig\b|trigonometric/g, "trigonometry trigonometric trig")
    .replace(/indices/g, "index indices powers")
    .replace(/surds/g, "surd irrational")
    .replace(/quadratics?/g, "quadratic parabola")
    .replace(/simultaneous/g, "simultaneous systems")
    .replace(/linear equations?/g, "linear equations algebra")
    .replace(/[^a-z0-9\s]/g, " ");
}

function topicMatchScore(source, target) {
  const sourceWords = new Set(extractKeywords(expandTopicMatchText(source)));
  const targetWords = extractKeywords(expandTopicMatchText(target));
  if (sourceWords.size === 0 || targetWords.length === 0) return 0;
  return targetWords.filter(w => sourceWords.has(w)).length;
}

function bookletMatchesGeneratorTopic(booklet, topic, subtopic) {
  const source = [
    booklet.name,
    booklet.topic_summary,
    ...(booklet.topics || []),
  ].join(" ");

  return (
    topicMatchScore(source, topic) > 0 ||
    topicMatchScore(source, subtopic) > 0 ||
    topicMatchScore(topic, source) > 0
  );
}

function buildQuestionQualityReport(q, target, referenceContext = "") {
  const warnings = [];
  const template = String(q.template || "");
  const haystack = `${q.title || ""} ${template}`.toLowerCase();
  const subtopicWords = extractKeywords(target.subtopic);
  const topicWords = extractKeywords(target.topic);
  const sourceWords = extractKeywords(referenceContext).slice(0, 60);

  if (q.year && q.year !== target.year) warnings.push(`year mismatch: returned ${q.year}, expected ${target.year}`);
  if (q.topic && q.topic !== target.topic) warnings.push(`topic mismatch: returned ${q.topic}, expected ${target.topic}`);
  if (q.subtopic && q.subtopic !== target.subtopic) warnings.push(`subtopic mismatch: returned ${q.subtopic}, expected ${target.subtopic}`);

  if (subtopicWords.length > 0 && !subtopicWords.some(w => haystack.includes(w))) {
    warnings.push("question wording does not clearly mention the selected subtopic");
  } else if (topicWords.length > 0 && !topicWords.some(w => haystack.includes(w))) {
    warnings.push("question wording does not clearly mention the selected topic");
  }

  if (sourceWords.length >= 6) {
    const overlap = sourceWords.filter(w => haystack.includes(w)).length;
    if (overlap < 2) warnings.push("low overlap with selected source material");
  }

  if (/Year\s+(7|8|9|10)/.test(target.year) && /\\frac\{d|derivative|differentiat|integral|\\int|limit/i.test(template)) {
    warnings.push("possible later-year calculus content for a junior year group");
  }
  warnings.push(...templateLatexIssues(template));
  warnings.push(...syllabusScopeIssues(q, target));

  const wordCount = template.split(/\s+/).filter(Boolean).length;
  if (target.difficulty === "Working Towards" && wordCount > 70) warnings.push("may be too wordy for Working Towards");
  if (target.difficulty === "Mastered") {
    const hasDepthSignal = /prove|justify|explain|compare|error|hence|show that|determine all|domain|range|parameter|condition|relationship|derive|without solving/i.test(`${q.title || ""} ${template}`);
    if (wordCount < 18 && !hasDepthSignal) warnings.push("may be too simple for Mastered");
  }

  const issues = questionGenerationIssues(q, target);
  const score = Math.max(0, 100 - warnings.length * 18 - issues.length * 25);
  return { score, warnings: [...new Set(warnings)], issues };
}

function buildSourceContext({ selectedBooklets, referenceNotes }) {
  const bookletLines = selectedBooklets.map((b, i) => [
    `Source ${i + 1}: ${b.name}`,
    b.year_group ? `Year: ${b.year_group}` : null,
    b.level ? `Course/level: ${b.level}` : null,
    b.topics?.length ? `Topics: ${b.topics.join(", ")}` : null,
    b.difficulty ? `Booklet difficulty: ${b.difficulty}/5` : null,
    b.topic_summary ? `Summary: ${b.topic_summary}` : null,
  ].filter(Boolean).join(" | "));

  const notes = String(referenceNotes || "").trim();
  const combined = [
    bookletLines.length ? "UPLOADED BOOKLET REFERENCES:\n" + bookletLines.join("\n") : "",
    notes ? "PASTED / UPLOADED REFERENCE EXTRACTS:\n" + notes : "",
  ].filter(Boolean).join("\n\n");

  return combined.slice(0, 12000);
}

function fileToBase64Payload(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const [, data = ""] = result.split(",");
      resolve({
        name: file.name,
        mime_type: file.type || "image/png",
        data,
      });
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function hasComplexLogic(payload) {
  const fields = [
    payload.logic || "",
    ...(payload.dists || []).map(d => d.formula || ""),
  ];
  return fields.some(f => {
    if (COMPLEX_JS_RE.test(f)) return true;
    // Check for descriptive variable names Gemini shouldn't have used
    const matches = [...f.matchAll(DESCRIPTIVE_VAR_RE)].map(m => m[1].toLowerCase());
    return matches.some(w => !KNOWN_MATHJS_FN.has(w));
  });
}

function randV(min, max, step) {
  const mn = parseFloat(min) || 0;
  const mx = parseFloat(max) || 10;
  const st = parseFloat(step) || 1;
  const steps = Math.floor((mx - mn) / st);
  return mn + Math.floor(Math.random() * (steps + 1)) * st;
}

/** Evaluate a formula for the admin preview panel (returns display-ready value). */
function evalF(formula, gen) {
  const r = _evalFormula(formula, gen || {});
  if (r === null || r === undefined) return null;
  if (typeof r === "number") return isFinite(r) ? parseFloat(r.toFixed(4)) : null;
  if (typeof r === "string") {
    return r.replace(/-?\d+\.\d{5,}/g, (m) => parseFloat(parseFloat(m).toFixed(4)).toString());
  }
  return r;
}

function renderWithKatex(text) {
  if (renderMathText) return renderMathText(text);
  if (!text) return null;
  // Normalise double-backslash to single (e.g. from JSON round-trips)
  let remaining = text.replace(/\\\\/g, '\\');

  // NOTE: We intentionally do NOT pre-escape bare $50-style currency here.
  // Doing so breaks legitimate LaTeX delimiters like $2, 5, 8, \dots$ and
  // also breaks smartRenderAnswer's own $…$ wrapping of pure-number answers.
  // Instead, the Gemini prompt instructs the model to emit \$50 for currency,
  // and textSpan below unescapes \$ → $ in plain text nodes.

  // Both regexes use negative lookbehind so \$ (explicitly escaped dollar)
  // is never consumed as a math delimiter.
  const blockRegex  = /(?<!\\)\$\$([\s\S]+?)(?<!\\)\$\$/g;
  const inlineRegex = /(?<!\\)\$([^$]+?)(?<!\\)\$/g;

  // Text nodes: unescape \$→$, render *bold*, and convert Gemini's "\ Step" separators to line breaks.
  const textSpan = (s, key) => {
    // 1. Un-escape currency dollars
    let t = s.replace(/\\\$/g, '$');
    // 2. Gemini sometimes uses "\ " (backslash-space) before an uppercase word or digit as a step
    //    separator — convert to an actual line break so steps stack vertically.
    t = t.replace(/\\ +(?=[A-Z0-9])/g, '\n');
    // 3. Also honour explicit \n sequences Gemini may embed
    t = t.replace(/\\n/g, '\n');

    // 4. Detect LaTeX commands (\ge, \leq, \sqrt, etc.) that ended up in a plain-text
    //    segment (e.g. template was written without $…$ around a math expression).
    //    Split on those sequences and render them as InlineMath so KaTeX handles them.
    //    Only triggers when there's a backslash followed by 2+ letters/digits.
    if (/\\\w{2,}/.test(t)) {
      const cmdRe = /(\\\w+(?:\{[^{}]*\})*)/g;
      const cmdParts = t.split(cmdRe);
      if (cmdParts.length > 1) {
        const renderPlain = (p, prefix) => {
          const boldSegs = p.split(/\*([^*]+)\*/);
          const renderLines = (seg, si) =>
            seg.split('\n').flatMap((line, li) =>
              li === 0 ? [line] : [<br key={`${prefix}-${si}-br-${li}`} />, line]
            );
          if (boldSegs.length === 1) return [<span key={`${prefix}-t`}>{renderLines(p, 0)}</span>];
          return boldSegs.map((seg, si) =>
            si % 2 === 1
              ? <strong key={`${prefix}-b-${si}`}>{seg}</strong>
              : <span key={`${prefix}-s-${si}`}>{renderLines(seg, si)}</span>
          );
        };
        return (
          <span key={key}>
            {cmdParts.flatMap((p, i) =>
              /^\\\w/.test(p)
                ? (() => { try { return [<InlineMath key={`${key}-cmd-${i}`}>{p}</InlineMath>]; } catch { return [<span key={`${key}-fb-${i}`}>{p}</span>]; } })()
                : renderPlain(p, `${key}-${i}`)
            )}
          </span>
        );
      }
    }

    // 5. Split on *bold* markdown
    const segments = t.split(/\*([^*]+)\*/);
    // 6. Within each text segment, split on newlines → insert <br/>
    const renderSeg = (seg, si) =>
      seg.split('\n').flatMap((line, li) =>
        li === 0 ? [line] : [<br key={`${si}-br-${li}`} />, line]
      );
    if (segments.length === 1) return <span key={key}>{renderSeg(t, 0)}</span>;
    return (
      <span key={key}>
        {segments.map((p, i) =>
          i % 2 === 1
            ? <strong key={i}>{p}</strong>
            : renderSeg(p, i)
        )}
      </span>
    );
  };

  const elements = [];
  let idx = 0;
  let blockMatch;
  let lastIndex = 0;

  while ((blockMatch = blockRegex.exec(remaining)) !== null) {
    if (blockMatch.index > lastIndex) {
      const preBlock = remaining.substring(lastIndex, blockMatch.index);
      inlineRegex.lastIndex = 0;
      let inlineLastIdx = 0, match;
      while ((match = inlineRegex.exec(preBlock)) !== null) {
        if (match.index > inlineLastIdx)
          elements.push(textSpan(preBlock.substring(inlineLastIdx, match.index), `t1-${idx++}`));
        elements.push(<InlineMath key={`m1-${idx++}`}>{match[1]}</InlineMath>);
        inlineLastIdx = match.index + match[0].length;
      }
      if (inlineLastIdx < preBlock.length)
        elements.push(textSpan(preBlock.substring(inlineLastIdx), `t2-${idx++}`));
    }
    elements.push(<div key={`b-${idx++}`} className="my-2"><BlockMath>{blockMatch[1]}</BlockMath></div>);
    lastIndex = blockMatch.index + blockMatch[0].length;
  }

  if (lastIndex < remaining.length) {
    const tail = remaining.substring(lastIndex);
    inlineRegex.lastIndex = 0;
    let inlineLastIdx = 0, match;
    while ((match = inlineRegex.exec(tail)) !== null) {
      if (match.index > inlineLastIdx)
        elements.push(textSpan(tail.substring(inlineLastIdx, match.index), `t3-${idx++}`));
      elements.push(<InlineMath key={`m2-${idx++}`}>{match[1]}</InlineMath>);
      inlineLastIdx = match.index + match[0].length;
    }
    if (inlineLastIdx < tail.length)
      elements.push(textSpan(tail.substring(inlineLastIdx), `t4-${idx++}`));
  }
  return elements;
}

const STEPPER_TABS = [
  { label: "Subject & topic", key: "subject" },
  { label: "Build question", key: "build" },
  { label: "Test & verify", key: "test" },
  { label: "Save to bank", key: "save" }
];

/**
 * Default system prompt for the Gemini question generator.
 * Defined at module level so the useState initial value and the
 * "Reset to default" button always reference the SAME text — previously
 * the reset button used a shorter copy that was missing sections 5 & 6,
 * causing Gemini to generate descriptive variable names (totalWays, etc.)
 * and malformed logic formulas.
 */
const DEFAULT_GEN_PROMPT =
`You are an expert NSW high school mathematics teacher and NESA curriculum designer. Your task is to generate high-quality, parameterised mathematics questions strictly aligned with the NSW Mathematics syllabus (Years 7–12).

### 1. SYLLABUS SCOPE & RESTRICTIONS
- **Strict Boundary:** Only generate questions within the NSW syllabus for the specified year group and topic. Do NOT include university-level content or concepts outside the NESA syllabus.
- **Course Sequencing:** Respect the selected year and course exactly. Do not borrow content from a later year or a more advanced course merely to increase difficulty.
- **Calculus Restrictions:** Year 11 excludes integration and optimisation. Extension-only concepts are allowed only when the requested course and year explicitly include them. Never use Taylor series, Fourier series, or epsilon-delta proofs.
- **Exam Conditions:** All questions must be solvable with pen, paper, and a NESA-approved scientific calculator within standard HSC/school exam time limits.
- **Uniqueness:** Every question must be meaningfully different from every other question in this batch — vary the context, structure, and technique tested.

### 2. DIFFICULTY CALIBRATION
- **Working Towards:** Single-step recall, direct substitution into a given formula, or reading a distinct value from a graph/expression. One operation, answer is immediate.
- **Basic:** Straightforward 1–2 step application of a known algorithmic technique. Standard textbook format, minimal trickery.
- **Consolidating:** 2–4 steps combining two mathematical techniques. Requires students to interpret the problem, set up the equation themselves, or perform algebraic manipulation before applying a formula.
- **Mastered:** The deepest reasoning available WITHIN the requested year and course. Never introduce later-year or extension-course content merely to make a question harder. Use technique selection, edge cases, abstract thinking, brief proofs/justifications, or valid cross-topic synthesis from earlier content.

### 3. CREATIVE QUESTION DESIGN (ANTI-STALENESS)
Apply one of the following "vectors" to your question design, especially for Consolidating and Mastered levels:
- **Forward Application:** Standard "solve this" embedded in a unique, non-cliché real-world context.
- **Reverse Engineering:** Provide the answer or the graph — ask the student to find the equation or starting conditions.
- **Error Analysis:** Show a fictional student's incorrect working. Ask the student to find the specific error and correct it.
- **Comparison:** Ask which of two models/approaches is more efficient or accurate for a given scenario. Use optimisation ONLY when it is explicitly inside the requested syllabus topic.
- **Visual Translation:** Describe a geometric or graphical scenario the student must translate into algebra (or vice versa).

### 4. PARAMETERISATION RULES
- Set variable ranges (min/max/step) so that ANY combination of values within those ranges produces a valid, non-degenerate question.
- For quadratics requiring real roots, set discriminant-safe ranges (b*b is always > 4*a*c for all valid values).
- For fraction questions, ensure denominators can never be zero.
- Prefer integer steps unless decimals are pedagogically necessary.
- Keep numbers "nice" — avoid answers that are recurring decimals or ugly surds unless the question specifically tests those.

### 5. SHORT-ANSWER QUESTIONS (q_type: "Short answer")
When generating a Short Answer question, still include three diagnostic \`dists\` entries describing common wrong answers. They are used for marking diagnostics but are not shown as answer choices.
- Set \`tolerance\` to a sensible numeric tolerance (e.g. 0.01 for decimal answers, 0 for exact integers).
- Set \`accepted_alternates\` to an array of LaTeX strings for equivalent correct answers (e.g. ["\\frac{1}{2}", "0.5"]).
- Set \`answer_format\` to "numeric" for numerical answers, or "expression" for algebraic expressions.
- The \`logic\` field must still evaluate to the primary correct answer.

### 6. VARIABLE NAMING — CRITICAL RULE
ALL variable names MUST be single lowercase letters from: a, b, c, d, f, g, h, k, m, n, p, q, r, s, t
- NEVER use descriptive names like "speed", "time", "distance", "beach_dist", "run_speed", "totalWays", "numItems", etc.
- Use the SAME single-letter names consistently in vars, template, logic, and dists.
- BAD: { "name": "run_speed", ... } with logic using run_speed → WRONG
- GOOD: { "name": "r", ... } with logic using r everywhere → CORRECT
- You may use LaTeX labels in the template to clarify meaning (e.g. "Let $r$ be the running speed"), but the JSON name field and all formula code must use only the single letter.

### 7. FORMULA SYNTAX — CRITICAL RULE
All logic and dist formulas are evaluated by math.js. Use math.js function names directly — do NOT prefix them with "math." or "Math.":
- CORRECT: combinations(n, k)       WRONG: math.combinations(n, k)
- CORRECT: permutations(n, k)       WRONG: Math.permutations(n, k)
- CORRECT: factorial(n)             WRONG: math.factorial(n)
- CORRECT: gcd(a, b)               WRONG: math.gcd(a, b)
- CORRECT: sqrt(x)                  WRONG: Math.sqrt(x)  (also fine: Math.sqrt but prefer sqrt)
- CORRECT: floor(x), ceil(x), abs(x), log(x), sin(x), cos(x), tan(x)
Available math.js functions: combinations, permutations, factorial, gcd, lcm, sqrt, cbrt, abs, floor, ceil, round, log, log2, log10, sin, cos, tan, asin, acos, atan, atan2, max, min, pow, mod
Wrap every logic and distractor formula in exactly one backtick template literal. Put computed expressions inside \`\${...}\`. Do NOT use arrow functions or multi-statement blocks.

### 8. LATEX OUTPUT RULES — CRITICAL
- For second derivatives, NEVER write \\frac{d^2x}{dt^2}; KaTeX interprets d^2x as d^{2x}. Write \\frac{d^{2}x}{dt^{2}}.
- For square roots around generated values, keep the \\sqrt braces separate from the placeholder. WRONG: \\sqrt{{{a}}}. RIGHT: \\sqrt{ {{a}} }. Use \\sqrt{a} when a is a symbolic letter.
- In logic and distractors, every \\frac numerator and denominator must be braced. WRONG: \`\\frac\${a}{x}\` or \`\\frac3{x}\`. RIGHT: \`\\frac{\${a}}{x}\` or \`\\frac{3}{x}\`.
- Use LaTeX function commands for named functions: write \\ln(x), \\sin(x), \\cos(x), never plain ln(x), sin(x), cos(x) inside LaTeX.`;

export default function QuestionEngine({ role = "admin" }) {
  const toast   = useToast();
  const confirm = useConfirm();

  const [year, setYear] = useState("Year 9");
  const [level, setLevel] = useState(getDefaultLevel("Year 9"));   // "Core"
  const [topic, setTopic] = useState(getDefaultTopic("Year 9", getDefaultLevel("Year 9")));
  const [subtopic, setSubtopic] = useState(getDefaultSubtopic("Year 9", getDefaultLevel("Year 9"), getDefaultTopic("Year 9", getDefaultLevel("Year 9"))));
  const [difficulty, setDifficulty] = useState("Consolidating");
  const [sigFigs,    setSigFigs]    = useState(3); // significant figures for computed answers
  const [qType, setQType] = useState("Multiple choice");

  // Short-answer config
  const [tolerance,          setTolerance]          = useState(0.01);
  const [acceptedAlternates, setAcceptedAlternates] = useState("");   // comma-separated raw input
  const [saPreviewInput,     setSaPreviewInput]     = useState("");
  const [saPreviewResult,    setSaPreviewResult]    = useState(null); // null | { correct, reason }

  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);
  const [logic, setLogic] = useState(DEFAULT_LOGIC);
  const [vars, setVars] = useState(DEFAULT_VARS);
  const [dists, setDists] = useState(DEFAULT_DISTS);
  const [varCtr, setVarCtr] = useState(4);
  const [distCtr, setDistCtr] = useState(3);
  
  const [svg, setSvg] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [visualJson, setVisualJson] = useState("");
  
  const [staticSource, setStaticSource] = useState("");
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [genMode, setGenMode] = useState("parameterize");

  const [bulkImportText, setBulkImportText] = useState("");
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState(null);
  const [csvImportMsg, setCsvImportMsg] = useState(null);

  const [preview, setPreview] = useState(null);
  const [bulkRows, setBulkRows] = useState(null);
  const [stressTestResult, setStressTestResult] = useState(null);
  const [activeTab, setActiveTab] = useState("subject");
  const [showBank,     setShowBank]     = useState(false);
  const [showGenerate, setShowGenerate] = useState(false);

  // Grant access modal
  const [grantModal,    setGrantModal]    = useState(null); // { year, topic, subtopic }
  const [grantProfiles, setGrantProfiles] = useState([]);
  const [grantStudentId, setGrantStudentId] = useState("");
  const [grantSaving,   setGrantSaving]   = useState(false);
  const [grantSuccess,  setGrantSuccess]  = useState(false);
  const [grantError,    setGrantError]    = useState("");

  // Select mode
  const [selectMode,  setSelectMode]  = useState(false);
  const [selectedQs,  setSelectedQs]  = useState(new Set());

  // Move-to-folder modal
  const [moveModal,    setMoveModal]    = useState(null); // { ids: number[] }
  const [moveYear,     setMoveYear]     = useState("Year 9");
  const [moveLevel,    setMoveLevel]    = useState(() => getDefaultLevel("Year 9"));
  const [moveTopic,    setMoveTopic]    = useState(() => getDefaultTopic("Year 9", getDefaultLevel("Year 9")));
  const [moveSubtopic, setMoveSubtopic] = useState(() => getDefaultSubtopic("Year 9", getDefaultLevel("Year 9"), getDefaultTopic("Year 9", getDefaultLevel("Year 9"))));
  const [moveSaving,   setMoveSaving]   = useState(false);

  const [bankView, setBankView] = useState("published");

  // Inline question preview (teacher bank view)
  const [expandedPreview, setExpandedPreview] = useState(null); // question id
  const [previewGen,      setPreviewGen]      = useState({});   // random gen values for expanded q

  const [savedQuestions, setSavedQuestions] = useState([]);
  const [questionsLoading, setQuestionsLoading] = useState(true);
  const [questionsError, setQuestionsError] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [questionTitle, setQuestionTitle] = useState("Untitled Question");
  const [nesaOutcome,   setNesaOutcome]   = useState("");
  const [stage,         setStage]         = useState("");
  const [expandedNodes, setExpandedNodes] = useState({});

  // AI Generate
  const [genYear,      setGenYear]      = useState("Year 9");
  const [genLevel,     setGenLevel]     = useState(getDefaultLevel("Year 9"));
  const [genTopics,    setGenTopics]    = useState(() => {
    const topic = getDefaultTopic("Year 9", getDefaultLevel("Year 9"));
    return [{ topic, subtopic: getDefaultSubtopic("Year 9", getDefaultLevel("Year 9"), topic) }];
  });
  const [genDifficulty,setGenDifficulty]= useState("Consolidating");
  const [genSearch,    setGenSearch]    = useState("");
  const [genSearchOpen,setGenSearchOpen]= useState(false);
  const genSearchRef = useRef(null);
  const [genCount,     setGenCount]     = useState(10);
  const [genMcqCount,  setGenMcqCount]  = useState(7);
  const [generatorMode,setGeneratorMode]= useState("bank");
  const [genSolutionMode, setGenSolutionMode] = useState("brief");

  // Topic search results — must be at component top level (Rules of Hooks)
  const genSearchResults = useMemo(() => {
    const q = genSearch.trim().toLowerCase();
    if (q.length < 2) return [];
    return SYLLABUS_INDEX
      .filter(item =>
        item.subtopic.toLowerCase().includes(q) ||
        item.topic.toLowerCase().includes(q)
      )
      .sort((a, b) => {
        const aS = a.subtopic.toLowerCase();
        const bS = b.subtopic.toLowerCase();
        const score = s => (s === q ? 0 : s.startsWith(q) ? 1 : 2);
        return score(aS) - score(bS) || aS.localeCompare(bS);
      })
      .slice(0, 8);
  }, [genSearch]);
  const [genLoading,   setGenLoading]   = useState(false);
  const [genResults,   setGenResults]   = useState([]); // array of { q, dismissed, added }
  const [genError,     setGenError]     = useState(null);
  const [genTopicErrors, setGenTopicErrors] = useState([]);
  const [genGenerationStats, setGenGenerationStats] = useState(null);
  const [showExportPanel, setShowExportPanel] = useState(false);
  const [exportFormat, setExportFormat] = useState("worksheet");
  const [exportTitle, setExportTitle] = useState("");
  const [exportTime, setExportTime] = useState("");
  const [exportShowAnswers, setExportShowAnswers] = useState(false);
  const [exportShowWorkedSolutions, setExportShowWorkedSolutions] = useState(false);
  const [exportSelectedIndexes, setExportSelectedIndexes] = useState(new Set());
  const [genModel,     setGenModel]     = useState("flash"); // "flash" | "pro"
  const [genShowPrompt,setGenShowPrompt]= useState(false);
  const [genSystemPrompt, setGenSystemPrompt] = useState(DEFAULT_GEN_PROMPT);
  const [genBooklets, setGenBooklets] = useState([]);
  const [genSelectedBookletIds, setGenSelectedBookletIds] = useState(new Set());
  const [genReferenceNotes, setGenReferenceNotes] = useState("");
  const [genSourceImages, setGenSourceImages] = useState([]);
  const [genShowSources, setGenShowSources] = useState(false);
  const genSourceFileRef = useRef(null);

  function resetGenTopics(year, level) {
    const topic = getDefaultTopic(year, level);
    setGenTopics([{ topic, subtopic: getDefaultSubtopic(year, level, topic) }]);
  }

  function updateGenTopic(index, newTopic) {
    const newSub = getDefaultSubtopic(genYear, genLevel, newTopic);
    setGenTopics(prev => prev.map((entry, i) =>
      i === index ? { topic: newTopic, subtopic: newSub } : entry
    ));
  }

  function updateGenSubtopic(index, newSub) {
    setGenTopics(prev => prev.map((entry, i) =>
      i === index ? { ...entry, subtopic: newSub } : entry
    ));
  }

  function addGenTopic() {
    if (genTopics.length >= 4) return;
    const topic = getDefaultTopic(genYear, genLevel);
    setGenTopics(prev => [...prev, {
      topic,
      subtopic: getDefaultSubtopic(genYear, genLevel, topic),
    }]);
  }

  function removeGenTopic(index) {
    if (genTopics.length <= 1) return;
    setGenTopics(prev => prev.filter((_, i) => i !== index));
  }

  // Analytics
  const [qAnalytics,      setQAnalytics]      = useState(null);  // map: question_id → { attempts, correct }
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsSubTab,  setAnalyticsSubTab]  = useState("lowest");
  const FLAG_THRESHOLD = 0.30; // questions below 30% flagged as problematic

  useEffect(() => {
    fetchQuestions();
    fetchGeneratorBooklets();
  }, []);

  // Re-evaluate the SA live checker when logic/tolerance/alternates change so the
  // result doesn't go stale after the user edits any of those fields.
  useEffect(() => {
    if (saPreviewInput.trim()) runSaPreview(saPreviewInput);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logic, tolerance, acceptedAlternates, sigFigs]);

  async function fetchGeneratorBooklets() {
    const { data } = await supabase
      .from("booklets")
      .select("id, name, year_group, level, topics, topic_summary, difficulty, file_url")
      .order("created_at", { ascending: false });
    setGenBooklets(data || []);
  }

  async function fetchQuestions() {
    setQuestionsLoading(true);
    setQuestionsError(null);
    const { data, error } = await supabase
      .from('questions')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error("Error fetching questions:", error);
      setQuestionsError(error.message || "Question Bank could not load.");
      setSavedQuestions([]);
    } else {
      setSavedQuestions(data || []);
    }
    setQuestionsLoading(false);
  }

  async function loadAnalytics() {
    if (qAnalytics) return; // already loaded
    setAnalyticsLoading(true);
    const { data } = await supabase
      .from('student_results')
      .select('question_id, score, total');
    if (data) {
      const map = {};
      data.forEach(r => {
        if (!map[r.question_id]) map[r.question_id] = { attempts: 0, correct: 0 };
        map[r.question_id].attempts += r.total  || 1;
        map[r.question_id].correct  += r.score  || 0;
      });
      setQAnalytics(map);
    }
    setAnalyticsLoading(false);
  }

  const taRef = useRef(null);

  function toggleNode(nodeId) {
    setExpandedNodes(prev => ({ ...prev, [nodeId]: !prev[nodeId] }));
  }

  function handlePaste(e) {
    const items = e.clipboardData.items;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf("image") !== -1) {
        const file = items[i].getAsFile();
        setImageFile(file);
        setImagePreview(URL.createObjectURL(file));
        break;
      }
    }
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve(reader.result.split(',')[1]); 
      reader.onerror = error => reject(error);
    });
  }

  const isSenior = isSeniorYear(year);

  function handleYearChange(newYear) {
    const defaultLvl   = getDefaultLevel(newYear);
    const defaultTopic = getDefaultTopic(newYear, defaultLvl);
    const defaultSub   = getDefaultSubtopic(newYear, defaultLvl, defaultTopic);
    setYear(newYear);
    setLevel(defaultLvl);
    setTopic(defaultTopic);
    setSubtopic(defaultSub);
  }

  function handleLevelChange(newLevel) {
    const defaultTopic = getDefaultTopic(year, newLevel);
    const defaultSub   = getDefaultSubtopic(year, newLevel, defaultTopic);
    setLevel(newLevel);
    setTopic(defaultTopic);
    setSubtopic(defaultSub);
  }

  function handleTopicChange(newTopic) {
    const defaultSub = getDefaultSubtopic(year, level, newTopic);
    setTopic(newTopic);
    setSubtopic(defaultSub);
  }

  function insertLatex(str) {
    const ta = taRef.current;
    if (!ta) return;
    const s = ta.selectionStart, e = ta.selectionEnd;
    const next = template.slice(0, s) + str + template.slice(e);
    setTemplate(next);
    setTimeout(() => { ta.focus(); ta.selectionStart = ta.selectionEnd = s + str.length; }, 0);
  }

  function addVar() {
    const names = ["d", "e", "f", "g", "h", "k", "m", "p"];
    setVars(v => [...v, { id: varCtr, name: names[varCtr % names.length], min: "1", max: "10", step: "1" }]);
    setVarCtr(c => c + 1);
  }

  function updateVar(id, field, val) {
    setVars(v => v.map(r => r.id === id ? { ...r, [field]: val } : r));
  }

  function removeVar(id) {
    setVars(v => v.filter(r => r.id !== id));
  }

  function addDist() {
    setDists(d => [...d, { id: distCtr, desc: "", formula: "`${a} * ${b}`" }]);
    setDistCtr(c => c + 1);
  }

  function updateDist(id, field, val) {
    setDists(d => d.map(r => r.id === id ? { ...r, [field]: val } : r));
  }

  function buildGen() {
    const gen = {};
    vars.forEach(v => { gen[v.name] = randV(v.min, v.max, v.step); });
    return gen;
  }

  function genSingle() {
    setBulkRows(null);
    setStressTestResult(null); 
    setSaPreviewInput("");
    setSaPreviewResult(null);
    const gen = buildGen();
    const answer = evalF(logic, gen);
    const distResults = dists.map(d => evalF(d.formula, gen));
    const qText = evalTemplateExprs(template, gen);
    setPreview({ gen, answer, distResults, qText });
  }

  function genBulk() {
    setPreview(null);
    setStressTestResult(null); 
    const rows = Array.from({ length: 5 }, () => {
      const gen = buildGen();
      const answer = evalF(logic, gen);
      const distResults = dists.map(d => evalF(d.formula, gen));
      return { gen, answer, distResults };
    });
    setBulkRows({ rows });
  }

  function runStressTest() {
    setPreview(null);
    setBulkRows(null);
    const isError = (val) => val === null || val === undefined || String(val).includes('NaN') || String(val).includes('Infinity');
    let passed = true;
    let errorDetails = null;

    for (let i = 0; i < 100; i++) {
      const gen = buildGen();
      const ans = evalF(logic, gen);
      if (isError(ans)) {
        passed = false;
        errorDetails = { type: 'Correct Answer Logic', vars: gen, formula: logic, output: ans };
        break;
      }

      let distFailed = false;
      for (let j = 0; j < dists.length; j++) {
        const distAns = evalF(dists[j].formula, gen);
        if (isError(distAns)) {
          passed = false;
          errorDetails = { type: `Distractor: ${dists[j].desc || `Option ${j+1}`}`, vars: gen, formula: dists[j].formula, output: distAns };
          distFailed = true;
          break;
        }
      }
      if (distFailed) break;
    }

    if (passed) {
      setStressTestResult({ status: 'pass' });
    } else {
      let suggestion = "";
      const outputStr = String(errorDetails.output);
      if (outputStr.includes('Infinity') || outputStr.includes('NaN')) {
        const zeroVars = Object.keys(errorDetails.vars).filter(k => parseFloat(errorDetails.vars[k]) === 0);
        if (zeroVars.length > 0) {
          suggestion = `You are likely dividing by zero. Try changing the Min or Max of variable '${zeroVars.join(', ')}' so it cannot roll a 0.`;
        } else {
          suggestion = `The math resulted in an impossible number. Check for negative square roots.`;
        }
      } else if (outputStr === "null") {
        suggestion = `The logic formula failed to execute entirely. Check for syntax errors.`;
      }
      setStressTestResult({ status: 'fail', details: errorDetails, suggestion: suggestion });
    }
  }

  async function handleAIGenerate() {
    if (!staticSource && !imageFile) return;
    setIsGenerating(true);

    try {
      // The API key lives in a Supabase Edge Function secret — never in the client bundle.
      // Build request body and delegate to the parameterize-question Edge Function.

      const body = {
        source:     staticSource,
        mode:       genMode,
        q_type:     qType,
        year:       year,
        difficulty: difficulty,
        topic:      topic,
        subtopic:   subtopic,
      };
      if (imageFile) {
        body.image_base64 = await fileToBase64(imageFile);
        body.image_mime   = imageFile.type;
      }

      const { data, error } = await supabase.functions.invoke("parameterize-question", { body });
      if (error || data?.error) {
        console.error("parameterize-question error:", error || data?.error);
        toast.error("API error", { description: error?.message || data?.error || "Unknown error" });
        return;
      }

      // Auto-fix any multi-character variable names Gemini produced
      const { payload: rawPayload, renamed } = sanitisePayload(data.question);
      if (Object.keys(renamed).length > 0) {
        const renames = Object.entries(renamed).map(([o, n]) => `"${o}" → "${n}"`).join(", ");
        toast.info("Variable names auto-fixed", {
          description: `Renamed: ${renames}. Check formulas before saving.`,
        });
      }
      const payload = normalisePayloadFormulaLatex(rawPayload);

      // Warn if Gemini generated complex JS or descriptive variable names.
      if (hasComplexLogic(payload)) {
        toast.warning("Logic formula needs manual review", {
          description:
            "The AI may have used multi-statement JS (function/let/return) or descriptive " +
            "variable names (e.g. totalWays, numItems) instead of single letters. " +
            "Only simple math expressions with single-letter variables are supported. " +
            "Please check and simplify the logic/distractor fields before saving.",
          duration: 12000,
        });
      }

      setQuestionTitle(payload.title || payload.Title || "");
      
      if (payload.vars && payload.vars.length > 0) {
        const formattedVars = payload.vars.map((v, i) => ({...v, id: i, min: String(v.min), max: String(v.max), step: String(v.step)}));
        setVars(formattedVars);
        setVarCtr(formattedVars.length);
      } else {
        setVars([]);
      }
      
      setTemplate(payload.template || payload.Template || "");
      setLogic(payload.logic || payload.Logic || "");
      
      if (payload.dists && payload.dists.length > 0) {
        const formattedDists = payload.dists.map((d, i) => ({...d, id: i}));
        setDists(formattedDists);
        setDistCtr(formattedDists.length);
      } else {
        setDists([]);
      }
      
      setSvg(payload.svg || payload.Svg || "");
      setImageUrl(payload.image_url || payload.imageUrl || "");
      setVisualJson(payload.visual ? JSON.stringify(payload.visual, null, 2) : "");

      // If the AI returned SA fields, load them
      if (payload.tolerance != null)           setTolerance(parseFloat(payload.tolerance) || 0.01);
      if (Array.isArray(payload.accepted_alternates) && payload.accepted_alternates.length) {
        setAcceptedAlternates(payload.accepted_alternates.join(', '));
      }

    } catch (error) {
      console.error("🚨 CRASH:", error);
      toast.error("Failed to generate question", { description: error.message || "AI output could not be parsed." });
    } finally {
      setIsGenerating(false);
    }
  }

  async function handleSaveToBank() {
    const targetStatus = role === "admin" ? "published" : "pending_approval";

    // Parse accepted_alternates from the comma-separated text input
    const parsedAlternates = acceptedAlternates
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);

    const visual = visualJson.trim() ? normaliseMathVisual(visualJson) : null;
    if (visualJson.trim() && !visual) {
      toast.error("Graph recipe is invalid", { description: "Check the JSON and graph bounds before saving." });
      return;
    }

    const questionData = {
      title:               questionTitle,
      year:                year,
      level:               level,
      topic:               topic,
      subtopic:            subtopic,
      difficulty:          difficulty,
      q_type:              qType,
      vars:                vars,
      template:            template,
      logic:               logic,
      dists:               dists,
      svg:                 svg,
      image_url:           imageUrl,
      ...(visual ? { visual } : {}),
      status:              targetStatus,
      nesa_outcome:        nesaOutcome || null,
      stage:               stage       || null,
      sig_figs:            sigFigs     || 3,
      // Short-answer fields (safe to save for MC too — DB has defaults)
      answer_format:       qType === 'Short answer' ? 'numeric' : null,
      tolerance:           qType === 'Short answer' ? tolerance : null,
      accepted_alternates: qType === 'Short answer' ? parsedAlternates : null,
    };

    if (editingId) {
      await supabase.from('questions').update(questionData).eq('id', editingId);
    } else {
      await supabase.from('questions').insert([questionData]);
    }
    
    await fetchQuestions(); 
    
    setEditingId(null);
    setQuestionTitle("Untitled Question");
    setNesaOutcome("");
    setStage("");
    setSvg("");
    setImageUrl("");
    setVisualJson("");
    setTolerance(0.01);
    setAcceptedAlternates("");
    setSaPreviewInput("");
    setSaPreviewResult(null);
    
    if (role === "teacher") {
      toast.success("Sent to Approval Queue", { description: "An admin will review it shortly." });
    } else {
      toast.success("Question saved");
    }
    
    setShowBank(true);
  }

  function loadFromBank(q) {
    setYear(q.year);
    if (q.level) setLevel(q.level);
    setTopic(q.topic);
    setSubtopic(q.subtopic);
    setDifficulty(q.difficulty);
    setSigFigs(q.sig_figs || 3);
    setQType(q.q_type || "Multiple choice");

    setVars(q.vars || []);
    setTemplate(q.template || "");
    setLogic(q.logic || "");
    setDists(q.dists || []);
    setSvg(q.svg || "");
    setImageUrl(q.image_url || "");
    setVisualJson(q.visual ? JSON.stringify(q.visual, null, 2) : "");

    setQuestionTitle(q.title || "Untitled Question");
    setNesaOutcome(q.nesa_outcome || "");
    setStage(q.stage || "");
    setEditingId(q.id);

    // Short-answer fields
    setTolerance(q.tolerance ?? 0.01);
    const alts = Array.isArray(q.accepted_alternates) ? q.accepted_alternates : [];
    setAcceptedAlternates(alts.join(', '));
    setSaPreviewInput("");
    setSaPreviewResult(null);

    setShowBank(false);
    setActiveTab("build");
  }

  async function deleteFromBank(id, e) {
    e.stopPropagation();
    const ok = await confirm("Delete this question?", {
      title: "Delete question",
      description: "This will permanently remove the question from the bank for all tutors and students. This cannot be undone.",
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (!ok) return;
    await supabase.from('questions').delete().eq('id', id);
    await fetchQuestions();
  }

  async function approveQuestion(id, e) {
    e.stopPropagation();
    await supabase.from('questions').update({ status: 'published' }).eq('id', id);
    await fetchQuestions();
  }

  async function toggleFlag(questionId, currentFlagged) {
    const newValue = !currentFlagged;
    // Optimistic update so the UI responds instantly
    setSavedQuestions(prev =>
      prev.map(q => q.id === questionId ? { ...q, flagged: newValue } : q)
    );
    const { error } = await supabase
      .from('questions')
      .update({ flagged: newValue })
      .eq('id', questionId);
    // Roll back optimistic update and re-fetch if DB call failed
    if (error) {
      console.error("Flag toggle failed:", error);
      await fetchQuestions();
    }
  }

  /** Generate random var values and expand the inline preview for a question. */
  function buildPreviewGen(q) {
    const vars = Array.isArray(q.vars) ? q.vars : [];
    const gen = {};
    vars.forEach(v => {
      gen[v.name] = randV(
        parseFloat(v.min)  ?? 0,
        parseFloat(v.max)  ?? 10,
        parseFloat(v.step) ?? 1
      );
    });
    return gen;
  }

  function togglePreview(q) {
    if (expandedPreview === q.id) {
      setExpandedPreview(null);
      setPreviewGen({});
    } else {
      setExpandedPreview(q.id);
      setPreviewGen(buildPreviewGen(q));
    }
  }

  function rerollPreview(q) {
    setPreviewGen(buildPreviewGen(q));
  }

  /** Render a computed answer/distractor value with KaTeX. */
  function _renderAnswerWithGen(formula, gen) {
    const val = evalF(formula, gen);
    if (val === null || val === undefined) return <span className="text-slate-400">—</span>;
    const str = dedupeDisplayValue(String(val));
    if (!str || str === "—") return <span className="text-slate-400">—</span>;
    const hasLatex  = /[\\^_{}]/.test(str);
    const isPureNum = /^-?[\d.,]+(%|°)?$/.test(str.trim());
    return renderWithKatex(hasLatex || isPureNum ? `$${str}$` : str);
  }

  async function openGrantModal(year, topic, subtopic, e) {
    e.stopPropagation();
    setGrantModal({ year, topic, subtopic });
    setGrantStudentId("");
    setGrantSuccess(false);
    setGrantError("");
    if (!grantProfiles.length) {
      const { data } = await supabase.from("profiles").select("student_id, full_name, year_group, level").order("full_name");
      setGrantProfiles(data || []);
    }
  }

  async function saveGrant() {
    if (!grantStudentId || !grantModal) return;
    setGrantSaving(true);
    setGrantError("");
    const { error: delErr } = await supabase
      .from("student_access_grants")
      .delete()
      .eq("student_id", grantStudentId)
      .eq("subtopic", grantModal.subtopic);
    if (delErr) {
      setGrantSaving(false);
      setGrantError(delErr.message || "Failed to update access — check Supabase permissions.");
      return;
    }
    const { error } = await supabase.from("student_access_grants").insert({
      student_id: grantStudentId,
      year:       grantModal.year     || null,
      topic:      grantModal.topic    || null,
      subtopic:   grantModal.subtopic || null,
    });
    setGrantSaving(false);
    if (error) {
      setGrantError(error.message || "Failed to save — check Supabase permissions.");
    } else {
      setGrantSuccess(true);
      setGrantStudentId("");
    }
  }

  async function cloneQuestion(q, e) {
    e.stopPropagation();
    const { id: _id, created_at: _created_at, ...qData } = q;
    qData.title = `${q.title} (Copy)`;
    qData.status = role === "admin" ? 'published' : 'pending_approval';
    
    await supabase.from('questions').insert([qData]);
    await fetchQuestions();
    toast.success(
      role === "teacher" ? "Cloned and sent to Approval Queue" : "Question cloned"
    );
  }

  // ── Select helpers ────────────────────────────────────────────────────────
  function toggleSelectQ(id) {
    setSelectedQs(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function toggleSelectGroup(qs) {
    const ids = qs.map(q => q.id);
    const allSelected = ids.every(id => selectedQs.has(id));
    setSelectedQs(prev => {
      const next = new Set(prev);
      if (allSelected) ids.forEach(id => next.delete(id));
      else             ids.forEach(id => next.add(id));
      return next;
    });
  }

  function clearSelect() { setSelectedQs(new Set()); setSelectMode(false); }

  // ── Move-to-folder ─────────────────────────────────────────────────────────
  function openMoveModal(ids) {
    const first = savedQuestions.find(q => ids.includes(q.id));
    const y  = first?.year     || "Year 9";
    const lv = first?.level    || getDefaultLevel(y);
    const tp = first?.topic    || getDefaultTopic(y, lv);
    const st = first?.subtopic || getDefaultSubtopic(y, lv, tp);
    setMoveYear(y); setMoveLevel(lv); setMoveTopic(tp); setMoveSubtopic(st);
    setMoveModal({ ids });
  }

  async function confirmMove() {
    if (!moveModal) return;
    setMoveSaving(true);
    await Promise.all(
      moveModal.ids.map(id =>
        supabase.from('questions').update({
          year: moveYear, level: moveLevel, topic: moveTopic, subtopic: moveSubtopic,
        }).eq('id', id)
      )
    );
    await fetchQuestions();
    setMoveSaving(false);
    setMoveModal(null);
    clearSelect();
  }

  async function bulkDelete(ids) {
    const ok = await confirm(
      `Permanently delete ${ids.length} question${ids.length !== 1 ? 's' : ''}?`,
      {
        title: "Delete questions",
        description: "These questions will be removed for every tutor and student. This cannot be undone.",
        confirmLabel: `Delete ${ids.length}`,
        variant: "danger",
      }
    );
    if (!ok) return;
    await Promise.all(ids.map(id => supabase.from('questions').delete().eq('id', id)));
    await fetchQuestions();
    clearSelect();
    toast.success(`Deleted ${ids.length} question${ids.length !== 1 ? 's' : ''}`);
  }

  async function bulkApprove(ids) {
    await Promise.all(ids.map(id => supabase.from('questions').update({ status: 'published' }).eq('id', id)));
    await fetchQuestions();
    clearSelect();
  }

  function sanitizeJSON(jsonString) {
    let cleaned = jsonString.trim();
    cleaned = cleaned.replace(/,\s*([}\]])/g, '$1');
    if (!cleaned.startsWith('[') && cleaned.startsWith('{')) {
      cleaned = `[${cleaned}]`;
    }
    return cleaned;
  }

  async function handleBulkImport() {
    try {
      setIsImporting(true);
      setImportError(null); 
      
      let parsedData;
      
      try {
        parsedData = JSON.parse(bulkImportText);
      } catch (_initialErr) {
        try {
          const cleanedText = sanitizeJSON(bulkImportText);
          parsedData = JSON.parse(cleanedText);
          setBulkImportText(cleanedText); 
        } catch (secondErr) {
          const match = secondErr.message.match(/at position (\d+)/);
          let positionStr = "";
          if (match) {
            const pos = parseInt(match[1]);
            const lines = bulkImportText.substring(0, pos).split('\n');
            const line = lines.length;
            const col = lines[lines.length - 1].length + 1;
            positionStr = `Line ${line}, Character ${col}`;
          }
          throw new Error(`Invalid JSON syntax. ${positionStr ? `Check near ${positionStr}.` : ''} Error: ${secondErr.message}`);
        }
      }

      if (!Array.isArray(parsedData)) {
        throw new Error("Input must be a JSON array starting with '[' and ending with ']'");
      }

      const targetStatus = role === "admin" ? "published" : "pending_approval";
      // Whitelist only known DB columns — unknown fields would cause a schema-cache error
      const safeDataForDB = parsedData.map(q => ({
        title:               q.title        || "Untitled Question",
        year:                q.year         || null,
        level:               q.level        || "",
        topic:               q.topic        || null,
        subtopic:            q.subtopic     || null,
        difficulty:          q.difficulty   || null,
        q_type:              q.q_type       || "Multiple choice",
        vars:                q.vars         || [],
        template:            q.template     || "",
        logic:               q.logic        || "",
        dists:               q.dists        || [],
        svg:                 q.svg          || null,
        image_url:           q.image_url    || null,
        ...(normaliseMathVisual(q.visual) ? { visual: normaliseMathVisual(q.visual) } : {}),
        nesa_outcome:        q.nesa_outcome || null,
        stage:               q.stage        || null,
        status:              targetStatus,
        // Short-answer fields
        answer_format:       q.answer_format       || null,
        tolerance:           q.tolerance           ?? null,
        accepted_alternates: q.accepted_alternates || null,
      }));

      const { error: insertError } = await supabase.from('questions').insert(safeDataForDB);
      if (insertError) throw new Error("Database insert failed: " + insertError.message);

      toast.success(`Imported ${safeDataForDB.length} question${safeDataForDB.length !== 1 ? "s" : ""}`);
      setBulkImportText("");
      await fetchQuestions(); 
      
    } catch (err) {
      console.error("Bulk Import Error:", err);
      setImportError(err.message);
    } finally {
      setIsImporting(false);
    }
  }

  // ── CSV Import ────────────────────────────────────────────────────────────
  // Expected columns (order matters, header row required):
  // title, topic, subtopic, year, level, difficulty, template, answer, distractor1, distractor2, distractor3
  async function handleCsvImport(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvImportMsg(null);

    const text = await file.text();
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    if (lines.length < 2) { setCsvImportMsg({ ok: false, text: "CSV has no data rows." }); return; }

    // Simple CSV parser (handles quoted fields)
    function parseRow(line) {
      const out = [];
      let cur = "", inQ = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') { inQ = !inQ; }
        else if (ch === "," && !inQ) { out.push(cur.trim()); cur = ""; }
        else { cur += ch; }
      }
      out.push(cur.trim());
      return out;
    }

    const header = parseRow(lines[0]).map(h => h.toLowerCase().replace(/\s+/g, "_"));
    const idx = (name) => header.indexOf(name);

    const required = ["title","topic","subtopic","template","answer"];
    const missing  = required.filter(k => idx(k) === -1);
    if (missing.length) {
      setCsvImportMsg({ ok: false, text: `Missing required columns: ${missing.join(", ")}` });
      return;
    }

    const targetStatus = role === "admin" ? "published" : "pending_approval";
    const rows = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = parseRow(lines[i]);
      const get  = (name) => (cols[idx(name)] ?? "").trim();
      const answer = get("answer");
      // Wrap answer/distractors as safe JS expressions for evalFormula
      const toFormula = (v) => /^-?\d+(\.\d+)?$/.test(v) ? v : JSON.stringify(v);
      rows.push({
        title:      get("title") || "Imported Question",
        topic:      get("topic"),
        subtopic:   get("subtopic"),
        year:       get("year")       || year,
        level:      get("level")      || level,
        difficulty: get("difficulty") || "Basic",
        q_type:     "static",
        vars:       [],
        template:   get("template"),
        logic:      toFormula(answer),
        dists: [get("distractor1"), get("distractor2"), get("distractor3")]
          .filter(Boolean)
          .map(d => ({ formula: toFormula(d) })),
        svg:          null,
        image_url:    null,
        nesa_outcome: get("nesa_outcome") || null,
        stage:        get("stage")        || null,
        status:       targetStatus,
      });
    }

    const { error } = await supabase.from("questions").insert(rows);
    if (error) { setCsvImportMsg({ ok: false, text: `DB error: ${error.message}` }); return; }
    setCsvImportMsg({ ok: true, text: `Imported ${rows.length} question${rows.length !== 1 ? "s" : ""} successfully!` });
    await fetchQuestions();
    e.target.value = "";
  }

  // Derived options — computed from shared helpers (no more inline SYLLABUS_DATA refs)
  function renderBuilderTab() {
    return (
      <div className="grid grid-cols-[1fr_380px] gap-4 items-start">
        <div>
          <div className="bg-gradient-to-br from-blue-50 to-indigo-50 p-6 rounded-xl border border-blue-100 mb-4 shadow-sm ring-1 ring-white">
            <h3 className="text-base font-bold text-blue-900 mb-2 flex items-center">
              <Sparkles size={16} className="text-amber-500" /> AI Auto-Parameterizer
            </h3>
            <p className="text-sm text-blue-700 mb-4">
              Type a question, or <strong>click the box and press Ctrl+V to paste a screenshot</strong>.
            </p>
            <div className="flex flex-col gap-3">
              <div className="flex gap-4">
                <textarea
                  className="flex-1 p-3 bg-white text-slate-900 border border-blue-200 rounded-lg text-sm shadow-sm focus:outline-none focus:border-amber-400 focus:ring-4 focus:ring-amber-400/10 transition-all"
                  rows="2"
                  placeholder="Type text or paste an image here..."
                  value={staticSource}
                  onChange={(e) => setStaticSource(e.target.value)}
                  onPaste={handlePaste}
                />
                <div className="flex flex-col gap-2">
                  <select
                    value={genMode}
                    onChange={(e) => setGenMode(e.target.value)}
                    className="px-3 py-2 border border-blue-200 rounded-xl text-sm font-bold bg-white focus:outline-none focus:border-amber-400 transition-all"
                  >
                    <option value="parameterize">Mode: Auto-Parameterize</option>
                    <option value="static">Mode: Exact Copy</option>
                  </select>
                  <button
                    onClick={handleAIGenerate}
                    disabled={isGenerating || (!staticSource && !imageFile)}
                    className="bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 px-6 rounded-lg shadow-sm text-sm h-full min-w-[160px]"
                  >
                    {isGenerating ? "Generating..." : "Generate Magic"}
                  </button>
                </div>
              </div>
              {imagePreview && (
                <div className="relative w-max mt-2 border-2 border-blue-200 rounded-lg p-1 bg-white shadow-sm">
                  <img src={imagePreview} className="max-h-24 object-contain rounded" />
                  <button 
                    onClick={() => { setImageFile(null); setImagePreview(null); }}
                    className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full p-1"
                  >
                    <XCircle size={14} />
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 mb-4 shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-base font-bold text-blue-800">Question template</h3>
              <div className="flex space-x-2">
                {TOOLBAR.map(t => (
                  <button key={t.label} className="px-2 py-0.5 bg-slate-100 border border-slate-200 rounded text-xs text-slate-700 font-mono hover:bg-slate-200 transition-colors" onClick={() => insertLatex(t.label)}>
                    {t.display}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              ref={taRef} value={template} onChange={e => setTemplate(e.target.value)} rows={5}
              className="w-full mt-1 p-3 border border-slate-300 rounded-lg font-mono outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10 transition-all shadow-inner"
              spellCheck={false}
            />
            <div className="mt-3 text-gray-800 bg-slate-50 border border-slate-200 p-4 rounded-lg overflow-x-auto min-h-[60px]">
              {renderWithKatex(template)}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 mb-4 shadow-sm">
            <h3 className="text-base font-bold text-blue-800 mb-4">Visuals & Diagrams (Optional)</h3>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1 uppercase tracking-wide">Custom Image URL</label>
                <input 
                  type="text" 
                  value={imageUrl} 
                  onChange={e => setImageUrl(e.target.value)} 
                  placeholder="https://..." 
                  className="w-full p-3 border border-slate-300 rounded-lg text-sm bg-slate-50 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10 transition-all shadow-inner"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1 uppercase tracking-wide">JSXGraph Recipe</label>
                <textarea
                  value={visualJson}
                  onChange={e => setVisualJson(e.target.value)}
                  rows={5}
                  placeholder={'{"type":"function_graph","expressions":["x^2 - {{a}}"],"xMin":-5,"xMax":5,"yMin":-5,"yMax":8}'}
                  className="w-full p-3 border border-slate-300 rounded-lg text-sm font-mono bg-slate-50 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10 transition-all shadow-inner"
                  spellCheck={false}
                />
                <p className="mt-1 text-xs text-slate-400">Use <span className="font-mono">function_graph</span> or <span className="font-mono">slope_field</span>. Existing SVG remains available below for older questions.</p>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1 uppercase tracking-wide">SVG Code</label>
                <textarea 
                  value={svg} 
                  onChange={e => setSvg(e.target.value)} 
                  rows={3} 
                  placeholder="<svg>...</svg>" 
                  className="w-full p-3 border border-slate-300 rounded-lg text-sm font-mono bg-slate-50 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10 transition-all shadow-inner"
                  spellCheck={false}
                />
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 mb-4 shadow-sm">
            <div className="flex items-center mb-2 justify-between">
              <h3 className="text-base font-bold text-blue-800">Variable parameterisation</h3>
              <button className="flex items-center gap-1 bg-amber-50 text-amber-700 border border-amber-200 rounded py-1.5 px-3 text-xs font-bold hover:bg-amber-100 transition-all shadow-sm" onClick={addVar}>
                <Plus size={14} /> Add variable
              </button>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-slate-500 text-left border-b border-slate-100">
                  <th className="px-2 pb-2 font-bold uppercase tracking-wide text-xs">Name</th>
                  <th className="px-2 pb-2 font-bold uppercase tracking-wide text-xs">Min</th>
                  <th className="px-2 pb-2 font-bold uppercase tracking-wide text-xs">Max</th>
                  <th className="px-2 pb-2 font-bold uppercase tracking-wide text-xs">Step</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {vars.map((v) => (
                  <tr key={v.id} className="border-b border-slate-50">
                    <td className="px-2 py-2"><input className="bg-slate-50 border border-slate-300 rounded-md px-3 py-2 w-16 font-mono outline-none focus:border-blue-500 focus:bg-white transition-all shadow-inner" value={v.name} onChange={e => updateVar(v.id, "name", e.target.value)}/></td>
                    <td className="px-2 py-2"><input className="bg-slate-50 border border-slate-300 rounded-md px-3 py-2 w-16 font-mono outline-none focus:border-blue-500 focus:bg-white transition-all shadow-inner" value={v.min} onChange={e => updateVar(v.id, "min", e.target.value)} type="number"/></td>
                    <td className="px-2 py-2"><input className="bg-slate-50 border border-slate-300 rounded-md px-3 py-2 w-16 font-mono outline-none focus:border-blue-500 focus:bg-white transition-all shadow-inner" value={v.max} onChange={e => updateVar(v.id, "max", e.target.value)} type="number"/></td>
                    <td className="px-2 py-2"><input className="bg-slate-50 border border-slate-300 rounded-md px-3 py-2 w-16 font-mono outline-none focus:border-blue-500 focus:bg-white transition-all shadow-inner" value={v.step} onChange={e => updateVar(v.id, "step", e.target.value)} type="number"/></td>
                    <td className="px-2 py-2 text-right"><button onClick={() => removeVar(v.id)} className="text-slate-400 hover:text-red-600 hover:bg-red-50 p-1.5 rounded transition-colors"><Trash2 size={16} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 mb-4 shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-base font-bold text-blue-800">Evaluation logic</h3>
              <div className="flex items-center gap-2">
                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">Sig. figs</label>
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={sigFigs}
                  onChange={e => setSigFigs(Math.max(1, Math.min(6, Number(e.target.value) || 3)))}
                  className="w-14 px-2 py-1 text-sm font-mono border border-slate-300 rounded-lg focus:border-blue-500 focus:outline-none text-center"
                  title="Computed answers will be rounded to this many significant figures"
                />
              </div>
            </div>
            <textarea value={logic} onChange={e => setLogic(e.target.value)} rows={2} className="w-full mt-1 p-3 border border-slate-300 rounded-lg font-mono outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10 transition-all shadow-inner" spellCheck={false}/>
            <div className="mt-3 text-gray-800 bg-slate-50 border border-slate-200 p-4 rounded-lg flex items-center shadow-sm">
              <strong className="text-slate-500 mr-3 text-sm uppercase tracking-wider">Sample eval:</strong>
              <div className="flex-1 font-mono">
                {(() => { 
                  try { 
                    const gen = {}; 
                    vars.forEach(v => { gen[v.name] = randV(v.min, v.max, v.step); }); 
                    return renderWithKatex(`$$${evalF(logic, gen)}$$`); 
                  } catch { 
                    return <span className="text-red-500 text-sm font-bold">Error</span>; 
                  } 
                })()}
              </div>
            </div>
          </div>
        </div>
        <div>{/* Reserved column */}</div>
      </div>
    );
  }

  function runSaPreview(inputLatex) {
    setSaPreviewInput(inputLatex);
    if (!inputLatex.trim()) { setSaPreviewResult(null); return; }
    try {
      const sampleGen = { ...(preview?.gen || {}) };
      vars.forEach(v => {
        if (sampleGen[v.name] === undefined || sampleGen[v.name] === null) {
          sampleGen[v.name] = parseFloat(v.min) || 1;
        }
      });
      const parsedAlts = acceptedAlternates
        .split(',').map(s => s.trim()).filter(Boolean);
      const fakeQ = {
        q_type: 'Short answer',
        logic,
        vars,
        sig_figs: sigFigs,
        answer_format: 'numeric',
        tolerance,
        accepted_alternates: parsedAlts,
        correct: (() => {
          const v = _evalFormula(logic, sampleGen);
          if (typeof v === 'number') return v;
          const n = Number(v);
          return isFinite(n) ? n : null;
        })(),
      };
      const result = checkAnswer({ studentAnswer: inputLatex, question: fakeQ, gen: sampleGen });
      setSaPreviewResult(result);
    } catch (err) {
      setSaPreviewResult({ correct: false, reason: 'error', error: err.message });
    }
  }

  function renderTestTab() {
    const isSA = qType === 'Short answer';

    return (
      <div className="grid grid-cols-[1fr_380px] gap-4 items-start">
        <div>
          {isSA ? (
            /* ── Short-answer config panel ─────────────────────────────── */
            <div className="bg-white border border-slate-200 rounded-xl p-6 mb-4 shadow-sm">
              <h3 className="text-base font-bold text-blue-800 mb-4">Short-answer configuration</h3>

              <div className="grid grid-cols-2 gap-4 mb-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-1 uppercase tracking-wide">
                    Numeric tolerance
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={0.001}
                    value={tolerance}
                    onChange={e => setTolerance(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/10"
                    placeholder="0.01"
                  />
                  <p className="text-xs text-slate-400 mt-1">
                    |student − correct| ≤ tolerance is accepted
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-1 uppercase tracking-wide">
                    Accepted alternates <span className="font-normal normal-case">(comma-separated LaTeX)</span>
                  </label>
                  <input
                    type="text"
                    value={acceptedAlternates}
                    onChange={e => setAcceptedAlternates(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/10"
                    placeholder="\frac{1}{2}, 0.5, 50\%"
                    spellCheck={false}
                  />
                  <p className="text-xs text-slate-400 mt-1">
                    String fallback — checked if numeric eval fails
                  </p>
                </div>
              </div>

              {/* Live "try as student" preview */}
              <div className="border-t border-slate-100 pt-4">
                <h4 className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-3">
                  Try as student
                </h4>
                <MathAnswerInput
                  value={saPreviewInput}
                  onChange={runSaPreview}
                  placeholder="Type an answer to test the checker…"
                />
                {saPreviewResult && (
                  <div className={`mt-3 flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-bold border ${
                    saPreviewResult.correct
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-rose-50 border-rose-200 text-rose-700'
                  }`}>
                    {saPreviewResult.correct
                      ? <CheckCircle size={16} />
                      : <XCircle size={16} />
                    }
                    {saPreviewResult.correct ? 'Correct' : 'Incorrect'}
                    <span className="font-normal text-xs ml-2 opacity-70">
                      via {saPreviewResult.reason}
                    </span>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* ── MC distractor generation panel ───────────────────────── */
            <div className="bg-white border border-slate-200 rounded-xl p-6 mb-4 shadow-sm">
              <div className="flex items-center mb-4 justify-between">
                <h3 className="text-base font-bold text-blue-800">Distractor generation</h3>
                <button className="flex items-center gap-1 bg-amber-50 text-amber-700 border border-amber-200 rounded py-1.5 px-3 text-xs font-bold hover:bg-amber-100 transition-all shadow-sm" onClick={addDist}>
                  <Plus size={14} /> Add distractor
                </button>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-slate-500 text-left border-b border-slate-100">
                    <th className="px-2 pb-2 font-bold uppercase tracking-wide text-xs">Description</th>
                    <th className="px-2 pb-2 font-bold uppercase tracking-wide text-xs">Formula</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {dists.map((d) => (
                    <tr key={d.id} className="border-b border-slate-50">
                      <td className="px-2 py-2"><input className="bg-slate-50 border border-slate-300 rounded-md px-3 py-2.5 text-sm w-full outline-none focus:border-blue-500 focus:bg-white transition-all shadow-inner" placeholder="e.g. Sign error" value={d.desc} onChange={e => updateDist(d.id, "desc", e.target.value)} spellCheck={false}/></td>
                      <td className="px-2 py-2"><input className="bg-slate-50 border border-slate-300 rounded-md px-3 py-2.5 text-sm w-full font-mono outline-none focus:border-blue-500 focus:bg-white transition-all shadow-inner" value={d.formula} onChange={e => updateDist(d.id, "formula", e.target.value)} spellCheck={false}/></td>
                      <td className="px-2 py-2 text-right"><button onClick={() => setDists(ds => ds.filter(t => t.id !== d.id))} className="text-slate-400 hover:text-red-600 hover:bg-red-50 p-1.5 rounded transition-colors"><Trash2 size={16} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div>
          <div className="bg-white border border-slate-200 rounded-xl p-6 mb-4 shadow-sm ring-1 ring-slate-900/5">
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-base font-bold text-blue-800">Live preview</h3>
              <div className="flex gap-2 flex-wrap justify-end">
                <button onClick={genSingle} type="button" className="bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-bold rounded-lg flex items-center gap-1.5 transition-all shadow-sm"><Play size={14} /> Generate</button>
                <button onClick={genBulk} type="button" className="bg-slate-100 hover:bg-slate-200 text-slate-700 px-3 py-1.5 text-xs font-bold rounded-lg border border-slate-200 transition-all shadow-sm">Bulk x5</button>
                <button onClick={runStressTest} type="button" className="bg-amber-100 hover:bg-amber-200 text-amber-800 px-3 py-1.5 text-xs font-bold rounded-lg border border-amber-300 transition-all shadow-sm flex items-center gap-1"><Zap size={14} /> Stress Test</button>
              </div>
            </div>
            
            {stressTestResult && (
               <div className={`mb-6 p-4 rounded-xl border shadow-sm ${stressTestResult.status === 'pass' ? 'bg-emerald-50 border-emerald-200' : 'bg-rose-50 border-rose-200'}`}>
                 {stressTestResult.status === 'pass' ? (
                   <div className="flex items-center gap-2 text-emerald-800 font-bold"><CheckCircle size={18}/> Passed 100 consecutive generations!</div>
                 ) : (
                   <div>
                      <div className="flex items-center gap-2 text-rose-800 font-bold mb-2"><XCircle size={18}/> Stress Test Failed!</div>
                      
                      {stressTestResult.suggestion && (
                        <div className="bg-amber-50 border border-amber-200 text-amber-800 p-3 rounded-lg text-sm font-medium mb-3 shadow-sm flex gap-2">
                          <span className="text-xl">💡</span>
                          <div>
                            <strong className="block text-amber-900 mb-1 text-xs uppercase tracking-wider">AI Diagnosis:</strong>
                            {stressTestResult.suggestion}
                          </div>
                        </div>
                      )}

                      <div className="bg-white rounded-lg border border-rose-100 p-3 text-sm font-mono text-slate-800 shadow-inner">
                        <div className="mb-1"><strong className="text-rose-600 uppercase text-xs tracking-wider">Failed Area:</strong> <br/>{stressTestResult.details.type}</div>
                        <div className="mb-1"><strong className="text-rose-600 uppercase text-xs tracking-wider">Formula:</strong> <br/>{stressTestResult.details.formula}</div>
                        <div className="mb-2"><strong className="text-rose-600 uppercase text-xs tracking-wider">Output resulted in:</strong> <br/><span className="text-red-500 font-black">{String(stressTestResult.details.output)}</span></div>
                        <div className="mt-3 text-rose-600 border-t border-rose-100 pt-3"><strong className="uppercase text-xs tracking-wider">Variables that caused it:</strong></div>
                        <pre className="mt-1 bg-slate-50 p-2 rounded border border-slate-100 text-xs">{JSON.stringify(stressTestResult.details.vars, null, 2)}</pre>
                      </div>
                   </div>
                 )}
               </div>
            )}

            {preview && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 mb-4 shadow-inner">
                {imageUrl ? (
                  <div className="mb-6 flex justify-center bg-white p-2 rounded-xl border border-slate-200 shadow-sm">
                    <img src={imageUrl} className="max-h-64 object-contain rounded-lg" />
                  </div>
                ) : normaliseMathVisual(visualJson) ? (
                  <MathVisual visual={normaliseMathVisual(visualJson)} values={preview.gen} className="mb-6 max-w-xl mx-auto" />
                ) : svg ? (
                  <div className="mb-6 flex justify-center bg-white p-4 rounded-xl border border-slate-200 max-w-md mx-auto shadow-sm" dangerouslySetInnerHTML={{ __html: svg }} />
                ) : null}

                <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Question text</div>
                <div className="mb-6 text-slate-800 text-[15px] p-3 bg-white rounded-lg border border-slate-100 shadow-sm">{renderWithKatex(preview.qText)}</div>
                
                <div className="text-xs font-bold text-emerald-600 uppercase tracking-wider mb-2">Correct Answer</div>
                <div className={`bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-emerald-900 font-bold shadow-sm ${isSA ? "mb-4" : "mb-6"}`}>{renderWithKatex(`$$${preview.answer}$$`)}</div>

                {isSA ? (
                  <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-blue-800 text-sm">
                    <p className="font-bold text-xs uppercase tracking-wide text-blue-500 mb-1">Short Answer</p>
                    <p>Tolerance: <span className="font-mono font-bold">±{tolerance}</span></p>
                    {acceptedAlternates.trim() && (
                      <p className="mt-1 text-xs text-blue-600">Alternates: {acceptedAlternates}</p>
                    )}
                    <p className="mt-2 text-xs text-blue-500">Students type their answer using the math keyboard. Use the SA config panel on the left to set tolerance and try it live.</p>
                  </div>
                ) : (
                  <>
                    <div className="text-xs font-bold text-rose-500 uppercase tracking-wider mb-2">Distractors</div>
                    <ul className="space-y-3">
                      {preview.distResults.map((r, i) => (
                        <li key={i} className="bg-white border border-rose-100 rounded-lg p-3 text-slate-700 shadow-sm">
                          <span className="block text-xs font-bold text-slate-400 mb-1 uppercase tracking-wide">{dists[i]?.desc || `Distractor ${i+1}`}</span>
                          <div className="font-mono">{renderWithKatex(`$$${r}$$`)}</div>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            )}
            
            {bulkRows && (
              <div>
                <h4 className="text-sm font-bold text-blue-800 mb-4 border-b border-slate-100 pb-2">Bulk Generation Results</h4>
                <div className="space-y-4">
                  {bulkRows.rows.map((row, idx) => (
                    <div key={idx} className="bg-slate-50 border border-slate-200 rounded-xl p-4 shadow-sm">
                      <div className="text-slate-500 text-xs uppercase tracking-wider mb-2 font-bold">Variant {idx + 1}</div>
                      
                      {imageUrl ? (
                        <div className="mb-4 flex justify-center bg-white p-2 rounded-xl border border-slate-200 shadow-sm">
                          <img src={imageUrl} alt="Question diagram" className="max-h-40 object-contain rounded-lg" />
                        </div>
                      ) : normaliseMathVisual(visualJson) ? (
                        <MathVisual visual={normaliseMathVisual(visualJson)} values={row.gen} className="mb-4 max-w-xl mx-auto" />
                      ) : svg ? (
                        <div className="mb-4 flex justify-center bg-white p-4 rounded-xl border border-slate-200 shadow-sm max-w-[200px] mx-auto" dangerouslySetInnerHTML={{ __html: svg }} />
                      ) : null}

                      <div className="text-slate-800 mb-3 bg-white p-2 rounded border border-slate-100">{renderWithKatex(evalTemplateExprs(template, row.gen))}</div>
                      <div className="text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-lg inline-block text-sm border border-emerald-200 font-bold font-mono">{renderWithKatex(`$$${row.answer}$$`)}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            
            {!preview && !bulkRows && !stressTestResult && (
              <div className="text-center py-12 text-slate-400 border-2 border-dashed border-slate-200 rounded-xl bg-slate-50">
                Click "Generate" to test your logic.
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  function renderSaveTab() {
    return (
      <div className="max-w-xl mx-auto">
        <div className="bg-white border border-slate-200 rounded-xl p-8 mb-4 text-center shadow-sm">
          <div className="w-16 h-16 bg-blue-50 text-blue-600 rounded-full flex items-center justify-center mx-auto mb-4">
            <Save size={28} />
          </div>
          <h3 className="text-xl font-bold text-blue-900 mb-2">Save to Question Bank</h3>
          <p className="text-slate-500 text-sm mb-8">Review your tags before saving this question to the shared database.</p>
          
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-6 text-left mb-8 shadow-inner">
            <div className="grid grid-cols-2 gap-y-6 gap-x-6">
              <div><span className="text-xs font-bold text-slate-400 block mb-1 uppercase tracking-wider">Year</span><span className="font-semibold text-slate-800 text-base">{year}</span></div>
              {isSenior && <div><span className="text-xs font-bold text-slate-400 block mb-1 uppercase tracking-wider">Subject</span><span className="font-semibold text-slate-800 text-base">{level}</span></div>}
              <div><span className="text-xs font-bold text-slate-400 block mb-1 uppercase tracking-wider">Topic</span><span className="font-semibold text-slate-800 text-base">{topic}</span></div>
              <div><span className="text-xs font-bold text-slate-400 block mb-1 uppercase tracking-wider">Subtopic</span><span className="font-semibold text-slate-800 text-base">{subtopic}</span></div>
              <div><span className="text-xs font-bold text-slate-400 block mb-1 uppercase tracking-wider">Difficulty</span><span className="font-bold text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1 rounded-lg text-sm">{difficulty}</span></div>
              <div><span className="text-xs font-bold text-slate-400 block mb-1 uppercase tracking-wider">Type</span><span className={`font-bold px-3 py-1 rounded-lg text-sm ${qType === 'Short answer' ? 'text-violet-700 bg-violet-50 border border-violet-200' : 'text-slate-700 bg-slate-100 border border-slate-200'}`}>{qType}</span></div>
              {qType === 'Short answer' && (
                <div className="col-span-2">
                  <span className="text-xs font-bold text-slate-400 block mb-1 uppercase tracking-wider">Tolerance</span>
                  <span className="font-mono text-slate-800 text-sm">±{tolerance}</span>
                  {acceptedAlternates && (
                    <span className="ml-4 text-xs text-slate-500 font-medium">
                      Alternates: <span className="font-mono">{acceptedAlternates}</span>
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="text-left mb-4">
            <label className="block text-sm font-bold text-slate-700 mb-2">Question Title</label>
            <input
              type="text"
              value={questionTitle}
              onChange={e => setQuestionTitle(e.target.value)}
              className="w-full p-4 border border-slate-300 bg-slate-50 text-slate-900 rounded-xl focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10 outline-none transition-all shadow-inner font-semibold"
              placeholder="e.g. Hard Expanding Brackets"
            />
          </div>

          <div className="text-left mb-8 grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">
                NESA Outcome <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <input
                type="text"
                value={nesaOutcome}
                onChange={e => setNesaOutcome(e.target.value)}
                className="w-full p-3 border border-slate-300 bg-slate-50 text-slate-900 rounded-xl focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10 outline-none transition-all font-medium text-sm"
                placeholder="e.g. MA11-4"
              />
            </div>
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">
                Stage <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <input
                type="text"
                value={stage}
                onChange={e => setStage(e.target.value)}
                className="w-full p-3 border border-slate-300 bg-slate-50 text-slate-900 rounded-xl focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10 outline-none transition-all font-medium text-sm"
                placeholder="e.g. Stage 6 Advanced"
              />
            </div>
          </div>

          <button onClick={handleSaveToBank} disabled={!template.trim() || !logic.trim()} className="w-full py-4 bg-blue-600 text-white font-bold text-lg rounded-xl hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed shadow-md transition-all flex items-center justify-center gap-2">
            {editingId ? "Update Existing Question" : role === "teacher" ? "Submit for Approval" : "Confirm & Save to Bank"} <CheckCircle size={20}/>
          </button>
          {(!template.trim() || !logic.trim()) && (
            <p className="text-xs text-slate-400 font-medium text-center mt-2">Complete the question template and answer logic in step 2 before saving.</p>
          )}
        </div>
      </div>
    );
  }

  // ── AI Generation ─────────────────────────────────────────────────────────
  async function runGenerate() {
    setGenLoading(true);
    setGenError(null);
    setGenTopicErrors([]);
    setGenGenerationStats(null);
    setExportSelectedIndexes(new Set());
    setGenResults([]);
    try {
      const finalSystemPrompt = genSystemPrompt.trim() || undefined;
      const selectedBooklets = genBooklets.filter(b => genSelectedBookletIds.has(b.id));
      const sourceContext = buildSourceContext({
        selectedBooklets,
        referenceNotes: genReferenceNotes,
      });
      const generationPlan = generatorMode === "exam"
        ? buildExamDifficultyPlan(genCount)
        : [{ difficulty: genDifficulty, count: genCount }];
      const mcqShares = distributeQuota(genMcqCount, generationPlan.map(entry => entry.count));

      async function invokeBlock(entry, index) {
        const blockModel = generatorMode === "exam" && ["Basic", "Consolidating"].includes(entry.difficulty)
          ? "flash"
          : genModel;
        const { data, error } = await supabase.functions.invoke(generatorMode === "exam" ? "generate-exam" : "generate-questions", {
          body: {
            topics:        genTopics,
            difficulty:    entry.difficulty,
            year_group:    genYear,
            level:         genLevel,
            count:         entry.count,
            type_distribution: {
              multipleChoice: mcqShares[index],
              shortAnswer: entry.count - mcqShares[index],
            },
            system_prompt: finalSystemPrompt,
            model:         blockModel,
            solution_mode:  genSolutionMode,
            source_context: sourceContext,
            source_images: genSourceImages.map(img => ({
              name: img.name,
              mime_type: img.mime_type,
              data: img.data,
            })),
          },
        });

        if (error && !data) {
          let detail = error.message;
          try {
            const bodyJson = await error.context?.json?.();
            if (bodyJson?.error) detail = bodyJson.error;
          } catch { /* ignore */ }
          if (/non-2xx/i.test(detail)) {
            const status = error.context?.status;
            detail = status === 504
              ? "Question generation timed out before Supabase could respond. Try fewer questions or fewer topics."
              : `Edge Function failed${status ? ` (${status})` : ""}. Try again with fewer questions, or check the Supabase function logs for the hosted error.`;
          }
          return { entry, questions: [], topicErrors: [], stats: null, error: detail };
        }
        if (data?.error) return { entry, questions: [], topicErrors: [], stats: data.generationStats ?? null, error: data.error };
        return {
          entry,
          questions: (data?.questions ?? []).map(question => generatorMode === "exam"
            ? {
                ...question,
                static_exam: true,
                requested_difficulty: entry.difficulty,
                template: question.question,
                vars: [],
                logic: question.answer,
                dists: [],
              }
            : { ...question, requested_difficulty: entry.difficulty }),
          topicErrors: data?.topicErrors ?? [],
          stats: data?.generationStats ?? null,
          error: null,
        };
      }

      const blocks = await Promise.all(generationPlan.map(invokeBlock));

      const questions = blocks.flatMap(block => block.questions);
      if (!questions.length) {
        const details = blocks.map(block => block.error).filter(Boolean).join(" | ");
        throw new Error(details || "Gemini returned 0 questions — try again or adjust the parameters.");
      }
      setGenTopicErrors(blocks.flatMap(block => [
        ...(block.error ? [{ topic: `${block.entry.difficulty} block`, error: block.error }] : []),
        ...block.topicErrors.map(entry => ({
          ...entry,
          topic: generatorMode === "exam" ? `${block.entry.difficulty}: ${entry.topic}` : entry.topic,
        })),
      ]));
      const rows = questions.map((q) => {
        const normalised = normalisePayloadFormulaLatex(q);
        const cleaned = {
          ...normalised,
          template: sanitizeMathText(normalised.template || ""),
        };
        const selectedTopic = genTopics.find(entry =>
          entry.topic === cleaned.topic || entry.subtopic === cleaned.subtopic
        ) ?? genTopics[0];
        const target = {
          year: genYear,
          level: genLevel,
          topic: selectedTopic.topic,
          subtopic: selectedTopic.subtopic,
          difficulty: cleaned.requested_difficulty || cleaned.difficulty || genDifficulty,
        };
        return {
          q: cleaned,
          dismissed: false,
          added: false,
          issues: cleaned.static_exam ? [] : questionGenerationIssues(cleaned, target),
          quality: cleaned.static_exam
            ? { score: 100, warnings: [], issues: [] }
            : buildQuestionQualityReport(cleaned, target, sourceContext),
          sources: selectedBooklets.map(b => b.name),
        };
      });
      const valid = rows.filter(r => r.issues.length === 0);
      setGenGenerationStats({
        requestedCount: genCount,
        acceptedCount: valid.length,
        generatedCount: blocks.reduce((sum, block) => sum + (block.stats?.generatedCount ?? block.questions.length), 0),
        rejectedCount: blocks.reduce((sum, block) => sum + (block.stats?.rejectedCount ?? 0), 0),
        clientRejectedCount: rows.length - valid.length,
        effectiveModel: blocks.some(block => block.stats?.effectiveModel === "pro") ? "pro" : genModel,
        difficultyPlan: generatorMode === "exam" ? generationPlan : null,
      });
      if (!valid.length) {
        const details = rows.slice(0, 3).map((r, i) => `Q${i + 1}: ${r.issues.join("; ")}`).join(" | ");
        throw new Error(`Gemini returned malformed question data. Regenerate or switch to Gemini Pro. ${details}`);
      }
      setExportSelectedIndexes(new Set(valid.map((_, index) => index)));
      setGenResults(valid);
      if (generatorMode === "exam") {
        setExportFormat("exam");
        setShowExportPanel(true);
        setExportShowWorkedSolutions(genSolutionMode !== "none");
      }
    } catch (err) {
      setGenError(err instanceof Error ? err.message : String(err));
    }
    setGenLoading(false);
  }

  async function addToQueue(idx) {
    const row = genResults[idx];
    if (!row || row.added || row.dismissed) return;
    // Whitelist known DB columns — Gemini may return extra fields that don't exist in the schema
    const src = row.q;
    const isSAQuestion = src.q_type === 'Short answer';
    const q = {
      title:        src.title        || "AI Generated Question",
      year:         src.year         || null,
      level:        src.level        || "",
      topic:        src.topic        || null,
      subtopic:     src.subtopic     || null,
      difficulty:   src.difficulty   || null,
      q_type:       src.q_type       || "Multiple choice",
      vars:         src.vars         || [],
      template:     sanitizeMathText(src.template || ""),
      logic:        src.logic        || "",
      dists:        src.dists        || [],
      svg:          src.svg          || null,
      image_url:    src.image_url    || null,
      ...(normaliseMathVisual(src.visual) ? { visual: normaliseMathVisual(src.visual) } : {}),
      nesa_outcome: src.nesa_outcome || null,
      stage:        src.stage        || null,
      status:       role === "admin" ? "published" : "pending_approval",
    };
    // Only include SA columns if this is a Short Answer question — guards against
    // the migration not having been run yet (would cause a 400 column-not-found error).
    if (isSAQuestion) {
      q.answer_format       = src.answer_format       || 'numeric';
      q.tolerance           = src.tolerance           ?? 0.01;
      q.accepted_alternates = src.accepted_alternates || [];
    }
    const { error } = await supabase.from("questions").insert(q);
    if (error) {
      console.error("addToQueue error:", error);
      toast.error("Failed to add question", { description: error.message });
      return;
    }
    setGenResults(prev => prev.map((r, i) => i === idx ? { ...r, added: true } : r));
    fetchQuestions();
  }

  async function addAllToQueue() {
    await Promise.all(
      genResults
        .map((r, i) => ({ r, i }))
        .filter(({ r }) => !r.added && !r.dismissed)
        .map(({ i }) => addToQueue(i))
    );
  }

  function handleExport() {
    const selected = genResults
      .map((row, index) => ({ row, index }))
      .filter(({ row, index }) => !row.dismissed && exportSelectedIndexes.has(index));
    if (!selected.length) {
      toast.error("Select at least one question to export");
      return;
    }

    const isExam = exportFormat === "exam";
    const docTitle = exportTitle.trim() || (isExam ? "Mathematics Assessment" : "Mathematics Worksheet");
    const topicLines = [...new Set(selected.map(({ row }) =>
      [row.q.topic, row.q.subtopic].filter(Boolean).join(" - ")
    ))].join(", ");
    const yearGroup = selected[0]?.row.q.year || genYear || "";
    const prepared = selected.map(({ row }, index) => {
      const q = row.q;
      const resolved = resolveVars(q.vars);
      const answer = q.static_exam ? q.answer : (_evalFormula(q.logic, resolved) ?? q.logic ?? "?");
      const isMcq = q.q_type !== "Short answer";
      const options = q.static_exam && isMcq
        ? (q.options || []).map((value, optionIndex) => ({
            value,
            correct: value === answer,
            letter: "ABCD"[optionIndex],
          }))
        : isMcq
        ? shuffled([
            { value: answer, correct: true },
            ...(q.dists || []).map(dist => ({ value: _evalFormula(dist.formula, resolved) ?? dist.formula ?? "?", correct: false })),
          ]).map((option, optionIndex) => ({ ...option, letter: "ABCD"[optionIndex] }))
        : [];
      return {
        number: index + 1,
        q,
        resolved,
        answer,
        workedSolution: q.worked_solution || "",
        visualSvg: renderMathVisualToSvg(q.visual, resolved),
        options,
        correctLetter: options.find(option => option.correct)?.letter || "",
        marks: q.static_exam ? Math.max(1, Number(q.marks) || 1) : (DIFFICULTY_MARKS[q.difficulty] ?? 2),
      };
    });
    const totalMarks = prepared.reduce((sum, item) => sum + item.marks, 0);
    const htmlText = (value) => escapeHtml(value)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\n/g, "<br />");
    const mathText = (value) => htmlText(formatPrintAnswer(value));

    const questionBlocks = prepared.map(item => {
      const questionText = _evalTemplateExprs(item.q.template || "", item.resolved);
      const workingLines = isExam ? Math.max(4, item.marks * 3) : 6;
      const options = item.options.length
        ? `<div class="options">${item.options.map(option =>
            `<div class="option"><strong>${option.letter}.</strong> <span>${mathText(option.value)}</span></div>`
          ).join("")}</div>`
        : "";
      return `
        <section class="question">
          <div class="question-header">
            <strong>Question ${item.number}</strong>
            <span>${isExam ? `${item.marks} mark${item.marks === 1 ? "" : "s"}` : escapeHtml(item.q.difficulty || "")}</span>
          </div>
          <div class="question-text">${htmlText(questionText)}</div>
          ${item.visualSvg ? `<div class="question-visual">${item.visualSvg}</div>` : ""}
          ${options}
          <div class="working-space">${Array(workingLines).fill('<div class="working-line"></div>').join("")}</div>
          ${!isExam && item.q.nesa_outcome ? `<div class="outcome">${escapeHtml(item.q.nesa_outcome)}</div>` : ""}
        </section>`;
    }).join("");

    const answerBlocks = exportShowAnswers
      ? `<div class="page-break"></div><h2 class="answer-title">Answer Key</h2>${prepared.map(item =>
          `<div class="answer-row"><strong>Q${item.number}</strong><span>${item.correctLetter ? `${item.correctLetter}. ` : ""}${mathText(item.answer)}</span>${isExam ? `<em>${item.marks} mark${item.marks === 1 ? "" : "s"}</em>` : ""}</div>`
        ).join("")}`
      : "";
    const solutionBlocks = exportShowWorkedSolutions
      ? `<div class="page-break"></div><h2 class="answer-title">Worked Solutions</h2>${prepared.map(item =>
          `<section class="solution"><div class="solution-header"><strong>Question ${item.number}</strong><em>${item.marks} mark${item.marks === 1 ? "" : "s"}</em></div><div class="solution-text">${htmlText(item.workedSolution || item.answer)}</div></section>`
        ).join("")}`
      : "";

    const cover = isExam
      ? `<section class="cover"><div class="school">DA Tuition</div><h1>${escapeHtml(docTitle)}</h1>
          <div class="meta"><div><span>Year Group</span><strong>${escapeHtml(yearGroup)}</strong></div>
          <div><span>Topics</span><strong>${escapeHtml(topicLines)}</strong></div>
          ${exportTime.trim() ? `<div><span>Time Allowed</span><strong>${escapeHtml(exportTime.trim())}</strong></div>` : ""}
          <div><span>Total Marks</span><strong>${totalMarks}</strong></div></div>
          <div class="instructions"><strong>Instructions</strong><ul><li>Show all working for full marks.</li><li>A NESA-approved scientific calculator may be used.</li><li>Write your name clearly at the top of each page.</li></ul></div>
          <div class="name">Name: _______________________________</div></section><div class="page-break"></div>`
      : `<header class="worksheet-header"><h1>${escapeHtml(docTitle)}</h1><p>${escapeHtml(yearGroup)}${topicLines ? ` - ${escapeHtml(topicLines)}` : ""}</p><div>Name: _______________________________ &nbsp;&nbsp; Date: _______________</div></header>`;

    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8" /><title>${escapeHtml(docTitle)}</title>
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.css" />
      <script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/katex.min.js"></script>
      <script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.9/dist/contrib/auto-render.min.js" onload="renderMathInElement(document.body,{delimiters:[{left:'$$',right:'$$',display:true},{left:'$',right:'$',display:false}]})"></script>
      <style>
        *{box-sizing:border-box}body{font-family:"Times New Roman",serif;color:#111;margin:0;font-size:12pt}.print{margin:18px 72px;padding:10px 16px;border:0;border-radius:8px;background:#312e81;color:white;font-weight:700;cursor:pointer}
        .cover{min-height:100vh;padding:72px;display:flex;flex-direction:column;justify-content:center}.school{letter-spacing:.15em;text-transform:uppercase;color:#666;margin-bottom:22px}.cover h1{font-size:28pt;max-width:620px}.meta{max-width:620px;border-top:2px solid #bbb;margin:28px 0}.meta div{display:flex;justify-content:space-between;gap:20px;padding:10px 0;border-bottom:1px solid #ddd}.meta span{color:#666}.instructions{line-height:1.7;margin-bottom:30px}.name{border:2px solid #333;padding:14px 18px;max-width:400px}
        .worksheet-header{padding:36px 72px 24px;border-bottom:2px solid #333}.worksheet-header h1{margin:0 0 8px}.worksheet-header p{color:#666;font-size:10pt}.question{padding:22px 72px;border-bottom:1px solid #ddd;break-inside:avoid}.question-header,.solution-header{display:flex;justify-content:space-between;color:#555;font-size:10pt;margin-bottom:12px}.question-text,.solution-text{line-height:1.65}.question-visual{max-width:520px;margin:14px auto}.question-visual svg{width:100%;height:auto}.options{display:grid;grid-template-columns:1fr 1fr;gap:9px 20px;margin:14px 0}.option{padding:7px 10px;border:1px solid #ddd;border-radius:6px}.working-space{margin-top:12px}.working-line{height:26px;border-bottom:1px solid #ccc}.outcome{font-size:8pt;color:#999;margin-top:8px}.answer-title{padding:36px 72px 14px;border-bottom:2px solid #333}.answer-row{display:flex;gap:16px;padding:10px 72px;border-bottom:1px solid #eee}.answer-row span{flex:1}.answer-row em,.solution-header em{color:#777;font-size:10pt}.solution{margin:0 72px;padding:18px 0;border-bottom:1px solid #ddd;break-inside:avoid}.solution-text{white-space:normal}.page-break{break-before:page;page-break-before:always}
        @media print{.print{display:none}.question{break-inside:avoid}}
      </style></head><body><button class="print" onclick="window.print()">Print / Save as PDF</button>${cover}${questionBlocks}${answerBlocks}${solutionBlocks}</body></html>`;

    const tab = window.open("", "_blank");
    if (!tab) {
      toast.error("Could not open printable paper", { description: "Allow pop-ups for this site and try again." });
      return;
    }
    tab.document.write(html);
    tab.document.close();
  }

  // Evaluate a question formula with a sample set of vars for preview
  function evalPreview(formula, vars) {
    return _evalPreview(formula, vars);
  }

  /**
   * Returns a renderable LaTeX string for a formula:
   * 1. Try JS evaluation via evalPreview
   * 2. If that fails, do a plain text substitution of ${varName} → minValue in the raw formula
   * This handles cases where the formula is a LaTeX string template (e.g. containing `x`, `\sin`, `+ C`)
   * that JS can't evaluate numerically.
   */
  function sampleAnswerStr(formula, vars) {
    const evaluated = evalPreview(formula, vars);
    if (evaluated !== null && evaluated !== undefined && String(evaluated).trim() !== "") {
      return normaliseFormulaLatexShorthand(evaluated);
    }
    // Fallback: text-substitute variable min values into the raw backtick template
    let text = String(formula ?? "").trim();
    if (text.startsWith("`") && text.endsWith("`")) text = text.slice(1, -1);
    vars.forEach(v => {
      const val = String(parseFloat(v.min) || 1);
      // Replace {{varName}} (Gemini template syntax that leaked into logic fields)
      text = text.replace(new RegExp("\\{\\{\\s*" + v.name + "\\s*\\}\\}", "g"), val);
      // Replace simple ${varName} occurrences
      text = text.replace(new RegExp("\\$\\{\\s*" + v.name + "\\s*\\}", "g"), val);
    });
    // Replace any remaining ${expr} with a computed attempt, or leave as-is
    text = text.replace(/\$\{([^}]+)\}/g, (_, expr) => {
      try {
        const sampleVars = {};
        vars.forEach(v => { sampleVars[v.name] = parseFloat(v.min) || 1; });
        const result = _evalFormula("`${" + expr + "}`", sampleVars);
        return (result !== null && isFinite(Number(result)))
          ? String(parseFloat(Number(result).toFixed(4)))
          : expr;
      } catch { return expr; }
    });
    return normaliseFormulaLatexShorthand(text) || "—";
  }

  /**
   * Smart answer/distractor renderer for the gen-card preview.
   *
   * Three cases:
   *  1. Gemini accidentally output a JS code block (contains `return`, `if (`, etc.)
   *     → try to extract the first backtick string from it; show error if none found.
   *  2. Math / LaTeX (contains `\`, `^`, `_`, `{`) or a pure number
   *     → wrap in $...$ so KaTeX renders it as inline math.
   *  3. Plain prose text (Archetype 2 conceptual answers)
   *     → pass directly to renderWithKatex WITHOUT $...$ wrappers so spaces are preserved.
   */
  function smartRenderAnswer(formula, vars) {
    const str = dedupeDisplayValue(sampleAnswerStr(formula, vars));
    if (!str || str === "—") return <span className="text-slate-400">—</span>;

    // ── Detect Gemini generating JS code instead of a string literal ──────
    if (/\breturn\b|\bif\s*\(|\}\s*else/.test(str)) {
      const m = str.match(/`([^`]+)`/);
      if (m) return renderWithKatex(m[1]);
      return <span className="text-red-400 text-xs italic">[Generation error — regenerate]</span>;
    }

    // ── Math vs prose detection ────────────────────────────────────────────
    const hasLatexChars = /[\\^_{}]/.test(str);
    const isPureNumber  = /^-?[\d.,]+(%|°)?$/.test(str.trim());
    // Mixed content: LaTeX embedded in prose (has real words AND LaTeX chars).
    // e.g. "The vector \vec{BC} should be \vec{c} - \vec{b}."
    // → call renderWithKatex directly so any $...$ delimiters inside are handled
    //   correctly, and spaces between prose words are preserved.
    // Pure LaTeX expressions (no prose words) → wrap in $...$ for inline math.
    const hasProse = /[a-zA-Z]{3,}\s+[a-zA-Z]/.test(str);

    if (!hasLatexChars && !isPureNumber) return renderWithKatex(str); // plain prose
    if (hasLatexChars && hasProse)       return renderWithKatex(str); // mixed prose+LaTeX
    return renderWithKatex(`$${str}$`);                                // pure math
  }

  /**
   * Replace every {{...}} placeholder in a template string.
   * Supports simple variable names ({{a}}) and arithmetic expressions ({{a + b}}).
   */
  function evalTemplateExprs(text, gen) {
    return _evalTemplateExprs(text, gen);
  }

  /** Render a question template with variable min-values substituted, using KaTeX */
  function renderTemplatePreview(template, vars) {
    if (!template) return null;
    // Build gen from min values
    const gen = {};
    vars.forEach(v => { gen[v.name] = parseFloat(v.min) || 1; });
    return renderWithKatex(evalTemplateExprs(template, gen));
  }

  function renderGenerateView() {
    // Use shared helpers — same logic as the manual editor
    const genLevels          = getLevels(genYear);
    const isSeniorGen        = isSeniorYear(genYear);
    const matchingBooklets = genBooklets.filter(b => {
      const yearOk = !b.year_group || b.year_group === "Any" || b.year_group === genYear;
      const levelOk = !b.level || b.level === genLevel;
      const topicOk = genTopics.some(entry => bookletMatchesGeneratorTopic(b, entry.topic, entry.subtopic));
      return yearOk && levelOk && topicOk;
    }).slice(0, 8);
    const selectedBookletCount = genSelectedBookletIds.size;

    function applySearchResult(item) {
      setGenYear(item.year);
      setGenLevel(item.level);
      setGenTopics([{ topic: item.topic, subtopic: item.subtopic }]);
      setGenSearch("");
      setGenSearchOpen(false);
    }

    const visible = genResults.filter(r => !r.dismissed);
    const addedCount = genResults.filter(r => r.added).length;
    const examDifficultyPlan = buildExamDifficultyPlan(genCount);

    async function importReferenceFile(e) {
      const file = e.target.files?.[0];
      if (!file) return;
      e.target.value = "";
      if (file.type.startsWith("image/")) {
        if (file.size > 4 * 1024 * 1024) {
          toast.error("Image is too large", { description: "Use an image under 4MB so it can be sent to Gemini reliably." });
          return;
        }
        const imagePayload = await fileToBase64Payload(file);
        setGenSourceImages(prev => [...prev, imagePayload].slice(0, 4));
        setGenShowSources(true);
        return;
      }
      if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
        toast.info("PDF text extraction is not enabled yet", {
          description: "Use an uploaded booklet as metadata, paste text, or upload an image of the questions.",
        });
        return;
      }
      const text = await file.text();
      setGenReferenceNotes(prev => [prev, `Source file: ${file.name}\n${text}`].filter(Boolean).join("\n\n").slice(0, 12000));
      setGenShowSources(true);
    }

    return (
      <div>
        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <h3 className="text-2xl font-bold text-blue-900 flex items-center gap-3">
            <Sparkles size={24} className="text-violet-500" /> AI Question Generator
          </h3>
          <button
            className="px-4 py-2 bg-slate-100 text-slate-600 text-sm font-bold rounded-lg hover:bg-slate-200 transition-colors"
            onClick={() => setShowGenerate(false)}
          >
            ← Back to {role === "teacher" ? "Question Bank" : "Editor"}
          </button>
        </div>

        <div className="mb-5 flex w-fit rounded-2xl border border-violet-200 bg-violet-50 p-1">
          {[
            { id: "bank", label: "Question Bank" },
            { id: "exam", label: "Exam Builder" },
          ].map(mode => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setGeneratorMode(mode.id)}
              className={`rounded-xl px-4 py-2 text-sm font-black transition-all ${
                generatorMode === mode.id
                  ? "bg-da-navy text-white shadow-sm"
                  : "text-violet-700 hover:bg-white"
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        {/* Config panel */}
        <div className="bg-gradient-to-br from-violet-50 to-blue-50 border border-violet-100 rounded-2xl p-6 mb-8">

          {/* ── Topic search ───────────────────────────────────────────────── */}
          <div className="mb-5" ref={genSearchRef}>
            <label className="block text-xs font-black uppercase tracking-widest text-slate-400 mb-1.5">
              Quick topic search
            </label>
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="text"
                placeholder="e.g. quadratic, trigonometry, probability…"
                value={genSearch}
                onChange={e => { setGenSearch(e.target.value); setGenSearchOpen(true); }}
                onFocus={() => setGenSearchOpen(true)}
                onBlur={() => setTimeout(() => setGenSearchOpen(false), 150)}
                className="w-full pl-8 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-sm text-slate-700 placeholder-slate-300 focus:outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100"
              />
              {/* Dropdown */}
              {genSearchOpen && genSearchResults.length > 0 && (
                <div className="absolute z-50 top-full mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
                  {genSearchResults.map((item, i) => (
                    <button
                      key={i}
                      onMouseDown={() => applySearchResult(item)}
                      className="w-full text-left px-4 py-2.5 hover:bg-violet-50 transition-colors border-b border-slate-50 last:border-0"
                    >
                      <p className="text-sm font-bold text-slate-800 leading-snug">{item.subtopic}</p>
                      <p className="text-xs text-slate-400 mt-0.5">{item.year} · {item.level} · {item.topic}</p>
                    </button>
                  ))}
                </div>
              )}
              {genSearchOpen && genSearch.trim().length >= 2 && genSearchResults.length === 0 && (
                <div className="absolute z-50 top-full mt-1 w-full bg-white border border-slate-200 rounded-xl shadow-xl px-4 py-3 text-sm text-slate-400">
                  No matching topics found
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mb-5">
            {/* Year */}
            <div>
              <label className="block text-xs font-black uppercase tracking-widest text-slate-400 mb-1.5">Year Group</label>
              <select
                value={genYear}
                onChange={e => {
                  const y = e.target.value;
                  const lvl = getDefaultLevel(y);
                  setGenYear(y); setGenLevel(lvl); resetGenTopics(y, lvl);
                }}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-bold text-sm text-slate-700 focus:outline-none focus:border-violet-500"
              >
                {Object.keys(YEAR_LEVELS).map(y => <option key={y}>{y}</option>)}
              </select>
            </div>

            {/* Level */}
            <div>
              <label className="block text-xs font-black uppercase tracking-widest text-slate-400 mb-1.5">
                {isSeniorGen ? "Course" : "Level"}
              </label>
              <select
                value={genLevel}
                onChange={e => {
                  const lvl = e.target.value;
                  setGenLevel(lvl); resetGenTopics(genYear, lvl);
                }}
                className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-bold text-sm text-slate-700 focus:outline-none focus:border-violet-500"
              >
                {genLevels.map(l => <option key={l}>{l}</option>)}
              </select>
            </div>

            {/* Topics */}
            <div className="col-span-2 md:col-span-3 space-y-3">
              {genTopics.map((entry, index) => (
                <div key={index} className="relative grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 md:grid-cols-2">
                  {genTopics.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeGenTopic(index)}
                      className="absolute right-2 top-2 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-slate-200 text-xs font-black text-slate-400 transition-all hover:bg-rose-100 hover:text-rose-600"
                      title="Remove topic"
                    >
                      ×
                    </button>
                  )}
                  <div>
                    <label className="block text-xs font-black uppercase tracking-widest text-slate-400 mb-1.5">Topic</label>
                    <WrapSelect
                      value={entry.topic}
                      onChange={e => updateGenTopic(index, e.target.value)}
                      options={getTopics(genYear, genLevel)}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-black uppercase tracking-widest text-slate-400 mb-1.5">Subtopic</label>
                    <WrapSelect
                      value={entry.subtopic}
                      onChange={e => updateGenSubtopic(index, e.target.value)}
                      options={getSubtopics(genYear, genLevel, entry.topic)}
                    />
                  </div>
                </div>
              ))}
              {genTopics.length < 4 && (
                <button
                  type="button"
                  onClick={addGenTopic}
                  className="w-full rounded-xl border border-dashed border-slate-300 py-2 text-xs font-black text-slate-400 transition-all hover:border-da-navy hover:text-da-navy"
                >
                  + Add topic
                </button>
              )}
            </div>

            {/* Difficulty */}
            {generatorMode === "bank" ? (
              <div>
                <label className="block text-xs font-black uppercase tracking-widest text-slate-400 mb-1.5">Difficulty</label>
                <select
                  value={genDifficulty}
                  onChange={e => setGenDifficulty(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-bold text-sm text-slate-700 focus:outline-none focus:border-violet-500"
                >
                  {DIFFICULTIES.map(d => <option key={d}>{d}</option>)}
                </select>
              </div>
            ) : (
              <div className="col-span-2 md:col-span-3 rounded-xl border border-violet-200 bg-white p-4">
                <label className="block text-xs font-black uppercase tracking-widest text-violet-500 mb-2">Difficulty progression</label>
                <div className="flex flex-wrap items-center gap-2">
                  {examDifficultyPlan.map((entry, index) => (
                    <div key={entry.difficulty} className="flex items-center gap-2">
                      {index > 0 && <ChevronRight size={14} className="text-violet-300" />}
                      <span className="rounded-full bg-violet-50 px-3 py-1.5 text-xs font-black text-violet-800">
                        {entry.count} {entry.difficulty}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-xs font-medium text-slate-400">
                  Questions are generated and arranged from accessible opening questions to the strongest extension questions.
                </p>
              </div>
            )}

            {/* Count */}
            <div className="col-span-2 md:col-span-3">
              <label className="block text-xs font-black uppercase tracking-widest text-slate-400 mb-1.5">How many</label>
              <div className="flex flex-wrap gap-2">
                {COUNT_OPTIONS.map(n => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      setGenCount(n);
                      setGenMcqCount(Math.round(n * 0.7));
                    }}
                    className={`px-3 py-1.5 rounded-xl text-sm font-black transition-all ${
                      genCount === n
                        ? "bg-da-navy text-white shadow-sm"
                        : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-400 font-medium mt-1">
                {genTopics.length > 1
                  ? `~${Math.floor(genCount / genTopics.length)} per topic`
                  : `${genCount} questions`}
              </p>
            </div>
            <div className="col-span-2 md:col-span-3">
              <label className="block text-xs font-black uppercase tracking-widest text-slate-400 mb-1.5">Question types</label>
              <div className="grid grid-cols-2 gap-3">
                <label className="rounded-xl border border-slate-200 bg-white p-3">
                  <span className="block text-xs font-black text-slate-700 mb-1">Multiple choice</span>
                  <input
                    type="number"
                    min="0"
                    max={genCount}
                    value={genMcqCount}
                    onChange={e => setGenMcqCount(Math.max(0, Math.min(genCount, Number(e.target.value) || 0)))}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-black text-slate-700"
                  />
                </label>
                <label className="rounded-xl border border-slate-200 bg-white p-3">
                  <span className="block text-xs font-black text-slate-700 mb-1">Short answer</span>
                  <input
                    type="number"
                    min="0"
                    max={genCount}
                    value={genCount - genMcqCount}
                    onChange={e => setGenMcqCount(genCount - Math.max(0, Math.min(genCount, Number(e.target.value) || 0)))}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-black text-slate-700"
                  />
                </label>
              </div>
              <p className="text-xs text-slate-400 font-medium mt-1">The two values always add up to {genCount} questions.</p>
            </div>
            {generatorMode === "exam" && (
              <>
                <div className="col-span-2">
                  <label className="block text-xs font-black uppercase tracking-widest text-slate-400 mb-1.5">Exam title (optional)</label>
                  <input
                    type="text"
                    value={exportTitle}
                    onChange={e => setExportTitle(e.target.value)}
                    placeholder="e.g. Year 11 Advanced Calculus Test"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 focus:outline-none focus:border-violet-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-black uppercase tracking-widest text-slate-400 mb-1.5">Time allowed (optional)</label>
                  <input
                    type="text"
                    value={exportTime}
                    onChange={e => setExportTime(e.target.value)}
                    placeholder="e.g. 45 minutes"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 focus:outline-none focus:border-violet-500"
                  />
                </div>
                <div className="col-span-2 md:col-span-3">
                  <label className="block text-xs font-black uppercase tracking-widest text-slate-400 mb-1.5">Solutions</label>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { id: "none", label: "None" },
                      { id: "brief", label: "Brief marking steps" },
                      { id: "full", label: "Fully worked" },
                    ].map(mode => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setGenSolutionMode(mode.id)}
                        className={`rounded-xl px-3 py-2 text-xs font-black transition-all ${
                          genSolutionMode === mode.id
                            ? "bg-violet-600 text-white shadow-sm"
                            : "border border-violet-100 bg-white text-violet-700 hover:bg-violet-50"
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1 text-xs font-medium text-slate-400">Brief marking steps conserve tokens while preserving useful answer guidance.</p>
                </div>
              </>
            )}
          </div>

          {/* Model selector */}
          <div>
            <label className="block text-xs font-black uppercase tracking-widest text-slate-400 mb-2">Model</label>
            <div className="flex gap-2">
              {[
                { id: "flash", label: "Gemini 2.5 Flash", sub: "Fast · thinking enabled" },
                { id: "pro",   label: "Gemini 2.5 Pro",   sub: "Slower · highest quality" },
              ].map(m => (
                <button
                  key={m.id}
                  onClick={() => setGenModel(m.id)}
                  className={`flex-1 px-3 py-2.5 rounded-xl border-2 text-left transition-all ${
                    genModel === m.id
                      ? "bg-violet-100 border-violet-300 text-slate-900 shadow-sm"
                      : "bg-white border-slate-200 text-slate-700 hover:border-violet-300"
                  }`}
                >
                  <p className="text-xs font-black">{m.label}</p>
                  <p className={`text-xs font-bold mt-0.5 ${genModel === m.id ? "text-slate-600" : "text-slate-400"}`}>{m.sub}</p>
                </button>
              ))}
            </div>
            {generatorMode === "exam" && (
              <p className="mt-1.5 text-xs font-medium text-slate-400">
                Exam Builder uses Flash for the opening sections and the selected model for Difficult questions. Mastered questions always use Pro.
              </p>
            )}
          </div>

          {/* Source references */}
          <div className="border border-slate-200 rounded-2xl overflow-hidden mt-4">
            <button
              onClick={() => setGenShowSources(p => !p)}
              className="w-full flex items-center justify-between px-4 py-3 bg-white hover:bg-slate-50 transition-all"
            >
              <span className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-slate-500">
                <BookOpen size={12} className="text-blue-500" />
                Source references
                {(selectedBookletCount > 0 || genReferenceNotes.trim() || genSourceImages.length > 0) && (
                  <span className="normal-case font-bold text-blue-500">
                    {selectedBookletCount} booklet{selectedBookletCount !== 1 ? "s" : ""}{genReferenceNotes.trim() ? " + notes" : ""}{genSourceImages.length ? ` + ${genSourceImages.length} image${genSourceImages.length !== 1 ? "s" : ""}` : ""}
                  </span>
                )}
              </span>
              {genShowSources
                ? <ChevronDown size={14} className="text-slate-400" />
                : <ChevronRight size={14} className="text-slate-400" />
              }
            </button>
            {genShowSources && (
              <div className="p-4 bg-white border-t border-slate-200 space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-black uppercase tracking-widest text-slate-400">Matching uploaded booklets</p>
                    <button
                      onClick={fetchGeneratorBooklets}
                      className="text-xs font-bold text-blue-600 hover:text-blue-800"
                    >
                      Refresh
                    </button>
                  </div>
                  <div className="grid md:grid-cols-2 gap-2">
                    {matchingBooklets.map(b => {
                      const checked = genSelectedBookletIds.has(b.id);
                      return (
                        <button
                          key={b.id}
                          onClick={() => setGenSelectedBookletIds(prev => {
                            const next = new Set(prev);
                            if (next.has(b.id)) next.delete(b.id);
                            else next.add(b.id);
                            return next;
                          })}
                          className={`text-left rounded-xl border px-3 py-2 transition-all ${
                            checked
                              ? "bg-blue-50 border-blue-300 text-blue-900"
                              : "bg-slate-50 border-slate-200 text-slate-700 hover:border-blue-200"
                          }`}
                        >
                          <div className="flex items-start gap-2">
                            {checked
                              ? <CheckSquare2 size={15} className="text-blue-600 shrink-0 mt-0.5" />
                              : <Square size={15} className="text-slate-300 shrink-0 mt-0.5" />
                            }
                            <div className="min-w-0">
                              <p className="text-xs font-black truncate">{b.name}</p>
                              <p className="text-xs font-medium text-slate-400 mt-0.5">
                                {b.year_group || "Any year"}{b.level ? ` · ${b.level}` : ""}{b.topics?.length ? ` · ${b.topics.join(", ")}` : ""}
                              </p>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                    {matchingBooklets.length === 0 && (
                      <p className="text-xs text-slate-400 font-medium col-span-full">
                        No matching uploaded booklets found for this topic.
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-black uppercase tracking-widest text-slate-400">Reference notes, past questions, or images</p>
                    <button
                      onClick={() => genSourceFileRef.current?.click()}
                      className="text-xs font-bold text-blue-600 hover:text-blue-800"
                    >
                      Upload text / image
                    </button>
                  </div>
                  <textarea
                    value={genReferenceNotes}
                    onChange={e => setGenReferenceNotes(e.target.value.slice(0, 12000))}
                    rows={5}
                    placeholder="Paste examples, scope notes, past paper extracts, or booklet question styles..."
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-300 resize-y"
                  />
                  {genSourceImages.length > 0 && (
                    <div className="flex flex-wrap gap-2 mt-2">
                      {genSourceImages.map((img, idx) => (
                        <span key={`${img.name}-${idx}`} className="flex items-center gap-1.5 text-xs font-bold text-blue-700 bg-blue-50 border border-blue-100 rounded-full px-2 py-1">
                          Image: {img.name}
                          <button
                            onClick={() => setGenSourceImages(prev => prev.filter((_, i) => i !== idx))}
                            className="text-blue-300 hover:text-rose-500"
                            title="Remove image"
                          >
                            <XCircle size={11} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <input
                    ref={genSourceFileRef}
                    type="file"
                    accept=".txt,.md,.csv,.json,.rtf,.pdf,text/*,image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={importReferenceFile}
                  />
                  <p className="text-xs text-slate-400 font-medium mt-1">
                    Plain text is best. Images are sent to Gemini as visual references; PDFs still need to be pasted as text or added as booklet metadata.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* System Prompt (collapsible) */}
          <div className="border border-slate-200 rounded-2xl overflow-hidden mt-4">
            <button
              onClick={() => setGenShowPrompt(p => !p)}
              className="w-full flex items-center justify-between px-4 py-3 bg-slate-50 hover:bg-slate-100 transition-all"
            >
              <span className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-slate-500">
                <Sparkles size={12} className="text-violet-500" />
                System Prompt
                <span className="normal-case font-medium text-slate-400">— syllabus scope &amp; difficulty rules</span>
              </span>
              {genShowPrompt
                ? <ChevronDown size={14} className="text-slate-400" />
                : <ChevronRight size={14} className="text-slate-400" />
              }
            </button>
            {genShowPrompt && (
              <div className="p-3 bg-white border-t border-slate-200">
                <p className="text-xs text-slate-400 font-medium mb-2">
                  This is sent to Gemini as a system-level instruction before your generation request. Edit it to restrict or expand the scope, redefine difficulty levels, or add NSW syllabus specifics.
                </p>
                <textarea
                  value={genSystemPrompt}
                  onChange={e => setGenSystemPrompt(e.target.value)}
                  rows={12}
                  spellCheck={false}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-700 focus:outline-none focus:ring-2 focus:ring-violet-300 resize-y"
                />
                <button
                  onClick={() => setGenSystemPrompt(DEFAULT_GEN_PROMPT)}
                  className="mt-2 text-xs font-bold text-violet-600 hover:text-violet-800 transition-all"
                >
                  ↺ Reset to default
                </button>
              </div>
            )}
          </div>

          <button
            onClick={runGenerate}
            disabled={genLoading || genTopics.some(entry => !entry.subtopic)}
            className="flex items-center gap-2 px-7 py-3 bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white font-black rounded-2xl transition-all shadow-md shadow-violet-200 text-sm"
          >
            {genLoading
              ? <><RefreshCw size={16} className="animate-spin" /> Generating…</>
              : <><Wand2 size={16} /> {generatorMode === "exam" ? "Build exam with Gemini" : "Generate with Gemini"}</>
            }
          </button>
        </div>

        {/* Error */}
        {genError && (
          <div className="bg-rose-50 border border-rose-200 rounded-2xl p-5 mb-6 flex items-start gap-3">
            <XCircle size={18} className="text-rose-500 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-rose-800 text-sm">Generation failed</p>
              <p className="text-rose-700 text-xs font-medium mt-1">{genError}</p>
            </div>
          </div>
        )}

        {genTopicErrors.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 mb-6 flex items-start gap-3">
            <AlertTriangle size={18} className="text-amber-500 shrink-0 mt-0.5" />
            <div>
              <p className="text-amber-800 text-xs font-medium">
                Some sections failed to generate: {genTopicErrors.map(entry => entry.topic).join(", ")}. Questions from the remaining sections were generated successfully.
              </p>
              <ul className="mt-2 space-y-1 text-xs font-medium text-amber-700">
                {genTopicErrors.map((entry, index) => (
                  <li key={`${entry.topic}-${index}`}>
                    <span className="font-black">{entry.topic}:</span> {entry.error}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {genGenerationStats && (
          <div className="bg-blue-50 border border-blue-200 rounded-2xl p-5 mb-6 flex items-start gap-3">
            <BarChart2 size={18} className="text-blue-500 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-blue-900 text-sm">
                {genGenerationStats.acceptedCount} accepted of {genGenerationStats.requestedCount} requested
              </p>
              <p className="text-blue-700 text-xs font-medium mt-1">
                {genGenerationStats.generatedCount} candidates checked
                {genGenerationStats.rejectedCount > 0 ? ` · ${genGenerationStats.rejectedCount} rejected by server validation` : ""}
                {genGenerationStats.clientRejectedCount > 0 ? ` · ${genGenerationStats.clientRejectedCount} rejected by browser validation` : ""}
                {genGenerationStats.effectiveModel === "pro" && genModel !== "pro" ? " · Mastered generation automatically used Gemini 2.5 Pro" : ""}
              </p>
            </div>
          </div>
        )}

        {/* Results */}
        {genResults.length > 0 && (
          <>
            <div className="flex items-center justify-between mb-4">
              <div>
                <p className="font-black text-slate-700 text-sm">
                  {visible.length} question{visible.length !== 1 ? "s" : ""} generated
                  {addedCount > 0 && <span className="text-emerald-600 ml-2">· {addedCount} {role === "admin" ? "published" : "added to queue"}</span>}
                </p>
                {genResults.some(r => r.dismissed) && (
                  <button
                    onClick={() => setGenResults(prev => prev.map(r => r.dismissed ? { ...r, dismissed: false } : r))}
                    className="text-xs font-bold text-slate-400 hover:text-blue-600 transition-colors mt-0.5"
                  >
                    ↩ Restore {genResults.filter(r => r.dismissed).length} dismissed
                  </button>
                )}
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                {generatorMode === "bank" && visible.some(r => !r.added) && (
                  <button onClick={addAllToQueue} className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl transition-all">
                    <Send size={13} /> {role === "admin" ? "Publish All" : "Add all to Approval Queue"}
                  </button>
                )}
                <button onClick={() => setShowExportPanel(value => !value)} className="flex items-center gap-2 px-4 py-2 bg-violet-100 hover:bg-violet-200 text-violet-800 font-black text-xs rounded-xl transition-all">
                  <FileText size={13} /> Export as paper
                </button>
              </div>
            </div>

            {showExportPanel && (
              <div className="bg-violet-50 border border-violet-200 rounded-2xl p-5 mb-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex gap-2">
                    {["worksheet", "exam"].map(format => (
                      <button key={format} type="button" onClick={() => setExportFormat(format)} className={`px-4 py-2 rounded-xl text-sm font-black transition-all ${exportFormat === format ? "bg-violet-600 text-white shadow-sm" : "bg-white border border-violet-200 text-violet-700 hover:bg-violet-100"}`}>
                        {format === "exam" ? "Exam Paper" : "Worksheet"}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 text-xs font-bold text-violet-700">
                    <span>{exportSelectedIndexes.size} selected</span>
                    <button type="button" onClick={() => setExportSelectedIndexes(new Set(genResults.map((row, index) => row.dismissed ? null : index).filter(index => index !== null)))} className="rounded-lg bg-white border border-violet-200 px-2 py-1 hover:bg-violet-100">Select all</button>
                    <button type="button" onClick={() => setExportSelectedIndexes(new Set())} className="rounded-lg bg-white border border-violet-200 px-2 py-1 hover:bg-violet-100">Clear</button>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-black uppercase tracking-widest text-violet-500 mb-1.5">{exportFormat === "exam" ? "Exam title" : "Worksheet title"}</label>
                  <input type="text" value={exportTitle} onChange={e => setExportTitle(e.target.value)} placeholder={exportFormat === "exam" ? "e.g. Year 11 Advanced Trigonometry Assessment" : "e.g. Trigonometry Practice"} className="w-full px-3 py-2 bg-white border border-violet-200 rounded-xl text-sm font-medium focus:outline-none focus:border-violet-500" />
                </div>
                {exportFormat === "exam" && (
                  <div>
                    <label className="block text-xs font-black uppercase tracking-widest text-violet-500 mb-1.5">Time allowed (optional)</label>
                    <input type="text" value={exportTime} onChange={e => setExportTime(e.target.value)} placeholder="e.g. 45 minutes" className="w-full px-3 py-2 bg-white border border-violet-200 rounded-xl text-sm font-medium focus:outline-none focus:border-violet-500" />
                  </div>
                )}
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={exportShowAnswers} onChange={e => setExportShowAnswers(e.target.checked)} className="rounded" />
                  <span className="text-sm font-bold text-violet-700">Include answer key at the end</span>
                </label>
                {genResults.some(row => row.q.static_exam && row.q.worked_solution) && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={exportShowWorkedSolutions} onChange={e => setExportShowWorkedSolutions(e.target.checked)} className="rounded" />
                    <span className="text-sm font-bold text-violet-700">Include full worked solutions at the end</span>
                  </label>
                )}
                <button type="button" onClick={handleExport} className="flex items-center gap-2 px-5 py-2.5 bg-violet-600 hover:bg-violet-700 text-white font-black text-sm rounded-xl transition-all shadow-sm">
                  <FileText size={14} /> Open printable paper
                </button>
                <p className="text-xs text-violet-400 font-medium">Opens a formatted document in a new tab. Use Print / Save as PDF to download it.</p>
              </div>
            )}

            <div className="space-y-4">
              {genResults.map((row, idx) => {
                if (row.dismissed) return null;
                const q    = row.q;
                const vars = q.vars || [];

                return (
                  <div
                    key={idx}
                    className={`bg-white rounded-2xl border p-5 shadow-sm transition-all ${
                      row.added ? "border-emerald-300 bg-emerald-50/40" : "border-slate-200"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-4 mb-4">
                      <div className="flex-1 min-w-0">
                        <label className="mb-2 flex w-fit items-center gap-2 text-xs font-black uppercase tracking-widest text-violet-500 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={exportSelectedIndexes.has(idx)}
                            onChange={() => setExportSelectedIndexes(previous => {
                              const next = new Set(previous);
                              if (next.has(idx)) next.delete(idx);
                              else next.add(idx);
                              return next;
                            })}
                            className="rounded"
                          />
                          Include in paper
                        </label>
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                          <span className="text-xs font-black uppercase tracking-widest text-violet-500 bg-violet-50 px-2 py-0.5 rounded-full">{q.subtopic}</span>
                          <span className="text-xs font-black uppercase tracking-widest text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">{q.difficulty}</span>
                          {q.stage && (
                            <span className="text-xs font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">{q.stage}</span>
                          )}
                          {q.nesa_outcome && (
                            <span className="text-xs font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">{q.nesa_outcome}</span>
                          )}
                        </div>
                        {!q.static_exam && <p className="font-black text-slate-900">{q.title}</p>}
                        <div className="flex items-center gap-2 flex-wrap mt-2">
                          <span className={`text-xs font-black uppercase tracking-widest px-2 py-0.5 rounded-full border ${
                            row.quality?.score >= 80
                              ? "bg-blue-50 text-blue-700 border-blue-200"
                              : row.quality?.score >= 60
                              ? "bg-amber-50 text-amber-700 border-amber-200"
                              : "bg-rose-50 text-rose-700 border-rose-200"
                          }`}>
                            QA {row.quality?.score ?? 0}/100
                          </span>
                          {row.sources?.length > 0 && (
                            <span className="text-xs font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">
                              Source guided
                            </span>
                          )}
                          {row.quality?.warnings?.slice(0, 2).map(w => (
                            <span key={w} className="text-xs font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full">
                              {w}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {q.static_exam ? (
                          <button
                            onClick={() => setGenResults(prev => prev.map((r, i) => i === idx ? { ...r, dismissed: true } : r))}
                            className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-300 hover:text-rose-500 hover:bg-rose-50 transition-all"
                            title="Dismiss"
                          >
                            <XCircle size={15} />
                          </button>
                        ) : row.added ? (
                          <span className="flex items-center gap-1.5 text-xs font-black text-emerald-600 bg-emerald-100 px-3 py-1.5 rounded-xl">
                            <CheckCircle size={13} /> {role === "admin" ? "Published" : "In Queue"}
                          </span>
                        ) : (
                          <>
                            <button
                              onClick={() => addToQueue(idx)}
                              className="flex items-center gap-1.5 text-xs font-black text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-600 hover:text-white px-3 py-1.5 rounded-xl transition-all"
                            >
                              <Send size={12} /> {role === "admin" ? "Publish" : "Add to Queue"}
                            </button>
                            <button
                              onClick={() => setGenResults(prev => prev.map((r, i) => i === idx ? { ...r, dismissed: true } : r))}
                              className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-300 hover:text-rose-500 hover:bg-rose-50 transition-all"
                              title="Dismiss"
                            >
                              <XCircle size={15} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Template preview — rendered with KaTeX, min values substituted */}
                    <div className="bg-slate-50 border border-slate-100 rounded-xl p-3 mb-3">
                      <p className="text-xs font-black uppercase tracking-widest text-slate-400 mb-2">{q.static_exam ? "Question preview" : "Question preview (min values)"}</p>
                      <div className="text-sm text-slate-700 leading-relaxed">
                        {renderTemplatePreview(q.template, vars)}
                      </div>
                    </div>
                    {q.visual && <MathVisual visual={q.visual} values={Object.fromEntries((q.vars || []).map(v => [v.name, Number(v.min)]))} className="mb-3 max-w-xl mx-auto" />}

                    {/* Variables + answer preview */}
                    <div className={`grid gap-3 ${q.static_exam ? "grid-cols-1" : "grid-cols-2"}`}>
                      {!q.static_exam && <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
                        <p className="text-xs font-black uppercase tracking-widest text-slate-400 mb-2">Variables</p>
                        <div className="flex flex-wrap gap-1.5">
                          {vars.map((v) => (
                            <span key={v.name} className="font-mono text-xs bg-white border border-slate-200 px-2 py-0.5 rounded-lg text-slate-700">
                              {v.name}: [{v.min}–{v.max}]
                            </span>
                          ))}
                        </div>
                      </div>}
                      <div className="bg-slate-50 border border-slate-100 rounded-xl p-3">
                        <p className="text-xs font-black uppercase tracking-widest text-slate-400 mb-2">
                          {q.static_exam ? "Answer" : q.q_type === 'Short answer' ? 'Correct answer (min values)' : 'Sample answer (min values)'}
                        </p>
                        <div className="text-sm font-bold text-emerald-700 flex items-center gap-1.5">
                          <CheckCircle size={13} className="shrink-0" />
                          <span>{q.static_exam ? renderWithKatex(q.answer) : smartRenderAnswer(q.logic, vars)}</span>
                        </div>
                        {q.static_exam && q.worked_solution ? (
                          <div className="mt-3 border-t border-slate-200 pt-3 text-xs leading-relaxed text-slate-600">
                            <p className="mb-1 text-xs font-black uppercase tracking-widest text-slate-400">Worked solution</p>
                            {renderWithKatex(q.worked_solution)}
                          </div>
                        ) : q.q_type === 'Short answer' ? (
                          <div className="mt-2 text-xs text-slate-400 font-medium">
                            ±{q.tolerance ?? 0.01} tolerance
                            {Array.isArray(q.accepted_alternates) && q.accepted_alternates.length > 0 && (
                              <span className="ml-2">· Alternates: {q.accepted_alternates.join(', ')}</span>
                            )}
                          </div>
                        ) : (
                          <div className="mt-2 space-y-1">
                            {(q.dists || []).map((d, i) => (
                              <div key={i} className="text-xs text-rose-500">
                                <div className="flex items-center gap-1.5">
                                  <XCircle size={13} className="shrink-0" />
                                  <span>{smartRenderAnswer(d.formula, vars)}</span>
                                </div>
                                {d.desc && (
                                  <span className="ml-4 text-xs italic text-slate-400">{d.desc}</span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {!genLoading && genResults.length === 0 && !genError && (
          <div className="text-center py-20 bg-white rounded-3xl border border-dashed border-slate-200">
            <Sparkles size={40} className="mx-auto text-violet-200 mb-4" />
            <p className="font-black text-slate-400 text-lg">Ready to generate</p>
            <p className="text-sm text-slate-400 font-medium mt-1">Configure the options above and press Generate.</p>
          </div>
        )}
      </div>
    );
  }

  function renderQuestionBank() {
    const pendingCount = savedQuestions.filter(q => q.status === 'pending_approval').length;
    const isPendingView = role === 'admin' && bankView === 'pending';
    const isFlaggedView = role === 'admin' && bankView === 'flagged';

    const isMySubmissionsView = role === 'teacher' && bankView === 'mysubmissions';

    const displayQuestions = savedQuestions.filter(q => {
      if (role === 'teacher') {
        if (isMySubmissionsView) return q.status === 'pending_approval';
        return q.status === 'published';
      }
      if (isPendingView) return q.status === 'pending_approval';
      if (isFlaggedView) return q.flagged;
      return q.status !== 'pending_approval';
    });

    const grouped = {};
    displayQuestions.forEach(q => {
      if (!grouped[q.year]) grouped[q.year] = {};
      const category = q.level ? `${q.level} - ${q.topic}` : q.topic;
      if (!grouped[q.year][category]) grouped[q.year][category] = {};
      if (!grouped[q.year][category][q.subtopic]) grouped[q.year][category][q.subtopic] = [];
      grouped[q.year][category][q.subtopic].push(q);
    });

    return (
      <div className="max-w-4xl mx-auto">
        <div className="bg-white border border-slate-200 rounded-xl p-8 mb-4 shadow-sm">
          <div className="flex items-center justify-between mb-8">
            <div>
              <h3 className="text-2xl font-bold text-blue-900 flex items-center gap-3"><LayoutGrid size={24} className="text-amber-500"/> Question Bank</h3>
              {role === "teacher" && (
                <p className="text-xs text-slate-400 font-medium mt-1">Read-only view · Flag questions for admin review</p>
              )}
            </div>
            <div className="flex gap-2">
              {role === "admin" && bankView !== "analytics" && (
                <button
                  onClick={() => { setSelectMode(m => !m); setSelectedQs(new Set()); }}
                  className={`px-4 py-2 text-sm font-bold rounded-lg transition-all ${selectMode ? "bg-blue-100 text-blue-700 border border-blue-200" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                >
                  {selectMode ? "Cancel" : "Select"}
                </button>
              )}
              {role === "admin" && (
                <button className="px-4 py-2 bg-slate-100 text-slate-600 text-sm font-bold rounded-lg hover:bg-slate-200 transition-colors" onClick={() => { setShowBank(false); setSelectMode(false); setSelectedQs(new Set()); }}>
                  &larr; Back to Editor
                </button>
              )}
            </div>
          </div>

          {role === "teacher" && (
            <div className="flex gap-2 mb-8 border-b border-slate-200 pb-4">
              <button
                onClick={() => setBankView("published")}
                className={`px-6 py-2 rounded-lg font-bold text-sm transition-all ${bankView === "published" ? "bg-blue-100 text-blue-700" : "text-slate-500 hover:bg-slate-100"}`}
              >
                Published
              </button>
              <button
                onClick={() => setBankView("mysubmissions")}
                className={`px-6 py-2 rounded-lg font-bold text-sm transition-all flex items-center gap-2 ${bankView === "mysubmissions" ? "bg-amber-100 text-amber-700" : "text-slate-500 hover:bg-slate-100"}`}
              >
                My Submissions
                {savedQuestions.filter(q => q.status === 'pending_approval').length > 0 && (
                  <span className="bg-amber-500 text-white px-2 py-0.5 rounded-full text-xs">
                    {savedQuestions.filter(q => q.status === 'pending_approval').length}
                  </span>
                )}
              </button>
            </div>
          )}

          {role === "admin" && (
            <div className="flex gap-2 mb-8 border-b border-slate-200 pb-4 flex-wrap">
              <button
                onClick={() => setBankView("published")}
                className={`px-6 py-2 rounded-lg font-bold text-sm transition-all ${bankView === "published" ? "bg-blue-100 text-blue-700" : "text-slate-500 hover:bg-slate-100"}`}
              >
                Published
              </button>
              <button
                onClick={() => setBankView("pending")}
                className={`px-6 py-2 rounded-lg font-bold text-sm transition-all flex items-center gap-2 ${bankView === "pending" ? "bg-amber-100 text-amber-700" : "text-slate-500 hover:bg-slate-100"}`}
              >
                Approval Queue
                {pendingCount > 0 && <span className="bg-amber-500 text-white px-2 py-0.5 rounded-full text-xs">{pendingCount}</span>}
              </button>
              <button
                onClick={() => setBankView("flagged")}
                className={`px-6 py-2 rounded-lg font-bold text-sm transition-all flex items-center gap-2 ${bankView === "flagged" ? "bg-amber-100 text-amber-700" : "text-slate-500 hover:bg-slate-100"}`}
              >
                <Flag size={14} /> Tutor Flags
                {savedQuestions.filter(q => q.flagged).length > 0 && (
                  <span className="bg-amber-500 text-white px-2 py-0.5 rounded-full text-xs">
                    {savedQuestions.filter(q => q.flagged).length}
                  </span>
                )}
              </button>
              <button
                onClick={() => { setBankView("analytics"); loadAnalytics(); }}
                className={`px-6 py-2 rounded-lg font-bold text-sm transition-all flex items-center gap-2 ${bankView === "analytics" ? "bg-rose-100 text-rose-700" : "text-slate-500 hover:bg-slate-100"}`}
              >
                <BarChart2 size={14} /> Analytics
              </button>
            </div>
          )}

          {/* ── Analytics view ── */}
          {bankView === "analytics" && (() => {
            if (analyticsLoading) return (
              <div className="text-center py-20 text-slate-400 font-medium">Loading analytics…</div>
            );
            if (!qAnalytics) return null;

            const publishedQs = savedQuestions.filter(q => q.status === "published");
            const allRows = publishedQs.map(q => {
              const stats = qAnalytics[String(q.id)] || { attempts: 0, correct: 0 };
              const rate  = stats.attempts > 0 ? stats.correct / stats.attempts : null;
              return { ...q, ...stats, rate };
            });

            const tested      = allRows.filter(r => r.rate !== null);
            const flaggedCount = tested.filter(r => r.rate < FLAG_THRESHOLD).length;
            const avgRate      = tested.length > 0
              ? tested.reduce((s, r) => s + r.rate, 0) / tested.length : null;

            // 2 tab lists — bottom 15 and top 15 by success rate
            const lowestRows  = [...tested].sort((a, b) => a.rate - b.rate).slice(0, 15);
            const highestRows = [...tested].sort((a, b) => b.rate - a.rate).slice(0, 15);
            const activeRows  = analyticsSubTab === "lowest" ? lowestRows : highestRows;

            function AnalyticsRow({ q }) {
              const isFlagged = q.rate < FLAG_THRESHOLD;
              const pct = Math.round(q.rate * 100);
              return (
                <tr
                  key={q.id}
                  onClick={() => loadFromBank(q)}
                  className={`cursor-pointer transition-colors ${isFlagged ? "bg-rose-50/60 hover:bg-rose-100/60" : "hover:bg-blue-50/60"}`}
                  title="Click to edit this question"
                >
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2">
                      {isFlagged && <AlertTriangle size={13} className="text-rose-500 shrink-0" />}
                      <p className="font-bold text-slate-800 leading-snug">{renderWithKatex(q.title)}</p>
                    </div>
                    {/* Topic + subtopic shown on mobile only (stacked under title) */}
                    {q.topic && (
                      <p className="text-xs text-slate-400 font-semibold mt-0.5 md:hidden leading-snug">
                        <span className="whitespace-nowrap">{q.topic}</span>
                        {q.subtopic && <span className="whitespace-nowrap"> · {q.subtopic}</span>}
                      </p>
                    )}
                    {isFlagged && (
                      <p className="text-xs text-rose-500 font-bold mt-0.5">
                        Poor performance — click to review
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3.5 hidden md:table-cell text-sm">
                    <p className="font-semibold text-slate-700 leading-snug">{q.topic || "—"}</p>
                    <p className="text-xs text-slate-400 font-medium mt-0.5">{q.subtopic}</p>
                  </td>
                  <td className="px-4 py-3.5 hidden md:table-cell">
                    <span className="text-xs font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">{q.difficulty}</span>
                  </td>
                  <td className="px-4 py-3.5 text-right font-bold text-slate-500">{q.attempts}</td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden hidden sm:block">
                        <div
                          className={`h-full rounded-full ${pct >= 70 ? "bg-emerald-500" : pct >= 40 ? "bg-amber-400" : "bg-rose-500"}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className={`font-black text-sm ${isFlagged ? "text-rose-600" : pct >= 70 ? "text-emerald-600" : "text-amber-600"}`}>
                        {pct}%
                      </span>
                    </div>
                  </td>
                </tr>
              );
            }

            return (
              <div>
                {/* Summary cards */}
                <div className="grid grid-cols-3 gap-4 mb-6">
                  <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                    <p className="text-xs font-black uppercase tracking-widest text-slate-500 mb-1">Tracked</p>
                    <p className="text-3xl font-black text-slate-900">{publishedQs.length}</p>
                  </div>
                  <div className={`rounded-2xl border p-5 shadow-sm ${flaggedCount > 0 ? "bg-rose-100 border-rose-300" : "bg-white border-slate-200"}`}>
                    <p className={`text-xs font-black uppercase tracking-widest mb-1 flex items-center gap-1 ${flaggedCount > 0 ? "text-rose-700" : "text-slate-400"}`}>
                      <AlertTriangle size={11} /> Flagged
                    </p>
                    <p className={`text-3xl font-black ${flaggedCount > 0 ? "text-rose-700" : "text-slate-900"}`}>{flaggedCount}</p>
                  </div>
                  <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                    <p className="text-xs font-black uppercase tracking-widest text-slate-500 mb-1 flex items-center gap-1">
                      <TrendingUp size={11} /> Avg
                    </p>
                    <p className="text-3xl font-black text-slate-900">
                      {avgRate !== null ? `${Math.round(avgRate * 100)}%` : "—"}
                    </p>
                  </div>
                </div>

                {/* Sub-tabs */}
                <div className="flex bg-slate-100 rounded-2xl p-1 gap-1 mb-5 w-full sm:w-fit">
                  {[
                    { id: "lowest",  icon: <AlertTriangle size={13} />, label: "Lowest Accuracy" },
                    { id: "highest", icon: <CheckCircle size={13} />,   label: "Highest Accuracy" },
                  ].map(({ id, icon, label }) => (
                    <button
                      key={id}
                      onClick={() => setAnalyticsSubTab(id)}
                      className={`flex-1 sm:flex-none whitespace-nowrap px-4 py-2 rounded-xl font-black text-sm transition-all flex items-center gap-1.5 ${
                        analyticsSubTab === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
                      }`}
                    >
                      {icon} {label}
                    </button>
                  ))}
                </div>

                {tested.length === 0 ? (
                  <div className="text-center py-16 bg-white rounded-2xl border border-slate-200 text-slate-400 font-medium">
                    No questions have been attempted yet.
                  </div>
                ) : (
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                    <p className="text-xs font-black uppercase tracking-widest text-slate-400 px-5 pt-4 pb-2">
                      {analyticsSubTab === "lowest" ? "Hardest questions — click any row to edit" : "Easiest questions — click any row to edit"}
                    </p>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-slate-100 bg-slate-50">
                          <th className="text-left px-5 py-3 text-xs font-black uppercase tracking-widest text-slate-400">Question</th>
                          <th className="text-left px-4 py-3 text-xs font-black uppercase tracking-widest text-slate-400 hidden md:table-cell">Topic / Subtopic</th>
                          <th className="text-left px-4 py-3 text-xs font-black uppercase tracking-widest text-slate-400 hidden md:table-cell">Difficulty</th>
                          <th className="text-right px-4 py-3 text-xs font-black uppercase tracking-widest text-slate-400">Attempts</th>
                          <th className="text-right px-5 py-3 text-xs font-black uppercase tracking-widest text-slate-400">Success</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {activeRows.map(q => <AnalyticsRow key={q.id} q={q} />)}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })()}

          {/* ── Bulk action bar ── */}
          {selectMode && selectedQs.size > 0 && (
            <div className="flex items-center gap-3 mb-6 p-3 bg-blue-50 border border-blue-200 rounded-xl">
              <span className="text-sm font-black text-blue-700">{selectedQs.size} selected</span>
              <div className="flex gap-2 ml-auto flex-wrap">
                {isPendingView && (
                  <button
                    onClick={() => bulkApprove([...selectedQs])}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white text-xs font-black rounded-lg hover:bg-emerald-700 transition-all"
                  >
                    <CheckCircle size={13} /> Approve all
                  </button>
                )}
                <button
                  onClick={() => openMoveModal([...selectedQs])}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white text-xs font-black rounded-lg hover:bg-blue-700 transition-all"
                >
                  <FolderInput size={13} /> Move
                </button>
                {role === "admin" && (
                  <button
                    onClick={() => bulkDelete([...selectedQs])}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-600 text-white text-xs font-black rounded-lg hover:bg-rose-700 transition-all"
                  >
                    <Trash2 size={13} /> Delete
                  </button>
                )}
              </div>
            </div>
          )}

          {role === "admin" && bankView === "published" && (
            <div className="bg-gradient-to-br from-slate-50 to-blue-50/50 p-6 rounded-xl mb-10 border border-blue-100 shadow-inner ring-1 ring-white space-y-5">
              <h4 className="text-sm font-bold text-blue-900 flex items-center gap-2">
                <span className="text-amber-500">⚡</span> Bulk Import Tools
              </h4>

              {/* CSV Import */}
              <div>
                <p className="text-xs font-bold text-slate-600 mb-1">Import from CSV</p>
                <p className="text-xs text-slate-400 mb-2">
                  Required columns: <code className="bg-slate-100 px-1 rounded">title, topic, subtopic, template, answer</code> &nbsp;·&nbsp;
                  Optional: <code className="bg-slate-100 px-1 rounded">year, level, difficulty, distractor1, distractor2, distractor3</code>
                  <br />
                  For LaTeX in questions wrap in <code className="bg-slate-100 px-1 rounded">$…$</code> (inline) or <code className="bg-slate-100 px-1 rounded">$$…$$</code> (block). E.g. <code className="bg-slate-100 px-1 rounded">Solve $x^2 + 3x = 0$</code>
                </p>
                <label className="inline-flex items-center gap-2 cursor-pointer px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold rounded-xl transition-all">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                  Upload CSV
                  <input type="file" accept=".csv" className="hidden" onChange={handleCsvImport} />
                </label>
                {csvImportMsg && (
                  <p className={`mt-2 text-xs font-bold ${csvImportMsg.ok ? "text-emerald-600" : "text-rose-600"}`}>
                    {csvImportMsg.ok ? "✓" : "✗"} {csvImportMsg.text}
                  </p>
                )}
              </div>

              {/* JSON Import */}
              <div>
                <p className="text-xs font-bold text-slate-600 mb-1">Import from JSON array</p>
                <div className="flex gap-4">
                  <textarea
                    value={bulkImportText}
                    onChange={e => setBulkImportText(e.target.value)}
                    placeholder="Paste raw JSON array here..."
                    className="flex-1 p-4 text-xs font-mono bg-white text-slate-800 placeholder-slate-400 border border-slate-300 rounded-xl focus:outline-none focus:border-amber-400 max-h-40 min-h-[56px] shadow-sm transition-all"
                  />
                  <button
                    onClick={handleBulkImport}
                    disabled={!bulkImportText || isImporting}
                    className="bg-blue-600 text-white px-6 py-2 rounded-xl text-sm font-bold hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shadow-sm transition-all h-auto"
                  >
                    {isImporting ? "Importing…" : "Run Import"}
                  </button>
                </div>
                {importError && (
                  <div className="mt-3 p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 font-mono">
                    {importError}
                  </div>
                )}
              </div>
            </div>
          )}

          {bankView !== "analytics" && questionsLoading ? (
            <div className="text-center py-20 text-slate-500 border-2 border-dashed border-slate-200 rounded-2xl bg-slate-50">
              Loading question bank...
            </div>
          ) : bankView !== "analytics" && questionsError ? (
            <div className="text-center py-12 text-rose-700 border-2 border-dashed border-rose-200 rounded-2xl bg-rose-50">
              <AlertCircle size={26} className="mx-auto mb-3" />
              <p className="font-black mb-1">Question Bank could not load</p>
              <p className="text-xs font-mono max-w-xl mx-auto">{questionsError}</p>
              <button
                onClick={fetchQuestions}
                className="mt-4 px-4 py-2 rounded-xl bg-white border border-rose-200 text-rose-700 font-black text-sm hover:bg-rose-100"
              >
                Retry
              </button>
            </div>
          ) : bankView !== "analytics" && displayQuestions.length === 0 ? (
            <div className="text-center py-20 text-slate-500 border-2 border-dashed border-slate-200 rounded-2xl bg-slate-50">
              <BookOpen size={40} className="mx-auto text-slate-300 mb-4" />
              {isMySubmissionsView
                ? "You have no pending submissions. Submit a question from the editor and it will appear here for review."
                : savedQuestions.length > 0
                ? `${savedQuestions.length} questions loaded, but none match this view.`
                : isPendingView ? "The approval queue is completely empty. Great job!" : isFlaggedView ? "No flagged questions — tutors haven't raised any issues yet." : "No questions found in this view."}
            </div>
          ) : bankView !== "analytics" ? (
            <div className="space-y-4">
              {Object.keys(grouped).sort().map(year => {
                const yId = `Y-${year}`;
                const isYExpanded = expandedNodes[yId];
                
                return (
                  <div key={year} className="border border-slate-200 rounded-xl overflow-hidden shadow-sm bg-white">
                     <button onClick={() => toggleNode(yId)} className="w-full flex items-center justify-between p-5 bg-white hover:bg-blue-50/40 transition-colors">
                        <div className="flex items-center gap-3 font-black text-slate-800 text-lg">
                           <span className="w-3 h-3 rounded-full bg-blue-500 shadow-sm"></span>{year}
                        </div>
                        {isYExpanded ? <ChevronDown size={20} className="text-slate-500"/> : <ChevronRight size={20} className="text-slate-500"/>}
                     </button>
                     {isYExpanded && (
                       <div className="border-t border-slate-200">
                         {Object.keys(grouped[year]).sort().map(category => {
                            const cId = `C-${year}-${category}`; 
                            const isCExpanded = expandedNodes[cId];
                            
                            return (
                              <div key={category} className="border-b border-slate-100 last:border-0">
                                 <button onClick={() => toggleNode(cId)} className="w-full flex items-center justify-between p-4 pl-10 hover:bg-blue-50/40 transition-colors text-left bg-white">
                                    <span className="font-bold text-slate-700 text-base">{category}</span>
                                    {isCExpanded ? <ChevronDown size={18} className="text-slate-400"/> : <ChevronRight size={18} className="text-slate-400"/>}
                                 </button>
                                 {isCExpanded && (
                                    <div className="bg-blue-50/20">
                                       {Object.keys(grouped[year][category]).sort().map(subtopic => {
                                          const sId = `S-${year}-${category}-${subtopic}`; 
                                          const isSExpanded = expandedNodes[sId]; 
                                          const qs = grouped[year][category][subtopic];
                                          
                                          return (
                                            <div key={subtopic} className="border-t border-slate-100">
                                               <div className="flex items-center">
                                               {selectMode && (
                                                 <button
                                                   onClick={() => toggleSelectGroup(qs)}
                                                   className="pl-4 pr-2 text-slate-400 hover:text-blue-600 transition-colors shrink-0"
                                                   title="Select all in this subtopic"
                                                 >
                                                   {qs.every(q => selectedQs.has(q.id))
                                                     ? <CheckSquare2 size={16} className="text-blue-600" />
                                                     : <Square size={16} />}
                                                 </button>
                                               )}
                                               <button onClick={() => toggleNode(sId)} className="flex-1 flex items-center justify-between p-3 pl-16 hover:bg-blue-50/50 transition-colors text-left">
                                                  <div className="flex items-center gap-3">
                                                    <span className="font-semibold text-slate-600 text-sm">{subtopic}</span>
                                                    <span className="text-xs bg-white border border-slate-200 text-slate-500 px-2 py-0.5 rounded-full font-bold">{qs.length}</span>
                                                  </div>
                                                  {isSExpanded ? <ChevronDown size={16} className="text-slate-400"/> : <ChevronRight size={16} className="text-slate-400"/>}
                                               </button>
                                               {role === "admin" && (
                                               <button
                                                 onClick={(e) => { e.stopPropagation(); openMoveModal(qs.map(q => q.id)); }}
                                                 className="mr-1 px-2 sm:px-2.5 py-1 text-xs font-black text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors flex items-center gap-1 shrink-0"
                                                 title="Move all questions in this subtopic to a different folder"
                                               >
                                                 <FolderInput size={11} />
                                                 <span className="hidden sm:inline">Move Folder</span>
                                               </button>
                                               )}
                                               {role === "admin" && (
                                               <button
                                                 onClick={(e) => openGrantModal(year, qs[0]?.topic, subtopic, e)}
                                                 className="mr-2 sm:mr-3 px-2 sm:px-2.5 py-1 text-xs font-black text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors shrink-0"
                                                 title="Grant a student access to these questions"
                                               >
                                                 <span className="sm:hidden">＋</span>
                                                 <span className="hidden sm:inline">+ Grant Access</span>
                                               </button>
                                               )}
                                               </div>
                                               {isSExpanded && (
                                                  <div className="p-4 pl-20 grid gap-3 bg-white border-t border-slate-100 shadow-inner">
                                                     {qs.map(q => (
                                                        <div
                                                          key={q.id}
                                                          className={`border bg-white rounded-xl hover:shadow-md transition-all group overflow-hidden ${isPendingView ? 'border-amber-300 shadow-sm' : 'border-slate-200 hover:border-blue-400'} ${selectMode && selectedQs.has(q.id) ? 'ring-2 ring-blue-400 border-blue-300' : ''}`}
                                                        >
                                                          {/* ── Card header row ── */}
                                                          <div
                                                            className="flex flex-col lg:flex-row lg:items-center justify-between p-4 gap-4 cursor-default"
                                                            onClick={() => selectMode && toggleSelectQ(q.id)}
                                                          >
                                                          <div className="flex items-start gap-3 flex-1 min-w-0 w-full">
                                                          {selectMode && (
                                                            <button
                                                              onClick={(e) => { e.stopPropagation(); toggleSelectQ(q.id); }}
                                                              className="mt-0.5 shrink-0 text-slate-400 hover:text-blue-600 transition-colors"
                                                            >
                                                              {selectedQs.has(q.id)
                                                                ? <CheckSquare2 size={17} className="text-blue-600" />
                                                                : <Square size={17} />}
                                                            </button>
                                                          )}
                                                          <div className="flex-1 min-w-0">
                                                            <div className="font-bold text-slate-800 mb-1.5 text-base flex items-center gap-2 flex-wrap">
                                                              {isPendingView && <AlertCircle size={16} className="text-amber-500 shrink-0"/>}
                                                              {q.flagged && (
                                                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-amber-100 text-amber-700 border border-amber-300 rounded text-xs font-black uppercase tracking-wider shrink-0">
                                                                  <Flag size={9} fill="currentColor"/> Flagged
                                                                </span>
                                                              )}
                                                              <span className="leading-snug">{renderWithKatex(q.title)}</span>
                                                            </div>
                                                            <div className="text-xs font-medium text-slate-500 flex items-center gap-2 flex-wrap">
                                                              <span className="px-2 py-0.5 bg-slate-50 border border-slate-200 rounded text-slate-600 font-bold whitespace-nowrap">{q.difficulty}</span>
                                                              <span className="text-slate-300">•</span>
                                                              <span className={`whitespace-nowrap px-2 py-0.5 rounded border font-bold ${q.q_type === 'Short answer' ? 'bg-violet-50 border-violet-200 text-violet-700' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>{q.q_type}</span>
                                                              {q.q_type === 'Short answer' && q.tolerance != null && (
                                                                <>
                                                                  <span className="text-slate-300">•</span>
                                                                  <span className="whitespace-nowrap text-slate-400 font-mono">±{q.tolerance}</span>
                                                                </>
                                                              )}
                                                              {q.nesa_outcome && (
                                                                <>
                                                                  <span className="text-slate-300">•</span>
                                                                  <span className="px-2 py-0.5 bg-violet-50 border border-violet-200 rounded text-violet-700 font-bold whitespace-nowrap">{q.nesa_outcome}</span>
                                                                </>
                                                              )}
                                                              {q.stage && (
                                                                <>
                                                                  <span className="text-slate-300">•</span>
                                                                  <span className="whitespace-nowrap text-slate-400">{q.stage}</span>
                                                                </>
                                                              )}
                                                            </div>
                                                          </div>
                                                          </div>{/* end flex items-start */}
                                                          <div className="flex flex-wrap gap-2 lg:shrink-0 justify-start lg:justify-end">
                                                            {/* Preview toggle — available to all roles */}
                                                            {!selectMode && (
                                                              <button
                                                                onClick={(e) => { e.stopPropagation(); togglePreview(q); }}
                                                                className={`px-3 py-2 rounded-lg border transition-colors flex items-center gap-1.5 text-xs font-bold ${expandedPreview === q.id ? 'bg-blue-100 text-blue-700 border-blue-300' : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-blue-50 hover:text-blue-600 hover:border-blue-200'}`}
                                                                title={expandedPreview === q.id ? "Hide preview" : "Preview question"}
                                                              >
                                                                {expandedPreview === q.id ? <EyeOff size={13}/> : <Eye size={13}/>}
                                                                <span className="hidden sm:inline">{expandedPreview === q.id ? "Hide" : "Preview"}</span>
                                                              </button>
                                                            )}
                                                            {role === "admin" && !selectMode && (
                                                              <button
                                                                onClick={(e) => { e.stopPropagation(); openMoveModal([q.id]); }}
                                                                className="px-3 py-2 bg-slate-50 text-slate-500 rounded-lg hover:bg-blue-50 hover:text-blue-700 border border-slate-200 hover:border-blue-200 transition-colors"
                                                                title="Move to different folder"
                                                              >
                                                                <FolderInput size={15}/>
                                                              </button>
                                                            )}
                                                            {isPendingView ? (
                                                              <>
                                                                <button onClick={(e) => approveQuestion(q.id, e)} className="px-3 py-2 bg-emerald-500 text-white rounded-lg hover:bg-emerald-600 shadow-sm flex items-center gap-1 font-bold text-xs">
                                                                  <CheckCircle size={14}/> Approve
                                                                </button>
                                                                <button onClick={() => loadFromBank(q)} className="px-3 py-2 bg-slate-100 text-slate-700 text-xs font-bold rounded-lg hover:bg-slate-200 border border-slate-200">
                                                                  Review
                                                                </button>
                                                                <button onClick={(e) => deleteFromBank(q.id, e)} className="px-3 py-2 bg-red-50 text-red-600 rounded-lg hover:bg-red-100 border border-red-100">
                                                                  <Trash2 size={16}/>
                                                                </button>
                                                              </>
                                                            ) : role === "admin" ? (
                                                              <>
                                                                {/* Flag toggle — always visible for admin */}
                                                                <button
                                                                  onClick={(e) => { e.stopPropagation(); toggleFlag(q.id, q.flagged); }}
                                                                  className={`px-3 py-2 rounded-lg border transition-colors flex items-center gap-1.5 text-xs font-bold ${q.flagged ? 'bg-amber-100 text-amber-700 border-amber-300 hover:bg-amber-200' : 'bg-slate-50 text-slate-400 border-slate-200 hover:bg-amber-50 hover:text-amber-600 hover:border-amber-200'}`}
                                                                  title={q.flagged ? "Clear flag" : "Flag for review"}
                                                                >
                                                                  <Flag size={13} fill={q.flagged ? "currentColor" : "none"} />
                                                                </button>
                                                                <button onClick={(e) => cloneQuestion(q, e)} className="px-3 py-2 bg-emerald-50 text-emerald-600 rounded-lg hover:bg-emerald-100 border border-emerald-100 transition-colors" title="Duplicate Question">
                                                                  <Copy size={16}/>
                                                                </button>
                                                                <button onClick={() => loadFromBank(q)} className="px-4 py-2 bg-blue-50 text-blue-700 text-xs font-bold rounded-lg hover:bg-blue-100 border border-blue-100 transition-colors">
                                                                  Edit
                                                                </button>
                                                                <button onClick={(e) => deleteFromBank(q.id, e)} className="px-3 py-2 bg-red-50 text-red-600 rounded-lg hover:bg-red-100 border border-red-100 transition-colors">
                                                                  <Trash2 size={16}/>
                                                                </button>
                                                              </>
                                                            ) : (
                                                              /* Teacher: flag toggle */
                                                              <button
                                                                onClick={(e) => { e.stopPropagation(); toggleFlag(q.id, q.flagged); }}
                                                                className={`px-3 py-2 rounded-lg border transition-colors flex items-center gap-1.5 text-xs font-bold ${q.flagged ? 'bg-amber-100 text-amber-700 border-amber-300 hover:bg-amber-200' : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-amber-50 hover:text-amber-600 hover:border-amber-200'}`}
                                                                title={q.flagged ? "Remove flag" : "Flag for admin review"}
                                                              >
                                                                <Flag size={13} fill={q.flagged ? "currentColor" : "none"} />
                                                                {q.flagged ? "Flagged" : "Flag"}
                                                              </button>
                                                            )}
                                                          </div>
                                                          </div>{/* end header row */}

                                                          {/* ── Inline question preview ── */}
                                                          {expandedPreview === q.id && (() => {
                                                            const vars = Array.isArray(q.vars) ? q.vars : [];
                                                            const dists = Array.isArray(q.dists) ? q.dists : [];
                                                            const isShortAnswer = q.q_type === 'Short answer';
                                                            // Evaluate correct answer
                                                            const correctVal = evalF(q.logic, previewGen);
                                                            const correctStr = correctVal !== null && correctVal !== undefined ? dedupeDisplayValue(String(correctVal)) : null;
                                                            return (
                                                              <div className="border-t border-slate-100 bg-gradient-to-b from-slate-50 to-white px-5 py-4 space-y-4">
                                                                {/* Question text */}
                                                                <div className="text-sm text-slate-800 leading-relaxed font-medium">
                                                                  {renderWithKatex(evalTemplateExprs(q.template || q.title || "", previewGen))}
                                                                </div>
                                                                {/* Image */}
                                                                {q.image_url && (
                                                                  <img src={q.image_url} alt="" className="max-w-xs rounded-lg border border-slate-200 shadow-sm"/>
                                                                )}
                                                                {q.visual && <MathVisual visual={q.visual} values={previewGen} className="max-w-xl" />}
                                                                {/* Answer options */}
                                                                <div className="space-y-2">
                                                                  {isShortAnswer ? (
                                                                    <div className="flex items-center gap-2.5 px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xl">
                                                                      <CheckCircle size={15} className="text-emerald-600 shrink-0"/>
                                                                      <span className="text-sm font-bold text-emerald-800">
                                                                        {correctStr ? renderWithKatex(`$${correctStr}$`) : <span className="text-slate-400">—</span>}
                                                                      </span>
                                                                      {q.tolerance != null && q.tolerance !== 0 && (
                                                                        <span className="text-xs text-emerald-600 font-medium">±{q.tolerance}</span>
                                                                      )}
                                                                    </div>
                                                                  ) : (
                                                                    (() => {
                                                                      // Build shuffled option list: correct + distractors
                                                                      const options = [
                                                                        { formula: q.logic, correct: true },
                                                                        ...dists.map(d => ({ formula: d.formula, correct: false }))
                                                                      ];
                                                                      // Shuffle deterministically based on q.id
                                                                      const shuffled = [...options].sort((a, b) =>
                                                                        (a.correct ? 0 : 1) - (b.correct ? 0 : 1) // correct first for teacher clarity
                                                                      );
                                                                      return shuffled.map((opt, i) => {
                                                                        const val = evalF(opt.formula, previewGen);
                                                                        const str = val !== null && val !== undefined ? dedupeDisplayValue(String(val)) : null;
                                                                        return (
                                                                          <div
                                                                            key={i}
                                                                            className={`flex items-center gap-2.5 px-4 py-2.5 rounded-xl border ${opt.correct ? 'bg-emerald-50 border-emerald-200' : 'bg-white border-slate-200'}`}
                                                                          >
                                                                            {opt.correct
                                                                              ? <CheckCircle size={15} className="text-emerald-600 shrink-0"/>
                                                                              : <XCircle size={15} className="text-slate-300 shrink-0"/>}
                                                                            <span className={`text-sm font-medium ${opt.correct ? 'text-emerald-800 font-bold' : 'text-slate-600'}`}>
                                                                              {str ? renderWithKatex(`$${str}$`) : <span className="text-slate-400">—</span>}
                                                                            </span>
                                                                          </div>
                                                                        );
                                                                      });
                                                                    })()
                                                                  )}
                                                                </div>
                                                                {/* Re-roll random values */}
                                                                {vars.length > 0 && (
                                                                  <button
                                                                    onClick={(e) => { e.stopPropagation(); rerollPreview(q); }}
                                                                    className="flex items-center gap-1.5 text-xs font-black text-slate-400 hover:text-blue-600 uppercase tracking-wider transition-colors"
                                                                  >
                                                                    <RefreshCw size={10}/> New random instance
                                                                  </button>
                                                                )}
                                                              </div>
                                                            );
                                                          })()}
                                                        </div>
                                                     ))}
                                                  </div>
                                               )}
                                            </div>
                                          )
                                       })}
                                    </div>
                                 )}
                              </div>
                            )
                         })}
                       </div>
                     )}
                  </div>
                )
              })}
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <>
    <div className="bg-slate-50 min-h-screen w-full p-6">
      <div className="max-w-6xl mx-auto">
        <div className="flex items-start justify-between flex-wrap gap-4 mb-8">
          <div>
            <h1 className="font-cinzel font-semibold text-da-navy text-2xl md:text-3xl tracking-wide flex items-center gap-3">
              Question Bank
              {editingId && <span className="bg-amber-100 text-amber-800 border border-amber-200 text-xs px-2.5 py-1 rounded-md font-bold tracking-widest uppercase shadow-sm">Editing Mode</span>}
            </h1>
            <p className="text-sm text-slate-500 mt-2 font-medium">Parameterised question builder · NSW Syllabus</p>
          </div>
          <div className="flex gap-3">
            <button
              className="flex items-center gap-2 px-5 py-2.5 text-sm font-bold border border-violet-200 bg-violet-50 text-violet-700 rounded-xl hover:bg-violet-100 shadow-sm transition-all"
              onClick={() => { setShowGenerate(true); setShowBank(false); }}
            >
              <Sparkles size={18} className="text-violet-500" /> AI Generate
            </button>
            <button className="flex items-center gap-2 px-5 py-2.5 text-sm font-bold border border-slate-200 bg-white text-slate-700 rounded-xl hover:bg-slate-50 hover:border-blue-300 shadow-sm transition-all" onClick={() => { setShowBank(true); setShowGenerate(false); }}>
              <LayoutGrid size={18} className="text-amber-500" /> Question bank
            </button>
          </div>
        </div>

        {role === "teacher"
          ? showGenerate ? renderGenerateView() : renderQuestionBank()
          : showGenerate ? renderGenerateView() : showBank ? renderQuestionBank() : (
          <>
            <div className="flex gap-3 flex-wrap mb-8 border-b border-slate-200 pb-6">
              {STEPPER_TABS.map((s, idx) => {
                const isActive = activeTab === s.key;
                const isPast = idx < STEPPER_TABS.findIndex(t => t.key === activeTab);
                return (
                  <button key={s.key} type="button" onClick={() => setActiveTab(s.key)} className={`flex items-center gap-2 text-sm px-5 py-2.5 rounded-xl border-2 transition-all font-bold ${isActive ? "bg-blue-600 border-blue-600 text-white shadow-md shadow-blue-500/20" : isPast ? "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100" : "bg-white border-slate-200 text-slate-400 hover:bg-slate-50 hover:border-slate-300"}`}>
                    {isPast && <CheckCircle size={16} />} {s.label}
                  </button>
                );
              })}
            </div>
            
            <div className="pb-12">
              {activeTab === "subject" && (
  <SubjectTab
    year={year}
    handleYearChange={handleYearChange}
    level={level}
    handleLevelChange={handleLevelChange}
    topic={topic}
    handleTopicChange={handleTopicChange}
    subtopic={subtopic}
    setSubtopic={setSubtopic}
    qType={qType}
    setQType={setQType}
    difficulty={difficulty}
    setDifficulty={setDifficulty}
    setActiveTab={setActiveTab}
  />
)}
              {activeTab === "build" && renderBuilderTab()}
              {activeTab === "test" && renderTestTab()}
              {activeTab === "save" && renderSaveTab()}
            </div>
          </>
        )}
      </div>
    </div>

    {/* ── Move to Folder Modal ──────────────────────────────────────────── */}
    {moveModal && (() => {
      const mvLevels    = getLevels(moveYear);
      const mvTopics    = getTopics(moveYear, moveLevel);
      const mvSubtopics = getSubtopics(moveYear, moveLevel, moveTopic);
      return (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
          onClick={() => setMoveModal(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-7"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="font-black text-slate-900 text-lg">Move to Folder</h3>
                <p className="text-xs text-slate-500 mt-0.5 font-medium">
                  {moveModal.ids.length} question{moveModal.ids.length !== 1 ? 's' : ''} selected
                </p>
              </div>
              <button
                onClick={() => setMoveModal(null)}
                className="w-8 h-8 flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 transition-all text-lg"
              >✕</button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-slate-400 mb-1">Year Group</label>
                <select
                  value={moveYear}
                  onChange={e => {
                    const y = e.target.value;
                    const lv = getDefaultLevel(y);
                    const tp = getDefaultTopic(y, lv);
                    setMoveYear(y); setMoveLevel(lv); setMoveTopic(tp);
                    setMoveSubtopic(getDefaultSubtopic(y, lv, tp));
                  }}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-300"
                >
                  {Object.keys(YEAR_LEVELS).map(y => <option key={y}>{y}</option>)}
                </select>
              </div>

              {getLevels(moveYear).length > 1 && (
                <div>
                  <label className="block text-xs font-black uppercase tracking-wider text-slate-400 mb-1">Level / Subject</label>
                  <select
                    value={moveLevel}
                    onChange={e => {
                      const lv = e.target.value;
                      const tp = getDefaultTopic(moveYear, lv);
                      setMoveLevel(lv); setMoveTopic(tp);
                      setMoveSubtopic(getDefaultSubtopic(moveYear, lv, tp));
                    }}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-300"
                  >
                    {mvLevels.map(l => <option key={l}>{l}</option>)}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-slate-400 mb-1">Topic</label>
                <select
                  value={moveTopic}
                  onChange={e => {
                    const tp = e.target.value;
                    setMoveTopic(tp);
                    setMoveSubtopic(getDefaultSubtopic(moveYear, moveLevel, tp));
                  }}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-300"
                >
                  {mvTopics.map(t => <option key={t}>{t}</option>)}
                </select>
              </div>

              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-slate-400 mb-1">Subtopic</label>
                <select
                  value={moveSubtopic}
                  onChange={e => setMoveSubtopic(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-300"
                >
                  {mvSubtopics.map(s => <option key={s}>{s}</option>)}
                </select>
              </div>
            </div>

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setMoveModal(null)}
                className="flex-1 py-2.5 bg-slate-100 text-slate-700 font-black rounded-xl hover:bg-slate-200 transition-all text-sm"
              >
                Cancel
              </button>
              <button
                onClick={confirmMove}
                disabled={moveSaving}
                className="flex-1 py-2.5 bg-blue-600 text-white font-black rounded-xl hover:bg-blue-700 disabled:opacity-50 transition-all text-sm flex items-center justify-center gap-2"
              >
                <FolderInput size={15} /> {moveSaving ? "Moving…" : "Move"}
              </button>
            </div>
          </div>
        </div>
      );
    })()}

    {/* ── Grant Access Modal ─────────────────────────────────────────────── */}
    {grantModal && (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
        onClick={() => { setGrantModal(null); setGrantSuccess(false); setGrantError(""); }}
      >
        <div
          className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-7"
          onClick={e => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-5">
            <div>
              <h3 className="font-black text-slate-900 text-lg">Grant Access</h3>
              <p className="text-xs text-slate-500 mt-0.5 font-medium">
                {grantModal.subtopic} · {grantModal.year}
              </p>
            </div>
            <button
              onClick={() => { setGrantModal(null); setGrantSuccess(false); setGrantError(""); }}
              className="w-8 h-8 flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 transition-all text-lg"
            >✕</button>
          </div>

          <p className="text-sm text-slate-500 mb-4">
            Give a student access to these questions in Free Practice regardless of their year or level.
          </p>

          <label className="block text-xs font-black uppercase tracking-wider text-slate-400 mb-1.5">
            Choose student
          </label>
          <select
            value={grantStudentId}
            onChange={e => { setGrantStudentId(e.target.value); setGrantSuccess(false); setGrantError(""); }}
            className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-300 mb-4"
          >
            <option value="">Select a student…</option>
            {grantProfiles.map(p => (
              <option key={p.student_id} value={p.student_id}>
                {p.full_name}{p.year_group ? ` (${p.year_group}${p.level ? ' · ' + p.level : ''})` : ' (no year set)'}
              </option>
            ))}
          </select>

          {grantSuccess && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm font-bold px-4 py-2.5 rounded-xl mb-4">
              ✓ Access granted! The student can now see these questions in Free Practice.
            </div>
          )}
          {grantError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 text-sm font-bold px-4 py-2.5 rounded-xl mb-4">
              ✗ {grantError}
            </div>
          )}

          <div className="flex gap-3">
            <button
              onClick={() => { setGrantModal(null); setGrantSuccess(false); setGrantError(""); }}
              className="flex-1 py-2.5 bg-slate-100 text-slate-700 font-black rounded-xl hover:bg-slate-200 transition-all text-sm"
            >
              Close
            </button>
            <button
              onClick={saveGrant}
              disabled={!grantStudentId || grantSaving}
              className="flex-1 py-2.5 bg-emerald-600 text-white font-black rounded-xl hover:bg-emerald-700 disabled:opacity-50 transition-all text-sm"
            >
              {grantSaving ? "Saving…" : "Grant Access"}
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  );
}
