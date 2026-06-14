import { useState, useEffect } from "react";
import { supabase } from "./supabaseClient";
import { UserCog, Send, CheckCircle, XCircle, Clock, PlayCircle, CalendarDays, AlertTriangle, Loader2, CalendarX } from "lucide-react";

function timeAgo(dateStr) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1)  return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24)  return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function fmtCoverDate(iso) {
  if (!iso) return null;
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

// ── Week helpers (mirrors TutorCalendar logic) ──────────────────────────────

/** ISO date string (YYYY-MM-DD) → Monday of that week */
function getMondayOf(date) {
  const d = new Date(typeof date === "string" ? date + "T00:00:00" : date);
  const dow = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - dow);
  d.setHours(0, 0, 0, 0);
  return d;
}

function toISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

function addWeeksISO(iso, n) {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + n * 7);
  return toISO(d);
}

/** Read term dates from localStorage (same logic as TutorCalendar) */
function readTermDates() {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith("termDates_")) {
        const val = JSON.parse(localStorage.getItem(key));
        if (val?.t1) return val;
      }
    }
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith("termStart_")) {
        const t1 = localStorage.getItem(key);
        if (t1) return { t1, t2: addWeeksISO(t1,12), t3: addWeeksISO(t1,24), t4: addWeeksISO(t1,36) };
      }
    }
  } catch {}
  return { t1:"", t2:"", t3:"", t4:"" };
}

/** Returns { term, week } label matching TutorCalendar's getTermAndWeek */
function getTermAndWeek(mondayDate, termDates) {
  for (let t = 1; t <= 4; t++) {
    const startISO = termDates[`t${t}`];
    if (!startISO) continue;
    const termMonday = getMondayOf(startISO);
    const diffMs    = mondayDate - termMonday;
    const diffWeeks = Math.round(diffMs / (7 * 24 * 60 * 60 * 1000));
    if (diffWeeks >= 0 && diffWeeks < 10) return { term: t, week: diffWeeks + 1 };
  }
  if (!termDates.t1) return null;
  const firstDay = getMondayOf(termDates.t1);
  if (mondayDate < firstDay) return { label: "Before T1" };
  return { label: "Holiday" };
}

/**
 * Given a Monday ISO date and a session_time like "Sat 12-2",
 * returns the ISO date string for the matching day in that week.
 */
function weekToDate(mondayISO, sessionTime) {
  if (!mondayISO || !sessionTime) return null;
  const monday = new Date(mondayISO + "T00:00:00");
  const DAY_OFFSETS = { sun: 6, mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5 };
  const abbr   = sessionTime.slice(0, 3).toLowerCase();
  const offset = DAY_OFFSETS[abbr] ?? 0;
  const target = new Date(monday);
  target.setDate(monday.getDate() + offset);
  return toISO(target);
}

/** "T2 · Wk 3 · Mon 18 – Sun 24 May 2026" */
function fmtWeek(mondayISO, termDates) {
  if (!mondayISO) return "";
  const monday = new Date(mondayISO + "T00:00:00");
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const monLabel = monday.toLocaleDateString("en-AU", { weekday:"short", day:"numeric", month:"short" });
  const sunLabel = sunday.toLocaleDateString("en-AU", { weekday:"short", day:"numeric", month:"short", year:"numeric" });
  const range    = `${monLabel} – ${sunLabel}`;
  if (!termDates) return range;
  const info = getTermAndWeek(monday, termDates);
  if (info?.term) return `T${info.term} · Wk ${info.week} · ${range}`;
  if (info?.label) return `${info.label} · ${range}`;
  return range;
}

const STATUS_STYLES = {
  pending:  { bg: "bg-amber-50",   text: "text-amber-700",   border: "border-amber-200",   label: "Pending"  },
  accepted: { bg: "bg-emerald-50", text: "text-emerald-700", border: "border-emerald-200", label: "Accepted" },
  declined: { bg: "bg-rose-50",    text: "text-rose-600",    border: "border-rose-200",    label: "Declined" },
};

export default function CoverClassTab({ currentUserId, currentUserName, onCoverMode }) {
  const [myName,           setMyName]           = useState(currentUserName || "");
  const [tutors,           setTutors]           = useState([]);
  const [selectedTutor,    setSelectedTutor]    = useState("");
  const [tutorSessions,    setTutorSessions]    = useState([]);
  const [selectedSessions, setSelectedSessions] = useState(new Set());
  const [coverTerm,        setCoverTerm]        = useState(null);  // 1-4 or null
  const [coverWeekNum,     setCoverWeekNum]     = useState(null);  // 1-10 or null
  const termDates = readTermDates();

  // Derive Monday ISO date from selected term + week (matches ClassRecord logic)
  const coverWeek = (() => {
    if (!coverTerm || !coverWeekNum) return "";
    const termStart = termDates[`t${coverTerm}`];
    if (!termStart) return "";
    const d = new Date(termStart + "T00:00:00");
    d.setDate(d.getDate() + (coverWeekNum - 1) * 7);
    return toISO(d);
  })();
  const [sending,          setSending]          = useState(false);
  const [sentMsg,          setSentMsg]          = useState(null);
  const [requests,         setRequests]         = useState([]);
  const [loading,          setLoading]          = useState(true);

  // ── Cover-jobs (absence reporting) state ──────────────────────────────────
  const [mySessions,      setMySessions]      = useState([]);
  const [myJobs,          setMyJobs]          = useState([]);
  const [myAssignments,   setMyAssignments]   = useState([]);
  const [abSession,       setAbSession]       = useState("");
  const [abDate,          setAbDate]          = useState("");
  const [abUrgency,       setAbUrgency]       = useState("planned");
  const [abNotes,         setAbNotes]         = useState("");
  const [abNominee,       setAbNominee]       = useState("");
  const [submittingJob,   setSubmittingJob]   = useState(false);
  const [jobMsg,          setJobMsg]          = useState(null);
  const [actingCand,      setActingCand]      = useState(null);

  // Resolve own name from staff_roles if not passed in (e.g. full_name not yet populated)
  useEffect(() => {
    if (currentUserName) { setMyName(currentUserName); return; }
    supabase.from("staff_roles").select("full_name").eq("id", currentUserId).maybeSingle()
      .then(({ data }) => { if (data?.full_name) setMyName(data.full_name); });
  }, [currentUserId, currentUserName]);

  useEffect(() => { fetchAll(); }, [currentUserId]);

  useEffect(() => { if (currentUserId) fetchCoverData(); }, [currentUserId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function fetchCoverData() {
    const [{ data: sessData }, { data: jobsData }, { data: candData }] = await Promise.all([
      supabase.from("tutor_session_settings").select("session_time").eq("tutor_id", currentUserId),
      supabase.from("cover_jobs")
        .select("*")
        .eq("absent_tutor_id", currentUserId)
        .not("status", "in", "(cancelled)")
        .order("cover_date", { ascending: true }),
      supabase.from("cover_job_candidates")
        .select("*, job:cover_jobs(session_time, cover_date, absent_tutor_id, status)")
        .eq("tutor_id", currentUserId)
        .in("status", ["notified", "accepted", "approved"])
        .order("notified_at", { ascending: false }),
    ]);
    const uniqueSessions = [...new Set((sessData || []).map(r => r.session_time).filter(Boolean))].sort();
    setMySessions(uniqueSessions);
    setMyJobs(jobsData || []);
    setMyAssignments(candData || []);
  }

  async function submitAbsence() {
    if (!abSession || !abDate) return;
    setSubmittingJob(true);
    setJobMsg(null);
    try {
      const { error } = await supabase.rpc("create_cover_job", {
        p_session_time:       abSession,
        p_cover_date:         abDate,
        p_urgency:            abUrgency,
        p_cover_type:         "standard",
        p_notes:              abNotes,
        p_absent_tutor_id:    null,
        p_nominated_tutor_id: abNominee || null,
      });
      if (error) throw error;
      setJobMsg({ ok: true, text: "Absence reported. Admin has been notified." });
      setAbSession(""); setAbDate(""); setAbNotes(""); setAbNominee(""); setAbUrgency("planned");
      fetchCoverData();
    } catch (err) {
      setJobMsg({ ok: false, text: err.message });
    } finally {
      setSubmittingJob(false);
    }
  }

  async function respondToAssignment(candidateId, accept) {
    setActingCand(candidateId);
    try {
      await supabase.rpc("respond_to_cover_job", { p_candidate_id: candidateId, p_accept: accept });
      fetchCoverData();
    } finally {
      setActingCand(null);
    }
  }

  async function cancelMyJob(jobId) {
    await supabase.rpc("cancel_cover_job", { p_job_id: jobId });
    fetchCoverData();
  }

  const JOB_STATUS_COLORS = {
    open:             "bg-amber-50 text-amber-700 border-amber-200",
    self_organising:  "bg-blue-50 text-blue-700 border-blue-200",
    pending_approval: "bg-violet-50 text-violet-700 border-violet-200",
    approved:         "bg-emerald-50 text-emerald-700 border-emerald-200",
    failed:           "bg-rose-50 text-rose-700 border-rose-200",
  };
  const JOB_STATUS_LABELS = {
    open: "Open — awaiting candidate",
    self_organising: "Candidate notified",
    pending_approval: "Pending admin approval",
    approved: "Cover confirmed",
    failed: "No cover found",
  };

  async function fetchAll() {
    setLoading(true);
    const [{ data: allStaff }, { data: rawReqs }] = await Promise.all([
      supabase.from("staff_roles").select("id, full_name").in("role", ["teacher","admin"]).order("full_name"),
      supabase.from("cover_requests")
        .select("*")
        .or(`requesting_tutor_id.eq.${currentUserId},target_tutor_id.eq.${currentUserId}`)
        .order("created_at", { ascending: false }),
    ]);

    // Build name map from the staff list we already fetched — no second DB round-trip.
    // This patches old records stored as "A tutor" with the real name from staff_roles.
    const nameMap = {};
    (allStaff || []).forEach(t => { nameMap[t.id] = t.full_name; });

    const reqs = (rawReqs || []).map(r => ({
      ...r,
      requesting_tutor_name: nameMap[r.requesting_tutor_id] || r.requesting_tutor_name,
    }));

    setTutors((allStaff || []).filter(t => t.id !== currentUserId));
    setRequests(reqs);
    setLoading(false);
  }

  async function onSelectTutor(tutorId) {
    setSelectedTutor(tutorId);
    setSelectedSessions(new Set());
    if (!tutorId) { setTutorSessions([]); return; }
    const { data } = await supabase
      .from("tutor_student_enrollments")
      .select("session_time")
      .eq("tutor_id", tutorId);
    const sessions = [...new Set((data || []).map(e => e.session_time).filter(Boolean))].sort();
    setTutorSessions(sessions);
  }

  function toggleSession(session) {
    setSelectedSessions(prev => {
      const next = new Set(prev);
      if (next.has(session)) next.delete(session);
      else next.add(session);
      return next;
    });
  }

  async function sendRequests() {
    if (!selectedTutor || selectedSessions.size === 0) return;
    setSending(true);
    setSentMsg(null);
    const targetTutor = tutors.find(t => t.id === selectedTutor);

    const rows = [...selectedSessions].map(session => ({
      requesting_tutor_id:   currentUserId,
      requesting_tutor_name: myName || "A tutor",
      target_tutor_id:       selectedTutor,
      target_tutor_name:     targetTutor?.full_name || "Unknown",
      session_time:          session,
      // Each session gets the date for its own day within the chosen week
      cover_date:            coverWeek ? weekToDate(coverWeek, session) : null,
      status:                "pending",
    }));

    const { error } = await supabase.from("cover_requests").insert(rows);
    setSending(false);
    if (error) {
      setSentMsg({ ok: false, text: "Failed to send request. " + error.message });
    } else {
      const sessionList = [...selectedSessions].join(", ");
      const dateNote = coverWeek ? ` for ${fmtWeek(coverWeek, termDates)}` : " (recurring every week)";
      setSentMsg({ ok: true, text: `Request${rows.length > 1 ? "s" : ""} sent to ${targetTutor?.full_name} for: ${sessionList}${dateNote}.` });
      setSelectedTutor("");
      setSelectedSessions(new Set());
      setTutorSessions([]);
      setCoverTerm(null);
      setCoverWeekNum(null);
      fetchAll();
    }
  }

  async function respondToRequest(id, status) {
    await supabase.from("cover_requests").update({ status }).eq("id", id);
    setRequests(prev => prev.map(r => r.id === id ? { ...r, status } : r));
  }

  async function dismissRequest(id) {
    await supabase.from("cover_requests").delete().eq("id", id);
    setRequests(prev => prev.filter(r => r.id !== id));
  }

  function enterCoverMode(targetTutorId, targetTutorName) {
    const acceptedSessions = outgoing
      .filter(r => r.target_tutor_id === targetTutorId && r.status === "accepted")
      .map(r => r.session_time);
    onCoverMode({ id: targetTutorId, name: targetTutorName, sessions: acceptedSessions });
  }

  const outgoing = requests.filter(r => r.requesting_tutor_id === currentUserId);
  const incoming = requests.filter(r => r.target_tutor_id     === currentUserId);

  // Group outgoing by target tutor
  const outgoingByTutor = {};
  outgoing.forEach(r => {
    if (!outgoingByTutor[r.target_tutor_id]) {
      outgoingByTutor[r.target_tutor_id] = { name: r.target_tutor_name, requests: [] };
    }
    outgoingByTutor[r.target_tutor_id].requests.push(r);
  });

  if (loading) {
    return <div className="text-center py-20 text-slate-400 font-medium">Loading…</div>;
  }

  return (
    <div className="space-y-8 py-4">

      {/* ── Incoming requests ─────────────────────────────────────── */}
      <section>
        <div className="flex items-center gap-3 mb-4">
          <div className="w-9 h-9 bg-blue-50 text-blue-600 rounded-2xl flex items-center justify-center shrink-0">
            <UserCog size={18} />
          </div>
          <div>
            <h3 className="font-black text-slate-900">Cover requests for your classes</h3>
            <p className="text-sm text-slate-500">Accept to let a colleague take your session.</p>
          </div>
          {incoming.filter(r => r.status === "pending").length > 0 && (
            <span className="ml-auto text-xs font-black bg-rose-500 text-white px-2.5 py-1 rounded-full">
              {incoming.filter(r => r.status === "pending").length} new
            </span>
          )}
        </div>

        {incoming.length === 0 ? (
          <div className="text-sm text-slate-400 font-medium bg-slate-50 border border-dashed border-slate-200 rounded-2xl p-5 text-center">
            No one has requested to cover your classes.
          </div>
        ) : (
          <div className="space-y-3">
            {incoming.map(r => {
              const s = STATUS_STYLES[r.status] || STATUS_STYLES.pending;
              return (
                <div key={r.id} className={`flex items-center justify-between p-4 rounded-2xl border ${s.bg} ${s.border}`}>
                  <div>
                    <p className="font-black text-slate-900 text-sm">
                      <span className="text-blue-700">{r.requesting_tutor_name}</span>{" "}
                      wants to cover{" "}
                      <span className="text-blue-700">{r.session_time}</span>
                      {r.cover_date ? (
                        <span className="text-slate-500 font-semibold"> · {fmtCoverDate(r.cover_date)}</span>
                      ) : (
                        <span className="text-[11px] font-medium text-slate-400 ml-1">(every week)</span>
                      )}
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">{timeAgo(r.created_at)}</p>
                  </div>
                  {r.status === "pending" ? (
                    <div className="flex gap-2 shrink-0 ml-4">
                      <button
                        onClick={() => respondToRequest(r.id, "accepted")}
                        className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl transition-all"
                      >
                        <CheckCircle size={13} /> Accept
                      </button>
                      <button
                        onClick={() => respondToRequest(r.id, "declined")}
                        className="flex items-center gap-1.5 px-4 py-2 bg-white border border-rose-200 text-rose-600 hover:bg-rose-600 hover:text-white font-black text-xs rounded-xl transition-all"
                      >
                        <XCircle size={13} /> Decline
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 shrink-0 ml-4">
                      <span className={`text-xs font-black px-3 py-1.5 rounded-xl border ${s.bg} ${s.text} ${s.border}`}>
                        {s.label}
                      </span>
                      <button
                        onClick={() => dismissRequest(r.id)}
                        className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-300 hover:text-rose-500 hover:bg-rose-50 transition-all"
                        title="Dismiss"
                      >
                        <XCircle size={15} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ── Outgoing requests (grouped by tutor) ──────────────────── */}
      <section>
        <div className="flex items-center gap-3 mb-4">
          <div className="w-9 h-9 bg-violet-50 text-violet-600 rounded-2xl flex items-center justify-center shrink-0">
            <Send size={17} />
          </div>
          <div>
            <h3 className="font-black text-slate-900">Requests you've sent</h3>
            <p className="text-sm text-slate-500">Waiting for the other tutor to respond.</p>
          </div>
        </div>

        {Object.keys(outgoingByTutor).length === 0 ? (
          <div className="text-sm text-slate-400 font-medium bg-slate-50 border border-dashed border-slate-200 rounded-2xl p-5 text-center">
            You haven't sent any cover requests yet.
          </div>
        ) : (
          <div className="space-y-4">
            {Object.entries(outgoingByTutor).map(([tutorId, group]) => {
              const hasAnyAccepted = group.requests.some(r => r.status === "accepted");
              return (
                <div key={tutorId} className="bg-white border border-slate-200 rounded-2xl p-4">
                  <div className="flex items-center justify-between mb-3">
                    <p className="font-black text-slate-900 text-sm">
                      Covering <span className="text-violet-700">{group.name}</span>
                    </p>
                    {hasAnyAccepted && (
                      <button
                        onClick={() => enterCoverMode(tutorId, group.name)}
                        className="flex items-center gap-2 px-4 py-2 bg-violet-600 hover:bg-violet-700 text-white font-black text-xs rounded-xl transition-all"
                      >
                        <PlayCircle size={13} /> Enter cover mode
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {group.requests.map(r => {
                      const s = STATUS_STYLES[r.status] || STATUS_STYLES.pending;
                      return (
                        <div key={r.id} className={`flex flex-col gap-0.5 px-3 py-2 rounded-xl border text-xs font-bold ${s.bg} ${s.text} ${s.border}`}>
                          <div className="flex items-center gap-2">
                            <span>{r.session_time}</span>
                            <span className="opacity-60">·</span>
                            <span className="uppercase tracking-wider text-[10px]">{s.label}</span>
                            {r.status !== "pending" && (
                              <button
                                onClick={() => dismissRequest(r.id)}
                                className="w-4 h-4 flex items-center justify-center rounded text-current/50 hover:text-current transition-all ml-0.5"
                                title="Dismiss"
                              >
                                <XCircle size={12} />
                              </button>
                            )}
                          </div>
                          <span className="text-[10px] font-medium opacity-60 flex items-center gap-1">
                            <CalendarDays size={9} />
                            {r.cover_date ? fmtCoverDate(r.cover_date) : "Recurring every week"}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ── Send a new request ────────────────────────────────────── */}
      <section>
        <div className="flex items-center gap-3 mb-4">
          <div className="w-9 h-9 bg-amber-50 text-amber-600 rounded-2xl flex items-center justify-center shrink-0">
            <Clock size={17} />
          </div>
          <div>
            <h3 className="font-black text-slate-900">Request to cover a class</h3>
            <p className="text-sm text-slate-500">Pick a tutor and select the sessions you'll be covering.</p>
          </div>
        </div>

        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-5">

          {/* Step 1: Pick tutor */}
          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
              Step 1 — Select tutor
            </label>
            <select
              value={selectedTutor}
              onChange={e => onSelectTutor(e.target.value)}
              className="w-full px-4 py-3 rounded-2xl border border-slate-200 bg-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-300"
            >
              <option value="">Choose a tutor…</option>
              {tutors.map(t => (
                <option key={t.id} value={t.id}>{t.full_name}</option>
              ))}
            </select>
          </div>

          {/* Step 2: Pick sessions */}
          {selectedTutor && (
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">
                Step 2 — Select sessions{" "}
                {selectedSessions.size > 0 && (
                  <span className="ml-1 normal-case font-black text-blue-600">
                    ({selectedSessions.size} selected)
                  </span>
                )}
              </label>
              {tutorSessions.length === 0 ? (
                <p className="text-sm text-slate-400 font-medium">No sessions found for this tutor.</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {tutorSessions.map(session => {
                    const isSelected = selectedSessions.has(session);
                    return (
                      <button
                        key={session}
                        onClick={() => toggleSession(session)}
                        className={`px-4 py-3 rounded-2xl border-2 text-sm font-bold text-left transition-all ${
                          isSelected
                            ? "bg-blue-600 border-blue-600 text-white shadow-sm shadow-blue-200"
                            : "bg-white border-slate-200 text-slate-700 hover:border-blue-300 hover:bg-blue-50"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className={`w-4 h-4 rounded-md border-2 flex items-center justify-center shrink-0 transition-all ${
                            isSelected ? "bg-white border-white" : "border-slate-300"
                          }`}>
                            {isSelected && <CheckCircle size={12} className="text-blue-600" />}
                          </span>
                          {session}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Step 3: Specific week (optional) */}
          {selectedTutor && selectedSessions.size > 0 && (
            <div>
              <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">
                Step 3 — Specific week{" "}
                <span className="normal-case font-medium text-slate-400">(optional)</span>
              </label>
              <p className="text-[11px] text-slate-400 font-medium mb-2">
                Leave blank to cover every recurring class at these times, or pick a term week — the correct day is automatically matched.
              </p>

              {/* Term selector */}
              <div className="flex flex-wrap gap-2 mb-2">
                {[1,2,3,4].map(t => {
                  const hasDate = !!termDates[`t${t}`];
                  const isActive = coverTerm === t;
                  return (
                    <button
                      key={t}
                      disabled={!hasDate}
                      onClick={() => { setCoverTerm(isActive ? null : t); setCoverWeekNum(null); }}
                      className={`px-4 py-2 rounded-xl border-2 text-sm font-black transition-all disabled:opacity-30 disabled:cursor-not-allowed ${
                        isActive
                          ? "bg-blue-600 border-blue-600 text-white"
                          : "bg-white border-slate-200 text-slate-600 hover:border-blue-300 hover:bg-blue-50"
                      }`}
                    >
                      T{t}
                    </button>
                  );
                })}
                {coverTerm && (
                  <button
                    onClick={() => { setCoverTerm(null); setCoverWeekNum(null); }}
                    className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-400 hover:text-rose-500 hover:border-rose-200 hover:bg-rose-50 transition-all"
                  >
                    Clear
                  </button>
                )}
              </div>

              {/* Week number selector */}
              {coverTerm && (
                <div className="flex flex-wrap gap-1.5 mb-3">
                  {Array.from({ length: 10 }, (_, i) => i + 1).map(w => {
                    const isActive = coverWeekNum === w;
                    return (
                      <button
                        key={w}
                        onClick={() => setCoverWeekNum(isActive ? null : w)}
                        className={`w-9 h-9 rounded-xl border-2 text-xs font-black transition-all ${
                          isActive
                            ? "bg-blue-600 border-blue-600 text-white"
                            : "bg-white border-slate-200 text-slate-600 hover:border-blue-300 hover:bg-blue-50"
                        }`}
                      >
                        {w}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Preview / fallback label */}
              {coverWeek ? (
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2 px-3 py-2 bg-blue-50 border border-blue-200 rounded-xl text-xs font-bold text-blue-700 w-fit">
                    <CalendarDays size={12} />
                    {fmtWeek(coverWeek, termDates)}
                  </div>
                  <div className="flex flex-wrap gap-1 pl-1">
                    {[...selectedSessions].map(s => {
                      const d = weekToDate(coverWeek, s);
                      return d ? (
                        <span key={s} className="text-[10px] font-semibold text-slate-500">
                          {s} → {fmtCoverDate(d)}
                        </span>
                      ) : null;
                    })}
                  </div>
                </div>
              ) : (
                <span className="text-[11px] text-amber-600 font-semibold flex items-center gap-1">
                  <Clock size={11} /> Covers every week
                </span>
              )}
            </div>
          )}

          {sentMsg && (
            <p className={`text-sm font-bold ${sentMsg.ok ? "text-emerald-700" : "text-rose-600"}`}>
              {sentMsg.text}
            </p>
          )}

          <button
            onClick={sendRequests}
            disabled={!selectedTutor || selectedSessions.size === 0 || sending}
            className="flex items-center gap-2 px-5 py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-sm rounded-2xl transition-all"
          >
            <Send size={15} />
            {sending ? "Sending…" : `Send cover request${selectedSessions.size > 1 ? "s" : ""}`}
          </button>
        </div>
      </section>

      {/* ── Report Absence (cover-jobs system) ───────────────────── */}
      <section>
        <div className="flex items-center gap-3 mb-4">
          <div className="w-9 h-9 bg-rose-50 text-rose-600 rounded-2xl flex items-center justify-center shrink-0">
            <AlertTriangle size={17} />
          </div>
          <div>
            <h3 className="font-black text-slate-900">Report an absence</h3>
            <p className="text-sm text-slate-500">Let admin know you need cover. They'll find and approve a replacement.</p>
          </div>
          {myAssignments.filter(a => a.status === "notified").length > 0 && (
            <span className="ml-auto text-xs font-black bg-violet-500 text-white px-2.5 py-1 rounded-full">
              {myAssignments.filter(a => a.status === "notified").length} to respond
            </span>
          )}
        </div>

        {/* Report form */}
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-4 mb-4">
          <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Submit a cover request</p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Session</label>
              <select
                value={abSession}
                onChange={e => setAbSession(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-rose-300"
              >
                <option value="">Select session…</option>
                {mySessions.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Date</label>
              <input
                type="date"
                value={abDate}
                min={new Date().toISOString().slice(0, 10)}
                onChange={e => setAbDate(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-rose-300"
              />
            </div>
          </div>

          <div className="flex gap-2">
            {["planned", "emergency"].map(u => (
              <button
                key={u}
                onClick={() => setAbUrgency(u)}
                className={`px-4 py-2 rounded-xl border-2 text-xs font-black capitalize transition-all ${
                  abUrgency === u
                    ? u === "emergency"
                      ? "bg-rose-600 border-rose-600 text-white"
                      : "bg-blue-600 border-blue-600 text-white"
                    : "bg-white border-slate-200 text-slate-600 hover:border-slate-300"
                }`}
              >
                {u}
              </button>
            ))}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Notes (optional)</label>
            <input
              type="text"
              value={abNotes}
              onChange={e => setAbNotes(e.target.value)}
              placeholder="e.g. illness, family emergency…"
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-rose-300"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Nominate a cover tutor (optional)</label>
            <select
              value={abNominee}
              onChange={e => setAbNominee(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-rose-300"
            >
              <option value="">Let admin decide…</option>
              {tutors.map(t => <option key={t.id} value={t.id}>{t.full_name}</option>)}
            </select>
          </div>

          {jobMsg && (
            <p className={`text-sm font-bold ${jobMsg.ok ? "text-emerald-700" : "text-rose-600"}`}>
              {jobMsg.text}
            </p>
          )}

          <button
            onClick={submitAbsence}
            disabled={!abSession || !abDate || submittingJob}
            className="flex items-center gap-2 px-5 py-3 bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-sm rounded-2xl transition-all"
          >
            {submittingJob ? <Loader2 size={14} className="animate-spin" /> : <AlertTriangle size={14} />}
            {submittingJob ? "Submitting…" : "Report absence"}
          </button>
        </div>

        {/* My active cover jobs */}
        {myJobs.length > 0 && (
          <div className="mb-4">
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">My cover jobs</p>
            <div className="space-y-2">
              {myJobs.map(job => (
                <div key={job.id} className={`flex items-center justify-between px-4 py-3 rounded-xl border text-xs font-bold ${JOB_STATUS_COLORS[job.status] || "bg-slate-50 text-slate-700 border-slate-200"}`}>
                  <div>
                    <span className="font-black">{job.session_time}</span>
                    <span className="mx-1.5 opacity-50">·</span>
                    {job.cover_date ? new Date(job.cover_date + "T00:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" }) : ""}
                    <p className="mt-0.5 font-medium opacity-80">{JOB_STATUS_LABELS[job.status] || job.status}</p>
                  </div>
                  {["open", "self_organising"].includes(job.status) && (
                    <button
                      onClick={() => cancelMyJob(job.id)}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-current/30 text-current hover:opacity-70 transition-all"
                      title="Cancel"
                    >
                      <CalendarX size={11} /> Cancel
                    </button>
                  )}
                  {job.status === "approved" && (
                    <CheckCircle size={15} className="shrink-0" />
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* My cover assignments (where I'm the covering tutor) */}
        {myAssignments.length > 0 && (
          <div>
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-2">Covering assignments</p>
            <div className="space-y-2">
              {myAssignments.map(c => {
                const job = c.job;
                return (
                  <div key={c.id} className="flex items-center justify-between p-3 rounded-xl border border-slate-200 bg-white">
                    <div className="text-xs">
                      <p className="font-black text-slate-900">
                        {job?.session_time || "—"}
                        {job?.cover_date ? (
                          <span className="font-normal text-slate-500 ml-1.5">
                            {new Date(job.cover_date + "T00:00:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" })}
                          </span>
                        ) : null}
                      </p>
                      <p className="text-slate-500 mt-0.5">
                        {c.status === "notified"  && "Awaiting your response"}
                        {c.status === "accepted"  && "Accepted — awaiting admin approval"}
                        {c.status === "approved"  && "Confirmed — you're covering this class"}
                      </p>
                    </div>
                    {c.status === "notified" && (
                      <div className="flex gap-2 shrink-0 ml-3">
                        <button
                          onClick={() => respondToAssignment(c.id, true)}
                          disabled={actingCand === c.id}
                          className="flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl transition-all disabled:opacity-50"
                        >
                          {actingCand === c.id ? <Loader2 size={11} className="animate-spin" /> : <CheckCircle size={11} />}
                          Accept
                        </button>
                        <button
                          onClick={() => respondToAssignment(c.id, false)}
                          disabled={actingCand === c.id}
                          className="flex items-center gap-1 px-2.5 py-1.5 border border-rose-200 text-rose-600 hover:bg-rose-600 hover:text-white text-xs font-black rounded-xl transition-all disabled:opacity-50"
                        >
                          <XCircle size={11} /> Decline
                        </button>
                      </div>
                    )}
                    {c.status === "approved" && (
                      <button
                        onClick={() => {
                          if (job?.absent_tutor_id) {
                            onCoverMode({ id: job.absent_tutor_id, name: "covered class", sessions: [job.session_time] });
                          }
                        }}
                        className="flex items-center gap-1 px-3 py-1.5 bg-violet-600 hover:bg-violet-700 text-white text-xs font-black rounded-xl transition-all shrink-0 ml-3"
                      >
                        <PlayCircle size={11} /> Enter cover mode
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

    </div>
  );
}
