import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const GEMINI_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";
const GEMINI_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent";

// ── Build prompt ──────────────────────────────────────────────────────────────
function buildPrompt(
  student: { name: string; year_group: string },
  weakAreas: { subtopic: string; topic: string; pct: number }[],
  topicSummary: { subtopic: string; mastery: string; attempts: number }[],
  completedIds: string[],
  pendingBooklets: {
    id: string;
    name: string;
    difficulty: number;
    topics: string[];
    topic_summary: string;
    year_group: string | null;
  }[],
): string {
  const weakText = weakAreas.length
    ? weakAreas.map(w => `  - ${w.subtopic} (${w.topic}): ${w.pct}% accuracy`).join("\n")
    : "  - No specific weak areas identified yet.";

  const masteryText = topicSummary.length
    ? topicSummary.slice(0, 15).map(t => `  - ${t.subtopic}: ${t.mastery} (${t.attempts} attempts)`).join("\n")
    : "  - No mastery data yet.";

  const bookletText = pendingBooklets.map((b, i) =>
    `  [${i}] id=${b.id} | "${b.name}" | Difficulty: ${b.difficulty}/5 | Year: ${b.year_group || "Any"}\n      Topics: ${b.topics.join(", ") || "General"}\n      Summary: ${b.topic_summary || "No summary provided."}`
  ).join("\n");

  const completedNote = completedIds.length
    ? `The student has already completed ${completedIds.length} booklet(s). The booklets listed below are NOT yet completed.`
    : "The student has not completed any booklets yet.";

  return `You are an expert maths tutor at an Australian tutoring centre.

Your job is to recommend the top 3 booklets from the list below for a specific student based on their performance data.

## Student Profile
Name: ${student.name}
Year Group: ${student.year_group || "Unknown"}

## Performance Summary
### Weak Areas (lowest accuracy):
${weakText}

### Topic Mastery Snapshot:
${masteryText}

## Booklet Selection Context
${completedNote}

## Available Booklets (not yet completed):
${bookletText || "  No pending booklets available."}

## Task
Analyse the student's weak areas and mastery data, then select the top 3 most appropriate booklets from the list above.
Rank them 1 (best fit) to 3. For each selection, explain in 1-2 sentences WHY it suits this student's current needs.

Return ONLY a valid JSON array with exactly 3 objects (or fewer if fewer than 3 booklets are available). No markdown, no extra text.

Each object must match this exact schema:
{
  "booklet_id": "<the id field from the booklet>",
  "rank": 1,
  "reasoning": "Concise 1-2 sentence explanation of why this booklet suits the student."
}`;
}

// ── Main handler ──────────────────────────────────────────────────────────────
serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    if (!GEMINI_KEY) throw new Error("GEMINI_API_KEY is not set.");

    const body = await req.json();
    const {
      student = {},
      results = [],
      masteryData = [],
      completedBooklets = [],
      pendingBooklets = [],
    } = body;

    // Derive weak areas from raw results
    const subStats: Record<string, { topic: string; correct: number; total: number }> = {};
    for (const r of results) {
      if (!r.subtopic) continue;
      if (!subStats[r.subtopic]) subStats[r.subtopic] = { topic: r.topic || "", correct: 0, total: 0 };
      subStats[r.subtopic].correct += r.score || 0;
      subStats[r.subtopic].total   += r.total  || 1;
    }
    const weakAreas = Object.entries(subStats)
      .filter(([, s]) => s.total >= 3)
      .map(([subtopic, s]) => ({ subtopic, topic: s.topic, pct: Math.round(s.correct / s.total * 100) }))
      .sort((a, b) => a.pct - b.pct)
      .slice(0, 8);

    // Mastery summary
    const topicSummary = masteryData
      .slice(0, 15)
      .map((m: { subtopic: string; mastery_level: string; attempts: number }) => ({
        subtopic: m.subtopic,
        mastery: m.mastery_level,
        attempts: m.attempts,
      }));

    const completedIds: string[] = completedBooklets.map((b: { booklet_id: string }) => b.booklet_id);

    const prompt = buildPrompt(student, weakAreas, topicSummary, completedIds, pendingBooklets);

    const geminiRes = await fetch(`${GEMINI_URL}?key=${GEMINI_KEY}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: 1024,
          response_mime_type: "application/json",
        },
      }),
    });

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      throw new Error(`Gemini API error ${geminiRes.status}: ${errText}`);
    }

    const geminiData = await geminiRes.json();
    const rawText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!rawText) throw new Error("Gemini returned an empty response.");

    const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim();

    let suggestions: unknown[];
    try {
      suggestions = JSON.parse(cleaned);
    } catch {
      throw new Error(`Gemini returned invalid JSON: ${cleaned.slice(0, 300)}`);
    }

    if (!Array.isArray(suggestions)) throw new Error("Gemini response was not a JSON array.");

    // Validate each entry has required fields
    const validated = suggestions
      .filter((s): s is { booklet_id: string; rank: number; reasoning: string } =>
        typeof s === "object" && s !== null &&
        "booklet_id" in s && "rank" in s && "reasoning" in s
      )
      .slice(0, 3);

    return new Response(JSON.stringify({ suggestions: validated }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 200,
    });

  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ error: message }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 400,
    });
  }
});
