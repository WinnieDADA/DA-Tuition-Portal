// supabase/functions/parameterize-question/index.ts
// Proxies the Auto-Parameterizer Gemini call server-side so the API key
// is never exposed in the client bundle.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const CORS = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

// ── Difficulty calibration block ─────────────────────────────────────────────

const DIFFICULTY_GUIDE: Record<string, string> = {
  "Working towards": [
    "DIFFICULTY — Working towards: The question must be single-step and straightforward.",
    "• One direct procedure applied once.",
    "• Simple numbers only: small positive integers, unit fractions, or terminating decimals.",
    "• No multi-step reasoning. The student only needs to recall and apply one rule.",
    "• The concept being tested should be immediately obvious from reading the question.",
  ].join("\n"),

  "Basic": [
    "DIFFICULTY — Basic: The question tests direct application of the core concept.",
    "• One or two clear steps; no hidden reasoning required.",
    "• Numbers may include larger integers, simple decimals, or basic fractions.",
    "• The student needs to understand what to do, not just memorise a fact.",
    "• Avoid negative numbers, compound fractions, or unusual contexts.",
  ].join("\n"),

  "Consolidating": [
    "DIFFICULTY — Consolidating: The question requires multi-step thinking.",
    "• Two or more distinct mathematical steps are needed.",
    "• The solution path should not be immediately obvious.",
    "• Numbers may be larger, negative, fractional, or require careful manipulation.",
    "• May combine this concept with one closely related concept.",
    "• A student who only half-understands the topic should find this challenging.",
  ].join("\n"),

  "Mastered": [
    "DIFFICULTY ��� Mastered: The question must be GENUINELY CHALLENGING.",
    "• Require deep understanding, multi-step algebraic reasoning, or conceptual insight.",
    "• A student who can only apply the formula by rote should get this WRONG.",
    "• Combine 2–3 concepts. Choose numbers strategically to prevent simple shortcuts.",
    "• For lower year levels, mastered still means hard relative to that year —",
    "  e.g. Year 7 mastered: negative numbers, compound fractions, multi-context word problems.",
    "• Aim to distinguish top students from those who merely 'know the topic'.",
    "• AVOID trivially easy numbers. The parameterised variables should span ranges that",
    "  produce genuinely difficult arithmetic or require strategic thinking to simplify.",
  ].join("\n"),
};

// ── Variable-naming rules (shared across all prompt variants) ─────���───────────

const VAR_RULES = [
  "VARIABLE NAMING — CRITICAL:",
  "• Variable names in 'vars' MUST be single lowercase letters from this set:",
  "  a  b  c  d  f  g  h  k  m  n  p  q  r  s  t",
  "• NEVER use: multi-character names ('rate', 'base', 'coeff', 'num', 'x0', 'p1', etc.)",
  "• NEVER use: e  i  j  l  o  x  y  z  (these conflict with LaTeX or math constants)",
  "• The EXACT SAME letter must appear in 'vars', 'template' (as {{letter}}), and 'logic'.",
  "WRONG EXAMPLE (will break the engine):",
  '  "vars": [{"name": "rate", ...}], "template": "{{rate}} km/h", "logic": "`${rate * time}`"',
  "RIGHT EXAMPLE:",
  '  "vars": [{"name": "a", ...}, {"name": "b", ...}], "template": "{{a}} km/h", "logic": "`${a * b}`"',
  "",
  "LOGIC/DISTS FORMULA — CRITICAL (the evaluator is math.js, NOT a JS runtime):",
  "• logic and every dists[].formula MUST be a SIMPLE backtick template literal.",
  "• Each ${...} block may only contain plain arithmetic or Math.* calls using single-letter vars.",
  "• FORBIDDEN — any of these will BREAK the engine:",
  "    function declarations, let/const/var, if/else, while/for, return statements, ternary operators, { } blocks.",
  "• FRACTION ANSWERS: write the fraction inline — do NOT write a gcd() or simplification function.",
  '    WRONG: logic = "`function gcd(x,y){...} let num_val = ..."  — BROKEN',
  '    RIGHT:  logic = "`\\\\frac{${2 * b}}{${a * c - 1}}`"  — the checker accepts equivalent fractions.',
  "â€¢ Every LaTeX fraction numerator and denominator must be braced.",
  '    WRONG: formula = "`\\\\frac${a}{x}`" or "`\\\\frac3{x}`"',
  '    RIGHT:  formula = "`\\\\frac{${a}}{x}`" or "`\\\\frac{3}{x}`"',
  "â€¢ Use LaTeX function commands in formulas: write \\\\ln(x), \\\\sin(x), \\\\cos(x), not plain ln(x), sin(x), cos(x).",
  "â€¢ For second derivatives in templates, write \\\\frac{d^{2}x}{dt^{2}}, never \\\\frac{d^2x}{dt^2}.",
  "â€¢ For square roots around generated values, write \\\\sqrt{ {{a}} }, never \\\\sqrt{{{a}}}. Use \\\\sqrt{a} for symbolic letters.",
].join("\n");

// ── System prompts ────────────────���───────────────────────────────────────────

function buildContextBlock(year: string, difficulty: string, topic: string, subtopic: string): string {
  const diffGuide = DIFFICULTY_GUIDE[difficulty] ?? DIFFICULTY_GUIDE["Consolidating"];
  const topicStr  = subtopic ? `${topic} — ${subtopic}` : topic;
  return [
    `CONTEXT: This question is for ${year} NSW mathematics students.`,
    `Topic: ${topicStr}`,
    diffGuide,
    "",
    VAR_RULES,
    "",
  ].join("\n");
}

function buildSystemPrompt(
  mode: string,
  qType: string,
  year: string,
  difficulty: string,
  topic: string,
  subtopic: string,
): string {
  const ctx = buildContextBlock(year, difficulty, topic, subtopic);

  // ── Static extraction (no parameterisation) ──────────────────────────────
  if (mode === "static") {
    return [
      "You are a strict JSON math API. Your job is to extract the provided math question EXACTLY as written. DO NOT parameterize it.",
      ctx,
      "CRITICAL RULES:",
      "1. Output ONLY valid JSON, without markdown formatting.",
      "2. The 'template' should contain the exact text and math from the source.",
      "3. You MUST double-escape all LaTeX commands (e.g., use \\\\frac and \\\\sqrt).",
      "4. Leave 'vars', 'logic', 'dists', 'visual', 'svg', and 'image_url' empty arrays, null, or blank strings.",
      "",
      "EXPECTED JSON STRUCTURE:",
      "{",
      '  "title": "Extracted Topic",',
      '  "vars": [],',
      '  "template": "Determine where, if anywhere, the function $$ f(x) = x^3 + 9x^2 - 48x + 2 $$ is not changing.",',
      '  "visual": null,',
      '  "svg": "",',
      '  "image_url": "",',
      '  "logic": "",',
      '  "dists": []',
      "}",
    ].join("\n");
  }

  // ── Short answer ───────────────��──────────────────────────────────────────
  if (qType === "Short answer") {
    return [
      "You are a strict JSON math API. Parameterize the provided math question as a SHORT ANSWER question.",
      "If you are provided an image, read the math problem from it.",
      ctx,
      "CRITICAL RULES:",
      "1. Output ONLY valid JSON, without markdown formatting.",
      "2. The 'logic' formula MUST be a valid JavaScript template literal string wrapped in backticks (`) that evaluates to the correct numeric or LaTeX answer.",
      "3. Variable names: single letters only — see VARIABLE NAMING rules above.",
      "4. You MUST double-escape all LaTeX commands (e.g., \\\\frac, \\\\sqrt, \\\\pi).",
      "5. Set 'dists' to an empty array [].",
      "6. Set 'tolerance' to a sensible numeric value (e.g. 0.01 for decimals, 0 for exact integers).",
      "7. Set 'accepted_alternates' to an array of equivalent LaTeX strings.",
      "8. NO PLAIN-TEXT AFTER LATEX — CRITICAL:",
      "   Every math expression must appear EXACTLY ONCE in the template, inside $...$ or $$...$$.",
      "   NEVER repeat the same expression as both LaTeX and plain text side by side.",
      '   WRONG: "Solve $$\\\\frac{dy}{dx} = ky$$dydx = ky ..."',
      '   RIGHT:  "Solve $$\\\\frac{dy}{dx} = ky$$ ..."',
      '   WRONG: "express $v$v in terms of $t$t"  →  RIGHT: "express $v$ in terms of $t$"',
      "",
      "EXPECTED JSON STRUCTURE:",
      "{",
      '  "title": "Solve for x",',
      '  "vars": [{"name": "a", "min": 2, "max": 9, "step": 1}],',
      '  "template": "Solve: $$ {{a}}x = 12 $$",',
      '  "visual": null,',
      '  "svg": "",',
      '  "image_url": "",',
      '  "logic": "`${12 / a}`",',
      '  "dists": [],',
      '  "tolerance": 0.01,',
      '  "accepted_alternates": []',
      "}",
    ].join("\n");
  }

  // ── Multiple choice (default) ────────────────��────────────────────────────
  return [
    "You are a strict JSON math API. Parameterize the provided math question.",
    "If you are provided an image, read the math problem from it.",
    ctx,
    "CRITICAL RULES:",
    "1. Output ONLY valid JSON, without markdown formatting.",
    "2. 'logic' and 'dists' formulas MUST be valid JavaScript template literal strings wrapped in backticks (`).",
    "3. Variable names: single letters only — see VARIABLE NAMING rules above.",
    "4. You MUST double-escape all LaTeX commands (e.g. \\\\frac, \\\\sqrt, \\\\pi).",
    "5. Visuals: Only include 'visual' when a diagram is genuinely needed. Otherwise set it to null. Never generate raw SVG. Supported recipes: 'function_graph' with expressions; 'slope_field' with an expression and steps; 'geometry_diagram' with labelled points, segments, and optional circles; 'number_line' with min, max, step, and intervals; 'statistical_chart' with chart, labels, and values; 'network_diagram' with nodes and edges. Expressions use math.js syntax and may use the same {{letter}} placeholders as the question template. Leave 'svg' and 'image_url' blank.",
    "6. NO PLAIN-TEXT AFTER LATEX — CRITICAL:",
    "   Every mathematical expression must appear EXACTLY ONCE in the template, wrapped in $...$ or $$...$$.",
    "   NEVER write the LaTeX block AND a plain-text version of the same expression side by side.",
    '   WRONG: "the equation $$\\\\frac{dy}{dx} = ky$$dydx = ky with..."',
    '   RIGHT:  "the equation $$\\\\frac{dy}{dx} = ky$$ with..."',
    '   WRONG: "velocity $v$v in terms of time $t$t"',
    '   RIGHT:  "velocity $v$ in terms of time $t$"',
    "   The renderer typesets the LaTeX automatically. Repeating it as plain text doubles the output.",
    "",
    "EXPECTED JSON STRUCTURE:",
    "{",
    '  "title": "Derivative",',
    '  "vars": [{"name": "a", "min": 2, "max": 9, "step": 1}, {"name": "b", "min": 2, "max": 5, "step": 1}],',
      '  "template": "Differentiate: $$ {{a}}z^{{b}} $$",',
      '  "visual": null,',
      '  "svg": "",',
    '  "image_url": "",',
    '  "logic": "`\\\\frac{${a * b}}{z^{${b - 1}}}`",',
    '  "dists": [',
    '    {"desc": "Added", "formula": "`\\\\frac{${a + b}}{z^{${b}}}`"}',
    '  ]',
    "}",
  ].join("\n");
}

function stripLatexEchoes(template: string): string {
  if (!template) return template;
  let t = String(template);
  t = t.replace(/\\fracd([A-Za-z])d([A-Za-z])/g, "\\frac{d$1}{d$2}");
  t = t.replace(
    /(\\frac\{d([A-Za-z])\}\{d([A-Za-z])\}\s*=\s*([^\\.!?]+?))\s*\\frac\{d\2\}\{d\3\}\s*=\s*\4/gi,
    "$1",
  );
  t = t.replace(/\$([A-Za-z])\$\s*\1\b/g, "$$$1$$");
  t = t.replace(/\$([A-Za-z]\([^$]+\))\$\s*\1/g, "$$$1$$");
  t = t.replace(/\$\\([a-zA-Z]+)\(([^$]+)\)\$\s*\1\(\2\)/g, "$$\\$1($2)$$");
  t = t.replace(/\b([A-Za-z])\s+\1\b(?=\s+(grows|is|are|equals|has|with|in|at|and|or|according|given)\b)/g, "$1");
  t = t.replace(/\b([A-Za-z])\s*=\s*([0-9.]+)\s*\1\s*=\s*\2\b/g, "$1 = $2");
  t = t.replace(/\$([A-Za-z])\$\s*=\s*([0-9.]+)\s*\1\s*=\s*\2\b/g, "$$$1$$ = $2");
  t = t.replace(/\$([A-Za-z])_([A-Za-z0-9]+)\$\s*=\s*([0-9.]+)\s*\1\2\s*=\s*\3\b/g, "$$$1_$2$$ = $3");
  t = t.replace(/\$([A-Za-z]\([^$]+\))\$\s*=\s*([0-9.]+)\s*\1\s*=\s*\2\b/g, "$$$1$$ = $2");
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

function normaliseFormulaLatexShorthand(formula: string): string {
  return String(formula ?? "")
    .replace(/\\frac\s*(\$\{[^}]+\}|-?\d+(?:\.\d+)?|[A-Za-z])\s*\{/g, (_, numerator) => `\\frac{${numerator}}{`)
    .replace(/\\sqrt\s*(\$\{[^}]+\}|-?\d+(?:\.\d+)?|[A-Za-z])(?=\s|[+\-*/^_},.)]|$)/g, (_, radicand) => `\\sqrt{${radicand}}`)
    .replace(/(?<!\\)\b(ln|sin|cos|tan|log)\s*\(/g, "\\$1(");
}

// ── Main handler ──────────────────────────────────────────────────────────────

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS });
  }

  try {
    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) {
      return respond({ error: "GEMINI_API_KEY secret is not configured" }, 500);
    }

    const {
      source        = "",
      image_base64  = null,
      image_mime    = null,
      mode          = "parameterize",     // "parameterize" | "static"
      q_type        = "Multiple choice",
      year          = "Year 9",
      difficulty    = "Consolidating",
      topic         = "",
      subtopic      = "",
    } = await req.json();

    if (!source && !image_base64) {
      return respond({ error: "Provide at least one of: source (text) or image_base64" }, 400);
    }

    const systemPrompt = buildSystemPrompt(mode, q_type, year, difficulty, topic, subtopic);

    const parts: unknown[] = [
      { text: `${systemPrompt}\n\nParameterize this question:\n${source}` },
    ];

    if (image_base64 && image_mime) {
      parts.push({ inlineData: { data: image_base64, mimeType: image_mime } });
    }

    const geminiUrl =
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;

    const geminiRes = await fetch(geminiUrl, {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify({
        contents:         [{ parts }],
        generationConfig: { responseMimeType: "application/json" },
      }),
    });

    if (!geminiRes.ok) {
      const errBody = await geminiRes.text();
      console.error("Gemini API error:", geminiRes.status, errBody);
      return respond(
        { error: `Gemini API returned ${geminiRes.status}` },
        geminiRes.status,
      );
    }

    const geminiData = await geminiRes.json();
    const responseParts = geminiData?.candidates?.[0]?.content?.parts ?? [];
    const outputPart = responseParts.find((part: any) => !part.thought && typeof part.text === "string") ?? responseParts[0];
    let rawText: string = outputPart?.text ?? "";

    // Strip markdown code fences if Gemini wraps the JSON
    rawText = rawText.trim();
    if (rawText.startsWith("```")) {
      rawText = rawText.replace(/^```(json)?/i, "").replace(/```$/i, "").trim();
    }

    const parsed = JSON.parse(rawText);
    const payload = parsed.question ?? parsed.data ?? parsed;
    if (payload && typeof payload.template === "string") {
      payload.template = stripLatexEchoes(payload.template);
    }
    if (payload && typeof payload.logic === "string") {
      payload.logic = normaliseFormulaLatexShorthand(payload.logic);
    }
    if (payload && Array.isArray(payload.dists)) {
      payload.dists = payload.dists.map((d: any) => ({
        ...d,
        formula: typeof d?.formula === "string" ? normaliseFormulaLatexShorthand(d.formula) : d?.formula,
      }));
    }

    return respond({ ok: true, question: payload });
  } catch (err) {
    console.error("parameterize-question error:", err);
    return respond({ error: String(err) }, 500);
  }
});
