import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "./supabaseClient";
import {
  Users, BookOpen, Clock, CheckCircle, TrendingDown,
  ShieldCheck, Check, X, ChevronDown, ChevronUp, AlertTriangle,
} from "lucide-react";
import TutorCalendar from "./TutorCalendar";
import QueryState from "./QueryState";
import { Skeleton, SkeletonCard } from "./ui/Skeleton";
import { tokens } from "./ui/theme";
import { useToast } from "./ui/Toast";

function fmtToday() {
  return new Date().toLocaleDateString("en-AU", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  });
}

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function recentRecords(records, days = 14) {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  return records.filter(r => new Date(r.date + "T00:00:00") >= cutoff);
}

// ─────────────────────────────────────────────────────────────────────────────

export default function Dashboard({ tutorId = null, currentUserId: _currentUserId = null, role = "teacher", userName = "", onNavigateToSession }) {
  const [loading,       setLoading]       = useState(true);
  const [error,         setError]         = useState(null);
  const [profiles,      setProfiles]      = useState([]);
  const [records,       setRecords]       = useState([]);
  const [results,       setResults]       = useState([]);
  const [recordsLimited, setRecordsLimited] = useState(false);

  // Lifted out of useEffect so the retry button can call it directly.
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let filteredProfiles = [];

      if (tutorId === null) {
        // Admin's own view: their students were added with tutor_id = NULL in profiles
        // (because activeTutorId is null for admins who aren't impersonating).
        // Exclude archived students (soft-deleted) so counts stay accurate.
        const { data: p, error: pErr } = await supabase
          .from("profiles").select("*").is("tutor_id", null).is("archived_at", null);
        if (pErr) throw pErr;
        filteredProfiles = p || [];
      } else {
        // Named tutor (or admin impersonating a tutor):
        // try junction table first; fall back to profiles.tutor_id
        const { data: enrollments } = await supabase
          .from("tutor_student_enrollments")
          .select("student_id, session_time")
          .eq("tutor_id", tutorId);

        if (enrollments && enrollments.length > 0) {
          const uniqueIds = [...new Set(enrollments.map(e => e.student_id))];
          const { data: p, error: pErr } = await supabase
            .from("profiles").select("*").in("student_id", uniqueIds);
          if (pErr) throw pErr;
          // Build student_id → [session_time, ...] (supports multi-session enrolment)
          const enrollMap = {};
          enrollments.forEach(e => {
            if (!enrollMap[e.student_id]) enrollMap[e.student_id] = [];
            enrollMap[e.student_id].push(e.session_time);
          });
          // Expand: one entry per (student × session) so allSessions and bySession are complete
          filteredProfiles = [];
          for (const pr of (p || [])) {
            const sessions = enrollMap[pr.student_id] || [pr.session_time];
            for (const st of sessions) {
              filteredProfiles.push({ ...pr, session_time: st });
            }
          }
        } else {
          // Junction table empty or inaccessible — fall back to profiles.tutor_id
          const { data: p, error: pErr } = await supabase
            .from("profiles").select("*").eq("tutor_id", tutorId).is("archived_at", null);
          if (pErr) throw pErr;
          filteredProfiles = p || [];
        }
      }

      const studentIdSet = new Set(filteredProfiles.map(pr => pr.student_id));

      // Class records scoped to this tutor only. Cross-centre data is in Analytics.
      // For admin (tutorId null), records were saved with tutor_id = null too — so
      // don't filter by tutor_id; let studentIdSet isolation handle the scoping.
      let recQuery = supabase.from("class_records").select("*").order("date", { ascending: false }).limit(2000);
      if (tutorId) recQuery = recQuery.eq("tutor_id", tutorId);

      const [
        { data: rec, error: rErr },
        { data: res, error: resErr },
      ] = await Promise.all([
        recQuery,
        supabase.from("student_results").select("student_id, score, total, subtopic, created_at"),
      ]);

      if (rErr)   throw rErr;
      if (resErr) throw resErr;

      const filteredRec = (rec || []).filter(r => studentIdSet.has(r.student_id));
      setProfiles(filteredProfiles);
      setRecords(filteredRec);
      setResults((res || []).filter(r => studentIdSet.has(r.student_id)));
      setRecordsLimited((rec || []).length === 2000);
    } catch (err) {
      console.error("Dashboard load failed:", err);
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [tutorId]);

  useEffect(() => { load(); }, [load]);

  if (error) {
    return <QueryState loading={false} error={error} onRetry={load} minHeight="60vh" />;
  }

  if (loading) {
    return (
      <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-6 pb-24 md:pb-8">
        <div>
          <Skeleton className="h-8 w-56 rounded-lg" />
          <Skeleton className="h-4 w-44 rounded mt-2" />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <SkeletonCard /><SkeletonCard /><SkeletonCard /><SkeletonCard />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[0, 1, 2].map(i => (
            <div key={i} className={`${tokens.card} overflow-hidden p-4 space-y-3`}>
              <Skeleton className="h-5 w-32 rounded" />
              <div className="space-y-2 pt-2 border-t border-slate-100">
                {[0, 1, 2].map(j => <Skeleton key={j} className="h-10 w-full rounded-xl" />)}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ── today's sessions ────────────────────────────────────────────────────
  // profiles is expanded (one row per student × session) — unique student count needs dedup
  const uniqueStudentCount = new Set(profiles.map(p => p.student_id)).size;
  const allSessions   = [...new Set(profiles.map(p => p.session_time).filter(Boolean))];

  // ── stats ────────────────────────────────────────────────────────────────
  const recent = recentRecords(records);
  const attendanceRate = recent.length
    ? Math.round(recent.filter(r => r.present).length / recent.length * 100)
    : null;
  const hwWithStatus = recent.filter(r => r.hw_status);
  const hwRate = hwWithStatus.length
    ? Math.round(hwWithStatus.filter(r => r.hw_status === "good" || r.hw_status === "attempted").length / hwWithStatus.length * 100)
    : null;

  // ── struggling students (< 65% accuracy in last 14 days, min 5 attempts) ──
  const fourteenDaysAgo = new Date();
  fourteenDaysAgo.setDate(fourteenDaysAgo.getDate() - 14);
  const recentResultMap = {};
  results.forEach(r => {
    if (new Date(r.created_at) < fourteenDaysAgo) return;
    if (!recentResultMap[r.student_id]) recentResultMap[r.student_id] = { score: 0, total: 0 };
    recentResultMap[r.student_id].score += r.score  || 0;
    recentResultMap[r.student_id].total += r.total  || 1;
  });
  const seenStruggling = new Set();
  const strugglingStudents = profiles
    .filter(p => {
      const s = recentResultMap[p.student_id];
      if (!s || s.total < 5 || s.score / s.total >= 0.65) return false;
      if (seenStruggling.has(p.student_id)) return false;
      seenStruggling.add(p.student_id);
      return true;
    })
    .map(p => {
      const s = recentResultMap[p.student_id];
      return { ...p, accuracy: Math.round(s.score / s.total * 100), attempts: s.total };
    })
    .sort((a, b) => a.accuracy - b.accuracy); // worst first

  // ── attendance concerns — any absence in rolling 14-day window ──────────
  const rollingCutoff = new Date();
  rollingCutoff.setDate(rollingCutoff.getDate() - 14);
  const rollingCutoffStr = rollingCutoff.toISOString().slice(0, 10);

  const absentIds = new Set(
    records
      .filter(r => !r.present && r.date >= rollingCutoffStr)
      .map(r => r.student_id)
  );
  const seenAbsent = new Set();
  const recentlyAbsent = profiles.filter(p => {
    if (!absentIds.has(p.student_id) || seenAbsent.has(p.student_id)) return false;
    seenAbsent.add(p.student_id);
    return true;
  });

  // ── homework concerns — any not_done in rolling 14-day window ────────────
  const notDoneIds = new Set(
    records
      .filter(r => r.hw_status === "not_done" && r.date >= rollingCutoffStr)
      .map(r => r.student_id)
  );
  const seenHw = new Set();
  const hwConcerns = profiles.filter(p => {
    if (!notDoneIds.has(p.student_id) || seenHw.has(p.student_id)) return false;
    seenHw.add(p.student_id);
    return true;
  });

  // ── struggling subtopics ─────────────────────────────────────────────────
  const subtopicStats = {};
  results.forEach(r => {
    const student = profiles.find(p => p.student_id === r.student_id);
    if (!student?.session_time) return;
    const sess = student.session_time;
    if (!subtopicStats[sess]) subtopicStats[sess] = {};
    if (!subtopicStats[sess][r.subtopic]) subtopicStats[sess][r.subtopic] = { score: 0, total: 0 };
    subtopicStats[sess][r.subtopic].score += r.score;
    subtopicStats[sess][r.subtopic].total += r.total;
  });
  const struggling = Object.entries(subtopicStats).reduce((acc, [sess, subs]) => {
    const list = Object.entries(subs)
      .filter(([, s]) => s.total >= 5 && s.score / s.total < 0.6)
      .map(([sub]) => sub);
    if (list.length) acc[sess] = list;
    return acc;
  }, {});

  const noData = uniqueStudentCount === 0 && results.length === 0 && records.length === 0;
  const displayName = userName.trim().split(/\s+/)[0] || "";

  // ── render ───────────────────────────────────────────────────────────────
  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-6 pb-24 md:pb-8">

      {/* header */}
      <div>
        <h1 className="font-cinzel font-bold text-da-navy text-2xl md:text-3xl">{getGreeting()}{displayName ? `, ${displayName}` : ""}</h1>
        <p className="text-sm text-slate-500 font-medium mt-1">{fmtToday()}</p>
      </div>

      {role === "admin" && <EnrollmentRequestsPanel />}

      {/* stats strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard label="Total students"  value={uniqueStudentCount}                                   icon={<Users size={17} />}       color="blue" />
        <StatCard label="Class sessions"  value={allSessions.length}                                   icon={<Clock size={17} />}       color="purple" />
        <StatCard label="Attendance"      value={attendanceRate !== null ? `${attendanceRate}%` : "—"} icon={<CheckCircle size={17} />} color={attendanceRate === null ? "slate" : attendanceRate >= 80 ? "green" : "amber"} sub="14-day window" />
        <StatCard label="Homework done"   value={hwRate !== null ? `${hwRate}%` : "—"}                 icon={<BookOpen size={17} />}    color={hwRate === null ? "slate" : hwRate >= 70 ? "green" : "rose"} sub="14-day window" />
      </div>

      {/* admin context note */}
      {role === "admin" && tutorId === null && uniqueStudentCount > 0 && (
        <div className="flex items-start gap-2 px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-500 font-medium">
          <AlertTriangle size={13} className="text-slate-400 shrink-0 mt-0.5" />
          Showing {uniqueStudentCount} student{uniqueStudentCount !== 1 ? "s" : ""} not currently assigned to a tutor. To see a tutor's full overview, impersonate them from the Tutors tab.
        </div>
      )}

      {/* truncation warning */}
      {recordsLimited && (
        <div className="flex items-start gap-2 px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 font-medium">
          <AlertTriangle size={13} className="text-amber-500 shrink-0 mt-0.5" />
          Class record history is large — only the most recent 2,000 entries are shown. Attendance and homework stats may be incomplete.
        </div>
      )}

      {/* calendar */}
      <TutorCalendar tutorId={tutorId} onSessionClick={onNavigateToSession} />

      {/* alert cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <AlertCard
          title="Recently absent"
          sub="14-day window"
          emptyText="No recent absences"
          color="rose"
          items={recentlyAbsent}
          renderItem={p => (
            <StudentRow
              key={p.student_id}
              name={p.full_name}
              sub={p.session_time}
              onClick={() => onNavigateToSession?.(p.session_time)}
            />
          )}
        />
        <AlertCard
          title="Homework not done"
          sub="14-day window"
          emptyText="No homework concerns"
          color="amber"
          items={hwConcerns}
          renderItem={p => (
            <StudentRow
              key={p.student_id}
              name={p.full_name}
              sub={p.session_time}
              onClick={() => onNavigateToSession?.(p.session_time)}
            />
          )}
        />
        <AlertCard
          title="Needs attention"
          sub="below 65% · 14d"
          color="orange"
          emptyText="All students on track"
          items={strugglingStudents}
          renderItem={p => (
            <button
              key={p.student_id}
              onClick={() => onNavigateToSession?.(p.session_time)}
              className="w-full flex items-center justify-between py-2.5 border-b border-slate-50 last:border-0 gap-2 text-left hover:bg-slate-50 -mx-1 px-1 rounded transition-colors"
            >
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-800 truncate">{p.full_name}</p>
                <p className="text-xs text-slate-400 font-medium">{p.session_time} · {p.attempts} attempts</p>
              </div>
              <span className={`text-xs font-black shrink-0 px-2.5 py-1 rounded-full ${
                p.accuracy < 50 ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700"
              }`}>
                {p.accuracy}%
              </span>
            </button>
          )}
        />
      </div>

      {/* struggling subtopics — always shown when there are results */}
      {results.length > 0 && (
        <section>
          <SectionHeader icon={<TrendingDown size={15} />} title="Struggling subtopics" sub="Below 60% accuracy with 5+ attempts" />
          {Object.keys(struggling).length === 0 ? (
            <p className="text-sm text-slate-400 font-medium py-3">No subtopics flagged — all sessions on track ✓</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {Object.entries(struggling).map(([sess, subs]) => (
                <div key={sess} className={`${tokens.card} p-4 border-l-4 border-l-rose-300`}>
                  <p className="font-bold text-slate-900 text-sm mb-2">{sess}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {subs.map(sub => (
                      <span key={sub} className="text-xs font-bold px-2.5 py-1 rounded-full bg-rose-50 border border-rose-100 text-rose-700">
                        {sub}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* empty state */}
      {noData && (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Users size={40} className="text-slate-200 mb-4" />
          <p className="font-bold text-slate-500 text-base">No data yet</p>
          <p className="text-sm text-slate-400 mt-1 max-w-xs">
            Once students start practising and you start saving class records, their data will appear here.
          </p>
        </div>
      )}
    </div>
  );
}

function EnrollmentRequestsPanel() {
  const toast = useToast();
  const [pending, setPending] = useState([]);
  const [recent, setRecent] = useState([]);
  const [recentOpen, setRecentOpen] = useState(false);
  const [rejectingId, setRejectingId] = useState(null);
  const [approvingId, setApprovingId] = useState(null);
  const [note, setNote] = useState("");

  const loadRequests = useCallback(async () => {
    const { data, error } = await supabase
      .from("enrollment_requests")
      .select("*")
      .order("created_at", { ascending: true });
    if (error) {
      console.warn("Enrollment requests are not enabled yet:", error.message);
      return;
    }

    const rows = data || [];
    const studentIds = [...new Set(rows.map(row => row.student_id))];
    const tutorIds = [...new Set(rows.map(row => row.tutor_id))];
    const [{ data: students }, { data: staff }] = await Promise.all([
      studentIds.length
        ? supabase.from("profiles").select("student_id, full_name").in("student_id", studentIds)
        : Promise.resolve({ data: [] }),
      tutorIds.length
        ? supabase.from("staff_roles").select("id, full_name, email").in("id", tutorIds)
        : Promise.resolve({ data: [] }),
    ]);
    const studentNames = new Map((students || []).map(student => [student.student_id, student.full_name]));
    const tutorNames = new Map((staff || []).map(tutor => [tutor.id, tutor.full_name || tutor.email]));
    const hydrated = rows.map(row => ({
      ...row,
      student_name: studentNames.get(row.student_id) || row.student_id,
      tutor_name: tutorNames.get(row.tutor_id) || "Tutor",
    }));
    setPending(hydrated.filter(row => row.status === "pending"));
    setRecent(hydrated.filter(row => row.status !== "pending").slice(-20).reverse());
  }, []);

  useEffect(() => {
    const timer = setTimeout(loadRequests, 0);
    return () => clearTimeout(timer);
  }, [loadRequests]);

  async function approve(request) {
    const { error } = await supabase.rpc("apply_enrollment_request", { request_id: request.id });
    if (error) {
      toast.error("Could not approve request", { description: error.message });
      return;
    }
    toast.success("Enrollment request approved");
    await loadRequests();
  }

  async function reject(request) {
    const { error } = await supabase.rpc("reject_enrollment_request", {
      request_id: request.id,
      note,
    });
    if (error) {
      toast.error("Could not reject request", { description: error.message });
      return;
    }
    setRejectingId(null);
    setNote("");
    toast.success("Enrollment request rejected");
    await loadRequests();
  }

  const isEmpty = pending.length === 0 && recent.length === 0;

  return (
    <section className={`${tokens.card} overflow-hidden`}>
      <div className="flex items-center gap-3 px-4 py-3 border-b border-amber-200 bg-amber-50 sticky top-0 z-10">
        <ShieldCheck size={16} className="text-amber-700 shrink-0" />
        <h2 className="font-bold text-sm text-amber-900">Enrollment Requests</h2>
        {pending.length > 0 && (
          <span className="ml-auto min-w-6 h-6 px-2 rounded-full bg-amber-600 text-white text-xs font-black flex items-center justify-center">
            {pending.length}
          </span>
        )}
      </div>

      {pending.length > 0 && (
        <div className="divide-y divide-slate-100">
          {pending.map(request => (
            <div key={request.id} className="p-4">
              <div className="flex flex-col md:flex-row md:items-start gap-3">
                <div className="flex-1">
                  <p className="font-black text-sm text-slate-900">
                    {request.action === "remove" ? "Remove" : request.action === "readd" ? "Re-add" : "Move"} {request.student_name}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Requested by {request.tutor_name} {request.source_session ? `from ${request.source_session}` : ""}
                    {request.target_session ? ` to ${request.target_session}` : ""}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    {new Date(request.created_at).toLocaleString("en-AU")}
                  </p>
                  {request.is_readd && (
                    <span className="inline-flex items-center gap-1 mt-2 px-2 py-1 rounded-lg bg-amber-100 text-amber-800 text-[10px] font-black uppercase">
                      <AlertTriangle size={11} /> Previously enrolled
                    </span>
                  )}
                  {request.reason && <p className="text-xs text-slate-600 mt-2">{request.reason}</p>}
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => setApprovingId(approvingId === request.id ? null : request.id)}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 text-xs font-bold"
                  >
                    <Check size={14} /> Approve
                  </button>
                  <button
                    onClick={() => { setRejectingId(request.id); setApprovingId(null); }}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-bold"
                  >
                    <X size={14} /> Reject
                  </button>
                </div>
              </div>
              {approvingId === request.id && (
                <div className="flex items-center gap-2 mt-3 p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                  <p className="text-xs text-emerald-800 font-medium flex-1">This will move the student immediately. Are you sure?</p>
                  <button onClick={() => { approve(request); setApprovingId(null); }} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-black">
                    Confirm
                  </button>
                  <button onClick={() => setApprovingId(null)} className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-500 text-xs font-bold">
                    Cancel
                  </button>
                </div>
              )}
              {rejectingId === request.id && (
                <div className="flex flex-col sm:flex-row gap-2 mt-3">
                  <input
                    value={note}
                    onChange={event => setNote(event.target.value)}
                    placeholder="Optional note for the tutor"
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm"
                  />
                  <button onClick={() => reject(request)} className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-black">
                    Confirm rejection
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {isEmpty && (
        <p className="px-4 py-4 text-xs text-slate-400 font-medium">No pending enrollment requests.</p>
      )}

      {recent.length > 0 && (
        <div className="border-t border-slate-100">
          <button onClick={() => setRecentOpen(open => !open)} className="w-full flex items-center gap-2 px-4 py-3 text-xs font-bold text-slate-500 hover:bg-slate-50">
            Past decisions ({recent.length})
            {recentOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          {recentOpen && (
            <div className="px-4 pb-3 space-y-2">
              {recent.map(request => (
                <div key={request.id} className="flex items-center justify-between gap-3 text-xs text-slate-500">
                  <span>{request.student_name}: {request.action}</span>
                  <span className={request.status === "rejected" ? "text-rose-600 font-bold" : "text-emerald-600 font-bold"}>
                    {request.status.replace("_", " ")}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────────────────

const STAT_COLORS = {
  blue:   "bg-da-navy      border-da-navy      text-da-gold",
  purple: "bg-violet-100   border-violet-200   text-violet-700",
  green:  "bg-emerald-50   border-emerald-100  text-emerald-600",
  amber:  "bg-amber-50     border-amber-100    text-amber-600",
  rose:   "bg-rose-50      border-rose-100     text-rose-600",
  slate:  "bg-slate-100    border-slate-200    text-slate-500",
};

function StatCard({ label, value, icon, color, sub }) {
  return (
    <div className={`${tokens.card} p-4 flex items-center gap-3`}>
      <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${STAT_COLORS[color] || STAT_COLORS.slate}`}>
        {icon}
      </div>
      <div className="min-w-0">
        <p className="font-bold text-slate-900 text-lg leading-tight">{value}</p>
        <p className="text-xs text-slate-500 leading-tight mt-0.5">{label}</p>
        {sub && <p className="text-[10px] text-slate-400 leading-tight mt-0.5">{sub}</p>}
      </div>
    </div>
  );
}

function SectionHeader({ icon, title, sub }) {
  return (
    <div className="mb-4 flex items-center gap-2">
      {icon && <span className="text-slate-400 shrink-0">{icon}</span>}
      <div>
        <h2 className="font-semibold text-slate-800 text-base leading-tight">{title}</h2>
        {sub && <p className="text-xs text-slate-400 mt-0.5">{sub}</p>}
      </div>
    </div>
  );
}

const ALERT_COLORS = {
  rose:   { border: "border-l-rose-400",   badge: "bg-rose-50   border border-rose-100   text-rose-700"   },
  amber:  { border: "border-l-amber-400",  badge: "bg-amber-50  border border-amber-100  text-amber-700"  },
  orange: { border: "border-l-orange-400", badge: "bg-orange-50 border border-orange-100 text-orange-700" },
  slate:  { border: "border-l-slate-300",  badge: "bg-slate-100 border border-slate-200  text-slate-600"  },
};

function AlertCard({ title, sub, items, emptyText, color, renderItem }) {
  const c = ALERT_COLORS[color] || ALERT_COLORS.slate;
  const listRef = useRef(null);

  function handleKeyDown(e) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const buttons = [...(listRef.current?.querySelectorAll("button") || [])];
    if (!buttons.length) return;
    const idx = buttons.indexOf(document.activeElement);
    e.preventDefault();
    if (e.key === "ArrowDown") buttons[Math.min(idx + 1, buttons.length - 1)]?.focus();
    if (e.key === "ArrowUp")   buttons[Math.max(idx - 1, 0)]?.focus();
  }

  return (
    <div className={`${tokens.card} overflow-hidden border-l-4 ${c.border}`}>
      <div className="px-4 pt-4 pb-3 flex items-center gap-2">
        <span className="font-semibold text-slate-800 text-sm">{title}</span>
        {sub && <span className="text-xs text-slate-400">{sub}</span>}
        {items.length > 0 && (
          <span className={`ml-auto text-xs font-bold px-2 py-0.5 rounded-md ${c.badge}`}>{items.length}</span>
        )}
      </div>
      <div
        ref={listRef}
        onKeyDown={handleKeyDown}
        role="list"
        className="px-4 pb-1 border-t border-slate-100"
      >
        {items.length === 0 ? (
          <p className="text-xs text-slate-400 py-4 text-center">{emptyText} ✓</p>
        ) : (
          items.map((item, i) => (
            <div key={item.student_id ?? i} role="listitem">{renderItem(item)}</div>
          ))
        )}
      </div>
    </div>
  );
}

function StudentRow({ name, sub, onClick }) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center justify-between py-2.5 border-b border-slate-50 last:border-0 text-left hover:bg-slate-50 -mx-1 px-1 rounded transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-da-gold/50 focus-visible:rounded"
    >
      <span className="text-sm font-bold text-slate-800 truncate mr-2">{name}</span>
      <span className="text-xs text-slate-400 font-medium shrink-0">{sub}</span>
    </button>
  );
}
