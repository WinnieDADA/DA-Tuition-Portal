import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function respond(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

const MODELS: Record<string, string> = {
  flash: "gemini-2.5-flash",
  pro: "gemini-2.5-pro",
};

const responseSchema = {
  type: "array",
  items: {
    type: "object",
    properties: {
      q_type: { type: "string" },
      question: { type: "string" },
      options: { type: "array", items: { type: "string" } },
      answer: { type: "string" },
      worked_solution: { type: "string" },
      marks: { type: "number" },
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
    required: ["q_type", "question", "options", "answer", "marks"],
  },
};

function stripLatexEchoes(value: unknown): string {
  let text = String(value ?? "").trim();
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/\\fracd([A-Za-z])d([A-Za-z])/g, "\\frac{d$1}{d$2}");
  text = text.replace(/\$([A-Za-z])\$\s*\1\b/g, "$$$1$$");
  text = text.replace(/\$([A-Za-z]\([^$]+\))\$\s*\1/g, "$$$1$$");
  return text;
}

function buildPrompt(
  topic: string,
  subtopic: string,
  difficulty: string,
  yearGroup: string,
  level: string,
  count: number,
  typeCounts: { multipleChoice: number; shortAnswer: number },
  solutionMode: "none" | "brief" | "full",
  sourceContext: string,
) {
  return [
    "You are a senior NSW mathematics teacher writing a polished one-off assessment.",
    "Generate fixed exam questions, not reusable parameterised bank questions.",
    `Generate exactly ${count} questions.`,
    `Year group: ${yearGroup}`,
    `Course or level: ${level || "Not specified"}`,
    `Topic: ${topic}`,
    `Subtopic: ${subtopic}`,
    `Difficulty: ${difficulty}`,
    `Question types: exactly ${typeCounts.multipleChoice} Multiple choice and ${typeCounts.shortAnswer} Short answer`,
    "",
    "RULES:",
    "- Stay strictly inside the selected NSW NESA year, course, topic, and subtopic.",
    "- Use fixed, carefully chosen values. Do not use placeholders, vars, ranges, or template interpolation.",
    "- Use $...$ for inline LaTeX and $$...$$ for display LaTeX. Never emit bare LaTeX commands in prose.",
    "- Use standard mathematical notation and proofread every fraction, derivative, integral, exponent, and delimiter.",
    "- Vary technique and structure. Do not repeat the same question with different numbers.",
    "- Basic questions should be accessible. Consolidating questions should need several steps.",
    "- Difficult questions should require interpretation or synthesis. Mastered questions should be the deepest in-scope reasoning.",
    "- Never introduce content from a later year or a more advanced course merely to increase difficulty.",
    "- Multiple choice questions must have exactly four options and the answer must match one option exactly.",
    "- Short answer questions must use an empty options array.",
    "- Keep answer concise: give the final answer only unless the question explicitly asks for justification or explanation.",
    "- Only include visual when a diagram is genuinely required to answer the question. Otherwise omit visual entirely.",
    "- Never generate raw SVG. For a plotted curve use visual type 'function_graph' with expressions such as ['x^2 - 4'].",
    "- For a differential-equation direction field use visual type 'slope_field' with expression such as 'x - y' and steps from 8 to 24.",
    "- For geometry use visual type 'geometry_diagram' with labelled points, segments, and optional circles.",
    "- For inequalities use visual type 'number_line' with min, max, step, and intervals.",
    "- For data use visual type 'statistical_chart' with chart ('bar', 'line', 'histogram', 'frequency_polygon', or 'box_plot'), labels, and values.",
    "- For networks use visual type 'network_diagram' with nodes and weighted or directed edges.",
    "- Visual expressions use math.js syntax. Set sensible xMin, xMax, yMin, and yMax bounds.",
    "- marks must be a realistic positive integer.",
    subtopic.toLowerCase().includes("slope field")
      ? "- This is a slope-fields set: include a slope_field visual and assess interpretation, including matching or deriving the differential equation from the displayed field."
      : "",
    solutionMode === "full"
      ? "- worked_solution must contain a clear, fully worked step-by-step solution with LaTeX."
      : solutionMode === "brief"
        ? "- worked_solution must contain concise marking steps only. Use minimal prose and enough working to allocate marks."
        : "- Omit worked_solution entirely.",
    "",
    sourceContext.trim()
      ? "REFERENCE CONTEXT:\nUse this only as a style and scope guide. Do not copy wording verbatim.\n" + sourceContext.trim()
      : "",
  ].filter(Boolean).join("\n");
}

async function fetchQuestions(
  apiKey: string,
  model: string,
  fallbackModel: string,
  prompt: string,
  thinkingBudget: number,
) {
  const models = [...new Set([model, fallbackModel])];
  for (let attempt = 0; attempt < 4; attempt++) {
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout> | null = null;
    try {
      if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 1_500 * Math.pow(2, attempt - 1)));
      const response = await Promise.race([
        fetch(`https://generativelanguage.googleapis.com/v1beta/models/${models[Math.min(attempt, models.length - 1)]}:generateContent?key=${apiKey}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.75,
              maxOutputTokens: 32768,
              responseMimeType: "application/json",
              responseSchema,
              thinkingConfig: { thinkingBudget },
            },
          }),
        }),
        new Promise<Response>((_, reject) => {
          timeout = setTimeout(() => {
            controller.abort();
            reject(new DOMException("Gemini request timed out", "AbortError"));
          }, 45_000);
        }),
      ]);
      if (!response.ok) {
        const text = (await response.text()).slice(0, 300);
        if ([429, 503].includes(response.status) && attempt < 3) continue;
        return { questions: [], error: `Gemini API returned ${response.status}: ${text}` };
      }
      const data = await response.json();
      const parts = data?.candidates?.[0]?.content?.parts ?? [];
      const output = parts.find((part: any) => !part.thought && typeof part.text === "string") ?? parts[0];
      const cleaned = String(output?.text ?? "").replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
      const parsed = JSON.parse(cleaned);
      if (!Array.isArray(parsed)) return { questions: [], error: "Gemini did not return a question array." };
      return {
        questions: parsed.map((question) => ({
          ...question,
          q_type: /multiple\s*choice/i.test(String(question.q_type ?? "")) ? "Multiple choice" : "Short answer",
          question: stripLatexEchoes(question.question),
          answer: stripLatexEchoes(question.answer),
          worked_solution: stripLatexEchoes(question.worked_solution),
          options: Array.isArray(question.options) ? question.options.map(stripLatexEchoes) : [],
          marks: Math.max(1, Math.round(Number(question.marks) || 1)),
        })),
        error: null,
      };
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        return { questions: [], error: "Gemini request exceeded 45 seconds. Try fewer questions or retry shortly." };
      }
      return { questions: [], error: error instanceof Error ? error.message : String(error) };
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  }
  return { questions: [], error: "Gemini remained unavailable after trying both models. Try again shortly." };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const body = await req.json().catch(() => ({}));
    const {
      topics, difficulty, year_group, level = "", count = 5, type_distribution,
      solution_mode, include_solutions, model = "flash", source_context = "",
    } = body;
    const topicList = Array.isArray(topics) ? topics.filter((entry) => entry?.topic && entry?.subtopic) : [];
    if (!topicList.length) return respond({ error: "Select at least one topic and subtopic." });
    if (!Number.isInteger(count) || count < 1 || count > 30) return respond({ error: "Count must be from 1 to 30." });

    const mcq = Number.isInteger(type_distribution?.multipleChoice) ? type_distribution.multipleChoice : 0;
    const shortAnswer = Number.isInteger(type_distribution?.shortAnswer) ? type_distribution.shortAnswer : count - mcq;
    if (mcq < 0 || shortAnswer < 0 || mcq + shortAnswer !== count) {
      return respond({ error: "Question type counts must add up to count." });
    }

    const apiKey = Deno.env.get("GEMINI_API_KEY");
    if (!apiKey) return respond({ error: "GEMINI_API_KEY secret is not set." });
    const effectiveModel = difficulty === "Mastered" ? "pro" : model;
    const geminiModel = MODELS[effectiveModel] ?? MODELS.flash;
    const fallbackModel = geminiModel === MODELS.flash ? MODELS.pro : MODELS.flash;
    const thinkingBudget = difficulty === "Mastered" ? 6144 : difficulty === "Difficult" ? 4096 : 2048;
    const solutionMode = ["none", "brief", "full"].includes(solution_mode)
      ? solution_mode as "none" | "brief" | "full"
      : include_solutions === false ? "none" : "full";

    const perTopic = Math.floor(count / topicList.length);
    let remainder = count - perTopic * topicList.length;
    const counts = topicList.map(() => perTopic + (remainder-- > 0 ? 1 : 0));
    let remainingMcq = mcq;
    const results = await Promise.all(topicList.map(async (entry, index) => {
      const topicCount = counts[index];
      const topicMcq = index === topicList.length - 1
        ? remainingMcq
        : Math.min(topicCount, Math.round(mcq * topicCount / count));
      remainingMcq -= topicMcq;
      const prompt = buildPrompt(
        entry.topic, entry.subtopic, difficulty, year_group, level, topicCount,
        { multipleChoice: topicMcq, shortAnswer: topicCount - topicMcq },
        solutionMode, String(source_context).slice(0, 12000),
      );
      return {
        topic: entry.topic,
        subtopic: entry.subtopic,
        ...(await fetchQuestions(apiKey, geminiModel, fallbackModel, prompt, thinkingBudget)),
      };
    }));

    const questions = results.flatMap((result) => result.questions.map((question) => ({
      ...question,
      topic: result.topic,
      subtopic: result.subtopic,
      difficulty,
    })));
    const topicErrors = results.flatMap((result) =>
      result.error ? [{ topic: result.topic, subtopic: result.subtopic, error: result.error }] : []
    );
    return respond({
      questions,
      topicErrors,
      generationStats: {
        requestedCount: count,
        acceptedCount: questions.length,
        effectiveModel,
      },
      ...(questions.length ? {} : { error: topicErrors.map((entry) => `${entry.topic}: ${entry.error}`).join(" | ") }),
    });
  } catch (error) {
    return respond({ error: error instanceof Error ? error.message : String(error) });
  }
});
