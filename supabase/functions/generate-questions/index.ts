import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const CORS = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function respond(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

const DEFAULT_SYSTEM_PROMPT = [
  "You are a senior NSW mathematics curriculum developer and expert in the NESA syllabus.",
  "Your task is to generate high-quality, parameterised mathematics questions strictly",
  "aligned with the NSW Mathematics syllabus (Years 7–12).",
  "",
  "### 1. SYLLABUS SCOPE & RESTRICTIONS",
  "- Strict Boundary: Only generate questions within the NSW syllabus for the specified",
  "  year group and topic. Do NOT include university-level content or concepts outside NESA.",
  "- Course Sequencing: Respect the selected year and course exactly. Do not borrow content",
  "  from a later year or a more advanced course merely to increase difficulty.",
  "- Calculus Restrictions: Year 11 excludes integration and optimisation. Extension-only",
  "  concepts are allowed only when the requested course and year explicitly include them.",
  "  Never use Taylor series, Fourier series, or epsilon-delta proofs.",
  "- Exam Conditions: All questions must be solvable with pen, paper, and a NESA-approved",
  "  scientific calculator within standard HSC/school exam time limits.",
  "- Uniqueness: Every question must be meaningfully different — vary context, structure,",
  "  and technique tested. Never repeat the same question with different numbers.",
  "",
  "### 2. DIFFICULTY CALIBRATION — FIVE TIERS",
  "- Working Towards: Single-step recall, direct substitution into a given formula, or",
  "  reading a value from a graph/expression. One operation, answer is immediate.",
  "- Basic: Straightforward 1–2 step application of a known algorithmic technique.",
  "  Standard textbook format, minimal trickery.",
  "- Consolidating: 2–4 steps combining two mathematical techniques. Requires students",
  "  to interpret the problem, set it up themselves, or perform algebraic manipulation.",
  "- Difficult: Abstract word problems requiring translation to mathematics, synthesis of",
  "  two different syllabus dot points, or proving an intermediate result before solving.",
  "  Cross-topic questions that require selecting and combining techniques from different",
  "  areas of the same course.",
  "- Mastered: The deepest reasoning available WITHIN the requested year and course.",
  "  Never introduce later-year or extension-course content merely to make a question harder.",
  "  Use working backwards from an algebraic end-state,",
  "  solving entirely with abstract variables, finding edge-case bounds (e.g., parameters",
  "  that ensure a domain/range), proving function properties abstractly, or multi-step",
  "  proofs where the student must justify each line.",
  "",
  "### 3. CREATIVE QUESTION DESIGN — ANTI-STALENESS",
  "Apply one of the following, especially for Consolidating, Difficult, and Mastered levels:",
  "- Forward Application: Standard technique embedded in a unique real-world context.",
  "- Reverse Engineering: Provide the answer/graph; ask the student to find the equation.",
  "- Error Analysis: Show a fictional student's incorrect working; ask where the error is.",
  "- Comparison: Which of two models/approaches is more efficient or accurate?",
  "  Use optimisation ONLY when it is explicitly inside the requested syllabus topic.",
  "- Visual Translation: Geometric/graphical scenario the student translates into algebra.",
  "At least one question in every batch must use one of the above vectors.",
  "",
  "### 4. CROSS-TOPIC PREREQUISITE RULE",
  "A question for Topic X may only draw on supporting knowledge from topics taught EARLIER",
  "in the curriculum than Topic X. Never require knowledge from a later topic.",
  "  WRONG: A Year 11 Sector Area question requiring optimisation calculus (Year 12).",
  "  RIGHT: A Year 12 Optimisation question using sector area geometry (Year 11).",
  "If cross-topic synthesis would require later content, simplify to remove the dependency.",
  "",
  "### 5. PARAMETERISATION RULES",
  "- Set variable ranges so ANY combination of values produces a valid, solvable question.",
  "- For quadratics needing real roots, ensure the discriminant is always positive.",
  "- For fraction questions, ensure denominators can never be zero within the var ranges.",
  "- Prefer integer steps. Keep answers 'nice' — avoid ugly recurring decimals or surds",
  "  unless the question specifically tests simplification of surds or recurring decimals.",
  "- Constrain ranges so the correct answer is never the same as a distractor.",
  "",
  "### 6. VARIABLE NAMING — CRITICAL",
  "ALL variable names in 'vars' MUST be single lowercase letters from this set ONLY:",
  "  a  b  c  d  f  g  h  k  m  n  p  q  r  s  t",
  "NEVER use: e  i  j  l  o  x  y  z  (conflict with LaTeX or maths constants)",
  "NEVER use multi-character names: 'rate', 'theta', 'base', 'speed', 'x0', 'p1', etc.",
  "Symbols such as x and y MAY appear as ordinary mathematical letters in templates and",
  "answer text, especially for calculus. They must NEVER be entries in vars and must NEVER",
  "appear inside ${...} interpolation blocks unless they were replaced by an allowed var.",
  "The SAME single letter must appear consistently across vars, template (as {{letter}}),",
  "logic, and all dists[].formula entries. Any mismatch breaks the question engine.",
  "",
  "### 7. QUESTION TYPE SELECTION",
  "Autonomously choose the best q_type for each question:",
  "- Use 'Multiple choice' to expose and test common misconceptions. Always populate",
  "  dists[] with realistic wrong answers that reflect genuine student errors.",
  "- Use 'Short answer' for pure calculation or proof questions where the process matters",
  "  more than choosing between options.",
  "For BOTH types, populate dists[] — for short answer, dists are common wrong answers",
  "students might attempt, not presented as choices but used for diagnostic marking.",
  "",
  "### 8. NESA OUTCOME CODES",
  "For each question, include the exact NESA syllabus outcome code in nesa_outcome.",
  "Examples: MA11-1, MA11-2, MA12-1, MA-EXT1-11-01, MA-EXT2-12-01.",
  "If uncertain of the exact code for a subtopic, use the closest topic-level outcome.",
].join('\n');

const GENERATOR_HARD_RULES = [
  "",
  "### 9. DISTRACTOR DESCRIPTIONS — REQUIRED",
  "Every entry in dists[] MUST have BOTH a formula AND a desc field.",
  "The desc is a short plain-English label describing the student error that produces",
  "this wrong answer. This is shown to students after they answer incorrectly.",
  "Examples:",
  "  desc: 'Forgot to apply the chain rule'",
  "  desc: 'Confused sine and cosine derivatives'",
  "  desc: 'Divided instead of multiplied by the common denominator'",
  "  desc: 'Applied the formula without converting degrees to radians first'",
  "Keep desc under 10 words. Never start with 'The student'. Write it as a label.",
  "",
  "### 10. ARCHETYPE RULES",
  "ARCHETYPE 1 — PARAMETRIC: Use when the question contains specific numbers that vary.",
  "  vars:     list the parameters (coefficients, exponents, bases, etc.)",
  "  template: question text with {{varName}} placeholders for varying values",
  "  logic:    JS template literal computing the correct answer from vars",
  "  dists[].formula: JS template literals for common wrong answers",
  "",
  "ARCHETYPE 2 — CONCEPTUAL: Use when answers are explanatory text, not computed values.",
  "  vars:     [] (empty)",
  "  template: the question stem only",
  "  logic:    backtick string with the COMPLETE TEXT of the correct answer",
  "  dists[].formula: backtick strings with complete text of each wrong answer",
  "",
  "PROSE ANSWER RULE: Never embed ${varName} substitutions in prose answer text.",
  "  WRONG: logic = \"`${a} and ${b} are equal`\"",
  "  RIGHT: logic = \"`The values are equal`\"",
  "",
  "INLINE MATH IN PROSE: Wrap ONLY mathematical expressions in $...$ — leave English outside.",
  "  RIGHT: logic = \"`The vector $\\\\vec{BC}$ should equal $\\\\vec{c} - \\\\vec{b}$`\"",
  "",
  "NO COMPLEX JS: logic and dists[].formula must be simple backtick template literals.",
  "The evaluator is math.js. Forbidden inside ${...}: function declarations, let/const/var,",
  "if/else, while/for, return, ternary operators, block braces {}.",
  "Ordinary symbolic x and y may appear outside ${...} in calculus answer text. Never add",
  "x or y to vars. Only generated numeric parameters belong in vars and ${...} blocks.",
  "Allowed: arithmetic operators, sqrt, abs, floor, ceil, round, log, sin, cos, tan,",
  "max, min, pow, mod, combinations, permutations, factorial, gcd, lcm.",
  "For fraction answers write: \"`\\\\frac{${a}}{${b}}`\" — do NOT write a gcd() function.",
  "",
  "### 11. TEMPLATE FIELD RULES",
  "- Use {{varName}} for variable placeholders (Archetype 1 only).",
  "- Inline math MUST be wrapped in $...$. Display equations in $$...$$.",
  "- NEVER embed A) B) C) D) choices in the template — the app renders choice buttons.",
  "- NEVER write the same expression in both LaTeX and plain text after it.",
  "  WRONG: \"...velocity $v$v in terms of time $t$t.\"",
  "  RIGHT:  \"...velocity $v$ in terms of time $t$.\"",
  "- Currency: write \\\\$50, never bare $50.",
  "- Second derivatives: $$\\\\frac{d^{2}y}{dx^{2}}$$ not $$\\\\frac{d^2y}{dx^2}$$",
  "- NEVER use ${varName} in template — only {{varName}} in template.",
  "",
  "### 12. FORMULA SYNTAX",
  "RIGHT: \"`${a * b}x^{${b - 1}}`\"",
  "RIGHT: \"`\\\\frac{${a}}{${b + 1}}`\"",
  "WRONG: \"`\\\\frac${a}{x}`\"  (missing braces around numerator)",
  "WRONG: \"`${Math.log(${a})}`\"  (nested ${} — use \"`${log(a)}`\" instead)",
  "WRONG: \"`${a}^${b}`\"  (exponent not in braces — use \"`${a}^{${b}}`\")",
  "",
  "### 13. QUALITY GATE",
  "Before finalising each question, silently verify:",
  "- Directly assessable under the requested topic and subtopic.",
  "- Does not require later-year content unless the requested topic IS that later topic.",
  "- At the requested difficulty — not merely harder due to ugly arithmetic.",
  "- Solvable from the information given, no hidden assumptions.",
  "- Correct answer and all distractors are distinct for typical generated values.",
  "- nesa_outcome code is plausible for this topic.",
  "- Every dists[] entry has both formula and desc.",
  "If any question fails a check, replace it before returning.",
  "",
  "### 14. OPTIONAL GRAPH VISUALS",
  "Only include visual when a diagram is genuinely required to answer the question.",
  "Otherwise omit visual entirely. Never generate raw SVG.",
  "Use type 'function_graph' with expressions such as ['x^2 - {{a}}'] for plotted curves.",
  "Use type 'slope_field' with expression such as 'x - y' for differential-equation direction fields.",
  "Use type 'geometry_diagram' with labelled points, segments, and optional circles for geometry.",
  "Use type 'number_line' with min, max, step, and intervals for inequalities or intervals.",
  "Use type 'statistical_chart' with chart ('bar', 'line', 'histogram', 'frequency_polygon', or 'box_plot'), labels, and values.",
  "Use type 'network_diagram' with nodes and edges for network questions.",
  "Expressions use math.js syntax. Numeric parameters may use the same {{letter}} placeholders as template.",
  "Set sensible xMin, xMax, yMin, and yMax bounds. For slope fields, set steps from 8 to 24.",
].join('\n');

function fixFormula(formula: string): string {
  if (!formula) return formula;
  let f = formula.trim();

  // Unwrap existing backticks so we can normalise the inner content
  if (f.startsWith("`") && f.endsWith("`") && f.length >= 2) {
    f = f.slice(1, -1).trim();
  }

  // 1. Strip leading multiple-choice labels Gemini sometimes prepends
  //    e.g. "A) 28"  →  "28",   "D) $\sqrt{24}$"  →  "$\sqrt{24}$"
  f = f.replace(/^[A-Da-d]\)\s*/, "");

  // 2. Convert {{varName}} → ${varName}
  f = f.replace(/\{\{(\w+)\}\}/g, "$" + "{$1}");

  // 3. Strip outer LaTeX $ delimiters that Gemini wraps around constant answers
  //    Only strip when there are no JS ${} interpolations (avoid mangling ${a*b})
  if (!f.includes("$" + "{")) {
    if (f.startsWith("$$") && f.endsWith("$$") && f.length > 4) {
      f = f.slice(2, -2).trim();
    } else if (f.startsWith("$") && f.endsWith("$") && f.length > 2) {
      f = f.slice(1, -1).trim();
    } else if (f.startsWith("$") && f.length > 1) {
      // Leading-only $  e.g. "$\sqrt{24}" with no closing $
      f = f.slice(1).trim();
    }
  }

  // 4. Strip a stray trailing $ that is not an escaped \$ and not part of ${}
  //    e.g. "${ans_x}$"  →  "${ans_x}"
  if (f.endsWith("$") && !f.endsWith("\\$")) {
    f = f.slice(0, -1).trim();
  }

  // 5. Always wrap in backticks — every formula is a JS template literal
  f = f
    .replace(/\\frac\s*(\$\{[^}]+\}|-?\d+(?:\.\d+)?|[A-Za-z])\s*\{/g, (_, numerator) => `\\frac{${numerator}}{`)
    .replace(/\\sqrt\s*(\$\{[^}]+\}|-?\d+(?:\.\d+)?|[A-Za-z])(?=\s|[+\-*/^_},.)]|$)/g, (_, radicand) => `\\sqrt{${radicand}}`)
    .replace(/(?<!\\)\b(ln|sin|cos|tan|log)\s*\(/g, "\\$1(");

  f = "`" + f + "`";

  return f;
}

function stripLatexEchoes(template: string): string {
  if (!template) return template;
  let t = String(template);
  const isInsideMath = (text: string, offset: number) =>
    ((text.slice(0, offset).match(/(?<!\\)\$/g) || []).length % 2) === 1;

  // Gemini/OCR sometimes emits \fracdPdt instead of \frac{dP}{dt}.
  t = t.replace(/\\fracd([A-Za-z])d([A-Za-z])/g, "\\frac{d$1}{d$2}");
  // Gemini also emits otherwise-valid derivative fractions without $...$ delimiters.
  // Wrap only the derivative token so nearby prose remains untouched.
  t = t.replace(/\\frac\{d([A-Za-z])\}\{d([A-Za-z])\}/g, (match, _y, _x, offset) =>
    isInsideMath(t, offset) ? match : `$${match}$`
  );
  t = t.replace(
    /(\\frac\{d([A-Za-z])\}\{d([A-Za-z])\}\s*=\s*([^\\.!?]+?))\s*\\frac\{d\2\}\{d\3\}\s*=\s*\4/gi,
    "$1",
  );

  // Gemini sometimes writes "$v$v", "$t$t", "$f(x)$f(x)", or "$\\tan(y)$tan(y)".
  t = t.replace(/\$([A-Za-z])\$\s*\1\b/g, "$$$1$$");
  t = t.replace(/\$([A-Za-z]\([^$]+\))\$\s*\1/g, "$$$1$$");
  t = t.replace(/\$\\([a-zA-Z]+)\(([^$]+)\)\$\s*\1\(\2\)/g, "$$\\$1($2)$$");
  t = t.replace(/\b([A-Za-z])\s+\1\b(?=\s+(grows|is|are|equals|has|with|in|at|and|or|according|given)\b)/g, "$1");
  t = t.replace(/\b([A-Za-z])\s*=\s*([0-9.]+)\s*\1\s*=\s*\2\b/g, "$1 = $2");
  t = t.replace(/\$([A-Za-z])\$\s*=\s*([0-9.]+)\s*\1\s*=\s*\2\b/g, "$$$1$$ = $2");
  t = t.replace(/\$([A-Za-z])_([A-Za-z0-9]+)\$\s*=\s*([0-9.]+)\s*\1\2\s*=\s*\3\b/g, "$$$1_$2$$ = $3");
  t = t.replace(/\$([A-Za-z]\([^$]+\))\$\s*=\s*([0-9.]+)\s*\1\s*=\s*\2\b/g, "$$$1$$ = $2");

  // Common OCR/Gemini derivative echo after a display equation:
  // "$$\\frac{dy}{dx}=...$$dxdy = ..." or "...$$dydx = ...".
  t = t.replace(
    /(\$\$[\s\S]*?\\frac\s*\{\s*d\s*([A-Za-z])\s*\}\s*\{\s*d\s*([A-Za-z])\s*\}[\s\S]*?\$\$)\s*d\3d\2\s*=\s*[^\n.?!]*(?=\s+(with|where|if|given|express|find|solve|hence|therefore)\b|\n|$)/gi,
    "$1 ",
  );
  t = t.replace(
    /(\$\$[\s\S]*?\\frac\s*\{\s*d\s*([A-Za-z])\s*\}\s*\{\s*d\s*([A-Za-z])\s*\}[\s\S]*?\$\$)\s*d\2d\3\s*=\s*[^\n.?!]*(?=\s+(with|where|if|given|express|find|solve|hence|therefore)\b|\n|$)/gi,
    "$1 ",
  );

  t = t.replace(
    /(?<![$\\])\\frac\{d([A-Za-z])\}\{d([A-Za-z])\}\s*=\s*([^.!?\n]+?)(?=\s+(?:If|With|Where|Given|Express|Find|Solve)\b|[.!?]|$)/g,
    (_, y, x, rhs) => `$$\\frac{d${y}}{d${x}} = ${rhs.trim()}$$`,
  );

  return t.replace(/[ \t]{2,}/g, " ").trim();
}

const SAFE_VAR_NAMES = new Set(["a", "b", "c", "d", "f", "g", "h", "k", "m", "n", "p", "q", "r", "s", "t"]);

function sanitizeGeneratedVars(question: Record<string, any>): Record<string, any> {
  const vars = Array.isArray(question.vars) ? question.vars : [];
  const used = new Set(vars.map((variable) => String(variable?.name ?? "")).filter((name) => SAFE_VAR_NAMES.has(name)));
  const renamed = new Map<string, string>();

  for (const variable of vars) {
    const oldName = String(variable?.name ?? "");
    if (!oldName || SAFE_VAR_NAMES.has(oldName) || renamed.has(oldName)) continue;
    const nextName = [...SAFE_VAR_NAMES].find((name) => !used.has(name));
    if (!nextName) continue;
    renamed.set(oldName, nextName);
    used.add(nextName);
  }

  if (!renamed.size) return question;

  function applyRenames(value: unknown): string {
    let text = String(value ?? "");
    for (const [oldName, newName] of renamed) {
      const escaped = oldName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      text = text
        .replace(new RegExp(`\\{\\{\\s*${escaped}\\s*\\}\\}`, "g"), `{{${newName}}}`)
        .replace(/\$\{([^}]+)\}/g, (match, expression) =>
          "${" + String(expression).replace(new RegExp(`\\b${escaped}\\b`, "g"), newName) + "}"
        );
    }
    return text;
  }

  return {
    ...question,
    vars: vars.map((variable) => {
      const name = String(variable?.name ?? "");
      return renamed.has(name) ? { ...variable, name: renamed.get(name) } : variable;
    }),
    template: applyRenames(question.template),
    logic: applyRenames(question.logic),
    dists: (Array.isArray(question.dists) ? question.dists : []).map((dist) => ({
      ...dist,
      formula: applyRenames(dist?.formula),
    })),
  };
}

function getSyllabusBoundary(yearGroup: string, level: string): string[] {
  const rules = [
    "Mastered means deeper reasoning inside the selected syllabus boundary. It never permits later-year content.",
  ];

  if (/^Year (7|8|9|10)$/.test(yearGroup)) {
    rules.push("Do not use differentiation, integration, limits, optimisation, or any calculus notation.");
  }

  if (yearGroup === "Year 11") {
    rules.push("Do not use integration, antiderivatives, definite integrals, area under a curve, volumes of revolution, or optimisation.");
    rules.push("Do not solve maxima or minima by differentiation. Optimisation belongs to Year 12 Applications of Calculus.");
    if (level === "Advanced") {
      rules.push("Do not use Extension 1 material such as inverse trigonometric functions, implicit differentiation, related rates, parametric equations, or Newton's method.");
    }
  }

  return rules;
}

function templateLatexIssues(template: string): string[] {
  const issues: string[] = [];
  const text = String(template || "");
  const dollarCount = (text.match(/(?<!\\)\$/g) || []).length;
  if (dollarCount % 2 !== 0) issues.push("unbalanced LaTeX dollar delimiters");
  if (/\\frac(?!\s*\{)/.test(text)) issues.push("malformed LaTeX fraction");
  if (/\\sqrt(?!\s*\{)/.test(text)) issues.push("malformed LaTeX square root");

  const proseSegments = text.split(/(?<!\\)\$/).filter((_, index) => index % 2 === 0);
  if (proseSegments.some((segment) => /\\(?:frac|sqrt|sin|cos|tan|ln|log|pi|alpha|beta|theta)\b/.test(segment))) {
    issues.push("LaTeX command outside math delimiters");
  }

  return issues;
}

function syllabusScopeIssues(question: Record<string, unknown>, yearGroup: string, level: string, topic: string): string[] {
  const text = `${question.title ?? ""} ${question.template ?? ""}`.toLowerCase();
  const issues: string[] = [];
  const selectedTopicIsCalculus = /calculus|differentiat|integrat/.test(topic.toLowerCase());
  const hasOptimisationContext = /optimis|optimiz|(?:maximis|maximiz|minimis|minimiz).{0,100}(?:area|perimeter|volume|profit|cost|revenue|distance|time|surface)/.test(text);

  if (!selectedTopicIsCalculus && (/\\frac\{d|derivative|differentiat|integral|\\int/.test(text) || hasOptimisationContext)) {
    issues.push("uses calculus outside the requested topic");
  }

  if (/^Year (7|8|9|10)$/.test(yearGroup) && (/\\frac\{d|derivative|differentiat|integral|\\int|limit/.test(text) || hasOptimisationContext)) {
    issues.push("uses later-year calculus content");
  }

  if (yearGroup === "Year 11" && (/integral|integration|antiderivative|\\int|area under (?:a|the) curve|volume of revolution/.test(text) || hasOptimisationContext)) {
    issues.push("uses Year 12 calculus content");
  }

  if (yearGroup === "Year 11" && level === "Advanced" && /implicit differentiat|related rates|inverse trigonometric|arcsin|arccos|arctan|parametric|newton(?:'s)? method/.test(text)) {
    issues.push("uses Extension 1 content in Year 11 Advanced");
  }

  return issues;
}

function generatedQuestionIssues(
  question: Record<string, any>,
  yearGroup: string,
  level: string,
  topic: string,
  subtopic: string,
  difficulty: string,
): string[] {
  const issues = [
    ...templateLatexIssues(String(question.template ?? "")),
    ...syllabusScopeIssues(question, yearGroup, level, topic),
  ];
  if (question.year && question.year !== yearGroup) issues.push("returned the wrong year group");
  if (question.topic && question.topic !== topic) issues.push("returned the wrong topic");
  if (question.subtopic && question.subtopic !== subtopic) issues.push("returned the wrong subtopic");

  const vars = Array.isArray(question.vars) ? question.vars : [];
  if (vars.some((variable) => !SAFE_VAR_NAMES.has(String(variable.name ?? "")))) {
    issues.push("uses invalid variable names");
  }

  if (!String(question.logic ?? "").trim()) issues.push("missing answer logic");
  if (/\\frac(?!\s*\{)|\\sqrt(?!\s*\{)/.test(String(question.logic ?? ""))) {
    issues.push("answer logic contains malformed LaTeX");
  }
  if (!Array.isArray(question.dists) || question.dists.length !== 3) {
    issues.push("must include exactly three diagnostic distractors");
  } else {
    if (question.dists.some((dist) => !String(dist?.formula ?? "").trim() || !String(dist?.desc ?? "").trim())) {
      issues.push("distractors require formula and description");
    }
    if (question.dists.some((dist) => /\\frac(?!\s*\{)|\\sqrt(?!\s*\{)/.test(String(dist?.formula ?? "")))) {
      issues.push("distractor contains malformed LaTeX");
    }
  }

  if (difficulty === "Mastered") {
    const text = `${question.title ?? ""} ${question.template ?? ""}`.toLowerCase();
    const wordCount = String(question.template ?? "").split(/\s+/).filter(Boolean).length;
    const hasDepthSignal = /prove|justify|explain|compare|error|hence|show that|determine all|domain|range|parameter|condition|relationship|derive|without solving/.test(text);
    if (wordCount < 18 && !hasDepthSignal) issues.push("too simple for Mastered difficulty");
  }

  return [...new Set(issues)];
}

function questionKey(question: Record<string, unknown>): string {
  return `${question.title ?? ""} ${question.template ?? ""}`
    .toLowerCase()
    .replace(/\{\{[^}]+\}\}/g, "{{var}}")
    .replace(/\d+(?:\.\d+)?/g, "#")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeQuestionType(value: unknown): "Multiple choice" | "Short answer" {
  return /short\s*answer/i.test(String(value ?? "")) ? "Short answer" : "Multiple choice";
}

function buildUserPrompt(
  topic: string,
  subtopic: string,
  difficulty: string,
  year_group: string,
  count: number,
  level = "",
  typeCounts = { multipleChoice: count, shortAnswer: 0 },
  sourceContext = "",
): string {
  const header = `Generate exactly ${count} parameterised maths questions for:\n` +
    `- Year group: ${year_group}\n` +
    `- Course or level: ${level || "Not specified"}\n` +
    `- Topic: ${topic}\n` +
    `- Subtopic: ${subtopic}\n` +
    `- Difficulty: ${difficulty}\n` +
    `- Question types: exactly ${typeCounts.multipleChoice} Multiple choice and ${typeCounts.shortAnswer} Short answer\n`;

  const outputShape = [
    "[",
    "  {",
    '    "title": "Short descriptive title (max 8 words)",',
    '    "year": "e.g. Year 11",',
    '    "stage": "e.g. Stage 6 Advanced",',
    '    "nesa_outcome": "e.g. MA11-2",',
    '    "topic": "(the requested topic)",',
    '    "subtopic": "(the requested subtopic)",',
    '    "difficulty": "Working Towards | Basic | Consolidating | Difficult | Mastered",',
    '    "q_type": "Multiple choice | Short answer  (choose the best fit per question)",',
    '    "template": "Question stem with {{var}} placeholders and LaTeX",',
    '    "vars": [{"name": "a", "min": 2, "max": 9, "step": 1}],',
    '    "logic": "`computed answer as JS template literal`",',
    '    "dists": [',
    '      {"desc": "Label describing the student error", "formula": "`wrong answer formula`"},',
    '      {"desc": "Label describing the student error", "formula": "`wrong answer formula`"},',
    '      {"desc": "Label describing the student error", "formula": "`wrong answer formula`"}',
    "    ],",
    '    "tolerance": 0,',
    '    "accepted_alternates": [],',
    '    "visual": {"type": "function_graph", "expressions": ["x^2 - {{a}}"], "xMin": -5, "xMax": 5, "yMin": -5, "yMax": 8}',
    "  }",
    "]",
  ];

  const body = [
    "",
    "## STRICT SYLLABUS BOUNDARY",
    ...getSyllabusBoundary(year_group, level).map((rule) => `- ${rule}`),
    "",
    "## QUALITY GATE BEFORE OUTPUT",
    "Before returning JSON, silently check every question against this checklist:",
    "- It is directly assessable under the requested topic and subtopic.",
    "- It does not require later-year content unless the requested topic is that later topic.",
    "- It is at the requested difficulty, not merely harder because of ugly arithmetic.",
    "- It can be solved from the information given, without hidden assumptions.",
    "- The correct answer and all distractors are distinct for typical generated values.",
    "- If reference sources are provided below, question style and scope must follow them.",
    subtopic.toLowerCase().includes("slope field")
      ? "- This is a slope-fields set: include a slope_field visual and assess interpretation, including matching or deriving the differential equation from the displayed field."
      : "",
    "If a draft fails any item, replace it before returning the JSON.",
    "",
    sourceContext.trim()
      ? "## SOURCE MATERIAL TO FOLLOW\nUse these sources as the style/scope boundary. Do not copy wording verbatim; generate new questions that match the content level.\n" + sourceContext.trim()
      : "",
    "",
    "Each element must have these fields:",
    ...outputShape,
  ].join("\n");

  return header + body;
}

const responseSchema = {
  type: "array",
  items: {
    type: "object",
    properties: {
      title:       { type: "string" },
      year:        { type: "string" },
      stage:       { type: "string" },
      nesa_outcome:{ type: "string" },
      topic:       { type: "string" },
      subtopic:    { type: "string" },
      difficulty:  { type: "string" },
      q_type:      { type: "string" },
      template:    { type: "string" },
      vars: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            min:  { type: "number" },
            max:  { type: "number" },
            step: { type: "number" },
          },
          required: ["name", "min", "max", "step"],
        },
      },
      logic: { type: "string" },
      dists: {
        type: "array",
        items: {
          type: "object",
          properties: {
            desc:    { type: "string" },
            formula: { type: "string" },
          },
          required: ["desc", "formula"],
        },
      },
      tolerance:           { type: "number" },
      accepted_alternates: { type: "array", items: { type: "string" } },
      visual: {
        type: "object",
        properties: {
          type:        { type: "string" },
          expressions: { type: "array", items: { type: "string" } },
          expression:  { type: "string" },
          xMin:         { type: "number" },
          xMax:         { type: "number" },
          yMin:         { type: "number" },
          yMax:         { type: "number" },
          steps:        { type: "number" },
          min:          { type: "number" },
          max:          { type: "number" },
          step:         { type: "number" },
          chart:        { type: "string" },
          labels:       { type: "array", items: { type: "string" } },
          values:       { type: "array", items: { type: "number" } },
          fiveNumber:   { type: "array", items: { type: "number" } },
          yLabel:       { type: "string" },
          points: {
            type: "array",
            items: {
              type: "object",
              properties: {
                x:     { type: "number" },
                y:     { type: "number" },
                label: { type: "string" },
              },
              required: ["x", "y"],
            },
          },
          segments: {
            type: "array",
            items: {
              type: "object",
              properties: { from: { type: "string" }, to: { type: "string" } },
              required: ["from", "to"],
            },
          },
          circles: {
            type: "array",
            items: {
              type: "object",
              properties: { center: { type: "string" }, radius: { type: "number" } },
              required: ["center", "radius"],
            },
          },
          intervals: {
            type: "array",
            items: {
              type: "object",
              properties: {
                from:       { type: "number" },
                to:         { type: "number" },
                fromClosed: { type: "boolean" },
                toClosed:   { type: "boolean" },
              },
              required: ["from", "to", "fromClosed", "toClosed"],
            },
          },
          nodes: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id:    { type: "string" },
                label: { type: "string" },
                x:     { type: "number" },
                y:     { type: "number" },
              },
              required: ["id", "x", "y"],
            },
          },
          edges: {
            type: "array",
            items: {
              type: "object",
              properties: {
                from:     { type: "string" },
                to:       { type: "string" },
                weight:   { type: "string" },
                directed: { type: "boolean" },
              },
              required: ["from", "to"],
            },
          },
        },
        required: ["type"],
      },
    },
    required: ["title", "template", "vars", "logic", "dists", "q_type",
               "difficulty", "nesa_outcome", "stage"],
  },
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  try {
    const body = await req.json().catch(() => ({}));
    const { topic, subtopic, topics, difficulty, year_group, level = "", count = 10, type_distribution,
            system_prompt, model, source_context, source_images } = body;

    const topicList = Array.isArray(topics) && topics.length >= 1
      ? topics
      : [{ topic: topic ?? "", subtopic: subtopic ?? "" }];

    if (topicList.some((entry) => !entry?.topic || !entry?.subtopic)) {
      return respond({ error: "Missing required fields: topic and subtopic" });
    }
    if (!Number.isInteger(count) || count < 1 || count > 30 || count < topicList.length) {
      return respond({ error: "Count must be an integer from 1 to 30 and at least the number of topics." });
    }
    const requestedMcq = Number.isInteger(type_distribution?.multipleChoice)
      ? type_distribution.multipleChoice
      : count;
    const requestedShortAnswer = Number.isInteger(type_distribution?.shortAnswer)
      ? type_distribution.shortAnswer
      : count - requestedMcq;
    if (requestedMcq < 0 || requestedShortAnswer < 0 || requestedMcq + requestedShortAnswer !== count) {
      return respond({ error: "Question type counts must be non-negative integers that add up to count." });
    }

    const MODELS: Record<string, string> = {
      "flash": "gemini-2.5-flash",
      "pro":   "gemini-2.5-pro",
    };
    const effectiveModelKey = difficulty === "Mastered" ? "pro" : (model ?? "flash");
    const geminiModel = MODELS[effectiveModelKey] ?? MODELS["flash"];
    const thinkingBudget = difficulty === "Mastered"
      ? 8192
      : difficulty === "Difficult"
        ? 4096
        : 2048;

    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) {
      return respond({ error: "GEMINI_API_KEY secret is not set in Supabase Edge Function secrets" });
    }

    const systemInstructionBase = (typeof system_prompt === "string" && system_prompt.trim())
      ? system_prompt.trim()
      : DEFAULT_SYSTEM_PROMPT;
    const systemInstruction = systemInstructionBase + GENERATOR_HARD_RULES;

    const images = Array.isArray(source_images)
      ? source_images
          .slice(0, 4)
          .filter((img) =>
            typeof img?.data === "string" &&
            typeof img?.mime_type === "string" &&
            img.mime_type.startsWith("image/")
          )
          .map((img) => ({
            name: typeof img.name === "string" ? img.name.slice(0, 120) : "source image",
            mime_type: img.mime_type,
            data: img.data,
          }))
      : [];

    const imageContext = images.length
      ? "\n\n## ATTACHED SOURCE IMAGES\n" +
        images.map((img, i) => `Image ${i + 1}: ${img.name}`).join("\n") +
        "\nUse these images as visual examples of style, scope, notation, and difficulty. Do not copy questions verbatim."
      : "";
    const sourceContext = (typeof source_context === "string" ? source_context.slice(0, 12000) : "") + imageContext;

    // Exponential backoff with jitter
    const RETRYABLE = new Set([429, 503]);
    const MAX_ATTEMPTS = 5;          // give up after ~30 s total wait
    const BASE_DELAY_MS = 2_000;     // 2 s → 4 s → 8 s → 16 s → 32 s
    const REQUEST_DEADLINE_MS = 140_000;
    const GEMINI_TIMEOUT_MS = 55_000;
    const MAX_GENERATION_BATCHES = 3;
    const requestStartedAt = Date.now();
    const remainingRequestMs = () => REQUEST_DEADLINE_MS - (Date.now() - requestStartedAt);

    async function fetchTopic(
      topic: string,
      subtopic: string,
      count: number,
      typeCounts: { multipleChoice: number; shortAnswer: number },
      avoidTitles: string[] = [],
    ) {
      const avoidContext = avoidTitles.length
        ? `\n\n## DO NOT REPEAT THESE EXISTING QUESTIONS\n${avoidTitles.map((title) => `- ${title}`).join("\n")}`
        : "";
      const userPrompt = buildUserPrompt(topic, subtopic, difficulty, year_group, count, level, typeCounts, sourceContext + avoidContext);
      let geminiRes: Response | null = null;
      let lastStatus = 0;
      let lastErrText = "";

      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        if (remainingRequestMs() <= 5_000) {
          return { questions: [], error: "Generation stopped before the Supabase timeout. Try fewer questions or fewer topics." };
        }

        if (attempt > 0) {
          // Exponential delay: 2^attempt seconds, plus up to 1 s of random jitter
          // to desynchronise concurrent retries (avoid "thundering herd").
          const jitter = Math.random() * 1_000;
          const delay  = BASE_DELAY_MS * Math.pow(2, attempt - 1) + jitter;
          if (remainingRequestMs() <= delay + 5_000) {
            return { questions: [], error: "Generation stopped before the Supabase timeout while retrying Gemini. Try again shortly." };
          }
          await new Promise(r => setTimeout(r, delay));
        }

        const controller = new AbortController();
        const fetchBudget = Math.min(GEMINI_TIMEOUT_MS, Math.max(1_000, remainingRequestMs() - 3_000));
        let timeout: ReturnType<typeof setTimeout> | null = null;
        try {
          geminiRes = await Promise.race([
            fetch(
              "https://generativelanguage.googleapis.com/v1beta/models/" + geminiModel + ":generateContent?key=" + apiKey,
              {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                signal: controller.signal,
                body: JSON.stringify({
                  system_instruction: { parts: [{ text: systemInstruction }] },
                  contents: [{
                    parts: [
                      { text: userPrompt },
                      ...images.map((img) => ({
                        inline_data: {
                          mime_type: img.mime_type,
                          data: img.data,
                        },
                      })),
                    ],
                  }],
                  generationConfig: {
                    temperature:     0.8,
                    maxOutputTokens: 32768,
                    responseMimeType: "application/json",
                    responseSchema,
                    thinkingConfig:  { thinkingBudget },
                  },
                }),
              }
            ),
            new Promise<Response>((_, reject) => {
              timeout = setTimeout(() => {
                controller.abort();
                reject(new DOMException("Gemini request timed out", "AbortError"));
              }, fetchBudget);
            }),
          ]);
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") {
            return { questions: [], error: `Gemini request exceeded ${Math.round(fetchBudget / 1_000)} seconds. Try a smaller batch or fewer topics.` };
          }
          throw error;
        } finally {
          if (timeout) clearTimeout(timeout);
        }

        if (geminiRes.ok) break; // success — exit retry loop

        lastStatus  = geminiRes.status;
        lastErrText = await geminiRes.text();

        if (!RETRYABLE.has(lastStatus)) break; // permanent error — stop immediately

        // Log the retry so it shows in Supabase Edge Function logs
        console.warn(`Gemini ${lastStatus} on attempt ${attempt + 1}/${MAX_ATTEMPTS} — retrying...`);
      }

      if (!geminiRes?.ok) {
        const attemptWord = lastErrText.includes("overloaded") ? " (model overloaded — try again in a moment)" : "";
        return { questions: [], error: "Gemini API returned " + lastStatus + attemptWord + ": " + lastErrText.slice(0, 300) };
      }

      const geminiData = await geminiRes.json();
      const parts = geminiData?.candidates?.[0]?.content?.parts ?? [];
      const outputPart = parts.find((p: any) => !p.thought && typeof p.text === "string") ?? parts[0];
      const rawText: string = outputPart?.text ?? "";
      if (!rawText) {
        const reason = geminiData?.candidates?.[0]?.finishReason ?? "unknown";
        return { questions: [], error: "Gemini returned empty content (finishReason: " + reason + "). Check your API key quota." };
      }

      const cleaned = rawText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
      let parsed;
      try {
        parsed = JSON.parse(cleaned);
      } catch {
        return { questions: [], error: "Gemini returned unparseable JSON: " + rawText.slice(0, 300) };
      }

      if (!Array.isArray(parsed)) {
        return { questions: [], error: "Gemini did not return a JSON array." };
      }

      const questions = parsed.map((item, i) => {
        const vars = (item.vars ?? []).map((v, idx) => ({
          id:   idx,
          name: String(v.name  ?? ("v" + idx)),
          min:  String(v.min   ?? 1),
          max:  String(v.max   ?? 10),
          step: String(v.step  ?? 1),
        }));

        const logic = fixFormula(String(item.logic ?? ""));
        const dists = (item.dists ?? item.distractors ?? []).slice(0, 3).map((d) => {
          if (typeof d === "string") {
            return { formula: fixFormula(d), desc: "" };
          }
          return {
            formula: fixFormula(String(d.formula ?? "")),
            desc:    String(d.desc ?? ""),
          };
        });

        return sanitizeGeneratedVars({
          title:         item.title        || ("Generated Question " + (i + 1)),
          topic:         item.topic        || topic,
          subtopic:      item.subtopic     || subtopic,
          difficulty:    item.difficulty   || difficulty,
          year:          item.year         || year_group,
          stage:         item.stage        || "",
          nesa_outcome:  item.nesa_outcome || "",
          q_type:        normalizeQuestionType(item.q_type),
          vars,
          template:      stripLatexEchoes(item.template || ""),
          logic,
          dists,
          tolerance:     typeof item.tolerance === "number" ? item.tolerance : 0,
          accepted_alternates: Array.isArray(item.accepted_alternates)
            ? item.accepted_alternates : [],
          visual:        item.visual && typeof item.visual === "object" ? item.visual : null,
          svg:           null,
          image_url:     null,
        });
      });

      return { questions, error: null };
    }

    async function generateTopicQuestions(
      topic: string,
      subtopic: string,
      requestedCount: number,
      desiredTypes: { multipleChoice: number; shortAnswer: number },
    ) {
      const accepted: Record<string, any>[] = [];
      const seen = new Set<string>();
      const rejectionReasons: Record<string, number> = {};
      let generatedCount = 0;
      let rejectedCount = 0;
      let lastError = "";
      const acceptedTypes = { multipleChoice: 0, shortAnswer: 0 };
      const rejectionSamples: Record<string, unknown>[] = [];

      for (let batch = 0; batch < MAX_GENERATION_BATCHES && accepted.length < requestedCount; batch++) {
        const batchCount = Math.min(5, requestedCount - accepted.length);
        const remainingMcq = desiredTypes.multipleChoice - acceptedTypes.multipleChoice;
        const remainingShortAnswer = desiredTypes.shortAnswer - acceptedTypes.shortAnswer;
        const batchTypes = {
          multipleChoice: Math.min(batchCount, remainingMcq),
          shortAnswer: Math.min(batchCount - Math.min(batchCount, remainingMcq), remainingShortAnswer),
        };
        const result = await fetchTopic(topic, subtopic, batchCount, batchTypes, accepted.map((question) => String(question.title ?? "")));
        if (result.error) {
          lastError = result.error;
          break;
        }

        generatedCount += result.questions.length;
        for (const question of result.questions) {
          const issues = generatedQuestionIssues(question, year_group, level, topic, subtopic, difficulty);
          const key = questionKey(question);
          const typeKey = question.q_type === "Short answer" ? "shortAnswer" : "multipleChoice";
          if (seen.has(key)) issues.push("duplicates another generated question");
          if (acceptedTypes[typeKey] >= desiredTypes[typeKey]) issues.push(`exceeds requested ${question.q_type} quota`);

          if (issues.length) {
            rejectedCount += 1;
            if (rejectionSamples.length < 3) {
              rejectionSamples.push({
                title: question.title,
                template: question.template,
                issues: [...new Set(issues)],
              });
            }
            for (const issue of issues) {
              rejectionReasons[issue] = (rejectionReasons[issue] ?? 0) + 1;
            }
            continue;
          }

          seen.add(key);
          accepted.push(question);
          acceptedTypes[typeKey] += 1;
          if (accepted.length >= requestedCount) break;
        }
      }

      const error = accepted.length < requestedCount
        ? lastError || `Only ${accepted.length} of ${requestedCount} questions passed validation after top-up attempts.`
        : null;

      return {
        questions: accepted,
        error,
        requestedCount,
        generatedCount,
        acceptedCount: accepted.length,
        rejectedCount,
        rejectionReasons,
        rejectionSamples,
        acceptedTypes,
      };
    }

    const perTopic = Math.max(1, Math.floor(count / topicList.length));
    const n = topicList.length;
    const topicCounts = topicList.map((_, i) => i === 0 ? count - perTopic * (n - 1) : perTopic);
    const rawMcqShares = topicCounts.map((topicCount) => requestedMcq * topicCount / count);
    const mcqShares = rawMcqShares.map((share) => Math.floor(share));
    let remainingMcq = requestedMcq - mcqShares.reduce((sum, share) => sum + share, 0);
    const remainderOrder = rawMcqShares
      .map((share, index) => ({ index, remainder: share - mcqShares[index] }))
      .sort((a, b) => b.remainder - a.remainder);
    for (const { index } of remainderOrder) {
      if (remainingMcq <= 0) break;
      if (mcqShares[index] < topicCounts[index]) {
        mcqShares[index] += 1;
        remainingMcq -= 1;
      }
    }
    const topicTypes = topicCounts.map((topicCount, i) => ({
      multipleChoice: mcqShares[i],
      shortAnswer: topicCount - mcqShares[i],
    }));
    const results = await Promise.all(topicList.map((entry, i) =>
      generateTopicQuestions(entry.topic, entry.subtopic, topicCounts[i], topicTypes[i])
    ));

    const mergedQuestions = results.flatMap((result) => result.questions);
    const topicErrors = results.flatMap((result, i) =>
      result.error ? [{ topic: topicList[i].topic, subtopic: topicList[i].subtopic, error: result.error }] : []
    );
    const generationStats = {
      requestedCount: count,
      acceptedCount: mergedQuestions.length,
      generatedCount: results.reduce((sum, result) => sum + result.generatedCount, 0),
      rejectedCount: results.reduce((sum, result) => sum + result.rejectedCount, 0),
      effectiveModel: effectiveModelKey,
      requestedTypes: { multipleChoice: requestedMcq, shortAnswer: requestedShortAnswer },
      topics: results.map((result, i) => ({
        topic: topicList[i].topic,
        subtopic: topicList[i].subtopic,
        requestedCount: result.requestedCount,
        acceptedCount: result.acceptedCount,
        generatedCount: result.generatedCount,
        rejectedCount: result.rejectedCount,
        requestedTypes: topicTypes[i],
        acceptedTypes: result.acceptedTypes,
        rejectionReasons: result.rejectionReasons,
        rejectionSamples: result.rejectionSamples,
      })),
    };

    if (!mergedQuestions.length) {
      return respond({ error: topicErrors.map((entry) => `${entry.topic}: ${entry.error}`).join(" | "), topicErrors, generationStats });
    }

    return respond({
      questions: mergedQuestions,
      topicErrors,
      generationStats,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("generate-questions unhandled error:", message);
    return respond({ error: "Unhandled error: " + message });
  }
});
