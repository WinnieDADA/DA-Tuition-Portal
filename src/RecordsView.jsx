import { useState, useEffect, useCallback } from "react";
import { supabase } from "./supabaseClient";
import { Search, ChevronDown, ChevronRight, Trash2, ClipboardList, Check, X } from "lucide-react";

function relativeTime(isoStr) {
  if (!isoStr) return null;
  const diffMs   = Date.now() - new Date(isoStr).getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHrs  = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffMins < 2)  return "just now";
  if (diffHrs  < 1)  return `${diffMins} min ago`;
  if (diffDays < 1)  return `${diffHrs} hour${diffHrs !== 1 ? "s" : ""} ago`;
  if (diffDays < 7)  return `${diffDays} day${diffDays !== 1 ? "s" : ""} ago`;
  return new Date(isoStr).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}
import QueryState from "./QueryState";
import { Skeleton, SkeletonRow } from "./ui/Skeleton";
import { useConfirm } from "./ui/Confirm";
import { tokens } from "./ui/theme";
import { motion as Motion } from "framer-motion";
import { useMotionProfile } from "./MotionContext";

const HW_META = {
  good:      { label: "Done well", cls: "answer-correct border" },
  attempted: { label: "Attempted", cls: "bg-amber-50 text-amber-700 border-amber-200"       },
  not_done:  { label: "Not done",  cls: "bg-rose-50 text-rose-700 border-rose-200"           },
};

function fmtDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

/** Decode encoded week_number into a display label.
 *  1–10 = T1 W1–W10 (backward-compat), 11–20 = T2 W1–W10, etc. */
function decodeWeekLabel(wn) {
  if (wn == null) return null;
  const term = Math.ceil(wn / 10);
  const week = ((wn - 1) % 10) + 1;
  return `T${term} W${week}`;
}

export default function RecordsView({ tutorId = null }) {
  const confirm = useConfirm();
  const { profileId } = useMotionProfile();
  const [records, setRecords]           = useState([]);
  const [loading, setLoading]           = useState(true);
  const [error,   setError]             = useState(null);
  const [search, setSearch]             = useState(() => sessionStorage.getItem("da_records_search") ?? "");
  const [filterSession, setFilterSession] = useState(() => sessionStorage.getItem("da_records_session") ?? "all");
  const [filterWeek, setFilterWeek]     = useState(() => sessionStorage.getItem("da_records_week") ?? "all");
  const [filterHw, setFilterHw]         = useState(() => sessionStorage.getItem("da_records_hw") ?? "all");
  const [collapsedWeeks, setCollapsedWeeks] = useState({});
  const [deletingBusy, setDeletingBusy]   = useState(false);
  const [selectMode,   setSelectMode]     = useState(false);
  const [selectedWeeks, setSelectedWeeks] = useState(new Set());
  const [sessionSettings, setSessionSettings] = useState({});
  const [classCoverage, setClassCoverage] = useState({});
  const [updaterNames, setUpdaterNames] = useState({});  // uuid → display name

  // Persist filters across navigation (reset when tab closes via sessionStorage)
  useEffect(() => { sessionStorage.setItem("da_records_search",  search);        }, [search]);
  useEffect(() => { sessionStorage.setItem("da_records_session", filterSession);  }, [filterSession]);
  useEffect(() => { sessionStorage.setItem("da_records_week",    filterWeek);     }, [filterWeek]);
  useEffect(() => { sessionStorage.setItem("da_records_hw",      filterHw);       }, [filterHw]);

  // Derived filter lists
  const sessions = [...new Set(records.map(r => r.session_time).filter(Boolean))].sort();
  const weeks    = [...new Set(records.map(r => r.week_number).filter(v => v != null))].sort((a, b) => a - b);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let query = supabase
        .from("class_records")
        .select(`
          student_id, session_time, tutor_id, date, week_number,
          present, hw_status, hw_note, updated_at, updated_by,
          profiles ( full_name, year_group )
        `)
        .order("week_number", { ascending: true })
        .order("date",        { ascending: true });

      if (tutorId) {
        // Named tutor (or admin impersonating): filter directly by tutor_id
        query = query.eq("tutor_id", tutorId);
      } else {
        // Admin's own view: their students have tutor_id = NULL in profiles.
        // Fetch those student IDs and scope the records to them.
        const { data: adminStudents } = await supabase
          .from("profiles")
          .select("student_id")
          .is("tutor_id", null);
        const adminIds = (adminStudents || []).map(s => s.student_id);
        if (adminIds.length > 0) {
          query = query.in("student_id", adminIds);
        } else {
          // No students found — return empty rather than fetching everything
          setRecords([]);
          setLoading(false);
          return;
        }
      }

      const { data, error: queryError } = await query;
      if (queryError) throw queryError;
      const nextRecords = data || [];
      setRecords(nextRecords);

      // Resolve display names for updated_by UUIDs
      const updaterIds = [...new Set(nextRecords.map(r => r.updated_by).filter(Boolean))];
      if (updaterIds.length > 0) {
        const { data: staffRows } = await supabase
          .from("staff_roles")
          .select("id, full_name")
          .in("id", updaterIds);
        const nameMap = {};
        (staffRows || []).forEach(s => { nameMap[s.id] = s.full_name || "Staff"; });
        setUpdaterNames(nameMap);
      } else {
        setUpdaterNames({});
      }

      const sessionNames = [...new Set(nextRecords.map(r => r.session_time).filter(Boolean))];
      const tutorIds = [...new Set(nextRecords.map(r => r.tutor_id).filter(v => v != null && v !== ""))];
      const coverageDates = [...new Set(nextRecords.map(r => r.date).filter(Boolean))];

      if (sessionNames.length > 0 && tutorIds.length > 0) {
        const { data: settings } = await supabase
          .from("tutor_session_settings")
          .select("tutor_id, session_time, session_type")
          .in("session_time", sessionNames)
          .in("tutor_id", tutorIds);
        const settingsMap = {};
        (settings || []).forEach(row => {
          settingsMap[`${row.tutor_id}|${row.session_time}`] = row.session_type;
        });
        setSessionSettings(settingsMap);

        if (coverageDates.length > 0) {
          const { data: coverageRows } = await supabase
            .from("class_session_coverage")
            .select("tutor_id, session_time, date, topic, subtopic")
            .in("session_time", sessionNames)
            .in("tutor_id", tutorIds)
            .in("date", coverageDates);
          const coverageMap = {};
          (coverageRows || []).forEach(row => {
            const key = `${row.tutor_id}|${row.session_time}|${row.date}`;
            if (!coverageMap[key]) coverageMap[key] = { topic: row.topic, subtopics: [] };
            if (!coverageMap[key].subtopics.includes(row.subtopic)) coverageMap[key].subtopics.push(row.subtopic);
          });
          setClassCoverage(coverageMap);
        } else {
          setClassCoverage({});
        }
      } else {
        setSessionSettings({});
        setClassCoverage({});
      }
    } catch (err) {
      console.error("RecordsView load failed:", err);
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [tutorId]);

  useEffect(() => { load(); }, [load]);

  // Apply filters
  const filtered = records.filter(r => {
    if (filterSession !== "all" && r.session_time !== filterSession) return false;
    if (filterWeek    !== "all" && String(r.week_number) !== filterWeek) return false;
    if (filterHw !== "all") {
      if (filterHw === "absent"  &&  r.present)               return false;
      if (filterHw === "present" && !r.present)               return false;
      if (!["absent","present"].includes(filterHw) && r.hw_status !== filterHw) return false;
    }
    if (search) {
      const name = (r.profiles?.full_name || "").toLowerCase();
      if (!name.includes(search.toLowerCase())) return false;
    }
    return true;
  });

  // Group by week label
  const grouped = {};
  filtered.forEach(r => {
    const key = r.week_number != null ? (decodeWeekLabel(r.week_number) ?? `Week ${r.week_number}`) : `Date: ${r.date}`;
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(r);
  });

  const weekKeys = Object.keys(grouped).sort((a, b) => {
    // Sort by raw week_number — grab one record from each group to get it
    const getWn = (label) => {
      const rec = filtered.find(r => {
        const k = r.week_number != null ? (decodeWeekLabel(r.week_number) ?? `Week ${r.week_number}`) : `Date: ${r.date}`;
        return k === label;
      });
      return rec?.week_number ?? 999;
    };
    return getWn(a) - getWn(b);
  });

  function toggleWeek(key) {
    setCollapsedWeeks(prev => ({ ...prev, [key]: !prev[key] }));
  }

  async function deleteWeek(weekLabel, weekNumber, targetRecs) {
    const sessionNames = [...new Set(targetRecs.map(r => r.session_time).filter(Boolean))];
    const sessionText  = sessionNames.length > 0 ? ` for ${sessionNames.join(", ")}` : "";
    const ok = await confirm(
      `Permanently delete ${targetRecs.length} class record${targetRecs.length !== 1 ? "s" : ""} for ${weekLabel}?`,
      {
        title: "Delete class records",
        description: `You are removing all attendance, homework status, and notes${sessionText} during ${weekLabel}. This cannot be undone.`,
        confirmLabel: "Delete records",
        variant: "danger",
      }
    );
    if (!ok) return;

    setDeletingBusy(true);
    try {
      // Scope to the exact visible rows — prevents week_number-only deletes
      // from crossing session or student boundaries (especially for admins).
      const studentIds = targetRecs.map(r => r.student_id);
      let q = supabase
        .from("class_records")
        .delete()
        .eq("week_number", weekNumber)
        .in("student_id", studentIds);
      if (tutorId) q = q.eq("tutor_id", tutorId);
      if (sessionNames.length > 0) q = q.in("session_time", sessionNames);
      const { error: delErr } = await q;
      if (delErr) throw delErr;
      setRecords(prev => prev.filter(r => r.week_number !== weekNumber || !studentIds.includes(r.student_id)));
    } catch (err) {
      console.error("Delete week failed:", err);
    } finally {
      setDeletingBusy(false);
    }
  }

  return (
    <div className="max-w-6xl mx-auto p-8">

      {/* ── Page header ── */}
      <div className="mb-8">
        <h2 className="font-cinzel font-semibold text-da-navy text-2xl md:text-3xl tracking-wide">Class Records</h2>
        <p className="text-slate-500 font-medium mt-1">Browse attendance and homework data for your sessions</p>
      </div>

      {/* ── Filter bar ── */}
      <div className={`flex flex-wrap items-center gap-3 mb-6 p-4 ${tokens.card}`}>
        {/* Student search */}
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search student…"
            className="pl-8 pr-4 py-2 text-sm border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 w-48 transition-all"
          />
        </div>

        {/* Session */}
        <select
          value={filterSession}
          onChange={e => setFilterSession(e.target.value)}
          className="px-3 py-2 text-sm font-medium border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
        >
          <option value="all">All sessions</option>
          {sessions.map(s => <option key={s} value={s}>{s}</option>)}
        </select>

        {/* Week */}
        <select
          value={filterWeek}
          onChange={e => setFilterWeek(e.target.value)}
          className="px-3 py-2 text-sm font-medium border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
        >
          <option value="all">All weeks</option>
          {weeks.map(w => <option key={w} value={String(w)}>{decodeWeekLabel(w) ?? `Week ${w}`}</option>)}
        </select>

        {/* Attendance / HW */}
        <select
          value={filterHw}
          onChange={e => setFilterHw(e.target.value)}
          className="px-3 py-2 text-sm font-medium border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
        >
          <option value="all">All statuses</option>
          <option value="present">Present</option>
          <option value="absent">Absent</option>
          <option value="good">Done well</option>
          <option value="attempted">Attempted</option>
          <option value="not_done">Not done</option>
        </select>

        <span className="text-sm font-bold text-slate-400">
          {filtered.length} record{filtered.length !== 1 ? "s" : ""}
        </span>
        <button
          onClick={() => { setSelectMode(s => !s); setSelectedWeeks(new Set()); }}
          className={`ml-auto flex items-center gap-1.5 px-3 py-2 rounded-xl font-bold text-sm border transition-all shrink-0 ${
            selectMode ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"
          }`}
        >
          {selectMode ? <><X size={14} /> Cancel</> : <><Check size={14} /> Select weeks</>}
        </button>
      </div>

      {/* ── Content ── */}
      {error ? (
        <QueryState loading={false} error={error} onRetry={load} minHeight="40vh" />
      ) : loading ? (
        <div className="space-y-4">
          {[0, 1, 2].map(i => (
            <div key={i} className={`${tokens.card} overflow-hidden`}>
              <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-3">
                <Skeleton className="h-5 w-24 rounded" />
                <Skeleton className="h-5 w-16 rounded ml-auto" />
              </div>
              <div className="divide-y divide-slate-100">
                {[0, 1, 2, 3].map(j => <SkeletonRow key={j} cols={4} />)}
              </div>
            </div>
          ))}
        </div>
      ) : weekKeys.length === 0 ? (
        <div className="text-center py-20 bg-slate-50 border-2 border-dashed border-slate-200 rounded-3xl">
          <div className="flex justify-center mb-4 text-slate-300"><ClipboardList size={40} /></div>
          {records.length === 0 ? (
            <>
              <p className="text-slate-500 font-bold text-lg">No class records yet</p>
              <p className="text-sm text-slate-400 mt-1">Class records appear here after you save them in the Sessions view.</p>
            </>
          ) : (
            <>
              <p className="text-slate-500 font-bold text-lg">No records match your filters</p>
              <p className="text-sm text-slate-400 mt-1">Try adjusting or clearing the filters above.</p>
              <button
                onClick={() => { setSearch(""); setFilterSession("all"); setFilterWeek("all"); setFilterHw("all"); sessionStorage.removeItem("da_records_search"); sessionStorage.removeItem("da_records_session"); sessionStorage.removeItem("da_records_week"); sessionStorage.removeItem("da_records_hw"); }}
                className="mt-4 px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 text-sm font-bold transition-colors"
              >
                Clear all filters
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Bulk action bar */}
          {selectMode && (
            <div className="flex items-center gap-3 p-3 bg-slate-50 border border-slate-200 rounded-2xl">
              <button
                onClick={() => setSelectedWeeks(
                  weekKeys.every(k => selectedWeeks.has(k)) ? new Set() : new Set(weekKeys)
                )}
                className="text-sm font-bold text-blue-600 hover:text-blue-700"
              >
                {weekKeys.every(k => selectedWeeks.has(k)) ? "Deselect all" : "Select all"}
              </button>
              <span className="text-sm font-bold text-slate-700">
                {selectedWeeks.size > 0 ? `${selectedWeeks.size} week${selectedWeeks.size !== 1 ? "s" : ""} selected` : "None selected"}
              </span>
              {selectedWeeks.size > 0 && (
                <button
                  disabled={deletingBusy}
                  onClick={async () => {
                    const labels = [...selectedWeeks];
                    const totalRecs = labels.flatMap(l => grouped[l] || []);
                    const ok = await confirm(
                      `Permanently delete records for ${labels.length} week${labels.length !== 1 ? "s" : ""}?`,
                      {
                        title: "Bulk delete class records",
                        description: `You are removing ${totalRecs.length} record${totalRecs.length !== 1 ? "s" : ""} across ${labels.join(", ")}. This cannot be undone.`,
                        confirmLabel: "Delete all",
                        variant: "danger",
                      }
                    );
                    if (!ok) return;
                    setDeletingBusy(true);
                    try {
                      for (const label of labels) {
                        const recs = grouped[label] || [];
                        const weekNumber = recs[0]?.week_number;
                        const studentIds = recs.map(r => r.student_id);
                        if (weekNumber != null && studentIds.length > 0) {
                          await supabase.from("class_records").delete()
                            .eq("week_number", weekNumber)
                            .in("student_id", studentIds);
                        }
                      }
                      setRecords(prev => prev.filter(r => {
                        const label = decodeWeekLabel(r.week_number);
                        return !selectedWeeks.has(label);
                      }));
                      setSelectedWeeks(new Set());
                      setSelectMode(false);
                    } finally {
                      setDeletingBusy(false);
                    }
                  }}
                  className="ml-auto flex items-center gap-2 px-4 py-2 bg-rose-600 text-white text-sm font-bold rounded-xl hover:bg-rose-700 transition-all disabled:opacity-50"
                >
                  <Trash2 size={14} /> Delete selected
                </button>
              )}
            </div>
          )}
          {weekKeys.map((weekLabel, i) => {
            const recs      = grouped[weekLabel];
            const collapsed = collapsedWeeks[weekLabel];

            // Stats for the week header
            const presentN  = recs.filter(r => r.present).length;
            const absentN   = recs.length - presentN;
            const doneWellN = recs.filter(r => r.hw_status === "good").length;
            const notDoneN  = recs.filter(r => r.hw_status === "not_done").length;
            const sampleDate = recs[0]?.date;
            const classCoverageItems = Object.values(
              recs.reduce((acc, r) => {
                const settingsKey = `${r.tutor_id}|${r.session_time}`;
                if (sessionSettings[settingsKey] !== "class") return acc;
                const coverageKey = `${r.tutor_id}|${r.session_time}|${r.date}`;
                const coverage = classCoverage[coverageKey];
                if (!coverage?.topic) return acc;
                acc[coverageKey] = {
                  session: r.session_time,
                  topic: coverage.topic,
                  subtopics: coverage.subtopics || [],
                };
                return acc;
              }, {})
            );

            return (
              <Motion.div
                key={weekLabel}
                initial={profileId === "minimal" ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{
                  duration: profileId === "off" ? 0 : profileId === "minimal" ? 0.18 : 0.28,
                  ease: [0.22, 1, 0.36, 1],
                  delay: profileId === "off" ? 0 : Math.min(i * 0.06, 0.3),
                }}
                className={`${tokens.card} overflow-clip`}
              >

                {/* Week header (collapsible) */}
                <div className="flex items-center border-b border-slate-200 bg-slate-50 hover:bg-slate-100 transition-colors sticky top-0 z-10">
                  <button
                    onClick={() => toggleWeek(weekLabel)}
                    className="flex-1 flex flex-col sm:flex-row sm:items-center sm:justify-between px-4 sm:px-6 py-3 sm:py-4 text-left gap-2"
                  >
                    {/* Left: chevron + label + date */}
                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-2 shrink-0">
                        {collapsed
                          ? <ChevronRight size={18} className="text-slate-400" />
                          : <ChevronDown  size={18} className="text-slate-400" />
                        }
                        <h3 className="font-black text-slate-900 text-base">{weekLabel}</h3>
                      </div>
                      {sampleDate && (
                        <span className="text-sm text-slate-400 font-medium">{fmtDate(sampleDate)}</span>
                      )}
                    </div>

                    {/* Mini summary pills */}
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-blue-700 bg-blue-50 border border-blue-100 px-2.5 py-1 rounded-full">
                        {presentN}/{recs.length} present
                      </span>
                      {absentN > 0 && (
                        <span className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-100 px-2.5 py-1 rounded-full">
                          {absentN} absent
                        </span>
                      )}
                      {doneWellN > 0 && (
                        <span className="answer-correct text-xs font-bold border px-2.5 py-1 rounded-full">
                          {doneWellN} Done well
                        </span>
                      )}
                      {notDoneN > 0 && (
                        <span className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-100 px-2.5 py-1 rounded-full">
                          {notDoneN} didn't do HW
                        </span>
                      )}
                    </div>
                  </button>

                  {/* Delete control */}
                  {selectMode && (
                    <div className="px-3 shrink-0 flex items-center">
                      <button
                        onClick={e => { e.stopPropagation(); setSelectedWeeks(prev => { const n = new Set(prev); n.has(weekLabel) ? n.delete(weekLabel) : n.add(weekLabel); return n; }); }}
                        className={`w-5 h-5 rounded-md border-2 flex items-center justify-center transition-all ${selectedWeeks.has(weekLabel) ? "bg-blue-600 border-blue-600" : "border-slate-300 bg-white"}`}
                      >
                        {selectedWeeks.has(weekLabel) && <Check size={12} className="text-white" strokeWidth={3} />}
                      </button>
                    </div>
                  )}
                  <div className="px-3 shrink-0">
                    <button
                      onClick={() => deleteWeek(weekLabel, recs[0].week_number, recs)}
                      disabled={deletingBusy}
                      title="Delete this week's records"
                      aria-label={`Delete records for ${weekLabel}`}
                      className="w-8 h-8 flex items-center justify-center text-slate-300 hover:text-rose-500 hover:bg-rose-50 rounded-lg transition-all disabled:opacity-50"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                {classCoverageItems.length > 0 && (
                  <div className="border-b border-slate-100 bg-violet-50/40 px-6 py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-black uppercase tracking-wider text-violet-700">
                        Topics taught
                      </span>
                      {classCoverageItems.map(item => (
                        <span
                          key={`${item.session}-${item.topic}`}
                          className="records-topic-chip text-xs font-bold text-violet-800 bg-white border border-violet-200 rounded-full px-2.5 py-1"
                          title={item.subtopics.join(", ")}
                        >
                          {item.session}: {item.topic}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Row table */}
                {!collapsed && (
                  <div>
                    {/* Column headers — desktop only */}
                    <div className="hidden sm:grid grid-cols-[2fr_1.2fr_90px_180px_1fr] gap-4 px-6 py-2 border-b border-slate-100">
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Student</span>
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Session</span>
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Attendance</span>
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Homework</span>
                      <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Note</span>
                    </div>

                    <div className="divide-y divide-slate-100">
                      {recs
                        .sort((a, b) =>
                          (a.profiles?.full_name || "").localeCompare(b.profiles?.full_name || "")
                        )
                        .map(r => {
                          const hw = HW_META[r.hw_status];
                          return (
                            <div key={`${r.student_id}-${r.date}`} className="hover:bg-slate-50 transition-colors">

                              {/* ── Mobile card layout ── */}
                              <div className="sm:hidden flex items-start justify-between px-4 py-3 gap-3">
                                <div className="flex-1 min-w-0">
                                  <p className="font-bold text-sm text-slate-900 leading-snug">
                                    {r.profiles?.full_name || r.student_id}
                                  </p>
                                  {r.profiles?.year_group && (
                                    <p className="text-xs text-slate-400 font-medium">{r.profiles.year_group}</p>
                                  )}
                                  {r.updated_at && (
                                    <p className="text-xs text-slate-300 mt-0.5">
                                      Updated {relativeTime(r.updated_at)}{r.updated_by && updaterNames[r.updated_by] ? ` by ${updaterNames[r.updated_by]}` : ""}
                                    </p>
                                  )}
                                  <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                                    {r.session_time && (
                                      <span className="text-xs text-slate-400 font-medium">{r.session_time}</span>
                                    )}
                                    <span className={`text-xs font-bold ${r.present ? "text-blue-700" : "text-rose-600"}`}>
                                      {r.present ? "✓ Present" : "✗ Absent"}
                                    </span>
                                  </div>
                                  {r.hw_note && (
                                    <p className="text-xs text-slate-400 mt-1 italic">{r.hw_note}</p>
                                  )}
                                </div>
                                <div className="shrink-0 pt-0.5">
                                  {hw ? (
                                    <span className={`inline-block text-xs font-bold px-2.5 py-1 rounded-full border ${hw.cls}`}>
                                      {hw.label}
                                    </span>
                                  ) : (
                                    <span className="text-xs text-slate-300 font-medium">—</span>
                                  )}
                                </div>
                              </div>

                              {/* ── Desktop table row ── */}
                              <div className="hidden sm:grid grid-cols-[2fr_1.2fr_90px_180px_1fr] gap-4 px-6 py-3 items-center">
                                {/* Student name */}
                                <div>
                                  <p className="font-bold text-sm text-slate-900">
                                    {r.profiles?.full_name || r.student_id}
                                  </p>
                                  {r.profiles?.year_group && (
                                    <p className="text-xs text-slate-400 font-medium">{r.profiles.year_group}</p>
                                  )}
                                  {r.updated_at && (
                                    <p className="text-xs text-slate-300 mt-0.5">
                                      Updated {relativeTime(r.updated_at)}{r.updated_by && updaterNames[r.updated_by] ? ` by ${updaterNames[r.updated_by]}` : ""}
                                    </p>
                                  )}
                                </div>

                                {/* Session */}
                                <span className="text-sm text-slate-500 font-medium">{r.session_time || "—"}</span>

                                {/* Attendance */}
                                <span className={`text-xs font-bold ${r.present ? "text-blue-700" : "text-rose-600"}`}>
                                  {r.present ? "✓ Present" : "✗ Absent"}
                                </span>

                                {/* HW status */}
                                <div>
                                  {hw ? (
                                    <span className={`inline-block text-xs font-bold px-2.5 py-1 rounded-full border ${hw.cls}`}>
                                      {hw.label}
                                    </span>
                                  ) : (
                                    <span className="text-xs text-slate-300 font-medium">—</span>
                                  )}
                                </div>

                                {/* Note */}
                                <span className="text-xs text-slate-500 truncate">{r.hw_note || "—"}</span>
                              </div>

                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}
              </Motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}
