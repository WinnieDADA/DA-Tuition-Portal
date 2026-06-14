import { useState, useEffect, useCallback } from "react";
import { supabase } from "./supabaseClient";
import {
  Radio, PlayCircle, StopCircle, Users, Clock, AlertTriangle,
  BookOpen, Plus, Trash2, X, Check, ChevronDown, ChevronRight, FileText, Minus,
  BarChart2, Pencil, Save,
} from "lucide-react";
import QueryState from "./QueryState";
import Button       from "./ui/Button";
import { useToast }   from "./ui/Toast";
import { useConfirm } from "./ui/Confirm";
import { getTopics, getSubtopics, getSubtopicsForLevel } from "./syllabusData";

const DURATION_OPTIONS = [5, 10, 15, 20, 30];

const DIFFICULTIES = ["Working towards", "Basic", "Consolidating", "Mastered"];

const DIFF_COLOURS = {
  "Working towards": "bg-rose-100 text-rose-700",
  "Basic":           "bg-amber-100 text-amber-700",
  "Consolidating":   "bg-blue-100 text-blue-700",
  "Mastered":        "bg-emerald-100 text-emerald-700",
};

/** Presets bundled with the app — available to every tutor without saving. */
const BUILTIN_PRESETS = [
  {
    id: "__mixed",
    name: "Mixed",
    total_questions: 10,
    distribution: { "Working towards": 1, "Basic": 3, "Consolidating": 4, "Mastered": 2 },
  },
  {
    id: "__basics",
    name: "Building Basics",
    total_questions: 10,
    distribution: { "Working towards": 3, "Basic": 5, "Consolidating": 2, "Mastered": 0 },
  },
  {
    id: "__consolidate",
    name: "Consolidating",
    total_questions: 10,
    distribution: { "Working towards": 0, "Basic": 2, "Consolidating": 5, "Mastered": 3 },
  },
  {
    id: "__mastery",
    name: "Mastery Challenge",
    total_questions: 10,
    distribution: { "Working towards": 0, "Basic": 0, "Consolidating": 4, "Mastered": 6 },
  },
];

// ── Small helpers ─────────────────────────────────────────────────────────────
function DurationPicker({ value, onChange }) {
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      {DURATION_OPTIONS.map(min => (
        <button
          key={min}
          type="button"
          onClick={() => onChange(min)}
          className={`px-3 py-1.5 rounded-xl font-black text-xs transition-all ${
            value === min
              ? "bg-blue-600 text-white shadow-sm"
              : "bg-slate-100 text-slate-500 hover:bg-slate-200"
          }`}
        >
          {min} min
        </button>
      ))}
    </div>
  );
}

// ── Preset manager modal ──────────────────────────────────────────────────────
/**
 * Full-screen overlay for creating / deleting custom difficulty presets.
 * Built-in presets are shown read-only for reference.
 */
function PresetManagerModal({ tutorId, onClose, onSaved }) {
  const [presets,       setPresets]       = useState([]);
  const [loading,       setLoading]       = useState(true);
  const [saving,        setSaving]        = useState(false);
  const [name,          setName]          = useState("");
  const [distribution,  setDistribution]  = useState(
    Object.fromEntries(DIFFICULTIES.map(d => [d, 0]))
  );

  useEffect(() => {
    supabase
      .from("exam_difficulty_presets")
      .select("*")
      .eq("tutor_id", tutorId)
      .order("created_at")
      .then(({ data }) => { setPresets(data || []); setLoading(false); });
  }, [tutorId]);

  const total = Object.values(distribution).reduce((a, b) => a + b, 0);

  function setCount(diff, raw) {
    const n = Math.max(0, Math.min(20, parseInt(raw, 10) || 0));
    setDistribution(prev => ({ ...prev, [diff]: n }));
  }

  async function save() {
    if (!name.trim() || total === 0) return;
    setSaving(true);
    const { data, error } = await supabase
      .from("exam_difficulty_presets")
      .insert({ tutor_id: tutorId, name: name.trim(), total_questions: total, distribution })
      .select()
      .single();
    if (!error && data) {
      setPresets(prev => [...prev, data]);
      setName("");
      setDistribution(Object.fromEntries(DIFFICULTIES.map(d => [d, 0])));
      onSaved(data);
    }
    setSaving(false);
  }

  async function deletePreset(id) {
    await supabase.from("exam_difficulty_presets").delete().eq("id", id);
    setPresets(prev => prev.filter(p => p.id !== id));
    onSaved(null); // signal parent to refresh
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
      <div
        className="relative w-full sm:max-w-lg bg-white rounded-t-[32px] sm:rounded-[32px] shadow-2xl flex flex-col max-h-[90vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-slate-100 shrink-0">
          <div>
            <h3 className="font-black text-slate-900 text-lg">Difficulty Presets</h3>
            <p className="text-xs text-slate-400 font-medium mt-0.5">Save your own distributions for quick re-use</p>
          </div>
          <button onClick={onClose} className="w-9 h-9 flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 transition-all">
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 px-6 py-4 space-y-5">

          {/* Create new preset */}
          <div className="bg-slate-50 rounded-2xl p-4 space-y-3">
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">New Preset</p>
            <input
              type="text"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Preset name…"
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-bold text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 transition-all"
            />
            <div className="grid grid-cols-2 gap-2">
              {DIFFICULTIES.map(diff => (
                <div key={diff} className="flex items-center gap-2 bg-white rounded-xl border border-slate-200 px-3 py-2">
                  <span className={`text-[10px] font-black px-2 py-0.5 rounded-lg ${DIFF_COLOURS[diff]}`}>
                    {diff === "Working towards" ? "Working ↑" : diff}
                  </span>
                  <input
                    type="number"
                    min="0"
                    max="20"
                    value={distribution[diff]}
                    onChange={e => setCount(diff, e.target.value)}
                    className="w-12 text-center font-black text-sm text-slate-900 border-0 focus:outline-none bg-transparent"
                  />
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400 font-medium">Total: <strong className="text-slate-700">{total} questions</strong></span>
              <button
                onClick={save}
                disabled={saving || !name.trim() || total === 0}
                className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white font-black text-xs rounded-xl hover:bg-blue-700 disabled:opacity-40 transition-all"
              >
                <Save size={13} /> {saving ? "Saving…" : "Save preset"}
              </button>
            </div>
          </div>

          {/* Built-in presets */}
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2">Built-in</p>
            <div className="space-y-2">
              {BUILTIN_PRESETS.map(p => (
                <div key={p.id} className="flex items-center gap-3 bg-slate-50 rounded-xl px-4 py-2.5 border border-slate-100">
                  <span className="font-black text-xs text-slate-700 flex-1">{p.name}</span>
                  <span className="text-[10px] text-slate-400 font-medium">{p.total_questions}Q</span>
                  <div className="flex gap-1">
                    {DIFFICULTIES.map(d => p.distribution[d] > 0 && (
                      <span key={d} className={`text-[10px] font-black px-1.5 py-0.5 rounded-md ${DIFF_COLOURS[d]}`}>
                        {p.distribution[d]}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Saved presets */}
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2">Your Presets</p>
            {loading ? (
              <p className="text-xs text-slate-400 font-medium">Loading…</p>
            ) : presets.length === 0 ? (
              <p className="text-xs text-slate-400 font-medium">No custom presets saved yet.</p>
            ) : (
              <div className="space-y-2">
                {presets.map(p => (
                  <div key={p.id} className="flex items-center gap-3 bg-white rounded-xl border border-slate-200 px-4 py-2.5">
                    <span className="font-black text-xs text-slate-700 flex-1">{p.name}</span>
                    <span className="text-[10px] text-slate-400 font-medium">{p.total_questions}Q</span>
                    <div className="flex gap-1">
                      {DIFFICULTIES.map(d => (p.distribution[d] || 0) > 0 && (
                        <span key={d} className={`text-[10px] font-black px-1.5 py-0.5 rounded-md ${DIFF_COLOURS[d]}`}>
                          {p.distribution[d]}
                        </span>
                      ))}
                    </div>
                    <button
                      onClick={() => deletePreset(p.id)}
                      className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-300 hover:text-rose-500 hover:bg-rose-50 transition-all"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Topic picker modal ────────────────────────────────────────────────────────
/**
 * Full-screen bottom-sheet overlay for selecting exam subtopics per student.
 * Groups subtopics by their parent topic (from syllabusData) with collapsible sections.
 */
function TopicPickerModal({ student, year, level, selected, onSave, onClose }) {
  const topics = getTopics(year, level);
  const [draft,    setDraft]    = useState(selected || []);
  const [expanded, setExpanded] = useState(() => new Set(topics)); // all open by default

  function toggleSub(sub) {
    setDraft(prev => prev.includes(sub) ? prev.filter(s => s !== sub) : [...prev, sub]);
  }

  function toggleTopic(topic) {
    const subs = getSubtopics(year, level, topic);
    const allSel = subs.every(s => draft.includes(s));
    setDraft(prev =>
      allSel ? prev.filter(s => !subs.includes(s)) : [...new Set([...prev, ...subs])]
    );
  }

  function toggleExpand(topic) {
    setExpanded(prev => {
      const next = new Set(prev);
      next.has(topic) ? next.delete(topic) : next.add(topic);
      return next;
    });
  }

  const allSubs = topics.flatMap(t => getSubtopics(year, level, t));

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center"
      onClick={onClose}
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />

      {/* Panel */}
      <div
        className="relative w-full sm:max-w-lg bg-white rounded-t-[32px] sm:rounded-[32px] shadow-2xl flex flex-col max-h-[90vh]"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-slate-100 shrink-0">
          <div>
            <h3 className="font-black text-slate-900 text-lg leading-tight">{student.full_name}</h3>
            <p className="text-xs text-slate-400 font-medium mt-0.5">
              {draft.length === 0
                ? "All topics — no restriction"
                : `${draft.length} subtopic${draft.length !== 1 ? "s" : ""} selected`
              }
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 transition-all"
          >
            <X size={18} />
          </button>
        </div>

        {/* Quick actions */}
        <div className="flex items-center gap-3 px-6 py-2.5 border-b border-slate-100 shrink-0">
          <button
            onClick={() => setDraft([...allSubs])}
            className="text-xs font-black text-blue-600 hover:text-blue-700 transition-colors"
          >
            Select All
          </button>
          <span className="text-slate-200">·</span>
          <button
            onClick={() => setDraft([])}
            className="text-xs font-black text-slate-400 hover:text-slate-600 transition-colors"
          >
            Clear All
          </button>
        </div>

        {/* Topic sections */}
        <div className="overflow-y-auto flex-1 px-4 py-3 space-y-2">
          {topics.length === 0 ? (
            <p className="text-sm text-slate-400 font-medium text-center py-8">
              No syllabus data for {year} {level}.
            </p>
          ) : topics.map(topic => {
            const subs     = getSubtopics(year, level, topic);
            const selCount = subs.filter(s => draft.includes(s)).length;
            const allSel   = subs.length > 0 && selCount === subs.length;
            const someSel  = selCount > 0 && !allSel;
            const isOpen   = expanded.has(topic);

            return (
              <div key={topic} className="bg-slate-50 rounded-2xl overflow-hidden">
                {/* Topic header row */}
                <div className="flex items-center gap-3 px-4 py-3">
                  {/* Select-all checkbox for this topic */}
                  <button
                    onClick={() => toggleTopic(topic)}
                    className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-all ${
                      allSel  ? "bg-blue-600 border-blue-600" :
                      someSel ? "bg-blue-100 border-blue-400" :
                      "border-slate-300 hover:border-blue-400"
                    }`}
                  >
                    {allSel  && <Check size={11} className="text-white"     strokeWidth={3} />}
                    {someSel && <Minus size={11} className="text-blue-600"  strokeWidth={3} />}
                  </button>
                  {/* Topic label + expand arrow */}
                  <button
                    onClick={() => toggleExpand(topic)}
                    className="flex-1 flex items-center gap-2 text-left min-w-0"
                  >
                    <span className="font-black text-sm text-slate-800 truncate">{topic}</span>
                    <span className="text-[10px] font-bold text-slate-400 shrink-0 ml-1">
                      {selCount > 0 ? `${selCount}/${subs.length}` : subs.length}
                    </span>
                    <ChevronDown
                      size={13}
                      className={`ml-auto text-slate-400 transition-transform shrink-0 ${isOpen ? "rotate-180" : ""}`}
                    />
                  </button>
                </div>

                {/* Subtopic checkboxes */}
                {isOpen && subs.length > 0 && (
                  <div className="px-4 pb-3 space-y-2 border-t border-slate-200/60 pt-2">
                    {subs.map(sub => {
                      const isSel = draft.includes(sub);
                      return (
                        <label key={sub} className="flex items-start gap-3 cursor-pointer group">
                          <div
                            onClick={() => toggleSub(sub)}
                            className={`mt-0.5 w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                              isSel ? "bg-blue-600 border-blue-600" : "border-slate-300 group-hover:border-blue-400"
                            }`}
                          >
                            {isSel && <Check size={9} className="text-white" strokeWidth={3} />}
                          </div>
                          <span className={`text-xs font-semibold leading-snug ${isSel ? "text-slate-800" : "text-slate-500"}`}>
                            {sub}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-100 shrink-0">
          <button
            onClick={() => { onSave(draft); onClose(); }}
            className="w-full py-3 bg-blue-600 text-white font-black rounded-2xl hover:bg-blue-700 active:scale-[0.98] transition-all text-sm"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
export default function ExamHall({ role: _role, tutorId = null }) {
  const toast   = useToast();
  const confirm = useConfirm();

  const [tab,              setTab]              = useState("launch"); // "launch" | "papers"
  const [sessions,         setSessions]         = useState([]);
  const [studentsBySession,setStudentsBySession]= useState({}); // session_time → [{student_id, full_name}]
  const [activeExams,      setActiveExams]      = useState({});   // session_time → { is_active, duration_minutes, paper_id }
  const [papers,           setPapers]           = useState([]);
  const [loading,          setLoading]          = useState(true);
  const [error,            setError]            = useState(null);

  // Per-session pre-launch config (before hitting Start)
  const [config,           setConfig]           = useState({}); // session_time → { duration, paperId, presetId }

  // Difficulty presets
  const [savedPresets,     setSavedPresets]     = useState([]); // tutor's custom presets from DB
  const [presetModal,      setPresetModal]      = useState(false);

  // Per-student timer overrides: { [sessionTime]: { [studentId]: number|null } }
  const [studentOverrides, setStudentOverrides] = useState({});
  const [showOverrides,    setShowOverrides]    = useState({}); // session_time → bool (UI toggle)

  // Per-student topic overrides & available subtopics
  const [studentTopicOverrides, setStudentTopicOverrides] = useState({}); // { [sessionTime]: { [studentId]: string[] } }
  // topicPickerOpen = { sessionTime, studentId, student } | null
  const [topicPickerOpen, setTopicPickerOpen] = useState(null);
  // subtopicsByYear is now derived from syllabusData (not a DB query) — see getStudentSubtopics()

  // Paper builder modal
  const [paperModal,    setPaperModal]    = useState(false);
  const [paperName,     setPaperName]     = useState("");
  const [allQuestions,  setAllQuestions]  = useState([]);
  const [selectedQIds,  setSelectedQIds]  = useState(new Set());
  const [expandedNodes, setExpandedNodes] = useState(new Set());
  const [qLoading,      setQLoading]      = useState(false);
  const [savingPaper,   setSavingPaper]   = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // ── Get (student_id, session_time) pairs from the authoritative source ──
      // Tutors: junction table owns session_time per enrollment.
      // Admin (no tutorId): students not enrolled with any tutor.
      let sessionEntries = []; // [{student_id, session_time}]
      if (tutorId) {
        const { data: enrollments, error: enErr } = await supabase
          .from("tutor_student_enrollments")
          .select("student_id, session_time")
          .eq("tutor_id", tutorId);
        if (enErr) throw enErr;
        sessionEntries = enrollments || [];
      } else {
        const [{ data: allProf, error: profErr }, { data: enrolled }] = await Promise.all([
          supabase.from("profiles").select("student_id, session_time"),
          supabase.from("tutor_student_enrollments").select("student_id"),
        ]);
        if (profErr) throw profErr;
        const enrolledSet = new Set((enrolled || []).map(e => e.student_id));
        sessionEntries = (allProf || [])
          .filter(p => !enrolledSet.has(p.student_id))
          .map(p => ({ student_id: p.student_id, session_time: p.session_time }));
      }

      const uniqueStudentIds = [...new Set(sessionEntries.map(e => e.student_id))];

      const [
        { data: profilesData, error: pErr      },
        { data: exams,        error: eErr      },
        { data: papersData,   error: papersErr },
        { data: presetsData                    },
      ] = await Promise.all([
        uniqueStudentIds.length > 0
          ? supabase.from("profiles").select("student_id, full_name, year_group, level").in("student_id", uniqueStudentIds)
          : Promise.resolve({ data: [] }),
        tutorId
          ? supabase.from("live_exams").select("*").eq("tutor_id", tutorId)
          : supabase.from("live_exams").select("*").is("tutor_id", null),
        supabase.from("exam_papers").select("*").order("created_at", { ascending: false }),
        tutorId
          ? supabase.from("exam_difficulty_presets").select("*").eq("tutor_id", tutorId).order("created_at")
          : Promise.resolve({ data: [] }),
      ]);

      if (pErr)      throw pErr;
      if (eErr)      throw eErr;
      if (papersErr) throw papersErr;

      // Merge: session_time comes from the junction table; name/year/level from profiles
      const profileMap = {};
      (profilesData || []).forEach(p => { profileMap[p.student_id] = p; });

      const counts = {};
      const bySession = {};
      sessionEntries.forEach(e => {
        if (!e.session_time) return;
        const prof = profileMap[e.student_id];
        if (!prof) return;
        counts[e.session_time] = (counts[e.session_time] || 0) + 1;
        if (!bySession[e.session_time]) bySession[e.session_time] = [];
        bySession[e.session_time].push({
          student_id: e.student_id,
          full_name:  prof.full_name,
          year_group: prof.year_group,
          level:      prof.level,
        });
      });
      setSessions(Object.entries(counts).map(([name, count]) => ({ name, count })));
      setStudentsBySession(bySession);

      if (exams) {
        const map = {};
        exams.forEach(ex => { map[ex.session_time] = ex; });
        setActiveExams(map);

        // Auto-cleanup: delete any live_exam rows whose session no longer has
        // any enrolled students for this tutor (happens when a class is emptied).
        if (tutorId) {
          const validSessions = new Set(Object.keys(counts));
          const orphaned = exams.filter(ex => !validSessions.has(ex.session_time));
          if (orphaned.length > 0) {
            await supabase
              .from("live_exams")
              .delete()
              .in("session_time", orphaned.map(ex => ex.session_time))
              .eq("tutor_id", tutorId);
          }
        }
      }

      if (papersData)  setPapers(papersData);
      if (presetsData) setSavedPresets(presetsData);

      // subtopics are now derived from syllabusData (no DB query needed)
    } catch (err) {
      console.error("ExamHall load failed:", err);
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [tutorId]);

  useEffect(() => { fetchData(); }, [fetchData]);

  function getConfig(sessionTime) {
    return config[sessionTime] || { duration: 10, paperId: null, presetId: null };
  }

  function setSessionConfig(sessionTime, patch) {
    setConfig(prev => ({
      ...prev,
      [sessionTime]: { ...getConfig(sessionTime), ...patch },
    }));
  }

  /** Resolve a preset ID to the full preset object (built-in or saved). */
  function resolvePreset(presetId) {
    if (!presetId) return null;
    return (
      BUILTIN_PRESETS.find(p => p.id === presetId) ||
      savedPresets.find(p => p.id === presetId) ||
      null
    );
  }

  async function toggleExam(sessionTime, currentlyActive) {
    const newStatus = !currentlyActive;
    const cfg       = getConfig(sessionTime);
    const overrides = studentOverrides[sessionTime] || {};
    const students  = studentsBySession[sessionTime] || [];

    // Optimistic UI — flip the flag immediately so the button doesn't lag.
    setActiveExams(prev => ({
      ...prev,
      [sessionTime]: { ...prev[sessionTime], is_active: newStatus },
    }));

    try {
      if (!newStatus) {
        // ── Stopping ────────────────────────────────────────────────────────
        let stopQ = supabase.from("live_exams").update({ is_active: false }).eq("session_time", sessionTime);
        if (tutorId) stopQ = stopQ.eq("tutor_id", tutorId); else stopQ = stopQ.is("tutor_id", null);
        const { error: stopErr } = await stopQ;
        if (stopErr) throw stopErr;

        // Clear per-student overrides
        if (students.length > 0) {
          await supabase
            .from("profiles")
            .update({ exam_time_override: null, exam_topics_override: null })
            .in("student_id", students.map(s => s.student_id));
        }
      } else {
        // ── Starting ────────────────────────────────────────────────────────
        const rowData = {
          session_time:     sessionTime,
          is_active:        true,
          started_at:       new Date().toISOString(),
          duration_minutes: cfg.duration,
          paper_id:         cfg.paperId || null,
          tutor_id:         tutorId || null,
        };

        // Upsert: update existing row or insert new one.
        // Scoped by both session_time AND tutor_id so two tutors with the same
        // session label don't clobber each other's exam state.
        let updateQ = supabase
          .from("live_exams")
          .update(rowData)
          .eq("session_time", sessionTime);
        if (tutorId) updateQ = updateQ.eq("tutor_id", tutorId); else updateQ = updateQ.is("tutor_id", null);
        const { data: updated, error: updateErr } = await updateQ.select("session_time");
        if (updateErr) throw updateErr;

        if (!updated || updated.length === 0) {
          // No existing row — insert fresh
          const { error: insertErr } = await supabase
            .from("live_exams")
            .insert(rowData);
          if (insertErr) throw insertErr;
        }

        // Per-student timer overrides
        const overrideEntries = Object.entries(overrides).filter(([, mins]) => mins != null && mins > 0);
        for (const [studentId, mins] of overrideEntries) {
          await supabase
            .from("profiles")
            .update({ exam_time_override: Number(mins) })
            .eq("student_id", studentId);
        }

        // Per-student topic overrides
        const topicOvs = studentTopicOverrides[sessionTime] || {};
        for (const [sid, topics] of Object.entries(topicOvs)) {
          if (topics && topics.length > 0) {
            await supabase
              .from("profiles")
              .update({ exam_topics_override: topics })
              .eq("student_id", sid);
          }
        }

        // Shared question DNA: students in the same year with no topic override
        // get the same question template IDs (variables randomised per student).
        const sharedByYear = {};
        const defaultStudents = students.filter(s => {
          const ov = topicOvs[s.student_id];
          return !ov || ov.length === 0;
        });
        const yearGroups = {};
        defaultStudents.forEach(s => {
          if (!s.year_group) return;
          if (!yearGroups[s.year_group]) yearGroups[s.year_group] = [];
          yearGroups[s.year_group].push(s);
        });
        for (const [year] of Object.entries(yearGroups)) {
          const { data: qPool } = await supabase
            .from("questions")
            .select("id")
            .eq("status", "published")
            .eq("year", year)
            .limit(50);
          if (qPool && qPool.length > 0) {
            const shuffled = [...qPool].sort(() => Math.random() - 0.5).slice(0, 5);
            sharedByYear[year] = shuffled.map(q => String(q.id));
          }
        }
        if (Object.keys(sharedByYear).length > 0) {
          let sqQ = supabase
            .from("live_exams")
            .update({ shared_question_ids: sharedByYear })
            .eq("session_time", sessionTime);
          if (tutorId) sqQ = sqQ.eq("tutor_id", tutorId); else sqQ = sqQ.is("tutor_id", null);
          await sqQ;
        }
      }
    } catch (err) {
      // Revert the optimistic update without triggering a full data reload
      // (a full reload calls setLoading(true) which wipes the UI, making it
      // look like the page refreshed and the exam was cancelled).
      console.error("Failed to toggle exam:", err);
      setActiveExams(prev => ({
        ...prev,
        [sessionTime]: { ...prev[sessionTime], is_active: currentlyActive },
      }));
      toast.error(
        newStatus ? "Could not start exam" : "Could not end exam",
        { description: err?.message || "Check your connection and try again." },
      );
    }
  }

  function setStudentOverride(sessionTime, studentId, mins) {
    setStudentOverrides(prev => ({
      ...prev,
      [sessionTime]: { ...(prev[sessionTime] || {}), [studentId]: mins || null },
    }));
  }

  function setStudentTopics(sessionTime, studentId, topics) {
    setStudentTopicOverrides(prev => ({
      ...prev,
      [sessionTime]: { ...(prev[sessionTime] || {}), [studentId]: topics },
    }));
  }

  // ── Paper builder ────────────────────────────────────────────────────────
  async function openPaperModal() {
    setPaperModal(true);
    setPaperName("");
    setSelectedQIds(new Set());
    setExpandedNodes(new Set());
    if (allQuestions.length === 0) {
      setQLoading(true);
      const { data } = await supabase
        .from("questions")
        .select("id, year, level, topic, subtopic, difficulty, template")
        .eq("status", "published")
        .order("year").order("topic").order("subtopic");
      if (data) setAllQuestions(data);
      setQLoading(false);
    }
  }

  function toggleQ(id) {
    setSelectedQIds(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  function toggleGroup(ids) {
    setSelectedQIds(prev => {
      const next = new Set(prev);
      const allSelected = ids.every(id => next.has(id));
      if (allSelected) ids.forEach(id => next.delete(id));
      else ids.forEach(id => next.add(id));
      return next;
    });
  }

  function groupState(ids) {
    const count = ids.filter(id => selectedQIds.has(id)).length;
    if (count === 0) return "none";
    if (count === ids.length) return "all";
    return "some";
  }

  function toggleNode(key) {
    setExpandedNodes(prev => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  }

  async function savePaper() {
    if (!paperName.trim() || selectedQIds.size === 0) return;
    setSavingPaper(true);
    const { error } = await supabase.from("exam_papers").insert({
      name:         paperName.trim(),
      question_ids: [...selectedQIds].map(String),
    });
    if (!error) {
      await fetchData();
      setPaperModal(false);
    }
    setSavingPaper(false);
  }

  async function deletePaper(id) {
    const ok = await confirm("Delete this paper?", {
      title: "Delete paper",
      description: "The paper will be removed from the question bank for all tutors.",
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (!ok) return;
    const { error } = await supabase.from("exam_papers").delete().eq("id", id);
    if (error) {
      toast.error("Delete failed", { description: error.message });
      return;
    }
    setPapers(prev => prev.filter(p => p.id !== id));
    toast.success("Paper deleted");
  }

  // 3-level tree: year → category (level - topic) → subtopic → questions
  const grouped = allQuestions.reduce((acc, q) => {
    const year     = q.year     || "No Year";
    const category = q.level && q.topic
      ? `${q.level} - ${q.topic}`
      : (q.topic || "Uncategorised");
    const subtopic = q.subtopic || "General";
    if (!acc[year])                   acc[year]                   = {};
    if (!acc[year][category])         acc[year][category]         = {};
    if (!acc[year][category][subtopic]) acc[year][category][subtopic] = [];
    acc[year][category][subtopic].push(q);
    return acc;
  }, {});

  return (
    <div className="p-6 md:p-10 max-w-5xl mx-auto">

      {/* ── Page header ── */}
      <div className="mb-8">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 sm:w-14 sm:h-14 bg-red-100 text-red-600 rounded-2xl flex items-center justify-center shadow-inner shrink-0">
            <Radio size={24} className="animate-pulse" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="font-cinzel font-semibold text-da-navy text-xl sm:text-3xl tracking-wide leading-tight">Exam Hall</h2>
            <p className="text-slate-500 font-medium text-sm hidden sm:block">Launch live exams and manage exam papers.</p>
          </div>
          {/* Tab switcher — sits inline on sm+, stays right-aligned */}
          <div className="flex bg-slate-100 rounded-2xl p-1 gap-1 shrink-0">
            {[["launch", "Launch"], ["papers", "Papers"]].map(([id, label]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`whitespace-nowrap px-4 sm:px-5 py-2 rounded-xl font-black text-sm transition-all ${
                  tab === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {/* Description — only shown on mobile, below the title row */}
        <p className="text-slate-500 font-medium text-sm sm:hidden mt-2 pl-14">Launch live exams and manage exam papers.</p>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════
          TAB: LAUNCH
      ══════════════════════════════════════════════════════════════════════ */}
      {tab === "launch" && (
        <>
          <div className="bg-red-50 border border-red-100 rounded-2xl p-5 mb-8 flex items-start gap-3">
            <AlertTriangle size={18} className="text-red-500 shrink-0 mt-0.5" />
            <p className="text-sm text-red-700 font-medium">
              Starting an exam locks every student in that session into exam mode instantly.
              Configure duration and paper below, then hit <strong>Start</strong> when everyone is ready.
              The timer won't begin until each student individually presses <strong>Begin Exam</strong>.
            </p>
          </div>

          {loading || error ? (
            <QueryState loading={loading} error={error} onRetry={fetchData} minHeight="40vh" />
          ) : sessions.length === 0 ? (
            <div className="text-center py-20 bg-white rounded-3xl border border-slate-200 text-slate-500 font-bold">
              No sessions found. Import students first!
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {sessions.sort((a, b) => a.name.localeCompare(b.name)).map(session => {
                const examRow  = activeExams[session.name] || {};
                const isLive   = !!examRow.is_active;
                const cfg      = getConfig(session.name);

                return (
                  <div
                    key={session.name}
                    className={`rounded-3xl border-2 p-6 transition-all duration-300 ${
                      isLive
                        ? "bg-red-600 border-red-700 shadow-xl shadow-red-600/30 -translate-y-1"
                        : "bg-white border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    {/* Session name + student count */}
                    <div className="flex items-start justify-between mb-5">
                      <div>
                        <h3 className={`text-xl font-black mb-1 ${isLive ? "text-white" : "text-slate-800"}`}>
                          {session.name}
                        </h3>
                        <div className={`flex items-center gap-2 text-sm font-bold ${isLive ? "text-red-200" : "text-slate-400"}`}>
                          <Users size={14} /> {session.count} students
                        </div>
                      </div>
                      {isLive && (
                        <span className="px-3 py-1 bg-white text-red-600 font-black text-[10px] uppercase tracking-widest rounded-full animate-pulse">
                          Live
                        </span>
                      )}
                    </div>

                    {/* Config panel (only when not live) */}
                    {!isLive && (
                      <div className="space-y-4 mb-5 p-4 bg-slate-50 rounded-2xl border border-slate-200">
                        {/* Duration */}
                        <div>
                          <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2 flex items-center gap-1.5">
                            <Clock size={11} /> Duration
                          </p>
                          <DurationPicker
                            value={cfg.duration}
                            onChange={d => setSessionConfig(session.name, { duration: d })}
                          />
                        </div>

                        {/* Paper */}
                        <div>
                          <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2 flex items-center gap-1.5">
                            <FileText size={11} /> Exam Paper
                          </p>
                          <div className="relative">
                            <select
                              value={cfg.paperId || ""}
                              onChange={e => setSessionConfig(session.name, { paperId: e.target.value || null })}
                              className="w-full appearance-none pl-3 pr-8 py-2 bg-white border border-slate-200 rounded-xl font-bold text-sm text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer"
                            >
                              <option value="">Random questions</option>
                              {papers.map(p => (
                                <option key={p.id} value={p.id}>{p.name} ({p.question_ids.length} Qs)</option>
                              ))}
                            </select>
                            <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                          </div>
                        </div>

                        {/* Difficulty preset */}
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
                              <BarChart2 size={11} /> Difficulty Preset
                            </p>
                            {tutorId && (
                              <button
                                onClick={() => setPresetModal(true)}
                                className="text-[10px] font-bold text-blue-500 hover:text-blue-700 flex items-center gap-1 transition-colors"
                              >
                                <Pencil size={9} /> Manage
                              </button>
                            )}
                          </div>
                          <div className="relative">
                            <select
                              value={cfg.presetId || ""}
                              onChange={e => setSessionConfig(session.name, { presetId: e.target.value || null })}
                              className="w-full appearance-none pl-3 pr-8 py-2 bg-white border border-slate-200 rounded-xl font-bold text-sm text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer"
                            >
                              <option value="">Random mix</option>
                              <optgroup label="Built-in">
                                {BUILTIN_PRESETS.map(p => (
                                  <option key={p.id} value={p.id}>{p.name} ({p.total_questions}Q)</option>
                                ))}
                              </optgroup>
                              {savedPresets.length > 0 && (
                                <optgroup label="Your presets">
                                  {savedPresets.map(p => (
                                    <option key={p.id} value={p.id}>{p.name} ({p.total_questions}Q)</option>
                                  ))}
                                </optgroup>
                              )}
                            </select>
                            <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                          </div>
                          {/* Show distribution chips for the selected preset */}
                          {cfg.presetId && (() => {
                            const p = resolvePreset(cfg.presetId);
                            if (!p) return null;
                            return (
                              <div className="flex flex-wrap gap-1 mt-1.5">
                                {DIFFICULTIES.map(d => (p.distribution[d] || 0) > 0 && (
                                  <span key={d} className={`text-[10px] font-black px-2 py-0.5 rounded-lg ${DIFF_COLOURS[d]}`}>
                                    {p.distribution[d]}× {d === "Working towards" ? "Working ↑" : d}
                                  </span>
                                ))}
                              </div>
                            );
                          })()}
                        </div>

                        {/* Per-student timer overrides */}
                        {(studentsBySession[session.name] || []).length > 0 && (
                          <div>
                            <button
                              onClick={() => setShowOverrides(prev => ({ ...prev, [session.name]: !prev[session.name] }))}
                              className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2 flex items-center gap-1.5 hover:text-slate-600 transition-colors"
                            >
                              <Users size={11} />
                              Student Overrides
                              {showOverrides[session.name] ? <ChevronDown size={10} /> : <ChevronDown size={10} className="-rotate-90" />}
                            </button>
                            {showOverrides[session.name] && (
                              <div className="space-y-2 pt-1">
                                <p className="text-[10px] text-slate-400 font-medium mb-2">
                                  Set a custom time (leave blank for global {cfg.duration} min) and optionally restrict topics per student. Students in the same year with no topic restriction share the same question templates.
                                </p>
                                {(studentsBySession[session.name] || [])
                                  .sort((a, b) => a.full_name.localeCompare(b.full_name))
                                  .map(student => {
                                    const override       = (studentOverrides[session.name] || {})[student.student_id];
                                    const selectedTopics = (studentTopicOverrides[session.name] || {})[student.student_id] || [];
                                    const yearSubs       = getSubtopicsForLevel(student.year_group, student.level);
                                    return (
                                      <div key={student.student_id} className="bg-white rounded-xl border border-slate-100">
                                        {/* Timer row */}
                                        <div className="flex items-center justify-between gap-3 px-3 py-2">
                                          <div className="min-w-0">
                                            <span className="text-xs font-bold text-slate-700 truncate block">{student.full_name}</span>
                                            {student.year_group && (
                                              <span className="text-[10px] text-slate-400">{student.year_group}</span>
                                            )}
                                          </div>
                                          <div className="flex items-center gap-1.5 shrink-0">
                                            <input
                                              type="number"
                                              min="1"
                                              max="180"
                                              placeholder={String(cfg.duration)}
                                              value={override || ""}
                                              onChange={e => setStudentOverride(session.name, student.student_id, e.target.value ? parseInt(e.target.value, 10) : null)}
                                              className="w-16 px-2 py-1 text-xs font-bold border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-blue-400 text-center"
                                            />
                                            <span className="text-[10px] text-slate-400 font-bold">min</span>
                                          </div>
                                        </div>
                                        {/* Topic picker — compact summary button, opens modal overlay */}
                                        {yearSubs.length > 0 && (
                                          <div className="px-3 pb-2 border-t border-slate-50 pt-1.5">
                                            <button
                                              onClick={() => setTopicPickerOpen({
                                                sessionTime: session.name,
                                                studentId:   student.student_id,
                                                student,
                                              })}
                                              className="text-[10px] font-bold flex items-center gap-1 hover:opacity-80 transition-opacity"
                                            >
                                              {selectedTopics.length === 0
                                                ? <span className="text-emerald-600">✓ All topics</span>
                                                : <span className="text-blue-600">{selectedTopics.length} subtopic{selectedTopics.length !== 1 ? "s" : ""} selected</span>
                                              }
                                              <ChevronRight size={9} className="text-slate-400" />
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })
                                }
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Live summary */}
                    {isLive && (
                      <div className="mb-5 text-red-200 text-sm font-medium space-y-1">
                        <p>⏱ {examRow.duration_minutes || cfg.duration} min · {examRow.paper_id ? papers.find(p => p.id === examRow.paper_id)?.name || "Custom paper" : "Random questions"}</p>
                        <p className="text-xs text-red-300">Timer starts when each student presses Begin.</p>
                      </div>
                    )}

                    {/* Start / Stop button */}
                    <Button
                      size="lg"
                      block
                      variant={isLive ? "danger" : "primary"}
                      icon={isLive ? StopCircle : PlayCircle}
                      onClick={() => toggleExam(session.name, isLive)}
                    >
                      {isLive ? "End Exam" : "Start Live Exam"}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* ══════════════════════════════════════════════════════════════════════
          TAB: PAPERS
      ══════════════════════════════════════════════════════════════════════ */}
      {tab === "papers" && (
        <>
          <div className="flex items-center justify-between mb-6">
            <p className="text-slate-500 font-medium">
              Build curated exam papers by hand-picking questions from the bank.
            </p>
            <Button icon={Plus} onClick={openPaperModal}>
              New Paper
            </Button>
          </div>

          {papers.length === 0 ? (
            <div className="text-center py-24 bg-white rounded-3xl border border-slate-200">
              <BookOpen size={40} className="mx-auto text-slate-200 mb-4" />
              <p className="font-black text-slate-400 text-lg">No papers yet</p>
              <p className="text-sm text-slate-400 font-medium mt-1">Create your first paper to use it in a live exam.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {papers.map(paper => (
                <div key={paper.id} className="bg-white rounded-2xl border border-slate-200 p-5 flex items-center gap-4 shadow-sm">
                  <div className="w-10 h-10 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center shrink-0">
                    <FileText size={18} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-black text-slate-900">{paper.name}</p>
                    <p className="text-xs text-slate-400 font-medium mt-0.5">
                      {paper.question_ids.length} questions · Created {new Date(paper.created_at).toLocaleDateString("en-AU")}
                    </p>
                  </div>
                  <button
                    onClick={() => deletePaper(paper.id)}
                    className="w-9 h-9 flex items-center justify-center rounded-xl text-slate-300 hover:text-rose-600 hover:bg-rose-50 transition-all"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* ══════════════════════════════════════════════════════════════════════
          PRESET MANAGER MODAL
      ══════════════════════════════════════════════════════════════════════ */}
      {presetModal && (
        <PresetManagerModal
          tutorId={tutorId}
          onClose={() => setPresetModal(false)}
          onSaved={() => {
            // Re-fetch presets to keep the dropdown in sync
            if (tutorId) {
              supabase.from("exam_difficulty_presets").select("*").eq("tutor_id", tutorId).order("created_at")
                .then(({ data }) => { if (data) setSavedPresets(data); });
            }
          }}
        />
      )}

      {/* ══════════════════════════════════════════════════════════════════════
          TOPIC PICKER MODAL
      ══════════════════════════════════════════════════════════════════════ */}
      {topicPickerOpen && (() => {
        const { sessionTime, studentId, student } = topicPickerOpen;
        const selectedTopics = (studentTopicOverrides[sessionTime] || {})[studentId] || [];
        return (
          <TopicPickerModal
            student={student}
            year={student.year_group}
            level={student.level}
            selected={selectedTopics}
            onSave={topics => setStudentTopics(sessionTime, studentId, topics)}
            onClose={() => setTopicPickerOpen(null)}
          />
        );
      })()}

      {/* ══════════════════════════════════════════════════════════════════════
          PAPER BUILDER MODAL
      ══════════════════════════════════════════════════════════════════════ */}
      {paperModal && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-start justify-center p-4 overflow-y-auto"
          onClick={() => setPaperModal(false)}
        >
          <div
            className="bg-white rounded-[32px] border border-slate-200 shadow-2xl w-full max-w-2xl my-8"
            onClick={e => e.stopPropagation()}
          >
            {/* Modal header */}
            <div className="flex items-center justify-between px-8 pt-8 pb-5 border-b border-slate-100">
              <div>
                <h3 className="font-black text-slate-900 text-xl">Create Exam Paper</h3>
                <p className="text-slate-400 text-sm font-medium mt-0.5">Pick questions from the bank to include</p>
              </div>
              <button
                onClick={() => setPaperModal(false)}
                className="w-9 h-9 flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 transition-all"
              >
                <X size={18} />
              </button>
            </div>

            <div className="px-8 py-6 space-y-5">
              {/* Paper name */}
              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-slate-400 mb-2">Paper Name</label>
                <input
                  type="text"
                  value={paperName}
                  onChange={e => setPaperName(e.target.value)}
                  placeholder="e.g. Week 6 Algebra Test"
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl font-bold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10 transition-all"
                />
              </div>

              {/* Question picker */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <label className="text-xs font-black uppercase tracking-wider text-slate-400">
                    Select Questions
                  </label>
                  <span className="text-xs font-bold text-blue-600 bg-blue-50 px-2.5 py-1 rounded-lg">
                    {selectedQIds.size} selected
                  </span>
                </div>

                {qLoading ? (
                  <div className="text-center py-10 text-slate-400 font-medium">Loading questions…</div>
                ) : allQuestions.length === 0 ? (
                  <div className="text-center py-10 text-slate-400 font-medium">No published questions found.</div>
                ) : (
                  <div className="max-h-[420px] overflow-y-auto border border-slate-200 rounded-2xl">
                    {Object.entries(grouped).sort(([a], [b]) => a.localeCompare(b)).map(([year, cats]) => {
                      const yearIds   = Object.values(cats).flatMap(subs => Object.values(subs).flat()).map(q => q.id);
                      const yearState = groupState(yearIds);
                      const yearKey   = `y::${year}`;
                      const yearOpen  = expandedNodes.has(yearKey);

                      return (
                        <div key={year} className="border-b border-slate-100 last:border-b-0">
                          {/* Year row */}
                          <div className="flex items-center gap-2 px-4 py-2.5 bg-slate-50 sticky top-0 z-10">
                            <button
                              onClick={() => toggleGroup(yearIds)}
                              className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-all ${
                                yearState === "all"  ? "bg-blue-600 border-blue-600" :
                                yearState === "some" ? "bg-blue-100 border-blue-400" :
                                "border-slate-300 hover:border-blue-400"
                              }`}
                            >
                              {yearState === "all"  && <Check size={11} className="text-white" strokeWidth={3} />}
                              {yearState === "some" && <Minus size={11} className="text-blue-600" strokeWidth={3} />}
                            </button>
                            <button
                              onClick={() => toggleNode(yearKey)}
                              className="flex-1 flex items-center gap-1.5 text-left"
                            >
                              {yearOpen
                                ? <ChevronDown size={13} className="text-slate-400 shrink-0" />
                                : <ChevronRight size={13} className="text-slate-400 shrink-0" />}
                              <span className="text-xs font-black uppercase tracking-widest text-slate-600">{year}</span>
                              <span className="ml-auto text-[10px] font-bold text-slate-400">{yearIds.length} Qs</span>
                            </button>
                          </div>

                          {yearOpen && Object.entries(cats).sort(([a], [b]) => a.localeCompare(b)).map(([cat, subs]) => {
                            const catIds   = Object.values(subs).flat().map(q => q.id);
                            const catState = groupState(catIds);
                            const catKey   = `c::${year}::${cat}`;
                            const catOpen  = expandedNodes.has(catKey);

                            return (
                              <div key={cat} className="border-t border-slate-100">
                                {/* Category row */}
                                <div className="flex items-center gap-2 px-4 py-2 pl-8 bg-white">
                                  <button
                                    onClick={() => toggleGroup(catIds)}
                                    className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 transition-all ${
                                      catState === "all"  ? "bg-blue-600 border-blue-600" :
                                      catState === "some" ? "bg-blue-100 border-blue-400" :
                                      "border-slate-300 hover:border-blue-400"
                                    }`}
                                  >
                                    {catState === "all"  && <Check size={9} className="text-white" strokeWidth={3} />}
                                    {catState === "some" && <Minus size={9} className="text-blue-600" strokeWidth={3} />}
                                  </button>
                                  <button
                                    onClick={() => toggleNode(catKey)}
                                    className="flex-1 flex items-center gap-1.5 text-left"
                                  >
                                    {catOpen
                                      ? <ChevronDown size={12} className="text-slate-300 shrink-0" />
                                      : <ChevronRight size={12} className="text-slate-300 shrink-0" />}
                                    <span className="text-xs font-bold text-slate-700">{cat}</span>
                                    <span className="ml-auto text-[10px] font-bold text-slate-400">{catIds.length} Qs</span>
                                  </button>
                                </div>

                                {catOpen && Object.entries(subs).sort(([a], [b]) => a.localeCompare(b)).map(([sub, qs]) => {
                                  const subIds   = qs.map(q => q.id);
                                  const subState = groupState(subIds);
                                  const subKey   = `s::${year}::${cat}::${sub}`;
                                  const subOpen  = expandedNodes.has(subKey);

                                  return (
                                    <div key={sub} className="border-t border-slate-50">
                                      {/* Subtopic row */}
                                      <div className="flex items-center gap-2 px-4 py-2 pl-12 bg-white hover:bg-slate-50 transition-colors">
                                        <button
                                          onClick={() => toggleGroup(subIds)}
                                          className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 transition-all ${
                                            subState === "all"  ? "bg-blue-600 border-blue-600" :
                                            subState === "some" ? "bg-blue-100 border-blue-400" :
                                            "border-slate-300 hover:border-blue-400"
                                          }`}
                                        >
                                          {subState === "all"  && <Check size={9} className="text-white" strokeWidth={3} />}
                                          {subState === "some" && <Minus size={9} className="text-blue-600" strokeWidth={3} />}
                                        </button>
                                        <button
                                          onClick={() => toggleNode(subKey)}
                                          className="flex-1 flex items-center gap-1.5 text-left"
                                        >
                                          {subOpen
                                            ? <ChevronDown size={11} className="text-slate-300 shrink-0" />
                                            : <ChevronRight size={11} className="text-slate-300 shrink-0" />}
                                          <span className="text-[11px] font-semibold text-slate-600">{sub}</span>
                                          <span className="ml-auto text-[10px] font-bold text-slate-400">{qs.length} Qs</span>
                                        </button>
                                      </div>

                                      {/* Individual questions */}
                                      {subOpen && qs.map(q => {
                                        const checked = selectedQIds.has(q.id);
                                        return (
                                          <button
                                            key={q.id}
                                            onClick={() => toggleQ(q.id)}
                                            className={`w-full flex items-center gap-3 px-4 py-2.5 pl-16 border-t border-slate-50 text-left transition-all ${
                                              checked ? "bg-blue-50" : "bg-white hover:bg-slate-50"
                                            }`}
                                          >
                                            <div className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 transition-all ${
                                              checked ? "bg-blue-600 border-blue-600" : "border-slate-300"
                                            }`}>
                                              {checked && <Check size={9} className="text-white" strokeWidth={3} />}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                              <p className="text-xs font-semibold text-slate-700 truncate">{q.template}</p>
                                              <p className="text-[10px] font-medium text-slate-400 mt-0.5">{q.difficulty}</p>
                                            </div>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Modal footer */}
            <div className="flex gap-3 px-8 pb-8">
              <button
                onClick={() => setPaperModal(false)}
                className="flex-1 py-3.5 bg-slate-100 text-slate-700 font-black rounded-2xl hover:bg-slate-200 transition-all"
              >
                Cancel
              </button>
              <button
                onClick={savePaper}
                disabled={!paperName.trim() || selectedQIds.size === 0 || savingPaper}
                className="flex-1 py-3.5 bg-blue-600 text-white font-black rounded-2xl hover:bg-blue-700 disabled:opacity-40 transition-all"
              >
                {savingPaper ? "Saving…" : `Save Paper (${selectedQIds.size} Qs)`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
