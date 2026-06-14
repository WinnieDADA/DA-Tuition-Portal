import { useState, useEffect } from "react";
import { Sparkles, CheckCircle, XCircle, Zap } from "lucide-react";
import { InlineMath, BlockMath } from "react-katex";
import { supabase } from "./supabaseClient";
import { checkAnswer } from "./lib/checkAnswer.js";
import { evalFormula as _evalFormula } from "./lib/evalFormula.js";
import { renderMathText, renderOption as sharedRenderOption } from "./lib/mathRender.jsx";
import MathAnswerInput from "./ui/MathAnswerInput.jsx";
import MathVisual from "./ui/MathVisual.jsx";

const QOTD_BONUS = 50; // MMR points awarded for a correct answer

const JUNIOR_LEVELS = new Set(["Core", "Path"]);
const SENIOR_LEVELS = new Set(["Standard", "Standard 1", "Standard 2", "Advanced", "Extension 1", "Extension 2"]);

function applyQotdEligibility(query, profile) {
  const yearGroup = profile?.year_group;
  const level = profile?.level;

  if (["Year 7", "Year 8", "Year 9", "Year 10"].includes(yearGroup)) {
    query = query.eq("year_group", yearGroup);
    return JUNIOR_LEVELS.has(level) ? query.eq("level", level) : query;
  }

  if (yearGroup === "Year 11") {
    if (!SENIOR_LEVELS.has(level)) return null;
    return query.eq("year_group", "Year 11").eq("level", level);
  }

  if (yearGroup === "Year 12") {
    if (level === "Standard 1" || level === "Standard 2") {
      return query.or(`and(year_group.eq.Year 11,level.eq.Standard),and(year_group.eq.Year 12,level.eq.${level})`);
    }
    if (level === "Advanced" || level === "Extension 1") {
      return query.in("year_group", ["Year 11", "Year 12"]).eq("level", level);
    }
    if (level === "Extension 2") {
      return query.eq("year_group", "Year 12").eq("level", "Extension 2");
    }
    return null;
  }

  return null;
}

// ── Math rendering ─────────────────────────────────────────────────────────
function normalizeMath(s) {
  // Fix double-escaped backslashes stored in DB (\\sin → \sin, \\\\ → \\, etc.)
  return String(s).replace(/\\\\([a-zA-Z{}[\]()^_|. ])/g, "\\$1").replace(/\\\\/g, "\\");
}
/** Convert JS Math.xxx() calls to LaTeX equivalents. See FreePractice.jsx for full explanation. */
function jsCallsToLatex(s) {
  return s
    .replace(/Math\.sqrt\(([^()]+)\)/g, '\\sqrt{$1}')
    .replace(/Math\.abs\(([^()]+)\)/g, '\\left|$1\\right|')
    .replace(/Math\.pow\(([^,)]+),\s*([^)]+)\)/g, '{$1}^{$2}')
    .replace(/Math\.log\(([^)]+)\)/g, '\\ln($1)')
    .replace(/Math\.PI/g, '\\pi')
    .replace(/Math\.E([^a-zA-Z]|$)/g, 'e$1');
}
/** Render an answer/distractor option safely in KaTeX. */
function renderOption(opt) {
  if (sharedRenderOption) return sharedRenderOption(opt);
  const s = jsCallsToLatex(normalizeMath(String(opt)));
  if (s.includes("$")) {
    const parts = s.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g);
    return parts.map((p, i) => {
      if (p.startsWith("$$") && p.endsWith("$$")) {
        try { return <BlockMath key={i}>{p.slice(2, -2)}</BlockMath>; } catch { return p; }
      }
      if (p.startsWith("$") && p.endsWith("$")) {
        try { return <InlineMath key={i}>{p.slice(1, -1)}</InlineMath>; } catch { return p; }
      }
      return <span key={i}>{p}</span>;
    });
  }
  try { return <InlineMath>{s}</InlineMath>; } catch { return <span>{s}</span>; }
}

function renderWithKatex(text) {
  if (renderMathText) return renderMathText(text);
  if (!text) return null;
  const parts = String(text).split(/(\\?\$\$[\s\S]*?\\?\$\$|\$[^$\n]+?\$)/g);
  return parts.map((part, i) => {
    if (part.startsWith("$$") && part.endsWith("$$")) {
      try { return <BlockMath key={i} math={normalizeMath(part.slice(2, -2))} />; } catch { return part; }
    }
    if (part.startsWith("$") && part.endsWith("$")) {
      try { return <InlineMath key={i} math={normalizeMath(part.slice(1, -1))} />; } catch { return part; }
    }
    return <span key={i}>{part}</span>;
  });
}

// ── Variable evaluation (same logic as QuestionEngine) ─────────────────────
function randV(min, max, step) {
  const mn = parseFloat(min) || 0, mx = parseFloat(max) || 10, st = parseFloat(step) || 1;
  const steps = Math.floor((mx - mn) / st);
  return mn + Math.floor(Math.random() * (steps + 1)) * st;
}

function evalFormula(formula, gen) {
  const r = _evalFormula(formula, gen || {});
  if (r === null || r === undefined) return "?";
  if (typeof r === "number") return isFinite(r) ? String(Math.round(r * 10000) / 10000) : "?";
  return String(r).replace(/-?\d+\.\d{5,}/g, m => String(Math.round(parseFloat(m) * 1000) / 1000));
}

function renderTemplate(template, gen) {
  return String(template).replace(/\{\{(\w+)\}\}/g, (_, v) => gen[v] ?? `{{${v}}}`);
}

function buildQuestion(q) {
  const gen = {};
  (q.vars || []).forEach(v => { gen[v.name] = randV(v.min, v.max, v.step); });
  const qText  = renderTemplate(q.template || "", gen);
  const answer = evalFormula(q.logic || "0", gen);

  if (q.q_type === 'Short answer') {
    return { qText, answer, gen, isSA: true, choices: [] };
  }

  const dists   = (q.dists || []).map(d => evalFormula(d.formula, gen));
  const choices = shuffleChoices(answer, dists);
  return { qText, answer, choices, gen, isSA: false };
}

function shuffleChoices(correct, dists) {
  const all = [{ label: correct, correct: true }, ...dists.slice(0, 3).map(d => ({ label: d, correct: false }))];
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all;
}

// ── Main component ──────────────────────────────────────────────────────────
export default function QuestionOfTheDay({ studentId, profile, onBonusAwarded }) {
  // Sydney local date — resets at midnight AEST/AEDT, not UTC midnight.
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" }); // YYYY-MM-DD

  const [state, setState]         = useState("loading"); // loading | unanswered | answered | no_question
  const [question, setQuestion]   = useState(null);      // raw question row
  const [rendered, setRendered]   = useState(null);      // { qText, answer, choices, isSA }
  const [selected, setSelected]   = useState(null);
  const [saInput, setSaInput]     = useState('');
  const [wasCorrect, setWasCorrect] = useState(null);
  const [bonusEarned, setBonusEarned] = useState(0);
  const [justAnswered, setJustAnswered] = useState(false); // true only if answered in this render session

  useEffect(() => {
    if (studentId && profile?.year_group) load();
  }, [studentId, profile?.year_group, profile?.level]);

  async function load() {
    setState("loading");
    try {
      // 1. Check for an existing record for today
      const { data: attempt, error: attemptError } = await supabase
        .from("qotd_attempts")
        .select("*")
        .eq("student_id", studentId)
        .eq("question_date", today)
        .maybeSingle();

      if (attemptError) {
        console.error("QOTD attempt check failed:", attemptError);
        setState("no_question");
        return;
      }

      // Already answered today — keep the result visible
      if (attempt && attempt.correct !== null) {
        setWasCorrect(attempt.correct);
        setBonusEarned(attempt.mmr_bonus || 0);
        if (attempt.question_id) {
          const { data: qRow } = await supabase
            .from("questions")
            .select("*")
            .eq("id", attempt.question_id)
            .maybeSingle();
          if (qRow) {
            setQuestion(qRow);
            setRendered(buildQuestion(qRow));
          }
        }
        setState("answered");
        return;
      }

      // Pending record exists (logged in before, hadn't answered yet) → reload same question
      if (attempt && attempt.question_id) {
        const { data: qRow } = await supabase
          .from("questions")
          .select("*")
          .eq("id", attempt.question_id)
          .eq("status", "published")
          .maybeSingle();
        if (qRow) {
          setQuestion(qRow);
          setRendered(buildQuestion(qRow));
          setState("unanswered");
          return;
        }
        // Question was unpublished/deleted — fall through to pick a new one
      }

      // 2. Get subtopics the student has already attempted
      const { data: coveredRows } = await supabase
        .from("student_results")
        .select("subtopic")
        .eq("student_id", studentId)
        .limit(200);

      const coveredSubtopics = [...new Set((coveredRows || []).map(r => r.subtopic).filter(Boolean))];

      // 3. Prefer attempted subtopics, but never leave the student's eligible year/course scope.
      let candidates = null;

      if (coveredSubtopics.length) {
        let query = supabase
          .from("questions")
          .select("*")
          .eq("status", "published")
          .neq("q_type", "Short answer")
          .in("subtopic", coveredSubtopics)
          .limit(50);
        query = applyQotdEligibility(query, profile);
        if (query) {
          const { data: attemptedSubtopicQuestions } = await query;
          candidates = attemptedSubtopicQuestions;
        }
      }

      // Final fallback: any published question inside the same eligible scope.
      if (!candidates?.length) {
        let fallbackQuery = supabase
          .from("questions")
          .select("*")
          .eq("status", "published")
          .neq("q_type", "Short answer")
          .limit(50);
        fallbackQuery = applyQotdEligibility(fallbackQuery, profile);
        if (fallbackQuery) {
          const { data: fallback } = await fallbackQuery;
          candidates = fallback;
        }
      }

      if (!candidates || !candidates.length) {
        setState("no_question");
        return;
      }

      // 4. Pick deterministically from candidates using studentId + today as seed
      let hash = 0;
      const seed = studentId + today;
      for (let i = 0; i < seed.length; i++) hash = (((hash << 5) - hash) + seed.charCodeAt(i)) | 0;
      const picked = candidates[Math.abs(hash) % candidates.length];

      // 5. Save a pending record immediately so re-login always shows the same question
      await supabase.from("qotd_attempts").upsert({
        student_id:    studentId,
        question_date: today,
        question_id:   picked.id,
        correct:       null,
        mmr_bonus:     0,
      }, { onConflict: "student_id,question_date" });

      setQuestion(picked);
      setRendered(buildQuestion(picked));
      setState("unanswered");
    } catch (err) {
      console.error("QOTD load error", err);
      setState("no_question");
    }
  }

  async function handleAnswer(choice) {
    // MC path
    if (state !== "unanswered" || !rendered) return;
    setSelected(choice.label);
    const correct = choice.correct;
    const bonus   = correct ? QOTD_BONUS : 0;
    setWasCorrect(correct);
    setBonusEarned(bonus);
    setJustAnswered(true);
    setState("answered");

    await supabase.from("qotd_attempts").upsert({
      student_id:    studentId,
      question_date: today,
      question_id:   question?.id || null,
      correct,
      mmr_bonus:     bonus,
      gen:           rendered?.gen || null,
    }, { onConflict: "student_id,question_date" });

    if (correct && onBonusAwarded) onBonusAwarded(bonus);
  }

  async function handleSASubmit() {
    if (state !== "unanswered" || !rendered || !question) return;
    const { correct } = checkAnswer({
      studentAnswer: saInput,
      question:      { ...question, tolerance: question.tolerance ?? 0.01, accepted_alternates: question.accepted_alternates ?? [] },
      gen:           rendered.gen || {},
    });
    const bonus = correct ? QOTD_BONUS : 0;
    setSelected(saInput);
    setWasCorrect(correct);
    setBonusEarned(bonus);
    setJustAnswered(true);
    setState("answered");

    await supabase.from("qotd_attempts").upsert({
      student_id:    studentId,
      question_date: today,
      question_id:   question.id || null,
      correct,
      mmr_bonus:     bonus,
      gen:           rendered?.gen || null,
    }, { onConflict: "student_id,question_date" });

    if (correct && onBonusAwarded) onBonusAwarded(bonus);
  }

  if (state === "loading") {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm animate-pulse">
        <div className="h-4 bg-slate-100 rounded w-1/3 mb-3" />
        <div className="h-3 bg-slate-100 rounded w-2/3" />
      </div>
    );
  }

  if (state === "no_question") {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="flex items-center gap-2 px-5 py-3 border-b border-slate-100">
          <Sparkles size={15} className="text-slate-300" />
          <span className="text-xs font-black uppercase tracking-widest text-slate-400">Question of the Day</span>
        </div>
        <div className="flex items-center gap-3 px-5 py-4">
          <Sparkles size={18} className="text-slate-300 shrink-0" />
          <p className="text-sm text-slate-400 font-medium">
            No challenge available for your year and course yet — check back soon.
          </p>
        </div>
      </div>
    );
  }

  // Show the completed card whether answered this session or a previous one
  if (state === "answered") {
    return (
      <div className={`rounded-2xl shadow-sm overflow-hidden border ${wasCorrect ? "answer-correct bg-emerald-50 border-emerald-200" : "bg-rose-50 border-rose-200"}`}>
        <div className="flex items-center justify-between px-5 py-3 border-b border-inherit">
          <div className="flex items-center gap-2">
            <Sparkles size={15} className={wasCorrect ? "text-emerald-500" : "text-rose-400"} />
            <span className="text-xs font-black uppercase tracking-widest text-slate-500">Question of the Day</span>
          </div>
          <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-600">
            {justAnswered ? "" : "Done today ✓"}
          </span>
        </div>
        <div className="px-5 py-4">
          {/* Question text */}
          <p className="text-sm text-slate-600 font-medium mb-4 leading-relaxed">
            {rendered && renderWithKatex(rendered.qText)}
          </p>
          {question?.visual && <MathVisual visual={question.visual} values={rendered?.gen} className="mb-4" />}
          {/* Verdict */}
          <div className={`flex items-center gap-3 p-3 rounded-xl ${wasCorrect ? "answer-correct-strong bg-emerald-100" : "bg-rose-100"}`}>
            {wasCorrect
              ? <CheckCircle size={20} className="text-emerald-600 shrink-0" />
              : <XCircle    size={20} className="text-rose-500 shrink-0" />
            }
            <div>
              <p className={`font-black text-sm ${wasCorrect ? "text-emerald-800" : "text-rose-800"}`}>
                {wasCorrect ? "Correct!" : "Not quite"}
              </p>
              {!wasCorrect && rendered && (
                <p className="text-xs font-medium text-rose-600 mt-0.5">
                  Answer: {renderWithKatex(rendered.answer.includes("$") ? rendered.answer : `$${rendered.answer}$`)}
                </p>
              )}
            </div>
            {wasCorrect && bonusEarned > 0 && (
              <div className="answer-correct-strong ml-auto flex items-center gap-1 bg-emerald-200 text-emerald-800 px-2.5 py-1 rounded-lg">
                <Zap size={12} className="fill-emerald-700" />
                <span className="text-xs font-black">+{bonusEarned} MMR</span>
              </div>
            )}
          </div>
          {/* All choices / SA answer reveal */}
          {rendered && (
            rendered.isSA ? (
              <div className="flex items-start gap-3 mt-3">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wide w-20 shrink-0 pt-0.5">You typed</span>
                <div className={`flex-1 px-3 py-2 rounded-xl border text-sm font-bold ${
                  wasCorrect ? "answer-correct border-emerald-300 bg-emerald-100 text-emerald-800" : "border-rose-300 bg-rose-100 text-rose-800"
                }`}>
                  {selected
                    ? (() => { try { return <InlineMath>{String(selected)}</InlineMath>; } catch { return <span className="font-mono">{String(selected)}</span>; } })()
                    : <span className="italic text-slate-400">blank</span>
                  }
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 mt-3">
                {rendered.choices.map((c, i) => {
                  const isSelected = selected === c.label;
                  const isCorrect  = c.correct;
                  return (
                    <div key={i} className={`text-sm font-medium px-4 py-3 rounded-xl border transition-all ${
                      isCorrect  ? "answer-correct bg-emerald-100 border-emerald-300 text-emerald-800" :
                      isSelected ? "bg-rose-100 border-rose-300 text-rose-700" :
                                   "bg-white border-slate-200 text-slate-400"
                    }`}>
                      <span className="font-black mr-2 opacity-60">{String.fromCharCode(65 + i)}.</span>
                      {renderOption(c.label)}
                    </div>
                  );
                })}
              </div>
            )
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <Sparkles size={15} className="text-violet-500" />
          <span className="text-xs font-black uppercase tracking-widest text-slate-500">Question of the Day</span>
        </div>
        {question && (
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">
            {question.subtopic} · {question.difficulty}
          </span>
        )}
      </div>

      {/* Body */}
      <div className="px-5 py-4">
        {state === "unanswered" && rendered && (
          <>
            <div className="text-slate-800 text-sm leading-relaxed mb-4">
              {renderWithKatex(rendered.qText)}
            </div>
            {question?.visual && <MathVisual visual={question.visual} values={rendered.gen} className="mb-4" />}
            {rendered.isSA ? (
              <div className="space-y-2">
                <MathAnswerInput
                  value={saInput}
                  onChange={setSaInput}
                  onSubmit={handleSASubmit}
                  placeholder="Type your answer…"
                />
                <button
                  onClick={handleSASubmit}
                  className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-black rounded-xl transition-all text-sm"
                >
                  Check Answer
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {rendered.choices.map((c, i) => (
                  <button
                    key={i}
                    onClick={() => handleAnswer(c)}
                    className="text-left text-sm font-medium px-4 py-3 rounded-xl border border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50 transition-all text-slate-700"
                  >
                    <span className="font-black text-slate-400 mr-2">{String.fromCharCode(65 + i)}.</span>
                    {renderOption(c.label)}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
