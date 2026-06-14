import { useState, useEffect, useCallback } from "react";
import { supabase } from "./supabaseClient";
import { AlertTriangle, BookOpen, CheckCircle, Save, RotateCcw, Settings } from "lucide-react";
import { useToast } from "./ui/Toast";
import { getSyllabusCoverageMap, getSyllabusDotPoints } from "./syllabusData";

const HW_TIERS = [
  { value: "good",      label: "Done well", activeClass: "answer-correct border" },
  { value: "attempted", label: "Attempted", activeClass: "bg-amber-50 border-amber-400 text-amber-700"     },
  { value: "not_done",  label: "Not done",  activeClass: "bg-rose-50 border-rose-400 text-rose-700"        },
];

function initials(name = "") {
  return name.split(" ").map(w => w[0]).join("").toUpperCase().slice(0, 2);
}

function fmtRelative(date) {
  if (!date) return "";
  const secs = Math.round((Date.now() - date.getTime()) / 1000);
  if (secs < 60)   return "just now";
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`;
  return date.toLocaleDateString("en-AU", { day: "numeric", month: "short" });
}

// ── Term date helpers ─────────────────────────────────────────────────────────

function addWeeks(isoDate, weeks) {
  if (!isoDate) return "";
  const d = new Date(isoDate + "T00:00:00");
  d.setDate(d.getDate() + weeks * 7);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

/** Given T1 start, calculate all four term starts (10-week terms, 2-week breaks). */
function calcAllTermDates(t1) {
  if (!t1) return { t1: "", t2: "", t3: "", t4: "" };
  return { t1, t2: addWeeks(t1, 12), t3: addWeeks(t1, 24), t4: addWeeks(t1, 36) };
}

/** Return the term (1–4) that today falls in, or 1 if none found. */
function detectCurrentTerm(td) {
  const today = new Date(); today.setHours(0,0,0,0);
  for (let t = 4; t >= 1; t--) {
    const s = td[`t${t}`];
    if (s && today >= new Date(s + "T00:00:00")) return t;
  }
  return 1;
}

/** ISO date of the Nth week in a term, given that term's start date. */
function weekToDate(termStart, weekNum) {
  if (!termStart) return null;
  const d = new Date(termStart + "T00:00:00");
  d.setDate(d.getDate() + (weekNum - 1) * 7);
  const y  = d.getFullYear();
  const m  = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${dd}`;
}

/** "Mon 4 Aug" style label */
function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" });
}

/** Encode term + week into a single integer for DB storage.
 *  T1 W1=1 … T1 W10=10, T2 W1=11 … T4 W10=40.
 *  Backward-compat: old records stored raw week (1–10) → treated as T1. */
function encodeWeek(term, week) { return (term - 1) * 10 + week; }

// ─────────────────────────────────────────────────────────────────────────────

export default function ClassRecord({ sessionTime, students, tutorId = null, sessionType = "private", canManageGlobalTermDates = false }) {
  const toast = useToast();

  const lsDatesKey = `termDates_${sessionTime}`;

  // ── Initialise term dates (new format, or migrate from old single key) ────
  const [termDates, setTermDates] = useState(() => {
    try {
      const saved = localStorage.getItem(lsDatesKey);
      if (saved) return JSON.parse(saved);
    } catch {}
    // Backward compat: old `termStart_${sessionTime}` key
    const old = localStorage.getItem(`termStart_${sessionTime}`);
    if (old) return calcAllTermDates(old);
    return { t1: "", t2: "", t3: "", t4: "" };
  });

  const [selectedTerm, setSelectedTerm] = useState(() => detectCurrentTerm(termDates));
  const [week,         setWeek]         = useState(1);
  const [editingTerm,  setEditingTerm]  = useState(false);
  const [tempDates,    setTempDates]    = useState({ t1: "", t2: "", t3: "", t4: "" });

  const activeTermStart = termDates[`t${selectedTerm}`] || "";
  const date            = weekToDate(activeTermStart, week);

  const [rows,    setRows]    = useState(() => {
    const d = {};
    students.forEach(s => { d[s.student_id] = { present: true, hw_status: null, hw_note: "" }; });
    return d;
  });
  const [saving,  setSaving]  = useState(false);
  const [saved,   setSaved]   = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const [loading, setLoading] = useState(false);
  const [termDatesSource, setTermDatesSource] = useState("local");
  const [termDatesSaving, setTermDatesSaving] = useState(false);
  const [termDatesGlobalEnabled, setTermDatesGlobalEnabled] = useState(true);
  const [sharedTopic, setSharedTopic] = useState("");
  const [sharedSubtopics, setSharedSubtopics] = useState([]);
  const [classCoverageEnabled, setClassCoverageEnabled] = useState(true);
  const [privateCoverage, setPrivateCoverage] = useState({}); // { student_id: { topic, subtopics: [] } }
  const [showPrivateCoverage, setShowPrivateCoverage] = useState(false);
  const [isDirty, setIsDirty] = useState(false);

  const buildDefaults = useCallback(() => {
    const d = {};
    students.forEach(s => { d[s.student_id] = { present: true, hw_status: null, hw_note: "" }; });
    return d;
  }, [students]);

  const commonCourse = (() => {
    const counts = {};
    students.forEach(student => {
      if (!student.year_group) return;
      const key = `${student.year_group}||${student.level || ""}`;
      counts[key] = (counts[key] || 0) + 1;
    });
    const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
    const [yearGroup = "", level = ""] = best.split("||");
    return { yearGroup, level };
  })();

  const syllabusMap = commonCourse.yearGroup
    ? getSyllabusCoverageMap(commonCourse.yearGroup, commonCourse.level)
    : {};
  const topicOptions = Object.values(syllabusMap).flat();
  const availableSubtopics = sharedTopic
    ? getSyllabusDotPoints(commonCourse.yearGroup, commonCourse.level, sharedTopic)
    : [];
  const coverageOptions = availableSubtopics.length > 0 ? availableSubtopics : (sharedTopic ? [sharedTopic] : []);

  useEffect(() => {
    let alive = true;
    async function loadCentreTermDates() {
      const { data, error } = await supabase
        .from("centre_term_dates")
        .select("t1, t2, t3, t4")
        .eq("id", "default")
        .maybeSingle();

      if (!alive) return;
      if (error) {
        setTermDatesGlobalEnabled(false);
        return;
      }
      if (data && (data.t1 || data.t2 || data.t3 || data.t4)) {
        const next = {
          t1: data.t1 || "",
          t2: data.t2 || "",
          t3: data.t3 || "",
          t4: data.t4 || "",
        };
        setTermDates(next);
        setSelectedTerm(detectCurrentTerm(next));
        setTermDatesSource("centre");
      }
      setTermDatesGlobalEnabled(true);
    }

    loadCentreTermDates();
    return () => { alive = false; };
  }, []);

  // Load records whenever the computed date changes
  useEffect(() => {
    if (!date || students.length === 0) return;
    async function load() {
      setLoading(true);
      setSaved(false);
      const ids         = students.map(s => s.student_id);
      const normTutorId = tutorId || null;
      let recQuery = supabase
        .from("class_records")
        .select("*")
        .in("student_id", ids)
        .eq("session_time", sessionTime)
        .eq("date", date);

      if (normTutorId === null) {
        recQuery = recQuery.or("tutor_id.eq.,tutor_id.is.null");
      } else {
        recQuery = recQuery.eq("tutor_id", normTutorId);
      }

      const { data, error: loadErr } = await recQuery;
      if (loadErr) console.error("ClassRecord load error:", loadErr);

      const next = buildDefaults();
      (data || []).forEach(rec => {
        if (next[rec.student_id] !== undefined) {
          next[rec.student_id] = { present: rec.present, hw_status: rec.hw_status, hw_note: rec.hw_note || "" };
        }
      });
      setRows(next);
      setIsDirty(false);
      setLoading(false);
    }
    load();
  }, [date, students, sessionTime, tutorId, buildDefaults]);

  useEffect(() => {
    if (sessionType !== "class" || !date) return;

    async function loadClassCoverage() {
      const normTutorId = tutorId || null;
      let coverageQ = supabase
        .from("class_session_coverage")
        .select("topic, subtopic")
        .eq("session_time", sessionTime)
        .eq("date", date);
      coverageQ = normTutorId === null ? coverageQ.is("tutor_id", null) : coverageQ.eq("tutor_id", normTutorId);
      const { data, error } = await coverageQ;

      if (error) {
        setClassCoverageEnabled(false);
        return;
      }

      setClassCoverageEnabled(true);
      const rows = data || [];
      const firstTopic = rows[0]?.topic || "";
      setSharedTopic(firstTopic);
      setSharedSubtopics(rows.filter(row => row.topic === firstTopic).map(row => row.subtopic));
    }

    loadClassCoverage();
  }, [sessionType, date, sessionTime, tutorId]);

  // ── Settings handlers ──────────────────────────────────────────────────────

  function openSettings() {
    setTempDates({ ...termDates });
    setEditingTerm(true);
  }

  function handleTempT1Change(val) {
    setTempDates(calcAllTermDates(val));
  }

  function handleTempTnChange(t, val) {
    setTempDates(prev => ({ ...prev, [`t${t}`]: val }));
  }

  function resetTnToCalc(t) {
    const calculated = addWeeks(tempDates.t1, (t - 1) * 12);
    setTempDates(prev => ({ ...prev, [`t${t}`]: calculated }));
  }

  async function saveTermDates() {
    setTermDates(tempDates);
    localStorage.setItem(lsDatesKey, JSON.stringify(tempDates));
    // Keep legacy key in sync so TutorCalendar can find it
    if (tempDates.t1) localStorage.setItem(`termStart_${sessionTime}`, tempDates.t1);
    if (canManageGlobalTermDates && termDatesGlobalEnabled) {
      setTermDatesSaving(true);
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase.from("centre_term_dates").upsert(
        {
          id: "default",
          t1: tempDates.t1 || null,
          t2: tempDates.t2 || null,
          t3: tempDates.t3 || null,
          t4: tempDates.t4 || null,
          updated_by: user?.id || null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "id" }
      );
      setTermDatesSaving(false);
      if (error) {
        setTermDatesGlobalEnabled(false);
        toast.error("Term dates saved locally, but not centre-wide", {
          description: "Run the centre term dates migration, then try again.",
        });
      } else {
        setTermDatesSource("centre");
        toast.success("Centre term dates updated for all tutors");
      }
    }
    setEditingTerm(false);
    setSelectedTerm(detectCurrentTerm(tempDates));
  }

  // ── Row handlers ───────────────────────────────────────────────────────────

  const BLANK = { present: true, hw_status: null, hw_note: "" };

  function markAllPresent() {
    setRows(prev => {
      const next = {};
      students.forEach(s => {
        next[s.student_id] = { ...(prev[s.student_id] || BLANK), present: true };
      });
      return next;
    });
    setIsDirty(true);
    setSaved(false);
  }

  function togglePresent(id) {
    setRows(prev => { const c = prev[id] || BLANK; return { ...prev, [id]: { ...c, present: !c.present } }; });
    setIsDirty(true);
    setSaved(false);
  }
  function setHw(id, val) {
    setRows(prev => { const c = prev[id] || BLANK; return { ...prev, [id]: { ...c, hw_status: c.hw_status === val ? null : val } }; });
    setIsDirty(true);
    setSaved(false);
  }
  function setNote(id, val) {
    setRows(prev => { const c = prev[id] || BLANK; return { ...prev, [id]: { ...c, hw_note: val } }; });
    setIsDirty(true);
    setSaved(false);
  }

  function setPrivateCoverageTopic(studentId, topic) {
    setSaved(false);
    setIsDirty(true);
    setPrivateCoverage(prev => ({
      ...prev,
      [studentId]: { topic, subtopics: [] },
    }));
  }

  function togglePrivateSubtopic(studentId, subtopic) {
    setSaved(false);
    setIsDirty(true);
    setPrivateCoverage(prev => {
      const current = prev[studentId] || { topic: "", subtopics: [] };
      const nextSubtopics = current.subtopics.includes(subtopic)
        ? current.subtopics.filter(item => item !== subtopic)
        : [...current.subtopics, subtopic];
      return { ...prev, [studentId]: { ...current, subtopics: nextSubtopics } };
    });
  }

  function toggleSharedSubtopic(subtopic) {
    setSaved(false);
    setIsDirty(true);
    setSharedSubtopics(prev =>
      prev.includes(subtopic)
        ? prev.filter(item => item !== subtopic)
        : [...prev, subtopic]
    );
  }

  async function saveSharedCoverage(normTutorId) {
    if (sessionType !== "class" || !date || !sharedTopic || !classCoverageEnabled) return;

    const selectedSubtopics = sharedSubtopics.length > 0 ? sharedSubtopics : [];
    const presentStudents = students.filter(s => rows[s.student_id]?.present ?? true);

    let deleteQ = supabase
      .from("class_session_coverage")
      .delete()
      .eq("session_time", sessionTime)
      .eq("date", date);
    deleteQ = normTutorId === null ? deleteQ.is("tutor_id", null) : deleteQ.eq("tutor_id", normTutorId);
    const { error: deleteError } = await deleteQ;

    if (deleteError) throw deleteError;
    if (selectedSubtopics.length === 0 || presentStudents.length === 0) return;

    const coverageRows = selectedSubtopics.map(subtopic => ({
      tutor_id: normTutorId,
      session_time: sessionTime,
      date,
      topic: sharedTopic,
      subtopic,
    }));

    const { error: coverageError } = await supabase
      .from("class_session_coverage")
      .insert(coverageRows);
    if (coverageError) throw coverageError;

    const today = new Date().toISOString().slice(0, 10);
    const studentCoverageRows = presentStudents.flatMap(student =>
      selectedSubtopics.map(subtopic => ({
        student_id: student.student_id,
        topic: sharedTopic,
        subtopic,
        covered: true,
        date_covered: today,
      }))
    );

    const { error: subtopicError } = await supabase
      .from("syllabus_subtopic_coverage")
      .upsert(studentCoverageRows, { onConflict: "student_id,topic,subtopic" });
    if (subtopicError) throw subtopicError;

    const topicComplete = coverageOptions.length > 0 && selectedSubtopics.length === coverageOptions.length;
    if (topicComplete) {
      const topicRows = presentStudents.map(student => ({
        student_id: student.student_id,
        topic: sharedTopic,
        covered: true,
        date_covered: today,
      }));
      const { error: topicError } = await supabase
        .from("syllabus_coverage")
        .upsert(topicRows, { onConflict: "student_id,topic" });
      if (topicError) throw topicError;
    }
  }

  async function savePrivateCoverage() {
    if (sessionType !== "private") return;
    const today = new Date().toISOString().slice(0, 10);
    const subtopicRows = [];
    const topicRows = [];

    students.forEach(student => {
      if (!(rows[student.student_id]?.present ?? true)) return;
      const entry = privateCoverage[student.student_id];
      if (!entry?.topic || !entry.subtopics?.length) return;

      const dotPoints = getSyllabusDotPoints(student.year_group, student.level || "", entry.topic);
      const coverageList = dotPoints.length > 0 ? dotPoints : [entry.topic];
      entry.subtopics.forEach(subtopic => {
        subtopicRows.push({
          student_id: student.student_id,
          topic: entry.topic,
          subtopic,
          covered: true,
          date_covered: today,
        });
      });

      if (coverageList.length > 0 && entry.subtopics.length === coverageList.length) {
        topicRows.push({
          student_id: student.student_id,
          topic: entry.topic,
          covered: true,
          date_covered: today,
        });
      }
    });

    if (subtopicRows.length > 0) {
      const { error } = await supabase
        .from("syllabus_subtopic_coverage")
        .upsert(subtopicRows, { onConflict: "student_id,topic,subtopic" });
      if (error) throw error;
    }

    if (topicRows.length > 0) {
      const { error } = await supabase
        .from("syllabus_coverage")
        .upsert(topicRows, { onConflict: "student_id,topic" });
      if (error) throw error;
    }
  }

  async function handleSave() {
    if (!date) {
      toast.error("Set term dates first", { description: "Use the ⚙ button to configure when each term starts." });
      return;
    }
    setSaving(true);
    const normTutorId  = tutorId || null;
    const encodedWeekN = encodeWeek(selectedTerm, week);

    const { data: { user } } = await supabase.auth.getUser();
    const updatedBy = user?.id ?? null;

    const records = students.map(s => ({
      session_time: sessionTime,
      student_id:   s.student_id,
      tutor_id:     normTutorId,
      date,
      week_number:  encodedWeekN,
      present:      rows[s.student_id]?.present ?? true,
      hw_status:    rows[s.student_id]?.hw_status ?? null,
      hw_note:      rows[s.student_id]?.hw_note ?? "",
      updated_by:   updatedBy,
    }));

    const { error } = await supabase
      .from("class_records")
      .upsert(records, { onConflict: "student_id,session_time,date,tutor_id" });
    if (!error) {
      try {
        await saveSharedCoverage(normTutorId);
        await savePrivateCoverage();
      } catch (coverageError) {
        console.error("Coverage save error:", coverageError);
        setClassCoverageEnabled(false);
        toast.error("Attendance saved, but syllabus coverage was not applied", {
          description: "Run the coverage migrations, then try again.",
        });
      }
    }

    setSaving(false);
    if (!error) {
      setSaved(true);
      setSavedAt(new Date());
      setIsDirty(false);
      setTimeout(() => setSaved(false), 2500);
      toast.success("Attendance saved");
    } else {
      console.error("Save error:", error);
      toast.error("Failed to save", { description: error.message });
    }
  }

  function handleReset() {
    setRows(buildDefaults());
    setSaved(false);
  }

  // ── Summary counts ─────────────────────────────────────────────────────────
  const allRows      = Object.values(rows);
  const presentCount = allRows.filter(r => r.present).length;
  const absentCount  = students.length - presentCount;
  const doneWell     = allRows.filter(r => r.hw_status === "good").length;
  const attempted    = allRows.filter(r => r.hw_status === "attempted").length;
  const notDone      = allRows.filter(r => r.hw_status === "not_done").length;

  const anyTermSet = Object.values(termDates).some(Boolean);

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-6 mt-2">

      {/* ── Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-6">
        <div>
          <h4 className="font-black text-slate-900 text-lg tracking-tight">Class Record</h4>
          {termDatesSource === "centre" && (
            <p className="text-xs text-blue-700 font-black mt-1 uppercase tracking-wide">
              Using centre term dates
            </p>
          )}
          <p className="text-sm text-slate-500 font-medium">Attendance &amp; homework — {sessionTime}</p>
        </div>

        <div className="flex flex-col items-end gap-2">
          {/* Term + week selectors */}
          <div className="flex items-center gap-2">
            {/* Term picker */}
            <select
              value={selectedTerm}
              onChange={e => { setSelectedTerm(Number(e.target.value)); setSaved(false); }}
              className="px-3 py-2 text-sm font-bold border border-slate-200 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            >
              {[1,2,3,4].map(t => (
                <option key={t} value={t}>
                  Term {t}{termDates[`t${t}`] ? "" : " (no date)"}
                </option>
              ))}
            </select>

            {/* Week picker */}
            <select
              value={week}
              onChange={e => { setWeek(Number(e.target.value)); setSaved(false); }}
              className="px-3 py-2 text-sm font-bold border border-slate-200 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            >
              {Array.from({ length: 10 }, (_, i) => i + 1).map(w => {
                const d = weekToDate(activeTermStart, w);
                return (
                  <option key={w} value={w}>
                    Week {w}{d ? ` — ${fmtDate(d)}` : ""}
                  </option>
                );
              })}
            </select>

            <button
              onClick={editingTerm ? () => setEditingTerm(false) : openSettings}
              title="Configure term dates"
              className={`p-2 border rounded-xl transition-all ${
                editingTerm
                  ? "bg-blue-50 border-blue-200 text-blue-600"
                  : "border-transparent text-slate-400 hover:text-blue-600 hover:bg-blue-50 hover:border-blue-100"
              }`}
            >
              <Settings size={16} />
            </button>

            <button
              onClick={handleReset}
              title="Reset to defaults"
              className="p-2 text-slate-400 hover:text-slate-700 hover:bg-white border border-transparent hover:border-slate-200 rounded-xl transition-all"
            >
              <RotateCcw size={16} />
            </button>
          </div>

          {/* ── Term dates settings panel ── */}
          {editingTerm && (
            <div className="bg-white border border-blue-200 rounded-2xl px-4 py-3 shadow-sm w-full max-w-sm">
              <p className="text-xs font-black text-slate-500 uppercase tracking-wider mb-3">
                Term dates — Week 1 start
              </p>

              <div className="space-y-2.5">
                {[1,2,3,4].map(t => {
                  const key        = `t${t}`;
                  const calculated = t === 1 ? null : addWeeks(tempDates.t1, (t-1) * 12);
                  const isModified = t > 1 && tempDates.t1 && calculated && tempDates[key] !== calculated;
                  return (
                    <div key={t} className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-500 w-12 shrink-0">Term {t}</span>
                      <input
                        type="date"
                        value={t === 1 ? tempDates.t1 : (tempDates[key] || "")}
                        onChange={e => t === 1 ? handleTempT1Change(e.target.value) : handleTempTnChange(t, e.target.value)}
                        className="flex-1 text-sm border border-slate-200 rounded-lg px-2 py-1.5 text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                      />
                      {t > 1 && isModified && (
                        <button
                          onClick={() => resetTnToCalc(t)}
                          title="Reset to auto-calculated date"
                          className="text-xs font-bold text-slate-400 hover:text-blue-600 whitespace-nowrap transition-colors"
                        >
                          ↺ auto
                        </button>
                      )}
                      {t > 1 && !isModified && tempDates.t1 && (
                        <span className="text-xs text-slate-300 font-medium w-8">auto</span>
                      )}
                    </div>
                  );
                })}
              </div>

              <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                T2–T4 are auto-set 12 weeks apart. Edit any date to override.
              </p>

              <button
                onClick={saveTermDates}
                disabled={!tempDates.t1 || termDatesSaving}
                className="mt-3 w-full px-3 py-2 bg-blue-600 text-white text-xs font-bold rounded-xl hover:bg-blue-700 disabled:opacity-40 transition-all"
              >
                {termDatesSaving
                  ? "Saving..."
                  : canManageGlobalTermDates
                    ? "Save centre term dates"
                    : "Save term dates locally"}
              </button>
              {canManageGlobalTermDates && (
                <p className="text-xs text-blue-700 font-bold mt-2 leading-relaxed">
                  These dates will load for tutors across all sessions.
                </p>
              )}
            </div>
          )}

          {/* Nudge if no term dates set */}
          {!anyTermSet && !editingTerm && (
            <p className="flex items-center gap-1.5 text-xs text-amber-600 font-semibold">
              <AlertTriangle size={13} />
              Configure term dates first
            </p>
          )}
        </div>
      </div>

      {/* ── Column labels ── */}
      {sessionType === "class" && (
        <div className="mb-5 bg-white border border-violet-200 rounded-2xl p-4">
          <div className="flex flex-col lg:flex-row lg:items-start gap-4">
            <div className="flex items-start gap-3 min-w-0 lg:w-72">
              <div className="w-10 h-10 rounded-2xl bg-violet-50 border border-violet-100 text-violet-700 flex items-center justify-center shrink-0">
                <BookOpen size={18} />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-black text-slate-900">Shared class coverage</p>
                <p className="text-xs font-medium text-slate-500 mt-0.5">
                  Saving applies selected subtopics to present students only.
                </p>
              </div>
            </div>

            <div className="flex-1 space-y-3">
              {!classCoverageEnabled && (
                <div className="text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                  Shared coverage needs the session/class coverage migration before it can save.
                </div>
              )}
              <select
                value={sharedTopic}
                onChange={e => {
                  setSharedTopic(e.target.value);
                  setSharedSubtopics([]);
                  setSaved(false);
                }}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-violet-300"
                disabled={!topicOptions.length}
              >
                <option value="">
                  {topicOptions.length ? "Choose topic taught today..." : "No syllabus topics found for this class"}
                </option>
                {Object.entries(syllabusMap).map(([area, topics]) => (
                  <optgroup key={area} label={area}>
                    {topics.map(topic => <option key={topic} value={topic}>{topic}</option>)}
                  </optgroup>
                ))}
              </select>

              {sharedTopic && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-black uppercase tracking-wider text-slate-400">
                      Subtopics taught
                    </p>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSharedSubtopics(coverageOptions)}
                        className="text-xs font-black text-violet-700 bg-violet-50 border border-violet-100 rounded-lg px-2 py-1"
                      >
                        Select all
                      </button>
                      <button
                        type="button"
                        onClick={() => setSharedSubtopics([])}
                        className="text-xs font-black text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {coverageOptions.map(subtopic => {
                      const active = sharedSubtopics.includes(subtopic);
                      return (
                        <button
                          key={subtopic}
                          type="button"
                          onClick={() => toggleSharedSubtopic(subtopic)}
                          className={`flex items-start gap-2 text-left text-xs font-bold rounded-xl border px-3 py-2 transition-all ${
                            active
                              ? "bg-violet-50 border-violet-200 text-violet-800"
                              : "bg-white border-slate-200 text-slate-600 hover:border-violet-200 hover:bg-violet-50/40"
                          }`}
                        >
                          <span className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                            active ? "bg-violet-500 border-violet-500" : "border-slate-300"
                          }`}>
                            {active && <CheckCircle size={10} className="text-white" strokeWidth={3} />}
                          </span>
                          <span>{subtopic}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

            </div>
          </div>
        </div>
      )}

      {sessionType === "private" && (
        <div className="mb-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white border border-slate-200 rounded-2xl px-4 py-3">
          <div>
            <p className="text-sm font-black text-slate-900">Private record</p>
            <p className="text-xs font-medium text-slate-500 mt-0.5">
              Attendance, homework and notes only. Add syllabus coverage only when needed.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowPrivateCoverage(prev => !prev)}
            className={`inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-black transition-all ${
              showPrivateCoverage
                ? "bg-blue-50 border-blue-200 text-blue-800"
                : "bg-white border-slate-200 text-slate-600 hover:border-blue-200 hover:bg-blue-50"
            }`}
          >
            <BookOpen size={14} />
            {showPrivateCoverage ? "Hide syllabus coverage" : "Add syllabus coverage"}
          </button>
        </div>
      )}

      {sessionType === "private" && showPrivateCoverage && (
        <div className="mb-5 bg-blue-50/50 border border-blue-100 rounded-2xl p-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white border border-blue-100 text-blue-700 flex items-center justify-center shrink-0">
              <BookOpen size={18} />
            </div>
            <div>
              <p className="text-sm font-black text-slate-900">Optional syllabus coverage</p>
              <p className="text-xs font-medium text-slate-500 mt-0.5">
                Choose what each present student worked on; saving updates their syllabus ticks without showing those topics in the private record history.
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="hidden sm:grid grid-cols-[1fr_72px_260px_160px] gap-3 px-4 pb-2 border-b border-slate-200 sticky top-0 z-10 bg-slate-50">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Student</span>
        <div className="flex flex-col items-center gap-1">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Present</span>
          <button
            type="button"
            onClick={markAllPresent}
            className="text-[10px] font-bold text-slate-400 hover:text-blue-600 whitespace-nowrap leading-none"
          >
            all ✓
          </button>
        </div>
        <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Homework</span>
        <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Note</span>
      </div>

      {/* ── Student rows ── */}
      {loading ? (
        <div className="text-center py-8 text-slate-400 font-medium text-sm">Loading records…</div>
      ) : (
        <div className="space-y-1">
          {students.map(s => {
            const row      = rows[s.student_id] || { present: true, hw_status: null, hw_note: "" };
            const isAbsent = !row.present;
            const showStudentCoverage = sessionType === "private" && showPrivateCoverage;
            const studentCoverage = showStudentCoverage ? (privateCoverage[s.student_id] || { topic: "", subtopics: [] }) : { topic: "", subtopics: [] };
            const studentSyllabusMap = showStudentCoverage ? getSyllabusCoverageMap(s.year_group, s.level || "") : {};
            const studentTopics = Object.values(studentSyllabusMap).flat();
            const studentDotPoints = studentCoverage.topic
              ? getSyllabusDotPoints(s.year_group, s.level || "", studentCoverage.topic)
              : [];
            const studentCoverageOptions = studentDotPoints.length > 0
              ? studentDotPoints
              : studentCoverage.topic ? [studentCoverage.topic] : [];

            return (
              <div
                key={s.student_id}
                className={`flex flex-wrap gap-x-3 gap-y-2 sm:grid sm:grid-cols-[1fr_72px_260px_160px] sm:gap-3 items-center px-4 py-3 rounded-2xl transition-all ${
                  isAbsent ? "bg-rose-50/50" : "hover:bg-white"
                }`}
              >
                {/* Avatar + name */}
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className={`w-9 h-9 rounded-[14px] flex items-center justify-center text-xs font-black shrink-0 transition-colors ${
                    isAbsent ? "bg-rose-100 text-rose-500" : "bg-blue-100 text-blue-700"
                  }`}>
                    {initials(s.full_name)}
                  </div>
                  <div className="min-w-0">
                    <p className={`font-bold text-sm truncate ${isAbsent ? "line-through text-slate-400" : "text-slate-900"}`}>
                      {s.full_name}
                    </p>
                  </div>
                </div>

                {/* Attendance checkbox */}
                <div className="flex justify-center shrink-0">
                  <button
                    onClick={() => togglePresent(s.student_id)}
                    className={`w-8 h-8 rounded-xl border-2 flex items-center justify-center transition-all ${
                      row.present
                        ? "bg-blue-600 border-blue-600"
                        : "bg-white border-slate-300 hover:border-slate-400"
                    }`}
                    aria-label={row.present ? "Mark absent" : "Mark present"}
                  >
                    {row.present && <CheckCircle size={16} className="text-white" strokeWidth={3} />}
                  </button>
                </div>

                {/* Homework tier */}
                <div className={`flex gap-1.5 w-full sm:w-auto ${isAbsent ? "opacity-40 pointer-events-none" : ""}`}>
                  {HW_TIERS.map(tier => (
                    <button
                      key={tier.value}
                      onClick={() => setHw(s.student_id, tier.value)}
                      disabled={isAbsent}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                        row.hw_status === tier.value
                          ? tier.activeClass
                          : "border-slate-200 text-slate-400 hover:border-slate-300 hover:text-slate-600 bg-white"
                      }`}
                    >
                      {tier.label}
                    </button>
                  ))}
                </div>

                {/* Note */}
                <textarea
                  rows={2}
                  value={row.hw_note}
                  onChange={e => setNote(s.student_id, e.target.value)}
                  placeholder="Add note…"
                  disabled={isAbsent}
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all resize-none disabled:opacity-40 disabled:bg-slate-50"
                />

                {showStudentCoverage && (
                  <div className="w-full sm:col-span-4 rounded-xl border border-slate-100 bg-white/80 px-3 py-2">
                    <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-2">
                      <select
                        value={studentCoverage.topic}
                        onChange={e => setPrivateCoverageTopic(s.student_id, e.target.value)}
                        disabled={isAbsent || !studentTopics.length}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 disabled:opacity-45 focus:outline-none focus:ring-2 focus:ring-blue-300"
                      >
                        <option value="">
                          {studentTopics.length ? "Topic worked on..." : "No syllabus for this student"}
                        </option>
                        {Object.entries(studentSyllabusMap).map(([area, topics]) => (
                          <optgroup key={area} label={area}>
                            {topics.map(topic => <option key={topic} value={topic}>{topic}</option>)}
                          </optgroup>
                        ))}
                      </select>
                      <div className="flex flex-wrap gap-1.5">
                        {studentCoverageOptions.map(subtopic => {
                          const active = studentCoverage.subtopics.includes(subtopic);
                          return (
                            <button
                              key={subtopic}
                              type="button"
                              disabled={isAbsent}
                              onClick={() => togglePrivateSubtopic(s.student_id, subtopic)}
                              className={`text-xs font-bold px-2.5 py-1.5 rounded-lg border transition-all disabled:opacity-45 ${
                                active
                                  ? "bg-blue-50 border-blue-200 text-blue-800"
                                  : "bg-white border-slate-200 text-slate-500 hover:border-blue-200 hover:bg-blue-50"
                              }`}
                            >
                              {subtopic}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ── Summary + Save ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mt-6 pt-5 border-t border-slate-200">
        <div className="flex flex-wrap gap-2">
          <span className="px-3 py-1 rounded-xl text-xs font-bold bg-blue-50 border border-blue-100 text-blue-700">
            {presentCount}/{students.length} present
          </span>
          {absentCount > 0 && (
            <span className="px-3 py-1 rounded-xl text-xs font-bold bg-rose-50 border border-rose-100 text-rose-700">
              {absentCount} absent
            </span>
          )}
          {doneWell > 0 && (
            <span className="answer-correct px-3 py-1 rounded-xl text-xs font-bold border">
              {doneWell} Done well
            </span>
          )}
          {attempted > 0 && (
            <span className="px-3 py-1 rounded-xl text-xs font-bold bg-amber-50 border border-amber-100 text-amber-700">
              {attempted} attempted
            </span>
          )}
          {notDone > 0 && (
            <span className="px-3 py-1 rounded-xl text-xs font-bold bg-rose-50 border border-rose-100 text-rose-700">
              {notDone} not done
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          {isDirty && !saved && !saving && (
            <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-600">
              <AlertTriangle size={12} />
              Unsaved changes
            </span>
          )}
          {savedAt && !isDirty && (
            <span className="text-xs text-slate-400 font-medium">
              Last saved {fmtRelative(savedAt)}
            </span>
          )}
        </div>
        <button
          onClick={handleSave}
          disabled={saving || saved || !date}
          className={`flex items-center gap-2 px-6 py-2.5 rounded-xl font-bold text-sm transition-all shadow-sm ${
            saved
              ? "bg-emerald-500 text-white"
              : "bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-60"
          }`}
        >
          {saved ? (
            <><CheckCircle size={16} /> Saved!</>
          ) : saving ? (
            "Saving…"
          ) : (
            <><Save size={16} /> Save record</>
          )}
        </button>
      </div>
    </div>
  );
}
