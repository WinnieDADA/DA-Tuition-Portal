import { useState, useEffect } from "react";
import { supabase } from "./supabaseClient";
import { RefreshCw, CheckCircle, XCircle, ChevronRight, BookOpen } from "lucide-react";
import { InlineMath, BlockMath } from "react-katex";
import { checkAnswer } from "./lib/checkAnswer.js";
import { evalFormula as _evalFormula } from "./lib/evalFormula.js";
import { renderMathText, renderOption as sharedRenderOption } from "./lib/mathRender.jsx";
import MathAnswerInput from "./ui/MathAnswerInput.jsx";
import MathVisual from "./ui/MathVisual.jsx";

// ── Math rendering ────────────────────────────────────────────────────────────
function normalizeMath(s) {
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

// ── Variable evaluation ───────────────────────────────────────────────────────
function randV(min, max, step) {
  const mn = parseFloat(min) || 0, mx = parseFloat(max) || 10, st = parseFloat(step) || 1;
  return mn + Math.floor(Math.random() * (Math.floor((mx - mn) / st) + 1)) * st;
}

function evalFormula(formula, gen) {
  const r = _evalFormula(formula, gen || {});
  if (r === null || r === undefined) return "?";
  if (typeof r === "number") return isFinite(r) ? String(Math.round(r * 10000) / 10000) : "?";
  return String(r);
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

  const dists  = (q.dists || []).map(d => evalFormula(d.formula, gen));
  const all    = [{ label: answer, correct: true }, ...dists.slice(0, 3).map(d => ({ label: d, correct: false }))];
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return { qText, answer, gen, isSA: false, choices: all };
}

// ── Determine which subtopics need review ────────────────────────────────────
function getReviewSubtopics(results) {
  const now = Date.now();
  const bySubtopic = {};
  results.forEach(r => {
    if (!r.subtopic) return;
    if (!bySubtopic[r.subtopic]) bySubtopic[r.subtopic] = { correct: 0, total: 0, lastSeen: 0 };
    bySubtopic[r.subtopic].correct += r.score || 0;
    bySubtopic[r.subtopic].total   += r.total || 1;
    const ts = new Date(r.created_at).getTime();
    if (ts > bySubtopic[r.subtopic].lastSeen) bySubtopic[r.subtopic].lastSeen = ts;
  });

  return Object.entries(bySubtopic)
    .map(([subtopic, s]) => ({
      subtopic,
      accuracy: Math.round(s.correct / s.total * 100),
      daysSince: Math.floor((now - s.lastSeen) / 864e5),
      total: s.total,
    }))
    .filter(s =>
      (s.accuracy < 70 && s.total >= 3) || // weak area
      s.daysSince >= 7                       // hasn't practiced in 7+ days
    )
    .sort((a, b) => a.accuracy - b.accuracy); // weakest first
}

// ── Main component ────────────────────────────────────────────────────────────
export default function ReviewMode({ studentId, results }) {
  const [questions, setQuestions] = useState([]);
  const [qIdx, setQIdx]           = useState(0);
  const [rendered, setRendered]   = useState(null);
  const [selected, setSelected]   = useState(null); // MC: chosen label; SA: typed LaTeX
  const [saInput, setSaInput]     = useState('');   // SA typing buffer (not yet submitted)
  const [sessionResults, setSessionResults] = useState([]); // { correct, subtopic }
  const [loading, setLoading]     = useState(true);
  const [done, setDone]           = useState(false);
  const [saveError, setSaveError]   = useState(null);

  const reviewSubtopics = getReviewSubtopics(results);

  useEffect(() => { if (reviewSubtopics.length) fetchQuestions(); else setLoading(false); }, []);

  async function fetchQuestions() {
    setLoading(true);
    const subtopics = reviewSubtopics.map(s => s.subtopic).slice(0, 10);
    const { data } = await supabase
      .from("questions")
      .select("*")
      .eq("status", "published")
      .in("subtopic", subtopics)
      .limit(60);

    if (!data || !data.length) { setLoading(false); return; }

    // Pick ~2 questions per review subtopic (weighted toward weakest)
    const bySubtopic = {};
    data.forEach(q => {
      if (!bySubtopic[q.subtopic]) bySubtopic[q.subtopic] = [];
      bySubtopic[q.subtopic].push(q);
    });

    const picked = [];
    subtopics.forEach(sub => {
      const pool = bySubtopic[sub] || [];
      if (!pool.length) return;
      // Shuffle
      const shuffled = [...pool].sort(() => Math.random() - 0.5);
      picked.push(...shuffled.slice(0, 2));
    });

    setQuestions(picked.slice(0, 20));
    setRendered(buildQuestion(picked[0]));
    setLoading(false);
  }

  async function handleAnswer(choice) {
    // MC path: choice = { label, correct }
    if (selected !== null) return;
    setSelected(choice.label);
    setSessionResults(prev => [...prev, { correct: choice.correct, subtopic: questions[qIdx].subtopic }]);

    const { error: insErr } = await supabase.from("student_results").insert({
      student_id:     studentId,
      question_id:    String(questions[qIdx].id),
      topic:          questions[qIdx].topic,
      subtopic:       questions[qIdx].subtopic,
      difficulty:     questions[qIdx].difficulty,
      score:          choice.correct ? 1 : 0,
      total:          1,
      student_answer: String(choice.label),
      gen:            rendered?.gen ?? null,
    });
    if (insErr) {
      console.error("ReviewMode: failed to save answer", insErr);
      setSaveError("Failed to save your answer. Your progress may not be recorded.");
    }
  }

  async function handleSASubmit() {
    if (selected !== null) return;
    const q = questions[qIdx];
    const { correct: isCorrect } = checkAnswer({
      studentAnswer: saInput,
      question:      { ...q, tolerance: q.tolerance ?? 0.01, accepted_alternates: q.accepted_alternates ?? [] },
      gen:           rendered?.gen || {},
    });
    setSelected(saInput); // mark answered
    setSessionResults(prev => [...prev, { correct: isCorrect, subtopic: q.subtopic }]);

    const { error: insErr } = await supabase.from("student_results").insert({
      student_id:     studentId,
      question_id:    String(q.id),
      topic:          q.topic,
      subtopic:       q.subtopic,
      difficulty:     q.difficulty,
      score:          isCorrect ? 1 : 0,
      total:          1,
      student_answer: saInput,
      gen:            rendered?.gen ?? null,
    });
    if (insErr) {
      console.error("ReviewMode: failed to save SA answer", insErr);
      setSaveError("Failed to save your answer. Your progress may not be recorded.");
    }
  }

  function next() {
    if (qIdx + 1 >= questions.length) {
      setDone(true);
    } else {
      const nextQ = questions[qIdx + 1];
      setQIdx(i => i + 1);
      setRendered(buildQuestion(nextQ));
      setSelected(null);
      setSaInput('');
    }
  }

  function restart() {
    setQIdx(0);
    setSelected(null);
    setSaInput('');
    setSessionResults([]);
    setDone(false);
    if (questions.length) setRendered(buildQuestion(questions[0]));
  }

  // ── No review needed ──────────────────────────────────────────────────────
  if (!loading && reviewSubtopics.length === 0) {
    return (
      <div className="max-w-lg mx-auto py-16 text-center px-4">
        <CheckCircle size={48} className="mx-auto text-emerald-400 mb-4" />
        <h3 className="font-black text-slate-900 text-xl mb-2">You're all caught up!</h3>
        <p className="text-slate-400 text-sm">
          No subtopics need urgent review right now. Keep practising to stay sharp — topics will show up here after 7 days without practice or if your accuracy dips below 70%.
        </p>
      </div>
    );
  }

  if (loading) return <div className="text-slate-400 text-sm text-center py-16">Finding topics to review…</div>;

  if (questions.length === 0) {
    return (
      <div className="max-w-lg mx-auto py-16 text-center px-4">
        <BookOpen size={40} className="mx-auto text-slate-300 mb-4" />
        <h3 className="font-black text-slate-700 text-lg mb-2">No questions found</h3>
        <p className="text-slate-400 text-sm">There aren't published questions yet for the topics that need review. Check back after your tutor adds more.</p>
        <div className="mt-6 space-y-2">
          {reviewSubtopics.slice(0, 5).map(s => (
            <div key={s.subtopic} className="flex items-center justify-between bg-rose-50 border border-rose-200 rounded-xl px-4 py-2 text-sm">
              <span className="font-bold text-slate-700">{s.subtopic}</span>
              <span className="text-rose-600 font-black">{s.accuracy}%</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ── Session complete ──────────────────────────────────────────────────────
  if (done) {
    const correct = sessionResults.filter(r => r.correct).length;
    const pct = Math.round(correct / sessionResults.length * 100);
    return (
      <div className="max-w-lg mx-auto py-12 px-4 text-center">
        <div className={`w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-5 ${pct >= 70 ? "bg-emerald-100" : "bg-amber-100"}`}>
          <span className="text-3xl">{pct >= 70 ? "🎯" : "📈"}</span>
        </div>
        <h3 className="font-black text-slate-900 text-2xl mb-1">Review complete!</h3>
        <p className="text-slate-500 mb-6">{correct} / {sessionResults.length} correct — {pct}%</p>

        <div className="space-y-2 mb-8 text-left">
          {Object.entries(
            sessionResults.reduce((acc, r) => {
              if (!acc[r.subtopic]) acc[r.subtopic] = { correct: 0, total: 0 };
              acc[r.subtopic].total++;
              if (r.correct) acc[r.subtopic].correct++;
              return acc;
            }, {})
          ).map(([sub, s]) => (
            <div key={sub} className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-sm">
              <span className="font-bold text-slate-700">{sub}</span>
              <span className={`font-black ${s.correct / s.total >= 0.7 ? "text-emerald-600" : "text-rose-600"}`}>
                {s.correct}/{s.total}
              </span>
            </div>
          ))}
        </div>

        <button onClick={restart} className="flex items-center justify-center gap-2 px-6 py-3 bg-blue-600 text-white font-bold rounded-xl hover:bg-blue-700 transition-all text-sm mx-auto">
          <RefreshCw size={15} /> Review Again
        </button>
      </div>
    );
  }

  // ── Active question ───────────────────────────────────────────────────────
  const q = questions[qIdx];
  const reviewInfo = reviewSubtopics.find(s => s.subtopic === q.subtopic);

  return (
    <div className="max-w-xl mx-auto py-8 px-4">
      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <div>
          <h2 className="font-black text-slate-900 text-xl">Spaced Review</h2>
          <p className="text-xs text-slate-400 mt-0.5">{reviewSubtopics.length} topics need attention</p>
        </div>
        <span className="text-sm font-black text-slate-400">{qIdx + 1} / {questions.length}</span>
      </div>

      {/* Progress bar */}
      <div className="h-1.5 bg-slate-100 rounded-full mb-6 overflow-hidden">
        <div className="h-full bg-blue-500 rounded-full transition-all" style={{ width: `${(qIdx / questions.length) * 100}%` }} />
      </div>

      {/* Save error banner */}
      {saveError && (
        <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-sm">
          {saveError}
        </div>
      )}

      {/* Topic tag */}
      <div className="flex items-center gap-2 mb-4">
        <span className="text-xs font-black text-rose-600 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-lg">
          Review: {q.subtopic}
        </span>
        {reviewInfo && (
          <span className="text-xs font-bold text-slate-400">
            {reviewInfo.accuracy < 70 ? `${reviewInfo.accuracy}% accuracy` : `${reviewInfo.daysSince}d since last practice`}
          </span>
        )}
      </div>

      {/* Question */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 mb-4 shadow-sm">
        <p className="text-slate-800 text-sm leading-relaxed">{renderWithKatex(rendered?.qText)}</p>
        {q?.visual && <MathVisual visual={q.visual} values={rendered?.gen} />}
      </div>

      {/* Input — MC choices or SA text field */}
      {rendered?.isSA ? (
        <div className="mb-4 space-y-3">
          <MathAnswerInput
            value={saInput}
            onChange={setSaInput}
            onSubmit={handleSASubmit}
            disabled={selected !== null}
            placeholder="Type your answer…"
          />
          {selected === null && (
            <button
              onClick={handleSASubmit}
              className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white font-black rounded-xl transition-all text-sm"
            >
              Check Answer
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 mb-4">
          {rendered?.choices.map((c, i) => {
            let cls = "text-left text-sm font-medium px-4 py-3 rounded-xl border transition-all ";
            if (selected === null) {
              cls += "border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50 text-slate-700";
            } else if (c.correct) {
              cls += "answer-correct border-emerald-400 bg-emerald-50 text-emerald-800 font-bold";
            } else if (c.label === selected && !c.correct) {
              cls += "border-rose-400 bg-rose-50 text-rose-800";
            } else {
              cls += "border-slate-100 bg-slate-50 text-slate-400";
            }
            return (
              <button key={i} onClick={() => handleAnswer(c)} disabled={selected !== null} className={cls}>
                <span className="font-black text-slate-400 mr-2">{String.fromCharCode(65 + i)}.</span>
                {renderOption(c.label)}
              </button>
            );
          })}
        </div>
      )}

      {/* Feedback + next */}
      {selected !== null && (() => {
        const lastResult = sessionResults[sessionResults.length - 1];
        return (
          <div className="flex items-center gap-3">
            <div className={`flex items-center gap-2 flex-1 px-4 py-3 rounded-xl ${lastResult?.correct ? "answer-correct bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"}`}>
              {lastResult?.correct
                ? <CheckCircle size={16} className="shrink-0" />
                : <XCircle    size={16} className="shrink-0" />
              }
              <span className="text-sm font-bold">
                {lastResult?.correct
                  ? "Correct!"
                  : <span>Correct answer: {(() => { try { return <InlineMath>{String(rendered?.answer)}</InlineMath>; } catch { return rendered?.answer; } })()}</span>
                }
              </span>
            </div>
            <button onClick={next} className="flex items-center gap-1.5 px-4 py-3 bg-slate-900 text-white font-bold rounded-xl hover:bg-slate-700 transition-all text-sm shrink-0">
              {qIdx + 1 >= questions.length ? "Finish" : "Next"} <ChevronRight size={15} />
            </button>
          </div>
        );
      })()}
    </div>
  );
}
