import { useState, useEffect, useRef, useCallback } from "react";
import { supabase } from "./supabaseClient";
import { Trophy, Clock, ChevronLeft, ChevronRight, AlertTriangle, PlayCircle, CheckCircle, XCircle, Search, X } from "lucide-react";
import { InlineMath, BlockMath } from "react-katex";
import { checkAnswer } from "./lib/checkAnswer.js";
import { evalFormula } from "./lib/evalFormula.js";
import { renderQuestionTemplate as sharedRenderQuestionTemplate, renderOption as sharedRenderOption } from "./lib/mathRender.jsx";
import MathAnswerInput from "./ui/MathAnswerInput.jsx";
import MathVisual from "./ui/MathVisual.jsx";

// ── Constants ─────────────────────────────────────────────────────────────────
const DIFF_WEIGHTS = {
  "Working towards": 50,
  "Basic":           100,
  "Consolidating":   250,
  "Mastered":        500,
};
const DIFF_ORDER = ["Working towards", "Basic", "Consolidating", "Mastered"];

// ── LaTeX helpers (mirrors FreePractice.jsx — keep in sync) ──────────────────
/** Normalise double-escaped backslashes stored in the DB (\\sin → \sin). */
function normalizeMath(s) {
  return String(s).replace(/\\\\([a-zA-Z{}[\]()^_|. ])/g, "\\$1").replace(/\\\\/g, "\\");
}
/** Convert LaTeX text-mode special-character escapes to plain characters.
 *  Applied to plain-text segments only (not math content sent to KaTeX). */
function unescapeLatexText(s) {
  return s
    .replace(/\\%/g,  '%')
    .replace(/\\\$/g, '$')
    .replace(/\\&/g,  '&')
    .replace(/\\#/g,  '#')
    .replace(/\\\{/g, '{')
    .replace(/\\\}/g, '}');
}
/**
 * Convert JS Math.xxx() calls to LaTeX equivalents.
 * See FreePractice.jsx jsCallsToLatex for the full root-cause explanation.
 */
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
  // renderError: suppress red KaTeX errors and log so broken question data can be found
  const onError = (err) => {
    console.warn('[KaTeX] renderOption failed — bad formula in DB:', JSON.stringify(s), '—', err.message);
    return <span className="font-mono text-xs text-slate-500">{s}</span>;
  };
  if (s.includes("$")) {
    const parts = s.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g);
    return parts.map((p, i) => {
      if (p.startsWith("$$") && p.endsWith("$$")) {
        return <BlockMath key={i} renderError={onError}>{p.slice(2, -2)}</BlockMath>;
      }
      if (p.startsWith("$") && p.endsWith("$")) {
        return <InlineMath key={i} renderError={onError}>{p.slice(1, -1)}</InlineMath>;
      }
      return <span key={i}>{p}</span>;
    });
  }
  return <InlineMath renderError={onError}>{s}</InlineMath>;
}

function renderQuestionTemplate(template, gen) {
  if (sharedRenderQuestionTemplate) return sharedRenderQuestionTemplate(template, gen);
  if (!template) return null;
  // Normalise double-backslashes from the DB before parsing (same as FreePractice)
  const normalized = normalizeMath(template);
  const segments = [];
  const mathRe = /(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g;
  let last = 0;
  for (const m of normalized.matchAll(mathRe)) {
    if (m.index > last) segments.push({ type: "text", s: normalized.slice(last, m.index) });
    const raw = m[0], isBlock = raw.startsWith("$$");
    const inner = isBlock ? raw.slice(2, -2) : raw.slice(1, -1);
    segments.push({ type: isBlock ? "block" : "inline", s: inner });
    last = m.index + raw.length;
  }
  if (last < normalized.length) segments.push({ type: "text", s: normalized.slice(last) });

  return segments.flatMap((seg, si) => {
    if (seg.type === "text") {
      return seg.s.split(/\{\{(\w+)\}\}/g).flatMap((part, pi) => {
        if (gen[part] !== undefined)
          return [<span key={`${si}-${pi}`} className="text-blue-600 font-black">{gen[part]}</span>];
        // Detect multi-letter \cmd sequences outside $…$ (e.g. \ge, \leq) → InlineMath
        if (/\\\w{2,}/.test(part)) {
          const cmdParts = part.split(/(\\\w+(?:\{[^{}]*\})*)/g);
          if (cmdParts.length > 1) {
            return cmdParts.map((p, ci) =>
              /^\\\w/.test(p)
                ? (() => { try { return <InlineMath key={`${si}-${pi}-c${ci}`}>{p}</InlineMath>; } catch { return <span key={`${si}-${pi}-c${ci}`}>{p}</span>; } })()
                : <span key={`${si}-${pi}-c${ci}`}>{unescapeLatexText(p)}</span>
            );
          }
        }
        return [<span key={`${si}-${pi}`}>{unescapeLatexText(part)}</span>];
      });
    }
    const substituted = seg.s.replace(/\{\{(\w+)\}\}/g, (_, v) => gen[v] ?? v);
    return seg.type === "block"
      ? [<div key={si} className="my-2 text-center"><BlockMath>{substituted}</BlockMath></div>]
      : [<InlineMath key={si}>{substituted}</InlineMath>];
  });
}

function generateVars(varDefs) {
  const gen = {};
  varDefs.forEach(v => {
    const mn = parseFloat(v.min), mx = parseFloat(v.max), st = parseFloat(v.step);
    const steps = Math.floor((mx - mn) / st);
    gen[v.name] = mn + Math.floor(Math.random() * (steps + 1)) * st;
  });
  return gen;
}

/** Round a number to n significant figures. Leaves non-numeric values untouched. */
function roundToSigFigs(value, n = 3) {
  if (typeof value !== 'number' || !isFinite(value) || value === 0) return value;
  const magnitude = Math.floor(Math.log10(Math.abs(value)));
  const factor    = Math.pow(10, n - 1 - magnitude);
  return Math.round(value * factor) / factor;
}

function formatTime(secs) {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function prepareQuestions(raw) {
  return raw.map(q => {
    const gen     = generateVars(q.vars || []);
    const sf      = q.sig_figs || 3;
    const correct = roundToSigFigs(evalFormula(q.logic, gen), sf);

    if (q.q_type === 'Short answer') {
      return { ...q, gen, correct };
    }

    const distractors = (q.dists || []).map(d => roundToSigFigs(evalFormula(d.formula, gen), sf));
    const allOptions  = [...new Set([correct, ...distractors])].sort(() => Math.random() - 0.5);
    return { ...q, gen, correct, allOptions };
  });
}

// ── Main component ────────────────────────────────────────────────────────────
export default function StudentQuiz({
  onComplete,
  studentId,
  durationSeconds        = 600,
  paperId                = null,
  topicsOverride         = null,   // string[] — specific subtopics restricted to this student
  sharedQuestionIds      = null,   // string[] — pre-selected IDs for shared-DNA (same year, no topic override)
  yearGroup              = null,   // string   — used to filter by year when no topic/shared override
  difficultyDistribution = null,   // object   — { difficulty: count } from exam preset
}) {
  const [questions,    setQuestions]    = useState([]);
  const [paperName,    setPaperName]    = useState(null);
  const [answers,      setAnswers]      = useState({});    // { index: selectedOption }
  const [currentIndex, setCurrentIndex] = useState(0);
  const [timeLeft,     setTimeLeft]     = useState(durationSeconds);
  // phases: loading → intro → exam → confirm → saving → result
  const [phase,        setPhase]        = useState("loading");
  const [error,        setError]        = useState(null);
  const [score,        setScore]        = useState(null);
  const [reviewMode,   setReviewMode]   = useState(false);
  const [reviewFilter, setReviewFilter] = useState("all"); // "all" | "wrong" | "right"
  const [exitConfirm,  setExitConfirm]  = useState(false);

  const timerRef     = useRef(null);
  const answersRef   = useRef({});
  const questionsRef = useRef([]);
  const hasSavedRef  = useRef(false);

  // Keep refs in sync
  useEffect(() => { answersRef.current   = answers;   }, [answers]);
  useEffect(() => { questionsRef.current = questions; }, [questions]);

  // ── Load questions ────────────────────────────────────────────────────────
  useEffect(() => {
    async function load() {
      let raw = [];

      if (paperId) {
        // Load specific paper → fetch those question IDs
        const { data: paper } = await supabase
          .from("exam_papers")
          .select("name, question_ids")
          .eq("id", paperId)
          .single();

        if (paper) {
          setPaperName(paper.name);
          const { data: qs } = await supabase
            .from("questions")
            .select("*")
            .in("id", paper.question_ids);
          // Shuffle so paper questions come in a different order each attempt
          raw = (qs || []).sort(() => Math.random() - 0.5);
        }
      } else if (sharedQuestionIds && sharedQuestionIds.length > 0) {
        // Shared DNA: same question templates as classmates in the same year,
        // but generateVars() will produce different variable values for each student
        const { data: qs } = await supabase
          .from("questions")
          .select("*")
          .in("id", sharedQuestionIds);
        raw = (qs || []).sort(() => Math.random() - 0.5);
      } else if (difficultyDistribution && Object.values(difficultyDistribution).some(n => n > 0)) {
        // Difficulty-distributed: fetch enough questions per difficulty level and pick N of each
        let baseQuery = supabase.from("questions").select("*").eq("status", "published");
        if (topicsOverride && topicsOverride.length > 0) baseQuery = baseQuery.in("subtopic", topicsOverride);
        else if (yearGroup) baseQuery = baseQuery.eq("year", yearGroup);
        const { data: pool } = await baseQuery.limit(300);

        // Group by difficulty
        const byDiff = {};
        (pool || []).forEach(q => {
          const d = q.difficulty || "Basic";
          if (!byDiff[d]) byDiff[d] = [];
          byDiff[d].push(q);
        });
        // Shuffle each bucket then pick the requested count
        raw = [];
        for (const [diff, count] of Object.entries(difficultyDistribution)) {
          if (!count || count <= 0) continue;
          const bucket = (byDiff[diff] || []).sort(() => Math.random() - 0.5);
          raw.push(...bucket.slice(0, count));
        }
        raw = raw.sort(() => Math.random() - 0.5); // final shuffle across difficulties
      } else if (topicsOverride && topicsOverride.length > 0) {
        // Topic-filtered: only subtopics the tutor assigned to this student
        const { data: qs } = await supabase
          .from("questions")
          .select("*")
          .eq("status", "published")
          .in("subtopic", topicsOverride)
          .limit(50);
        const pool = qs || [];
        raw = pool.sort(() => Math.random() - 0.5).slice(0, 5);
      } else if (yearGroup) {
        // Year-filtered: all published questions from this student's year
        const { data: qs } = await supabase
          .from("questions")
          .select("*")
          .eq("status", "published")
          .eq("year", yearGroup)
          .limit(50);
        const pool = qs || [];
        raw = pool.sort(() => Math.random() - 0.5).slice(0, 5);
      } else {
        // Fallback: random published questions across all years
        const { data: qs } = await supabase
          .from("questions")
          .select("*")
          .eq("status", "published")
          .limit(50);
        const pool = qs || [];
        raw = pool.sort(() => Math.random() - 0.5).slice(0, 5);
      }

      if (raw.length > 0) {
        setQuestions(prepareQuestions(raw));
        setPhase("intro"); // ← show intro screen before timer starts
      } else {
        setScore(0);
        setPhase("result");
      }
    }
    load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Timer — only starts when phase === "exam" ─────────────────────────────
  useEffect(() => {
    if (phase !== "exam") return;
    timerRef.current = setInterval(() => {
      setTimeLeft(t => {
        if (t <= 1) {
          clearInterval(timerRef.current);
          submitExam();
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => clearInterval(timerRef.current);
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Submit exam ───────────────────────────────────────────────────────────
  const submitExam = useCallback(() => {
    if (hasSavedRef.current) return;
    hasSavedRef.current = true;
    clearInterval(timerRef.current);
    setPhase("saving");
    saveResults(questionsRef.current, answersRef.current);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function saveResults(qs, currentAnswers) {
    let correct = 0;
    const resultRows = qs.map((q, i) => {
      const selected  = currentAnswers[i];
      const { correct: isCorrect } = checkAnswer({
        studentAnswer: selected ?? '',
        question:      q,
        gen:           q.gen || {},
      });
      if (isCorrect) correct++;
      return {
        student_id:     studentId,
        question_id:    String(q.id),
        topic:          q.topic,
        subtopic:       q.subtopic,
        difficulty:     q.difficulty,
        score:          isCorrect ? 1 : 0,
        total:          1,
        year_group:     yearGroup ?? null,
        source:         'exam',
        student_answer: selected !== undefined && selected !== null ? String(selected) : null,
        gen:            q.gen ?? null,
      };
    });

    if (resultRows.length > 0) {
      const { error: insertErr } = await supabase.from("student_results").insert(resultRows);
      if (insertErr) {
        console.error("StudentQuiz: failed to save results", insertErr);
        setPhase("error");
        setError("Failed to save your results. Please try again.");
        return;
      }
    }

    // Update topic_mastery
    const bySubtopic = {};
    qs.forEach((q, i) => {
      const { correct: isCorrect } = checkAnswer({
        studentAnswer: currentAnswers[i] ?? '',
        question:      q,
        gen:           q.gen || {},
      });
      if (!bySubtopic[q.subtopic]) {
        bySubtopic[q.subtopic] = { topic: q.topic, subtopic: q.subtopic, difficulty: q.difficulty, correct: 0, attempted: 0 };
      }
      bySubtopic[q.subtopic].correct   += isCorrect ? 1 : 0;
      bySubtopic[q.subtopic].attempted += 1;
      const prev = bySubtopic[q.subtopic].difficulty;
      if (DIFF_ORDER.indexOf(q.difficulty) > DIFF_ORDER.indexOf(prev))
        bySubtopic[q.subtopic].difficulty = q.difficulty;
    });

    for (const data of Object.values(bySubtopic)) {
      const { data: existing } = await supabase
        .from("topic_mastery")
        .select("correct_count, attempted_count")
        .eq("student_id", studentId)
        .eq("subtopic", data.subtopic)
        .single();

      const newCorrect   = (existing?.correct_count   || 0) + data.correct;
      const newAttempted = (existing?.attempted_count || 0) + data.attempted;
      const accuracy     = newCorrect / newAttempted;

      let mastery_level = "Novice";
      if      (newAttempted >= 20 && accuracy >= 0.90) mastery_level = "Master";
      else if (newAttempted >= 10 && accuracy >= 0.75) mastery_level = "Scholar";
      else if (newAttempted >=  5 && accuracy >= 0.60) mastery_level = "Apprentice";

      const weight     = DIFF_WEIGHTS[data.difficulty] || 100;
      const confidence = Math.min(1, newAttempted / 20);
      const points     = Math.round(accuracy * weight * confidence);

      const { error: masteryErr } = await supabase.from("topic_mastery").upsert({
        student_id:      studentId,
        topic:           data.topic,
        subtopic:        data.subtopic,
        year_group:      yearGroup ?? null,
        correct_count:   newCorrect,
        attempted_count: newAttempted,
        points,
        mastery_level,
        last_practiced:  new Date().toISOString(),
      }, { onConflict: "student_id,subtopic" });
      if (masteryErr) {
        console.error("StudentQuiz: failed to save mastery", masteryErr);
        setPhase("error");
        setError("Failed to save your progress. Please try again.");
        return;
      }
    }

    setScore(correct);
    setPhase("result");
  }

  function isAnswered(q, ans) {
    if (ans === undefined || ans === null) return false;
    if (q.q_type === 'Short answer') return String(ans).trim() !== '';
    return true;
  }

  function handleSubmitClick() {
    const unanswered = questions.filter((q, i) => !isAnswered(q, answers[i])).length;
    if (unanswered > 0) {
      setPhase("confirm");
    } else {
      submitExam();
    }
  }

  // ── Loading ───────────────────────────────────────────────────────────────
  if (phase === "loading") {
    return (
      <div className="flex items-center justify-center h-full text-slate-400 font-medium">
        Loading exam…
      </div>
    );
  }

  // ── Saving ────────────────────────────────────────────────────────────────
  if (phase === "saving") {
    return (
      <div className="flex items-center justify-center h-full text-slate-400 font-medium">
        Saving results…
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4 p-8 text-center">
        <div className="text-rose-500 font-semibold text-lg">Save failed</div>
        <div className="text-slate-600 text-sm">{error || "An error occurred saving your results."}</div>
        <button
          onClick={() => { hasSavedRef.current = false; setPhase("saving"); saveResults(questionsRef.current, answersRef.current); }}
          className="px-4 py-2 bg-rose-500 text-white rounded-lg text-sm font-medium hover:bg-rose-600"
        >
          Retry
        </button>
      </div>
    );
  }

  // ── Intro screen — timer hasn't started yet ───────────────────────────────
  if (phase === "intro") {
    const mins = Math.round(durationSeconds / 60);
    return (
      <div className="flex items-center justify-center h-full bg-slate-900 p-6">
        <div className="text-center max-w-md w-full">
          {/* Icon */}
          <div className="w-20 h-20 bg-red-600 rounded-3xl flex items-center justify-center mx-auto mb-8 shadow-2xl shadow-red-900/50">
            <Trophy size={36} className="text-white" />
          </div>

          {/* Title */}
          <h1 className="text-3xl font-black text-white mb-2">
            {paperName || "Live Exam"}
          </h1>
          <p className="text-slate-400 font-medium mb-8">
            Your instructor has started a live exam for your session.
          </p>

          {/* Stats pills */}
          <div className="flex items-center justify-center gap-3 mb-10">
            <div className="flex items-center gap-2 px-4 py-2.5 bg-slate-800 rounded-2xl">
              <Clock size={15} className="text-blue-400" />
              <span className="font-black text-white text-sm">{mins} minutes</span>
            </div>
            <div className="flex items-center gap-2 px-4 py-2.5 bg-slate-800 rounded-2xl">
              <Trophy size={15} className="text-amber-400" />
              <span className="font-black text-white text-sm">{questions.length} questions</span>
            </div>
          </div>

          {/* Rules */}
          <div className="text-left bg-slate-800 rounded-2xl p-5 mb-8 space-y-2.5">
            {[
              "Answer all questions — unanswered questions count as incorrect.",
              "You can navigate freely between questions at any time.",
              "No right or wrong feedback will be shown during the exam.",
              "Your score is revealed only at the end.",
              "The timer starts the moment you press Begin.",
            ].map((rule, i) => (
              <div key={i} className="flex items-start gap-3">
                <span className="w-5 h-5 rounded-full bg-slate-700 text-slate-400 flex items-center justify-center text-[10px] font-black shrink-0 mt-0.5">{i + 1}</span>
                <p className="text-sm text-slate-300 font-medium">{rule}</p>
              </div>
            ))}
          </div>

          {/* Begin button */}
          <button
            onClick={() => { setTimeLeft(durationSeconds); setPhase("exam"); }}
            className="w-full py-5 bg-red-600 hover:bg-red-700 text-white font-black text-xl rounded-2xl flex items-center justify-center gap-3 transition-all shadow-2xl shadow-red-900/40 active:scale-[0.98]"
          >
            <PlayCircle size={26} /> Begin Exam
          </button>
          <p className="text-xs text-slate-500 font-medium mt-4">
            Take a moment to get ready — the clock won't start until you tap Begin.
          </p>
        </div>
      </div>
    );
  }

  // ── Result screen ─────────────────────────────────────────────────────────
  if (phase === "result" && !reviewMode) {
    const total   = questions.length || 5;
    const pct     = total > 0 ? Math.round((score / total) * 100) : 0;
    const message = pct >= 80 ? "Excellent work! 🎉"
                  : pct >= 60 ? "Good effort — keep practising!"
                  : "Keep going — every attempt builds skill.";
    return (
      <div className="flex items-center justify-center h-full bg-slate-50 p-6">
        <div className="bg-white rounded-3xl border border-slate-200 shadow-xl p-10 text-center max-w-md w-full">
          <div className="w-20 h-20 bg-amber-100 rounded-full flex items-center justify-center mx-auto mb-6">
            <Trophy size={40} className="text-amber-500" />
          </div>
          <h2 className="text-3xl font-black text-slate-900 mb-3">Exam Complete</h2>
          {paperName && (
            <p className="text-sm text-slate-400 font-medium mb-3">{paperName}</p>
          )}
          <div className="text-6xl font-black text-blue-600 mb-2">
            {score}<span className="text-3xl text-slate-400 font-bold">/{total}</span>
          </div>
          <p className="text-slate-500 font-medium mb-8">{message}</p>
          <div className="space-y-3">
            {questions.length > 0 && (
              <button
                onClick={() => { setReviewMode(true); setReviewFilter("all"); }}
                className="w-full py-4 bg-blue-600 text-white font-black rounded-2xl hover:bg-blue-700 transition-all flex items-center justify-center gap-2"
              >
                <Search size={18} /> Review My Answers
              </button>
            )}
            <button
              onClick={onComplete}
              className="w-full py-4 bg-slate-100 text-slate-700 font-black rounded-2xl hover:bg-slate-200 transition-all"
            >
              Return to Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Review screen ─────────────────────────────────────────────────────────
  if (phase === "result" && reviewMode) {
    const total    = questions.length;
    const wrongIdxs  = questions.map((q, i) => {
      const chosen = answers[i];
      if (!isAnswered(q, chosen)) return false; // unanswered, not "wrong"
      const { correct: isCorrect } = checkAnswer({ studentAnswer: chosen, question: q, gen: q.gen || {} });
      return !isCorrect;
    });

    const filtered = questions.map((q, i) => ({ q, i, chosen: answers[i] })).filter(({ q, i }) => {
      if (reviewFilter === "wrong") return wrongIdxs[i];
      if (reviewFilter === "right") return !wrongIdxs[i] && isAnswered(q, answers[i]);
      return true;
    });

    return (
      <div className="min-h-full bg-slate-50">
        {/* Header */}
        <div className="sticky top-0 bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between z-10 shadow-sm">
          <div className="flex items-center gap-4">
            <button
              onClick={() => setReviewMode(false)}
              className="flex items-center gap-2 text-slate-500 hover:text-slate-900 font-bold text-sm transition-colors"
            >
              <ChevronLeft size={18} /> Back to results
            </button>
            <span className="text-slate-300">|</span>
            <span className="font-black text-slate-900">{paperName || "Exam Review"}</span>
            <span className="text-sm text-slate-500 font-medium">{score}/{total} correct</span>
          </div>
          {/* Filter pills */}
          <div className="flex gap-2">
            {[["all","All"], ["wrong","❌ Wrong"], ["right","✅ Right"]].map(([v, label]) => (
              <button
                key={v}
                onClick={() => setReviewFilter(v)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border ${
                  reviewFilter === v
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Question list */}
        <div className="max-w-2xl mx-auto px-4 py-8 space-y-6">
          {filtered.map(({ q, i, chosen }) => {
            const unanswered  = !isAnswered(q, chosen);
            const { correct: isCorrect } = unanswered
              ? { correct: false }
              : checkAnswer({ studentAnswer: chosen, question: q, gen: q.gen || {} });
            const isSA = q.q_type === 'Short answer';

            return (
              <div
                key={i}
                className={`bg-white rounded-3xl border-2 p-6 shadow-sm ${
                  unanswered ? "border-slate-200"
                  : isCorrect  ? "answer-correct border-emerald-200"
                  : "border-rose-200"
                }`}
              >
                {/* Question header */}
                <div className="flex items-start gap-3 mb-5">
                  <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 font-black text-sm ${
                    unanswered ? "bg-slate-100 text-slate-400"
                    : isCorrect  ? "answer-correct bg-emerald-100 text-emerald-600"
                    : "bg-rose-100 text-rose-600"
                  }`}>
                    {unanswered ? "–" : isCorrect ? <CheckCircle size={16} /> : <XCircle size={16} />}
                  </div>
                  <div className="flex-1">
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">
                      Q{i + 1} · {q.subtopic}{isSA ? ' · Short answer' : ''}
                    </p>
                    <div className="font-bold text-slate-900 text-base leading-snug">
                      {renderQuestionTemplate(q.template, q.gen || {})}
                    </div>
                    {q.visual && <MathVisual visual={q.visual} values={q.gen || {}} className="mt-3" />}
                  </div>
                </div>

                {isSA ? (
                  /* ── Short-answer review ── */
                  <div className="space-y-3">
                    <div className="flex items-start gap-3">
                      <span className="text-xs font-bold text-slate-400 uppercase tracking-wide w-24 shrink-0 pt-0.5">Your answer</span>
                      <div className={`flex-1 px-4 py-2.5 rounded-2xl border-2 text-sm font-bold ${
                        unanswered    ? "border-slate-100 bg-slate-50 text-slate-400 italic"
                        : isCorrect   ? "answer-correct border-emerald-300 bg-emerald-50 text-emerald-800"
                        : "border-rose-300 bg-rose-50 text-rose-800"
                      }`}>
                        {unanswered
                          ? "Not answered"
                          : (() => { const s = normalizeMath(String(chosen)); try { return <InlineMath>{s}</InlineMath>; } catch { return <span className="font-mono">{s}</span>; } })()
                        }
                        {!unanswered && (isCorrect
                          ? <CheckCircle size={14} className="inline ml-2 text-emerald-600" />
                          : <XCircle    size={14} className="inline ml-2 text-rose-500" />
                        )}
                      </div>
                    </div>
                    {!isCorrect && (
                      <div className="flex items-start gap-3">
                        <span className="text-xs font-bold text-slate-400 uppercase tracking-wide w-24 shrink-0 pt-0.5">Correct</span>
                        <div className="answer-correct flex-1 px-4 py-2.5 rounded-2xl border-2 border-emerald-200 bg-emerald-50 text-emerald-800 text-sm font-bold">
                          {(() => { const s = normalizeMath(String(q.correct)); try { return <InlineMath>{s}</InlineMath>; } catch { return <span className="font-mono">{s}</span>; } })()}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  /* ── MC review — unchanged ── */
                  <div className="grid gap-2">
                    {(q.allOptions || []).map((opt, oi) => {
                      const wasChosen    = chosen !== undefined && String(chosen) === String(opt);
                      const isOptCorrect = String(opt) === String(q.correct);
                      const chosenWrong  = wasChosen && !isOptCorrect;

                      let cls = "border-slate-100 bg-slate-50 text-slate-500";
                      if (wasChosen && isOptCorrect) cls = "answer-correct border-emerald-400 bg-emerald-50 text-emerald-800 font-black";
                      if (chosenWrong)               cls = "border-rose-400 bg-rose-50 text-rose-800 font-black";

                      return (
                        <div
                          key={oi}
                          className={`px-4 py-3 rounded-2xl border-2 text-sm flex items-center justify-between transition-all ${cls}`}
                        >
                          <div className="flex items-center gap-3">
                            <span className="w-5 h-5 rounded-md bg-white/60 flex items-center justify-center text-xs font-black shrink-0 border border-current/20">
                              {oi + 1}
                            </span>
                            {renderOption(opt)}
                          </div>
                          {wasChosen && isOptCorrect && <CheckCircle size={16} className="text-emerald-600 shrink-0" />}
                          {chosenWrong               && <XCircle    size={16} className="text-rose-500 shrink-0" />}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Footer nudges */}
                {!isCorrect && !unanswered && !isSA && (
                  <p className="mt-3 text-xs text-slate-400 font-medium italic">
                    Look at the options again — can you work out which one is correct?
                  </p>
                )}
                {unanswered && (
                  <p className="mt-3 text-xs text-slate-400 font-medium italic">
                    This question was left unanswered.
                  </p>
                )}
              </div>
            );
          })}

          {filtered.length === 0 && (
            <div className="text-center py-16 text-slate-400 font-medium">
              No questions in this filter.
            </div>
          )}

          <button
            onClick={onComplete}
            className="w-full py-4 bg-slate-900 text-white font-black rounded-2xl hover:bg-slate-800 transition-all mt-4"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  // ── Confirm submit (unanswered questions) ─────────────────────────────────
  if (phase === "confirm") {
    const unanswered = questions.filter((q, i) => !isAnswered(q, answers[i])).length;
    return (
      <div className="flex items-center justify-center h-full bg-slate-50 p-6">
        <div className="bg-white rounded-3xl border border-slate-200 shadow-xl p-10 text-center max-w-md w-full">
          <div className="w-16 h-16 bg-amber-100 rounded-full flex items-center justify-center mx-auto mb-6">
            <AlertTriangle size={32} className="text-amber-500" />
          </div>
          <h2 className="text-2xl font-black text-slate-900 mb-3">Submit exam?</h2>
          <p className="text-slate-500 font-medium mb-2">
            You have <span className="font-black text-amber-600">{unanswered} unanswered {unanswered === 1 ? "question" : "questions"}</span>.
          </p>
          <p className="text-slate-400 text-sm font-medium mb-8">
            Unanswered questions count as incorrect.
          </p>
          <div className="flex gap-3">
            <button
              onClick={() => setPhase("exam")}
              className="flex-1 py-3 bg-slate-100 text-slate-700 font-black rounded-2xl hover:bg-slate-200 transition-all"
            >
              Go back
            </button>
            <button
              onClick={submitExam}
              className="flex-1 py-3 bg-rose-600 text-white font-black rounded-2xl hover:bg-rose-700 transition-all"
            >
              Submit anyway
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Exam UI ───────────────────────────────────────────────────────────────
  const currentQ      = questions[currentIndex];
  const answeredCount = questions.filter((q, i) => isAnswered(q, answers[i])).length;
  const isLowTime     = timeLeft <= 60;

  return (
    <div className="flex flex-col h-full bg-slate-50 relative">

      {/* ── Exit confirmation overlay ── */}
      {exitConfirm && (
        <div className="absolute inset-0 bg-black/60 flex items-center justify-center z-50 p-6">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-xl p-10 text-center max-w-sm w-full">
            <div className="w-16 h-16 bg-rose-100 rounded-full flex items-center justify-center mx-auto mb-6">
              <X size={32} className="text-rose-500" />
            </div>
            <h2 className="text-2xl font-black text-slate-900 mb-3">Exit exam?</h2>
            <p className="text-slate-500 font-medium mb-8">
              Your progress will <span className="font-black text-rose-600">not be saved</span>. All answers will be lost.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setExitConfirm(false)}
                className="flex-1 py-3 bg-slate-100 text-slate-700 font-black rounded-2xl hover:bg-slate-200 transition-all"
              >
                Keep going
              </button>
              <button
                onClick={onComplete}
                className="flex-1 py-3 bg-rose-600 text-white font-black rounded-2xl hover:bg-rose-700 transition-all"
              >
                Exit anyway
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Top bar: question dots + timer ── */}
      <div className="shrink-0 bg-white border-b border-slate-200 px-5 py-3 flex items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-2 flex-wrap">
          {questions.map((_, i) => (
            <button
              key={i}
              onClick={() => setCurrentIndex(i)}
              title={`Question ${i + 1}`}
              className={`w-9 h-9 rounded-xl font-black text-sm transition-all ${
                i === currentIndex
                  ? "bg-blue-600 text-white shadow-sm shadow-blue-200"
                  : answers[i] !== undefined
                  ? "bg-emerald-100 text-emerald-700 border border-emerald-200"
                  : "bg-slate-100 text-slate-400 hover:bg-slate-200"
              }`}
            >
              {i + 1}
            </button>
          ))}
          <span className="text-xs text-slate-400 font-medium ml-1 hidden sm:block">
            {answeredCount}/{questions.length} answered
          </span>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={() => setExitConfirm(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-500 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 transition-all"
            title="Exit exam"
          >
            <X size={13} /> Exit
          </button>
          <div className={`flex items-center gap-2 px-4 py-2 rounded-xl font-black text-lg tabular-nums ${
            isLowTime ? "bg-rose-50 text-rose-600 border border-rose-200" : "bg-slate-100 text-slate-700"
          }`}>
            <Clock size={15} className={isLowTime ? "animate-pulse" : ""} />
            {formatTime(timeLeft)}
          </div>
        </div>
      </div>

      {/* ── Question area ── */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto px-5 py-8">

          {/* Badges */}
          <div className="flex items-center gap-2 mb-5 flex-wrap">
            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 bg-slate-100 px-2.5 py-1 rounded-full">
              {currentQ.topic}
            </span>
            <span className="text-[10px] font-black uppercase tracking-widest text-blue-500 bg-blue-50 px-2.5 py-1 rounded-full">
              {currentQ.subtopic}
            </span>
            <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 bg-slate-100 px-2.5 py-1 rounded-full ml-auto">
              {currentQ.difficulty}
            </span>
          </div>

          {/* Question card */}
          <div className="bg-white rounded-3xl border border-slate-200 p-8 shadow-sm mb-6">
            <p className="text-xs font-black uppercase tracking-widest text-slate-400 mb-4">
              Question {currentIndex + 1}
            </p>
            <div className="text-xl md:text-2xl font-bold text-slate-800 leading-relaxed mb-8">
              {renderQuestionTemplate(currentQ.template, currentQ.gen)}
            </div>
            {currentQ.visual && <MathVisual visual={currentQ.visual} values={currentQ.gen} className="mb-8" />}

            {currentQ.q_type === 'Short answer' ? (
              <MathAnswerInput
                value={answers[currentIndex] ?? ''}
                onChange={(latex) => setAnswers(prev => ({ ...prev, [currentIndex]: latex }))}
                onSubmit={() => {
                  if (currentIndex < questions.length - 1) {
                    setCurrentIndex(i => i + 1);
                  }
                }}
                placeholder="Type your answer…"
              />
            ) : (
              <div className="grid gap-3">
                {(currentQ.allOptions || []).map((opt, i) => {
                  const isSelected = answers[currentIndex] === opt;
                  return (
                    <button
                      key={i}
                      onClick={() => setAnswers(prev => ({ ...prev, [currentIndex]: opt }))}
                      className={`p-5 rounded-2xl border-2 text-left font-bold transition-all ${
                        isSelected
                          ? "border-blue-600 bg-blue-50 text-blue-800 shadow-sm"
                          : "border-slate-100 hover:border-slate-300 text-slate-600 bg-white"
                      }`}
                    >
                      {renderOption(opt)}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Nav + Submit */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => setCurrentIndex(i => Math.max(0, i - 1))}
              disabled={currentIndex === 0}
              className="flex items-center gap-2 px-5 py-3 bg-white border border-slate-200 rounded-2xl font-bold text-slate-600 hover:border-slate-400 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
            >
              <ChevronLeft size={16} /> Prev
            </button>

            {currentIndex < questions.length - 1 && (
              <button
                onClick={() => setCurrentIndex(i => Math.min(questions.length - 1, i + 1))}
                className="flex items-center gap-2 px-5 py-3 bg-white border border-slate-200 rounded-2xl font-bold text-slate-600 hover:border-slate-400 transition-all"
              >
                Next <ChevronRight size={16} />
              </button>
            )}

            <button
              onClick={handleSubmitClick}
              className="ml-auto px-8 py-3 bg-slate-900 text-white font-black rounded-2xl hover:bg-slate-800 shadow-lg transition-all"
            >
              Submit Exam
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
