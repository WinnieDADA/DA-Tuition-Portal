import katex from "katex";
import * as math from "mathjs";

export function normalizeMath(s) {
  return sanitizeMathText(String(s ?? ""))
    .replace(/\\\\([a-zA-Z{}()[\]^_|. ])/g, "\\$1")
    .replace(/\\\\/g, "\\");
}

export function sanitizeMathText(raw) {
  if (!raw) return "";
  let t = String(raw);

  // Common typing/generation slip: an inline expression accidentally ends
  // with an extra dollar, e.g. "$\\circ$$". If left alone, the final stray
  // "$" is rendered as text and can throw off the next inline/block split.
  // Do not touch display math "$$...$$" by requiring the opening "$" not to
  // be preceded by another dollar.
  t = t.replace(/(?<![\\$])(\$[^\s$\n][^$\n]*?(?<!\\)\$)(?<!\\)\$(?!\$)/g, "$1");

  // Gemini/OCR sometimes emits \fracdPdt instead of \frac{dP}{dt}.
  t = t.replace(/\\fracd([A-Za-z])d([A-Za-z])/g, "\\frac{d$1}{d$2}");
  t = t.replace(
    /(\\frac\{d([A-Za-z])\}\{d([A-Za-z])\}\s*=\s*([^\\.!?]+?))\s*\\frac\{d\2\}\{d\3\}\s*=\s*\4/gi,
    "$1",
  );

  // Single-letter and simple-function echo after inline math: "$P$P", "$f(x)$f(x)".
  t = t.replace(/\$([A-Za-z])\$\s*\1\b/g, "$$$1$$");
  t = t.replace(/\$([A-Za-z]\([^$]+\))\$\s*\1/g, "$$$1$$");
  t = t.replace(/\$\\([a-zA-Z]+)\(([^$]+)\)\$\s*\1\(\2\)/g, "$$\\$1($2)$$");

  // Echoes that have already lost delimiters: "f(x)f(x)", "x > 0x > 0", "k = 0.01k = 0.01".
  t = t.replace(/\b([A-Za-z]\([^)]*\))\s*\1\b/g, "$1");
  t = t.replace(/\b([A-Za-z])\s*([<>]=?|=)\s*(-?\d+(?:\.\d+)?)\s*\1\s*\2\s*\3\b/g, "$1 $2 $3");
  t = t.replace(/\b([A-Za-z]\([^)]*\))\s*=\s*([^.,;!?]+?)\s*\1\s*=\s*\2(?=\s|[.,;!?]|$)/g, "$1 = $2");
  t = t.replace(/\b([A-Za-z])\s+\1\b(?=\s+(grows|is|are|equals|has|with|in|at|and|or|according|given)\b)/g, "$1");
  t = t.replace(/\b([A-Za-z])\s*=\s*([0-9.]+)\s*\1\s*=\s*\2\b/g, "$1 = $2");

  // Inline-math variables followed by an assignment echo:
  // "$M$ = 100M = 100" -> "$M$ = 100"
  // "$P_0$ = 10P0 = 10" -> "$P_0$ = 10"
  t = t.replace(/\$([A-Za-z])\$\s*=\s*([0-9.]+)\s*\1\s*=\s*\2\b/g, "$$$1$$ = $2");
  t = t.replace(/\$([A-Za-z])_([A-Za-z0-9]+)\$\s*=\s*([0-9.]+)\s*\1\2\s*=\s*\3\b/g, "$$$1_$2$$ = $3");
  t = t.replace(/\$([A-Za-z]\([^$]+\))\$\s*=\s*([0-9.]+)\s*\1\s*=\s*\2\b/g, "$$$1$$ = $2");
  t = t.replace(/\$([^$=]+=[^$]+)\$\s*([A-Za-z0-9()_{}\\^+\-*/ ]+=\s*[0-9.]+)/g, (match, math, echo) => (
    plainMathShape(math) === plainMathShape(echo) ? `$${math}$` : match
  ));

  // Display-equation echo: "$$\frac{dy}{dx}=...$$dxdy = ..." or "...$$dydx = ...".
  t = t.replace(
    /(\$\$[\s\S]*?\\frac\s*\{\s*d\s*([A-Za-z])\s*\}\s*\{\s*d\s*([A-Za-z])\s*\}[\s\S]*?\$\$)\s*d\3d\2\s*=\s*[^\n.?!]*(?=\s+(with|where|if|given|express|find|solve|hence|therefore)\b|\n|$)/gi,
    "$1 ",
  );
  t = t.replace(
    /(\$\$[\s\S]*?\\frac\s*\{\s*d\s*([A-Za-z])\s*\}\s*\{\s*d\s*([A-Za-z])\s*\}[\s\S]*?\$\$)\s*d\2d\3\s*=\s*[^\n.?!]*(?=\s+(with|where|if|given|express|find|solve|hence|therefore)\b|\n|$)/gi,
    "$1 ",
  );

  // NOTE: The "bare derivative equation" wrap that used to live here
  // (matching \frac{dY}{dX} = ... outside delimiters and wrapping in $$..$$)
  // has been moved INTO wrapBareMathRuns below. The old version ran on the
  // entire input regardless of existing $$..$$, and its rhs pattern allowed
  // `$` characters, so on a properly-delimited template like
  //   "$$ \frac{dy}{dx} = \sec^2(ax) $$ given that $y(0)=b$."
  // it greedily ate across the closing $$ and the inline $...$ delimiters,
  // wrapping the whole back half of the sentence in a SECOND $$..$$. That
  // produced nested/overlapping delimiters and broke rendering for every
  // ODE template. Inside wrapBareMathRuns it only sees prose segments, so
  // it cannot cross a $$..$$ boundary.

  t = wrapBareMathRuns(t);

  return t.replace(/[ \t]{2,}/g, " ").trim();
}

function normaliseLatexExpression(expr) {
  return String(expr ?? "")
    .replace(
      /\\frac\s*\{\s*d\^(?:\{2\}|2)\s*([A-Za-z])\s*\}\s*\{\s*d([A-Za-z])\^(?:\{2\}|2)\s*\}/g,
      "\\frac{d^{2}$1}{d$2^{2}}",
    )
    .replace(/\b(sin|cos|tan|sec|csc|cot|ln|log)\s*\(/g, "\\$1(")
    .replace(/([0-9A-Za-z})])\s*\*\s*([0-9A-Za-z({\\])/g, "$1\\cdot $2")
    .replace(/\*\*/g, "^")
    .replace(/\b([a-zA-Z])\s*\^\s*([0-9]+|[A-Za-z])(?![0-9A-Za-z])/g, "$1^{$2}");
}

function jsExpressionToLatex(expr) {
  let s = String(expr ?? "").trim();
  if (!s) return "";

  // Common generated/editor forms: ${a*a}, ${a ** 2}, ${Math.sqrt(a)}.
  s = s
    .replace(/\bMath\./g, "")
    .replace(/\*\*/g, "^")
    .replace(/\bsqrt\s*\(([^()]+)\)/g, "\\sqrt{$1}")
    .replace(/\babs\s*\(([^()]+)\)/g, "\\left|$1\\right|")
    .replace(/\bpow\s*\(([^,()]+),\s*([^()]+)\)/g, "{$1}^{$2}");

  const squareProduct = s.match(/^\s*([a-zA-Z])\s*\*\s*\1\s*$/);
  if (squareProduct) return `${squareProduct[1]}^2`;

  return normaliseLatexExpression(s);
}

function renderTemplateExpression(expr, gen = {}) {
  const source = String(expr ?? "").trim();
  if (!source) return "";

  const identifiers = [...source.matchAll(/\b[a-zA-Z_]\w*\b/g)].map((m) => m[0]);
  const missing = identifiers.filter((name) => !(name in (gen || {})) && !["Math", "sqrt", "abs", "pow"].includes(name));

  if (missing.length === 0 && identifiers.some((name) => name in (gen || {}))) {
    try {
      const value = math.evaluate(source.replace(/\bMath\./g, ""), { ...gen });
      if (typeof value === "number" && isFinite(value)) return String(parseFloat(value.toFixed(10)));
      if (value !== null && value !== undefined) return String(value);
    } catch {
      // Fall back to symbolic LaTeX below.
    }
  }

  return jsExpressionToLatex(source);
}

function replaceDollarTemplateExpressions(s, gen = {}) {
  return String(s ?? "").replace(/\$\{([^{}]+)\}/g, (_, expr) => renderTemplateExpression(expr, gen));
}

function replaceTemplatePlaceholders(s, gen = {}) {
  return String(s ?? "")
    .replace(/\{\{\{([^{}]+)\}\}\}/g, (_, expr) => gen?.[expr.trim()] ?? renderTemplateExpression(expr, gen))
    .replace(/\{\{([^{}]+)\}\}/g, (_, expr) => gen?.[expr.trim()] ?? renderTemplateExpression(expr, gen));
}

function prepareLatexForKatex(mathSource, gen = {}) {
  // IMPORTANT: do NOT call normalizeMath / sanitizeMathText here. Those
  // routines are designed for prose (they include wrapBareMathRuns, which
  // adds $...$ around any bare \frac / \sqrt / function-call it finds).
  // The text we receive here is ALREADY inside $..$ or $$..$$, so running
  // wrapBareMathRuns on it would inject literal $ characters into the
  // KaTeX input, which KaTeX cannot parse — the symptom is fractions
  // and other commands rendering as raw source text. Here we only need
  // backslash normalization (\\frac -> \frac from JSON round-trips) plus
  // template-variable substitution.
  const backslashNormalized = String(mathSource ?? "")
    .replace(/\\\\([a-zA-Z{}()[\]^_|. ])/g, "\\$1")
    .replace(/\\\\/g, "\\");
  return normaliseLatexExpression(
    replaceDollarTemplateExpressions(
      replaceTemplatePlaceholders(backslashNormalized, gen),
      gen,
    ),
  );
}

function wrapBareMathRuns(input) {
  const parts = String(input).split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g);
  return parts.map((part) => {
    if (!part || part.startsWith("$")) return part;
    let s = part;

    // "f(x) = ..." / "P(t) = ..." style expressions in prose.
    s = s.replace(
      /\b([A-Za-z]\([^)]*\))\s*=\s*([^.,;!?]+?)(?=\s+(?:for|where|with|given|find|and|when)\b|[.,;!?]|$)/gi,
      (_, lhs, rhs) => `$${lhs}=${normaliseLatexExpression(rhs.trim())}$`,
    );

    // Standalone inequalities such as x > 0.
    s = s.replace(
      /\b([A-Za-z](?:_\{?[A-Za-z0-9]+\}?)?)\s*([<>]=?|=)\s*(-?\d+(?:\.\d+)?)(?!\s*[A-Za-z])/g,
      (_, v, op, n) => `$${v}${op}${n}$`,
    );

    // Bare derivative equations ("\frac{dy}{dx} = ..." that the AI forgot
    // to wrap). Done BEFORE the general bare-\frac rule below so that the
    // whole equation is wrapped in $$..$$ rather than just the fraction.
    // Operates only on prose segments (we're inside wrapBareMathRuns), so
    // it cannot cross a $..$ or $$..$$ boundary the way the old version did.
    s = s.replace(
      /(?<![$\\])\\frac\{d([A-Za-z])\}\{d([A-Za-z])\}\s*=\s*([^.!?\n$]+?)(?=\s+(?:If|With|Where|Given|Express|Find|Solve)\b|[.!?]|$)/g,
      (_, y, x, rhs) => `$$\\frac{d${y}}{d${x}} = ${rhs.trim()}$$`,
    );

    // Bare fractions and roots that Gemini forgot to delimit.
    // NOTE: the inner group `(?:[^{}]|\{[^{}]*\})*` allows ONE level of nested
    // braces inside each \frac argument, so expressions like
    //   \frac{x}{c\sqrt{ax^2+1}}    or    \frac{a}{b^{2}}
    // are recognised. The previous `[^{}]+` rejected nested braces, leaving
    // such fractions un-wrapped and rendered as raw text.
    s = s.replace(
      /(?<![$\\])\\frac\s*\{((?:[^{}]|\{[^{}]*\})*)\}\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g,
      (_, a, b) => `$\\frac{${normaliseLatexExpression(a)}}{${normaliseLatexExpression(b)}}$`,
    );
    s = s.replace(
      /(?<![$\\])\\sqrt\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g,
      (_, a) => `$\\sqrt{${a}}$`,
    );

    // Common standalone function notation.
    s = s.replace(/\b([A-Za-z]\([^)]*\))(?!\s*=)/g, "$$$1$$");
    return s;
  }).join("");
}

function unescapeLatexText(s) {
  return String(s ?? "")
    .replace(/\\%/g, "%")
    .replace(/\\\$/g, "$")
    .replace(/\\&/g, "&")
    .replace(/\\#/g, "#")
    .replace(/\\\{/g, "{")
    .replace(/\\\}/g, "}");
}

export function jsCallsToLatex(s) {
  return String(s ?? "")
    .replace(/Math\.sqrt\(([^()]+)\)/g, "\\sqrt{$1}")
    .replace(/Math\.abs\(([^()]+)\)/g, "\\left|$1\\right|")
    .replace(/Math\.pow\(([^,)]+),\s*([^)]+)\)/g, "{$1}^{$2}")
    .replace(/Math\.log\(([^)]+)\)/g, "\\ln($1)")
    .replace(/Math\.PI/g, "\\pi")
    .replace(/Math\.E([^a-zA-Z]|$)/g, "e$1");
}

function plainMathShape(s) {
  return String(s ?? "")
    .replace(/\\\\([a-zA-Z{}()[\]^_|. ])/g, "\\$1")
    .replace(/\\\\/g, "\\")
    .replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, "$1$2")
    .replace(/\\(?:left|right)/g, "")
    .replace(/\\([a-zA-Z]+)/g, "$1")
    .replace(/[{}\\^_*()[\]\s]/g, "")
    .replace(/[=+\-*/]/g, "")
    .toLowerCase();
}

function mathDuplicateCandidates(math) {
  const m = normalizeMath(math);
  const candidates = new Set();
  const compact = plainMathShape(m);
  if (compact) candidates.add(compact);

  for (const match of m.matchAll(/\\frac\s*\{\s*d\s*([a-zA-Z])\s*\}\s*\{\s*d\s*([a-zA-Z])\s*\}/g)) {
    candidates.add(`d${match[1]}d${match[2]}`.toLowerCase());
    candidates.add(`d${match[2]}d${match[1]}`.toLowerCase());
  }

  const commandless = m
    .replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, "$1$2")
    .replace(/\\([a-zA-Z]+)/g, "$1")
    .replace(/[{}^]/g, "")
    .replace(/\s+/g, "")
    .toLowerCase();
  if (commandless) candidates.add(commandless.replace(/[=+\-*/()]/g, ""));

  return [...candidates].filter(Boolean);
}

function stripDuplicateAfterMath(math, text) {
  if (!text) return text;
  const leading = text.match(/^\s*/)?.[0] ?? "";
  const body = text.slice(leading.length);
  if (!body) return text;

  const compactBody = body.replace(/^[\s:=,.;-]+/, "");
  const bodyShape = plainMathShape(compactBody.slice(0, 80));
  const candidates = mathDuplicateCandidates(math);

  for (const c of candidates) {
    if (c.length >= 1 && bodyShape.startsWith(c)) {
      if (c.length <= 3) {
        return leading + compactBody.slice(c.length).replace(/^\s+/, "");
      }
      const stop = compactBody.search(/\s+(with|where|if|given|express|find|solve|hence|therefore|then|and|or)\b/i);
      if (stop >= 0) return leading + compactBody.slice(stop + 1);
      const punctuation = compactBody.search(/[.!?]\s+/);
      if (punctuation >= 0) return leading + compactBody.slice(punctuation + 1).replace(/^\s+/, "");
      return leading;
    }
  }

  const assign = body.match(/^(\s*=\s*-?\d+(?:\.\d+)?)([A-Za-z][A-Za-z0-9_{}^()]*\s*=\s*-?\d+(?:\.\d+)?)(.*)$/);
  if (assign) {
    const mathVar = plainMathShape(math);
    const echoVar = plainMathShape(assign[2].split("=")[0]);
    if (mathVar === echoVar || mathVar.replace(/[0-9]/g, "") === echoVar.replace(/[0-9]/g, "")) {
      return leading + assign[1] + assign[3];
    }
  }

  return text;
}

function renderPlainText(text, keyPrefix, gen = {}) {
  const textWithBreaks = unescapeLatexText(text)
    .replace(/\\ +(?=[A-Z0-9])/g, "\n")
    .replace(/\\n/g, "\n");

  return textWithBreaks.split(/(\{\{\{[^{}]+\}\}\}|\{\{[^{}]+\}\})/g).flatMap((part, i) => {
    const triple = part.match(/^\{\{\{([^{}]+)\}\}\}$/);
    const double = part.match(/^\{\{([^{}]+)\}\}$/);
    const expr = triple?.[1] ?? double?.[1];

    if (expr) {
      const value = gen?.[expr.trim()];
      return [
        <span key={`${keyPrefix}-v-${i}`} className="text-blue-600 font-black">
          {value ?? expr.trim()}
        </span>,
      ];
    }

    const mathPieces = splitBareMath(part);
    return mathPieces.flatMap((piece, pi) => {
      if (!piece.value) return [];
      if (piece.type === "math") return [renderKatex("inline", piece.value, `${keyPrefix}-math-${i}-${pi}`)];
      return piece.value.split(/(\n)/g).map((line, li) =>
        line === "\n"
          ? <br key={`${keyPrefix}-br-${i}-${pi}-${li}`} />
          : <span key={`${keyPrefix}-t-${i}-${pi}-${li}`}>{line}</span>
      );
    });
  });
}

function splitBareMath(text) {
  const s = String(text ?? "");
  const tokens = [];
  // Patterns allow one level of nested braces (`(?:[^{}]|\{[^{}]*\})*`) so
  // bare fractions whose argument itself contains \sqrt{...}, superscripts,
  // or subscripts get recognised. `\int` is included so expressions like
  // "\int \frac{x}{c\sqrt{ax^2+1}} \, dx" are captured as math.
  const patterns = [
    /\\int(?:\s*_\{(?:[^{}]|\{[^{}]*\})*\})?(?:\s*\^\{(?:[^{}]|\{[^{}]*\})*\})?/y,
    /\\frac\s*\{(?:[^{}]|\{[^{}]*\})*\}\s*\{(?:[^{}]|\{[^{}]*\})*\}/y,
    /\\(?:sqrt|sin|cos|tan|ln|log|pi|theta|alpha|beta|gamma|Delta|leq|geq|neq|approx|equiv|times|cdot|pm|mp|circ|triangle|square|angle|perp|parallel|infty|emptyset|therefore|because)(?:\s*\{(?:[^{}]|\{[^{}]*\})*\})?/y,
    /\\,\s*d[a-zA-Z]/y,
    /[A-Za-z]\([^)]*\)\s*=\s*[^,.;!?]+/y,
    /[A-Za-z]\s*[<>]=?\s*-?\d+(?:\.\d+)?/y,
    /[A-Za-z]\([^)]*\)/y,
    /[A-Za-z]_\{?[A-Za-z0-9]+\}?/y,
  ];

  let i = 0;
  let plain = "";
  while (i < s.length) {
    let found = null;
    for (const re of patterns) {
      re.lastIndex = i;
      const m = re.exec(s);
      if (m && m.index === i) {
        found = m[0];
        break;
      }
    }
    if (found) {
      if (plain) tokens.push({ type: "text", value: plain });
      tokens.push({ type: "math", value: found.trim() });
      plain = "";
      i += found.length;
    } else {
      plain += s[i];
      i += 1;
    }
  }
  if (plain) tokens.push({ type: "text", value: plain });
  return tokens;
}

function renderKatex(kind, mathStr, key) {
  const onError = () => <span className="font-mono text-xs text-slate-500">{mathStr}</span>;

  if (kind === "block") {
    // Use katex directly so we can pass strict: function — react-katex v3 does
    // not expose the strict option, causing spurious newLineInDisplayMode
    // warnings whenever \\ appears in display-mode math.
    try {
      const html = katex.renderToString(mathStr, {
        displayMode: true,
        throwOnError: false,
        strict: (errCode) => errCode === "newLineInDisplayMode" ? "ignore" : "warn",
      });
      return (
        <div
          key={key}
          className="my-2 text-center"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    } catch {
      return <div key={key} className="my-2 text-center">{onError()}</div>;
    }
  }

  try {
    const html = katex.renderToString(mathStr, {
      displayMode: false,
      throwOnError: false,
      strict: (errCode) => errCode === "newLineInDisplayMode" ? "ignore" : "warn",
    });
    return (
      <span
        key={key}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  } catch {
    return <span key={key}>{onError()}</span>;
  }
}

export function renderMathText(text, gen = {}) {
  if (!text) return null;
  const normalized = normalizeMath(text);
  const mathRe = /(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g;
  const segments = [];
  let last = 0;

  for (const match of normalized.matchAll(mathRe)) {
    if (match.index > last) {
      segments.push({ type: "text", value: normalized.slice(last, match.index) });
    }
    const raw = match[0];
    const block = raw.startsWith("$$");
    segments.push({ type: block ? "block" : "inline", value: block ? raw.slice(2, -2) : raw.slice(1, -1) });
    last = match.index + raw.length;
  }
  if (last < normalized.length) segments.push({ type: "text", value: normalized.slice(last) });

  for (let i = 0; i < segments.length - 1; i++) {
    if ((segments[i].type === "inline" || segments[i].type === "block") && segments[i + 1].type === "text") {
      segments[i + 1] = {
        ...segments[i + 1],
        value: stripDuplicateAfterMath(segments[i].value, segments[i + 1].value),
      };
    }
  }

  return segments.flatMap((seg, i) => {
    if (seg.type === "text") return renderPlainText(seg.value, `txt-${i}`, gen);
    const substituted = prepareLatexForKatex(seg.value, gen);
    return [renderKatex(seg.type, substituted, `math-${i}`)];
  });
}

export function renderQuestionTemplate(template, gen = {}) {
  return renderMathText(template, gen);
}

export function renderOption(opt) {
  const raw = String(opt ?? "").trim();
  const rawLatex = jsCallsToLatex(raw);
  const hasExplicitDollar = /(?<!\\)\$/.test(rawLatex);
  const rawIsPureNumber = /^-?\d+(?:\.\d+)?$/.test(rawLatex.trim());
  const rawHasLatexChars = /\\|[\^_{}=+\-*/]|√|π|≤|≥|≈|±|×|÷/.test(rawLatex);
  const rawHasProse = /[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(rawLatex);

  if (!hasExplicitDollar && (rawIsPureNumber || (rawHasLatexChars && !rawHasProse))) {
    return renderMathText(`$${rawLatex}$`);
  }

  const s = jsCallsToLatex(normalizeMath(dedupeDisplayValue(raw)));
  if (s.includes("$")) return renderMathText(s);

  const isPureNumber = /^-?\d+(?:\.\d+)?$/.test(s.trim());
  const hasLatexChars = /\\|[\^_{}=+\-*/]|√|π|≤|≥|≈|±|×|÷/.test(s);
  const hasProse = /[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(s);

  return (isPureNumber || (hasLatexChars && !hasProse))
    ? renderMathText(`$${s}$`)
    : renderMathText(s);
}

export function renderInlineMathValue(value) {
  return renderOption(value);
}

export function dedupeDisplayValue(raw) {
  const rawText = String(raw ?? "").trim();
  const rawLatex = jsCallsToLatex(rawText);
  const hasExplicitDollar = /(?<!\\)\$/.test(rawLatex);
  const hasLatexChars = /\\|[\^_{}=+\-*/]|√|π|≤|≥|≈|±|×|÷/.test(rawLatex);
  const hasProse = /[A-Za-z]{2,}\s+[A-Za-z]{2,}/.test(rawLatex);

  if (!hasExplicitDollar && hasLatexChars && !hasProse) return rawLatex;

  let s = sanitizeMathText(rawText).trim();
  if (!s) return s;

  // Exact duplicated numeric/string answers: "0.0050.005", "-0.005-0.005", "\sqrt2x2 + 7\sqrt2x2 + 7".
  for (let i = 1; i <= Math.floor(s.length / 2); i++) {
    if (s.length % i === 0) {
      const chunk = s.slice(0, i);
      if (chunk && chunk.repeat(s.length / i) === s) {
        s = chunk;
        break;
      }
    }
  }

  s = s.replace(/^(-?\d+(?:\.\d+)?)(\1)$/g, "$1");
  return s;
}
