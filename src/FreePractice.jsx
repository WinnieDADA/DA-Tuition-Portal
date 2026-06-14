import { useState, useEffect, useRef } from "react";
import { supabase } from "./supabaseClient";
import {
  ChevronLeft, ChevronRight, ChevronDown, CheckCircle, XCircle, Check,
  BookOpen, Shuffle, Trophy, Zap, Target, Lightbulb, X, Clock, Bookmark, BookmarkCheck, Search,
} from "lucide-react";
import { useToast } from "./ui/Toast";
import { InlineMath, BlockMath } from "react-katex";
import { checkAnswer } from "./lib/checkAnswer.js";
import { evalFormula } from "./lib/evalFormula.js";
import { renderQuestionTemplate as sharedRenderQuestionTemplate, renderOption as sharedRenderOption } from "./lib/mathRender.jsx";
import MathAnswerInput from "./ui/MathAnswerInput.jsx";
import MathVisual from "./ui/MathVisual.jsx";

// ── Shared helpers (mirrors StudentQuiz) ──────────────────────────────────────
const DIFF_WEIGHTS = {
  "Working towards": 50,
  "Basic":           100,
  "Consolidating":   250,
  "Mastered":        500,
};
const DIFF_ORDER = ["Working towards", "Basic", "Consolidating", "Mastered"];


/**
 * Normalise double-escaped backslashes that get stored in the DB (\\sin → \sin etc.)
 * Must be applied to LaTeX content *before* passing to KaTeX.
 */
function normalizeMath(s) {
  return String(s).replace(/\\\\([a-zA-Z{}[\]()^_|. ])/g, "\\$1").replace(/\\\\/g, "\\");
}
/** Convert LaTeX text-mode special-character escapes to plain characters. */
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
 * Convert any JavaScript Math.xxx() calls to LaTeX equivalents.
 *
 * ROOT CAUSE NOTE: Distractor formulas stored in the DB as backtick-wrapped
 * templates (e.g. `Math.sqrt(3/4)*4`) with no ${}/${} interpolation evaluate
 * to the *string* "Math.sqrt(3/4)*4" rather than a number, because JS template
 * literals with no placeholders just return their content as text. That string
 * then hits KaTeX which doesn't understand Math.sqrt / Math.abs etc.
 *
 * FIX (two-layer):
 *  1) evalFormula now re-evaluates string results as raw JS to get the number.
 *  2) This function cleans up any JS math calls that survive into LaTeX strings.
 *
 * PREVENTION: When generating questions/distractors via AI, formulas that
 * produce fixed numeric values should be stored WITHOUT backticks (plain JS
 * expression string), e.g. "Math.sqrt(3/4)*4". Backtick-wrapped templates
 * should only be used when variable interpolation is needed: `${a}*${b}`.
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

/**
 * Renders a question template string with proper KaTeX math and highlighted variables.
 * Splits on $$...$$ (display) and $...$ (inline) blocks first, then handles {{var}}
 * substitution within each segment so LaTeX inside math mode renders correctly.
 */
function renderQuestionTemplate(template, gen) {
  if (sharedRenderQuestionTemplate) return sharedRenderQuestionTemplate(template, gen);
  if (!template) return null;
  // Normalise double-backslashes in the whole template first so patterns like \\sin
  // stored in the DB become \sin that KaTeX understands.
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
        // Detect \cmd sequences (e.g. \ge, \leq) that ended up outside $…$ and render as math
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

/**
 * Render a plain answer/distractor value as KaTeX.
 * Applies normalizeMath (backslash fix) then jsCallsToLatex (Math.xxx → LaTeX).
 * Handles $...$-delimited strings, plain strings, and numbers.
 */
function renderOption(opt) {
  if (sharedRenderOption) return sharedRenderOption(opt);
  // Apply both cleanups: backslash normalisation + JS-math-to-LaTeX conversion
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

/** Round a number to n significant figures. Leaves non-numeric values untouched. */
function roundToSigFigs(value, n = 3) {
  if (typeof value !== 'number' || !isFinite(value) || value === 0) return value;
  const magnitude = Math.floor(Math.log10(Math.abs(value)));
  const factor    = Math.pow(10, n - 1 - magnitude);
  return Math.round(value * factor) / factor;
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

// ── Year/level access helpers ─────────────────────────────────────────────────
function extractYN(yg) {
  const m = String(yg || '').match(/\d+/);
  return m ? parseInt(m[0], 10) : null;
}
function questionAccessible(q, profile, grants) {
  // 1. Explicit grant always wins — check first so students without year/level still get access
  const hasGrant = (grants || []).some(g => {
    // Year: only enforce if both the grant and the question have a year value
    if (g.year && q.year && extractYN(g.year) !== extractYN(q.year)) return false;
    if (g.topic    && g.topic    !== q.topic)    return false;
    if (g.subtopic && g.subtopic !== q.subtopic) return false;
    return true;
  });
  if (hasGrant) return true;

  // 2. No year restriction on the question → always show
  if (!q.year) return true;

  // 3. Year+level match — student can access their year and all years below
  const qYear = extractYN(q.year);
  const sYear = extractYN(profile?.year_group);
  if (!qYear || !sYear || qYear > sYear) return false;
  // Level: if question has no level, any student in that year sees it;
  // if question has a level, it must match the student's level (or student has no level set yet)
  if (!q.level || !profile?.level || q.level === profile.level) return true;

  return false;
}

const DIFFICULTIES = ["Working towards", "Basic", "Consolidating", "Mastered"];

const DIFF_COLOURS = {
  "Working towards": { pill: "bg-rose-100 text-rose-700 border-rose-200",   active: "bg-rose-500 text-white border-rose-500"   },
  "Basic":           { pill: "bg-amber-100 text-amber-700 border-amber-200", active: "bg-amber-500 text-white border-amber-500" },
  "Consolidating":   { pill: "bg-blue-100 text-blue-700 border-blue-200",    active: "bg-blue-500 text-white border-blue-500"   },
  "Mastered":        { pill: "bg-emerald-100 text-emerald-700 border-emerald-200", active: "bg-emerald-600 text-white border-emerald-600" },
};

// ── Main component ────────────────────────────────────────────────────────────
export default function FreePractice({ studentId, onBack, initialTopic = null }) {
  const toast = useToast();
  const [stage, setStage] = useState("topics"); // topics | quiz | saving | done
  const [topics, setTopics]               = useState([]);
  const [topicsLoading, setTopicsLoading] = useState(true);
  const [expandedTopic, setExpandedTopic] = useState(initialTopic); // which accordion is open
  const [searchQuery,   setSearchQuery]   = useState("");   // topic/subtopic search filter
  const [selectedDiffs, setSelectedDiffs] = useState(new Set(DIFFICULTIES)); // all on by default
  const [studentProfile, setStudentProfile] = useState(null);
  const [accessGrants,   setAccessGrants]   = useState([]);

  // Quiz state
  const [questions,      setQuestions]      = useState([]);
  const [quizLoading,    setQuizLoading]    = useState(false);
  const [currentIndex,   setCurrentIndex]   = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState(null);
  const [isSubmitted,    setIsSubmitted]    = useState(false);
  const [correctCount,   setCorrectCount]   = useState(0);
  const [exitConfirm,    setExitConfirm]    = useState(false);
  // Hint state (resets per question)
  const [hintUsed,       setHintUsed]       = useState(false);
  const [eliminatedOpt,  setEliminatedOpt]  = useState(null); // wrong option eliminated by hint
  const sessionLog = useRef([]);

  // Flag state — tracks which question IDs are flagged this session
  const [flaggedIds, setFlaggedIds]   = useState(new Set()); // question_id strings
  const [flagSaving, setFlagSaving]   = useState(false);

  // Per-question timer
  const [elapsedSec, setElapsedSec] = useState(0);
  const questionStartTime = useRef(Date.now());

  useEffect(() => { fetchTopics(); }, []);

  // ── Keyboard shortcuts ────────────────────────────────────────────────────
  useEffect(() => {
    if (stage !== "quiz" || !questions.length) return;
    const currentQ = questions[currentIndex];

    function onKey(e) {
      // 1–4: select MC option (not applicable for SA — MathLive owns the keyboard)
      if (["1","2","3","4"].includes(e.key) && !isSubmitted && currentQ?.q_type !== 'Short answer') {
        const idx = parseInt(e.key, 10) - 1;
        const opt = currentQ?.allOptions?.[idx];
        if (opt === undefined) return;
        // Don't select an eliminated option
        if (eliminatedOpt !== null && String(opt) === String(eliminatedOpt)) return;
        setSelectedAnswer(opt);
        return;
      }
      // Enter: submit if answered, or advance if already submitted
      // (For SA, Enter is handled inside MathAnswerInput — don't double-fire here)
      if (e.key === "Enter" && currentQ?.q_type !== 'Short answer') {
        if (isSubmitted) {
          const isLast = currentIndex === questions.length - 1;
          if (isLast) finishPractice(); else advanceQuestion();
        } else if (selectedAnswer !== null) {
          handleSubmission();
        }
      }
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stage, currentIndex, isSubmitted, selectedAnswer, eliminatedOpt, questions]); // eslint-disable-line

  // Tick the per-question timer every second (stops when answer is submitted)
  useEffect(() => {
    if (stage !== "quiz" || isSubmitted) return;
    const id = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - questionStartTime.current) / 1000));
    }, 1000);
    return () => clearInterval(id);
  }, [stage, isSubmitted, currentIndex]);

  async function fetchTopics() {
    setTopicsLoading(true);

    // Load student profile + access grants in parallel with question list
    const [profileRes, grantsRes, questionsRes] = await Promise.all([
      supabase.from("profiles").select("year_group, level").eq("student_id", studentId).single(),
      supabase.from("student_access_grants").select("*").eq("student_id", studentId),
      supabase.from("questions").select("topic, subtopic, year, level, difficulty").eq("status", "published"),
    ]);

    const profile = profileRes.data || null;
    const grants  = grantsRes.data  || [];
    setStudentProfile(profile);
    setAccessGrants(grants);

    if (questionsRes.data) {
      const accessible = questionsRes.data.filter(q => questionAccessible(q, profile, grants));
      // topicMap[topic][subtopic] = { total: N, byDiff: { difficulty: count } }
      const topicMap = {};
      accessible.forEach(q => {
        const diff = q.difficulty || "Basic";
        if (!topicMap[q.topic]) topicMap[q.topic] = {};
        if (!topicMap[q.topic][q.subtopic]) topicMap[q.topic][q.subtopic] = { total: 0, byDiff: {} };
        topicMap[q.topic][q.subtopic].total++;
        topicMap[q.topic][q.subtopic].byDiff[diff] = (topicMap[q.topic][q.subtopic].byDiff[diff] || 0) + 1;
      });
      const topicList = Object.entries(topicMap).map(([topic, subs]) => ({
        topic,
        subtopics: Object.entries(subs).map(([subtopic, data]) => ({ subtopic, count: data.total, byDiff: data.byDiff })),
        totalCount: Object.values(subs).reduce((a, b) => a + b.total, 0),
      }));
      setTopics(topicList);
    }
    setTopicsLoading(false);
  }

  async function startPractice(topic, subtopic) {
    setQuizLoading(true);
    sessionLog.current = [];

    const diffFilter = selectedDiffs.size > 0 && selectedDiffs.size < DIFFICULTIES.length
      ? [...selectedDiffs]
      : null; // null = no filter (all difficulties)

    let query = supabase.from("questions").select("*").eq("status", "published").eq("topic", topic);
    if (subtopic)   query = query.eq("subtopic", subtopic);
    if (diffFilter) query = query.in("difficulty", diffFilter);
    const { data } = await query;

    if (!data || data.length === 0) {
      toast.info("No questions available for this selection yet");
      setQuizLoading(false);
      return;
    }

    // Only serve questions this student is entitled to see
    const allowed = data.filter(q => questionAccessible(q, studentProfile, accessGrants));
    if (!allowed.length) {
      toast.info("No accessible questions for this topic yet", {
        description: "Ask your tutor to grant access or check your year/level.",
        duration: 6000,
      });
      setQuizLoading(false);
      return;
    }

    const shuffled = [...allowed].sort(() => Math.random() - 0.5);

    // For each question, retry variable rolls up to MAX_ATTEMPTS times to find a
    // combination that produces 4 unique answer options.  If two distractors happen
    // to evaluate to the same value as each other (or as the correct answer) the
    // Set collapses the options and the student sees only 3 choices.
    const MAX_ATTEMPTS = 8;
    const prepared = shuffled.flatMap(q => {
      const sf = q.sig_figs || 3;

      // Short-answer questions don't have distractors — just roll vars once
      if (q.q_type === 'Short answer') {
        const gen     = generateVars(q.vars || []);
        const correct = roundToSigFigs(evalFormula(q.logic, gen), sf);
        return [{ ...q, gen, correct }];
      }

      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const gen         = generateVars(q.vars || []);
        const correct     = roundToSigFigs(evalFormula(q.logic, gen), sf);
        const distractors = (q.dists || []).map(d => roundToSigFigs(evalFormula(d.formula, gen), sf));
        const allOptions  = [...new Set([correct, ...distractors])].sort(() => Math.random() - 0.5);
        if (allOptions.length >= 4) return [{ ...q, gen, correct, allOptions }];
      }
      // Could not produce 4 unique options for any var combination — skip this question
      return [];
    });

    // Pre-load which of these questions are already flagged
    if (studentId && prepared.length) {
      const ids = [...new Set(prepared.map(q => String(q.id)))];
      const { data: flagData } = await supabase
        .from("flagged_questions")
        .select("question_id")
        .eq("student_id", studentId)
        .eq("source", "free_practice")
        .in("question_id", ids);
      if (flagData?.length) {
        setFlaggedIds(new Set(flagData.map(f => String(f.question_id))));
      } else {
        setFlaggedIds(new Set());
      }
    }

    setQuestions(prepared);
    setCurrentIndex(0);
    setSelectedAnswer(null);
    setIsSubmitted(false);
    setCorrectCount(0);
    setQuizLoading(false);
    setStage("quiz");
  }

  function useHint() {
    const q = questions[currentIndex];
    if (q.q_type === 'Short answer') {
      // For SA — hint just flags that the student asked for help (no option to eliminate)
      setHintUsed(true);
      return;
    }
    // MC — Eliminate a random wrong option (one the student hasn't already selected)
    const wrongOpts = (q.allOptions || []).filter(o => String(o) !== String(q.correct) && o !== selectedAnswer);
    if (wrongOpts.length > 0) {
      const pick = wrongOpts[Math.floor(Math.random() * wrongOpts.length)];
      setEliminatedOpt(pick);
    }
    setHintUsed(true);
  }

  async function handleSubmission() {
    const q = questions[currentIndex];
    const { correct: isCorrect } = checkAnswer({
      studentAnswer: selectedAnswer ?? '',
      question:      q,
      gen:           q.gen || {},
    });
    // Hint used + correct = 50% credit; otherwise full credit / no credit
    const entry = { question: q, isCorrect, hintUsed };
    sessionLog.current.push(entry);
    if (isCorrect) setCorrectCount(c => c + 1);
    setIsSubmitted(true);

    // ── Save this question's result immediately ──────────────────────────────
    if (studentId) {
      const { error: insertErr } = await supabase.from("student_results").insert({
        student_id:     studentId,
        question_id:    String(q.id),
        topic:          q.topic,
        subtopic:       q.subtopic,
        difficulty:     q.difficulty,
        score:          isCorrect ? (hintUsed ? 0.5 : 1) : 0,
        total:          1,
        source:         'free_practice',
        year_group:     studentProfile?.year_group ?? null,
        student_answer: selectedAnswer !== null && selectedAnswer !== undefined ? String(selectedAnswer) : null,
        gen:            q.gen ?? null,
      });
      if (insertErr) {
        console.error("student_results insert failed:", insertErr.message, insertErr.code);
      }
    }
  }

  function advanceQuestion() {
    questionStartTime.current = Date.now();
    setElapsedSec(0);
    setCurrentIndex(c => c + 1);
    setIsSubmitted(false);
    setSelectedAnswer(null);
    setHintUsed(false);
    setEliminatedOpt(null);
  }

  async function finishPractice() {
    setStage("saving");
    const log = sessionLog.current;

    // Group by subtopic
    // Hint used + correct = 0.5 credit (still net positive, but docked)
    const HINT_PENALTY = 0.5;
    const bySubtopic = {};
    log.forEach(({ question: q, isCorrect, hintUsed: used }) => {
      if (!bySubtopic[q.subtopic]) {
        bySubtopic[q.subtopic] = { topic: q.topic, subtopic: q.subtopic, difficulty: q.difficulty, correct: 0, attempted: 0 };
      }
      bySubtopic[q.subtopic].correct   += isCorrect ? (used ? HINT_PENALTY : 1) : 0;
      bySubtopic[q.subtopic].attempted += 1;
      const prev = bySubtopic[q.subtopic].difficulty;
      if (DIFF_ORDER.indexOf(q.difficulty) > DIFF_ORDER.indexOf(prev))
        bySubtopic[q.subtopic].difficulty = q.difficulty;
    });

    // Update topic_mastery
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

      await supabase.from("topic_mastery").upsert({
        student_id:      studentId,
        topic:           data.topic,
        subtopic:        data.subtopic,
        year_group:      studentProfile?.year_group ?? null,
        correct_count:   newCorrect,
        attempted_count: newAttempted,
        points,
        mastery_level,
        last_practiced:  new Date().toISOString(),
      }, { onConflict: "student_id,subtopic" });
    }

    setStage("done");
  }

  async function toggleFlag(q) {
    if (!studentId || flagSaving) return;
    const qid = String(q.id);
    const isFlagged = flaggedIds.has(qid);
    setFlagSaving(true);
    if (isFlagged) {
      const { error } = await supabase.from("flagged_questions")
        .delete()
        .eq("student_id", studentId)
        .eq("question_id", qid)
        .eq("source", "free_practice");
      if (error) {
        console.error("Flag delete failed:", error.message, error.code);
        toast.error("Couldn't remove flag", { description: error.message });
      } else {
        setFlaggedIds(prev => { const s = new Set(prev); s.delete(qid); return s; });
      }
    } else {
      const { error } = await supabase.from("flagged_questions").upsert({
        student_id:  studentId,
        question_id: qid,
        gen:         q.gen ?? null,
        source:      "free_practice",
      }, { onConflict: "student_id,question_id,source" });
      if (error) {
        console.error("Flag save failed:", error.message, error.code);
        toast.error("Couldn't save flag", {
          description: `${error.message}. Run the result evidence/flag RLS migration in Supabase.`,
        });
      } else {
        setFlaggedIds(prev => new Set([...prev, qid]));
      }
    }
    setFlagSaving(false);
  }

  // ── Stage: Topics (accordion — topics expand inline to show subtopics) ────────
  if (stage === "topics") {
    const q = searchQuery.trim().toLowerCase();

    // Compute difficulty-adjusted count for a subtopic
    function diffCount(s) {
      if (selectedDiffs.size === DIFFICULTIES.length) return s.count; // all selected → total
      let n = 0;
      selectedDiffs.forEach(d => { n += s.byDiff?.[d] || 0; });
      return n;
    }

    // Filter topics and subtopics based on search query; also hide subtopics with 0 matching questions
    const filteredTopics = topics
      .map(t => {
        const topicMatch    = !q || t.topic.toLowerCase().includes(q);
        const matchingSubs  = t.subtopics.filter(s =>
          (!q || topicMatch || s.subtopic.toLowerCase().includes(q)) && diffCount(s) > 0
        );
        if (!topicMatch && matchingSubs.length === 0) return null;
        // If searching and topic name doesn't match, only show subtopics that matched
        const visibleSubs = topicMatch ? t.subtopics.filter(s => diffCount(s) > 0) : matchingSubs;
        return {
          ...t,
          subtopics:  visibleSubs,
          totalCount: visibleSubs.reduce((sum, s) => sum + diffCount(s), 0),
        };
      })
      .filter(t => t && t.subtopics.length > 0);

    // When searching, all matching topics are shown expanded
    const isSearching = q.length > 0;

    return (
      <div className="p-6 md:p-10 max-w-3xl mx-auto">
        {/* Header */}
        <div className="flex items-center gap-3 mb-1">
          <button
            onClick={onBack}
            className="w-9 h-9 flex items-center justify-center rounded-xl bg-white border border-slate-200 text-slate-500 hover:bg-slate-100 transition-all shrink-0"
          >
            <ChevronLeft size={18} />
          </button>
          <h2 className="text-2xl font-black text-slate-900 leading-tight">Free Practice</h2>
        </div>
        <p className="text-sm text-slate-500 font-medium mb-5 ml-12">
          No stakes — builds mastery but doesn't affect your MMR rating
        </p>

        {/* Search bar */}
        {!topicsLoading && topics.length > 0 && (
          <div className="relative mb-5">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search topics or subtopics…"
              className="w-full pl-9 pr-9 py-3 bg-white border border-slate-200 rounded-2xl text-sm font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent shadow-sm transition-all"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full bg-slate-200 text-slate-500 hover:bg-slate-300 transition-all"
              >
                <X size={11} />
              </button>
            )}
          </div>
        )}

        {/* Difficulty filter chips */}
        {!topicsLoading && topics.length > 0 && (
          <div className="mb-4">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2">Difficulty</p>
            <div className="flex flex-wrap gap-2">
              {DIFFICULTIES.map(d => {
                const on = selectedDiffs.has(d);
                const colours = DIFF_COLOURS[d];
                return (
                  <button
                    key={d}
                    onClick={() => {
                      setSelectedDiffs(prev => {
                        const next = new Set(prev);
                        if (on && next.size > 1) next.delete(d); // keep at least one selected
                        else next.add(d);
                        return next;
                      });
                    }}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-black text-xs transition-all ${
                      on ? colours.active : colours.pill
                    }`}
                  >
                    {on && <Check size={11} strokeWidth={3} />}
                    {d === "Working towards" ? "Working ↑" : d}
                  </button>
                );
              })}
              {selectedDiffs.size < DIFFICULTIES.length && (
                <button
                  onClick={() => setSelectedDiffs(new Set(DIFFICULTIES))}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-slate-400 font-bold text-xs hover:border-slate-300 hover:text-slate-600 transition-all"
                >
                  All
                </button>
              )}
            </div>
          </div>
        )}

        {topicsLoading ? (
          <div className="text-center py-20 text-slate-400 font-medium">Loading topics…</div>
        ) : topics.length === 0 ? (
          <div className="text-center py-20 text-slate-400 font-medium">No questions available yet.</div>
        ) : filteredTopics.length === 0 ? (
          <div className="text-center py-16 text-slate-400 font-medium">
            <Search size={32} className="mx-auto mb-3 opacity-30" />
            {searchQuery
              ? <>No topics match <span className="font-black text-slate-500">"{searchQuery}"</span></>
              : "No questions match the selected difficulty filters."
            }
          </div>
        ) : (
          <div className="space-y-2">
            {filteredTopics.map(t => {
              const isOpen = isSearching || expandedTopic === t.topic;
              return (
                <div
                  key={t.topic}
                  className={`bg-white border rounded-2xl overflow-hidden transition-all ${
                    isOpen ? "border-blue-200 shadow-sm" : "border-slate-200"
                  }`}
                >
                  {/* Topic header — click to expand/collapse (disabled while searching) */}
                  <button
                    onClick={() => !isSearching && setExpandedTopic(isOpen ? null : t.topic)}
                    className={`w-full flex items-center justify-between px-5 py-4 text-left transition-colors ${
                      isSearching ? "cursor-default" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-all ${
                        isOpen ? "bg-blue-600 text-white" : "bg-blue-50 text-blue-600"
                      }`}>
                        <BookOpen size={16} />
                      </div>
                      <div>
                        <p className="font-black text-slate-900 text-sm">{t.topic}</p>
                        <p className="text-xs text-slate-400 font-medium">
                          {t.subtopics.length} subtopic{t.subtopics.length !== 1 ? "s" : ""} · {t.totalCount} question{t.totalCount !== 1 ? "s" : ""}
                        </p>
                      </div>
                    </div>
                    {!isSearching && (
                      <ChevronDown
                        size={16}
                        className={`text-slate-400 transition-transform duration-200 shrink-0 ${isOpen ? "rotate-180" : ""}`}
                      />
                    )}
                  </button>

                  {/* Expanded subtopic list */}
                  {isOpen && (
                    <div className="border-t border-slate-100 px-4 pb-4 pt-3 space-y-2">
                      {/* Mix all button — only show when not filtering to specific subtopics */}
                      {(!isSearching || t.topic.toLowerCase().includes(q)) && (
                        <button
                          onClick={() => startPractice(t.topic, null)}
                          disabled={quizLoading}
                          className="w-full flex items-center justify-between px-4 py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-xl transition-all"
                        >
                          <div className="flex items-center gap-2.5">
                            <Shuffle size={14} />
                            <span className="font-black text-sm">Mix all subtopics</span>
                          </div>
                          <ChevronRight size={14} className="opacity-70" />
                        </button>
                      )}

                      {/* Individual subtopics */}
                      {t.subtopics.map(s => (
                        <button
                          key={s.subtopic}
                          onClick={() => startPractice(t.topic, s.subtopic)}
                          disabled={quizLoading}
                          className="w-full flex items-center justify-between px-4 py-3 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 disabled:opacity-60 border border-transparent rounded-xl transition-all text-left"
                        >
                          <div>
                            <p className="font-bold text-slate-800 text-sm">{s.subtopic}</p>
                            <p className="text-xs text-slate-400 mt-0.5">{diffCount(s)} question{diffCount(s) !== 1 ? "s" : ""}</p>
                          </div>
                          <ChevronRight size={14} className="text-slate-300 shrink-0" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ── Stage: Saving ────────────────────────────────────────────────────────────
  if (stage === "saving" || quizLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh] text-slate-400 font-medium">
        {quizLoading ? "Loading questions…" : "Saving progress…"}
      </div>
    );
  }

  // ── Stage: Done ──────────────────────────────────────────────────────────────
  if (stage === "done") {
    const total    = sessionLog.current.length;
    const accuracy = total > 0 ? Math.round((correctCount / total) * 100) : 0;
    return (
      <div className="max-w-md mx-auto mt-16 p-10 bg-white rounded-3xl border border-slate-200 text-center shadow-xl">
        <div className="w-20 h-20 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center mx-auto mb-6">
          <Trophy size={40} />
        </div>
        <h2 className="text-3xl font-black text-slate-900 mb-2">Practice Done!</h2>
        <p className="text-slate-500 mb-1 font-medium">
          <span className="text-blue-600 font-black text-xl">{correctCount}/{total}</span> correct
        </p>
        <p className="text-slate-500 mb-2 font-medium">
          Accuracy: <span className={`font-black ${accuracy >= 70 ? "text-emerald-600" : accuracy >= 50 ? "text-amber-600" : "text-rose-600"}`}>{accuracy}%</span>
        </p>
        <div className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-400 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-full mb-8">
          <Zap size={11} className="text-slate-300" /> Mastery + MMR updated
        </div>
        <div className="flex flex-col gap-3">
          <button
            onClick={() => { setStage("topics"); sessionLog.current = []; }}
            className="w-full py-3.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-2xl transition-all"
          >
            Practice Again
          </button>
          <button
            onClick={onBack}
            className="w-full py-3.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-2xl transition-all"
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  // ── Stage: Quiz ──────────────────────────────────────────────────────────────
  const currentQ = questions[currentIndex];
  return (
    <div className="max-w-3xl mx-auto p-4 md:p-8 relative">

      {/* Exit confirmation overlay */}
      {exitConfirm && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl p-8 max-w-sm w-full text-center">
            <div className="w-14 h-14 bg-rose-100 text-rose-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <X size={26} />
            </div>
            <h3 className="font-black text-slate-900 text-xl mb-2">Exit practice?</h3>
            <p className="text-slate-500 text-sm font-medium mb-6">
              Your answers so far have been saved. Questions answered: {currentIndex} of {questions.length}.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setExitConfirm(false)}
                className="flex-1 py-3 bg-slate-100 text-slate-700 font-black rounded-2xl hover:bg-slate-200 transition-all"
              >
                Keep going
              </button>
              <button
                onClick={() => { setExitConfirm(false); onBack(); }}
                className="flex-1 py-3 bg-rose-600 text-white font-black rounded-2xl hover:bg-rose-700 transition-all"
              >
                Exit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header bar — exit + timer + hint badge */}
      <div className="flex items-center justify-between mb-6 bg-white px-4 py-3 rounded-2xl border border-slate-200 shadow-sm">
        <button
          onClick={() => setExitConfirm(true)}
          className="w-8 h-8 flex items-center justify-center rounded-xl text-slate-400 hover:bg-rose-50 hover:text-rose-600 border border-slate-200 hover:border-rose-200 transition-all shrink-0"
          title="Exit practice"
        >
          <X size={15} />
        </button>

        {/* Per-question timer */}
        <div className={`flex items-center gap-1.5 text-sm font-black tabular-nums transition-colors ${
          isSubmitted ? "text-slate-300" : elapsedSec >= 60 ? "text-amber-500" : "text-slate-500"
        }`}>
          <Clock size={14} className="shrink-0" />
          {Math.floor(elapsedSec / 60)}:{String(elapsedSec % 60).padStart(2, "0")}
        </div>

        <span className={`flex items-center gap-1 text-[10px] font-black px-2.5 py-1 rounded-full uppercase tracking-wider border ${
          hintUsed
            ? "text-amber-600 bg-amber-50 border-amber-200"
            : "text-slate-400 bg-slate-50 border-slate-200"
        }`}>
          <Zap size={9} /> {hintUsed ? "½ credit if correct" : "No MMR impact"}
        </span>
      </div>

      {/* Question card */}
      <div className="bg-white rounded-3xl border border-slate-200 p-8 shadow-sm mb-5">
        <div className="flex items-center gap-2 mb-5">
          <span className="text-[10px] font-black uppercase tracking-widest text-slate-400 bg-slate-100 px-2.5 py-1 rounded-full">
            {currentQ.topic}
          </span>
          <span className="text-[10px] font-black uppercase tracking-widest text-blue-500 bg-blue-50 px-2.5 py-1 rounded-full">
            {currentQ.subtopic}
          </span>
          <span className="ml-auto text-[10px] font-black uppercase tracking-widest text-slate-400 bg-slate-100 px-2.5 py-1 rounded-full">
            {currentQ.difficulty}
          </span>
        </div>

        <div className="mb-7 text-xl font-bold text-slate-800 leading-relaxed">
          {renderQuestionTemplate(currentQ.template, currentQ.gen)}
        </div>
        {currentQ.visual && <MathVisual visual={currentQ.visual} values={currentQ.gen} className="mb-7" />}

        {currentQ.q_type === 'Short answer' ? (
          /* ── Short-answer input ── */
          <div className="space-y-2">
            {isSubmitted ? (
              /* Post-submit reveal */
              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wide w-24 shrink-0 pt-0.5">Your answer</span>
                  <div className={`flex-1 px-4 py-2.5 rounded-2xl border-2 text-sm font-bold flex items-center gap-2 ${
                    checkAnswer({ studentAnswer: selectedAnswer ?? '', question: currentQ, gen: currentQ.gen || {} }).correct
                      ? "answer-correct border-emerald-300 bg-emerald-50 text-emerald-800"
                      : "border-rose-300 bg-rose-50 text-rose-800"
                  }`}>
                    {selectedAnswer
                      ? (() => { const s = normalizeMath(String(selectedAnswer)); try { return <InlineMath>{s}</InlineMath>; } catch { return <span className="font-mono">{s}</span>; } })()
                      : <span className="italic text-slate-400">blank</span>
                    }
                    {checkAnswer({ studentAnswer: selectedAnswer ?? '', question: currentQ, gen: currentQ.gen || {} }).correct
                      ? <CheckCircle size={16} className="shrink-0 text-emerald-600" />
                      : <XCircle    size={16} className="shrink-0 text-rose-500" />
                    }
                  </div>
                </div>
                {!checkAnswer({ studentAnswer: selectedAnswer ?? '', question: currentQ, gen: currentQ.gen || {} }).correct && (
                  <div className="flex items-start gap-3">
                    <span className="text-xs font-bold text-slate-400 uppercase tracking-wide w-24 shrink-0 pt-0.5">Correct</span>
                    <div className="answer-correct flex-1 px-4 py-2.5 rounded-2xl border-2 border-emerald-200 bg-emerald-50 text-emerald-800 text-sm font-bold">
                      {(() => { const s = normalizeMath(String(currentQ.correct)); try { return <InlineMath>{s}</InlineMath>; } catch { return <span className="font-mono">{s}</span>; } })()}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <MathAnswerInput
                value={selectedAnswer ?? ''}
                onChange={setSelectedAnswer}
                onSubmit={handleSubmission}
                placeholder="Type your answer…"
              />
            )}
          </div>
        ) : (
          /* ── MC options ── */
          <>
            {/* Hint button */}
            {!isSubmitted && !hintUsed && (currentQ.allOptions || []).filter(o => String(o) !== String(currentQ.correct)).length > 0 && (
              <div className="mb-5">
                <button
                  onClick={useHint}
                  className="flex items-center gap-2 px-4 py-2 bg-amber-50 border border-amber-200 text-amber-700 rounded-xl text-xs font-black hover:bg-amber-100 transition-all"
                >
                  <Lightbulb size={13} /> Use hint — eliminates one wrong answer (½ credit if correct)
                </button>
              </div>
            )}
            {hintUsed && !isSubmitted && (
              <div className="mb-5 flex items-center gap-2 text-xs font-bold text-amber-600 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                <Lightbulb size={13} /> One wrong answer eliminated below. You'll earn half credit if correct.
              </div>
            )}

            <div className="grid gap-3">
              {(currentQ.allOptions || []).map((opt, i) => {
                const isSelected    = selectedAnswer === opt;
                const isCorrectOpt  = String(opt) === String(currentQ.correct);
                const isEliminated  = eliminatedOpt !== null && String(opt) === String(eliminatedOpt);
                let cls = "border-slate-100 hover:border-slate-300 text-slate-600";
                if (isEliminated && !isSubmitted) {
                  cls = "border-slate-100 bg-slate-50 text-slate-300 cursor-not-allowed opacity-50";
                } else if (isSubmitted) {
                  if (isCorrectOpt)                     cls = "answer-correct border-emerald-500 bg-emerald-50 text-emerald-700";
                  else if (isSelected && !isCorrectOpt) cls = "border-rose-500 bg-rose-50 text-rose-700";
                } else if (isSelected) {
                  cls = "border-blue-600 bg-blue-50 text-blue-700";
                }
                return (
                  <button
                    key={i}
                    disabled={isSubmitted || isEliminated}
                    onClick={() => !isEliminated && setSelectedAnswer(opt)}
                    className={`p-5 rounded-2xl border-2 text-left font-bold transition-all flex items-center justify-between ${cls}`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {!isSubmitted && !isEliminated && (
                        <span className="shrink-0 w-6 h-6 rounded-lg bg-slate-100 text-slate-400 text-xs font-black flex items-center justify-center border border-slate-200">
                          {i + 1}
                        </span>
                      )}
                      <span className={isEliminated ? "line-through" : ""}>{renderOption(opt)}</span>
                    </div>
                    {isEliminated && !isSubmitted && <XCircle size={16} className="shrink-0 text-slate-300" />}
                    {isSubmitted && isCorrectOpt                && <CheckCircle size={18} className="shrink-0" />}
                    {isSubmitted && isSelected && !isCorrectOpt && <XCircle    size={18} className="shrink-0" />}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Action button row */}
      <div className="flex items-center justify-between gap-3">
        {/* Flag button — visible once answered */}
        {isSubmitted ? (
          <button
            onClick={() => toggleFlag(currentQ)}
            disabled={flagSaving}
            title={flaggedIds.has(String(currentQ.id)) ? "Remove flag" : "Flag for review / ask tutor"}
            className={`flex items-center gap-2 px-4 py-3 rounded-2xl font-black text-sm border transition-all ${
              flaggedIds.has(String(currentQ.id))
                ? "bg-amber-50 border-amber-300 text-amber-700 hover:bg-amber-100"
                : "bg-white border-slate-200 text-slate-400 hover:border-amber-300 hover:text-amber-600"
            }`}
          >
            {flaggedIds.has(String(currentQ.id))
              ? <><BookmarkCheck size={16} /> Flagged</>
              : <><Bookmark size={16} /> Flag</>
            }
          </button>
        ) : (
          <div /> /* spacer */
        )}

        {/* Submit / Next / Finish */}
        {!isSubmitted ? (
          <button
            disabled={currentQ.q_type !== 'Short answer' && selectedAnswer === null}
            onClick={handleSubmission}
            className="px-10 py-4 bg-blue-600 text-white font-black rounded-2xl hover:bg-blue-700 disabled:opacity-50 shadow-lg shadow-blue-200 transition-all flex items-center gap-3"
          >
            Check Answer
            {(currentQ.q_type === 'Short answer' || selectedAnswer !== null) && (
              <span className="text-xs font-bold bg-blue-500 px-2 py-0.5 rounded-lg opacity-80">Enter ↵</span>
            )}
          </button>
        ) : (
          <button
            onClick={() => {
              if (currentIndex < questions.length - 1) {
                advanceQuestion();
              } else {
                finishPractice();
              }
            }}
            className="px-10 py-4 bg-slate-900 text-white font-black rounded-2xl hover:bg-slate-800 shadow-lg transition-all flex items-center gap-3"
          >
            {currentIndex < questions.length - 1 ? "Next Question" : "Finish Practice"}
            <span className="text-xs font-bold bg-white/20 px-2 py-0.5 rounded-lg">Enter ↵</span>
            <ChevronRight size={20} />
          </button>
        )}
      </div>
    </div>
  );
}
