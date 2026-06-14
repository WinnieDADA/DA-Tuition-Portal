import { useState, useEffect, useCallback } from "react";
import { supabase } from "./supabaseClient";
import { AnimatePresence, motion as Motion } from "framer-motion";
import { useToast } from "./ui/Toast";
import {
  CheckCircle, XCircle, ArrowRightLeft, Search, Clock,
  Users, ChevronDown, ChevronUp, AlertCircle,
} from "lucide-react";

const ACTION_META = {
  remove:   { label: "Remove",   color: "text-red-600 dark:text-red-400",       bg: "bg-red-500/10"    },
  readd:    { label: "Re-add",   color: "text-blue-600 dark:text-blue-400",     bg: "bg-blue-500/10"   },
  transfer: { label: "Transfer", color: "text-purple-600 dark:text-purple-400", bg: "bg-purple-500/10" },
  move:     { label: "Move",     color: "text-amber-600 dark:text-amber-400",   bg: "bg-amber-500/10"  },
};

function ActionBadge({ action }) {
  const m = ACTION_META[action] ?? ACTION_META.move;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium ${m.bg} ${m.color}`}>
      {m.label}
    </span>
  );
}

function RejectModal({ target, onConfirm, onCancel }) {
  const [note, setNote] = useState("");
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-sm bg-white dark:bg-slate-800 rounded-2xl shadow-xl p-5 space-y-4">
        <h3 className="font-semibold text-da-navy dark:text-slate-100">
          Reject — {target.name}
        </h3>
        <textarea
          className="w-full rounded-lg border border-da-navy/20 dark:border-white/15 bg-transparent px-3 py-2 text-sm text-da-navy dark:text-slate-100 placeholder:text-da-navy/40 dark:placeholder:text-white/30 resize-none focus:outline-none focus:ring-2 focus:ring-da-gold/50"
          rows={3}
          placeholder="Reason for rejection (optional, sent to tutor)"
          value={note}
          onChange={e => setNote(e.target.value)}
        />
        <div className="flex gap-2 justify-end">
          <button
            onClick={onCancel}
            className="px-4 py-2 rounded-lg text-sm font-medium text-da-navy/60 dark:text-white/50 hover:bg-da-navy/5 dark:hover:bg-white/5"
          >
            Cancel
          </button>
          <button
            onClick={() => onConfirm(note)}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-red-500/10 text-red-700 dark:text-red-400 hover:bg-red-500/20"
          >
            Reject
          </button>
        </div>
      </div>
    </div>
  );
}

export default function EnrollmentRequests() {
  const toast = useToast();
  const [sessionQueue, setSessionQueue] = useState([]);
  const [changeQueue,  setChangeQueue]  = useState([]);
  const [tutorMap,     setTutorMap]     = useState({});
  const [allTutors,    setAllTutors]    = useState([]);
  const [sessionSlots, setSessionSlots] = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [rejectTarget, setRejectTarget] = useState(null);

  const [transferOpen,           setTransferOpen]           = useState(false);
  const [transferQuery,          setTransferQuery]          = useState("");
  const [transferMatches,        setTransferMatches]        = useState([]);
  const [transferStudent,        setTransferStudent]        = useState(null);
  const [transferTutor,          setTransferTutor]          = useState("");
  const [transferSession,        setTransferSession]        = useState("");
  const [transferAssignReason,   setTransferAssignReason]   = useState("");
  const [transferOtherReason,    setTransferOtherReason]    = useState("");
  const [transferSaving,         setTransferSaving]         = useState(false);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    const [{ data: sq }, { data: cq }, { data: tutors }, { data: slots }] = await Promise.all([
      supabase
        .from("session_enrollments")
        .select("*, profiles(full_name, year_group, school)")
        .eq("status", "active")
        .order("created_at", { ascending: false }),
      supabase
        .from("enrollment_requests")
        .select("id, tutor_id, student_id, action, target_tutor_id, source_session, target_session, reason, assignment_reason, other_reason, status, created_at, profiles(full_name)")
        .eq("status", "pending")
        .order("created_at", { ascending: false }),
      supabase
        .from("staff_roles")
        .select("id, full_name")
        .in("role", ["teacher", "admin"])
        .eq("status", "active")
        .order("full_name"),
      supabase
        .from("session_slots")
        .select("session_time")
        .order("display_order")
        .order("session_time"),
    ]);

    const tutorIds = [
      ...new Set([
        ...(sq ?? []).map(s => s.tutor_id),
        ...(cq ?? []).map(c => c.tutor_id),
        ...(cq ?? []).filter(c => c.target_tutor_id).map(c => c.target_tutor_id),
      ]),
    ];
    const { data: names } = tutorIds.length
      ? await supabase.from("staff_roles").select("id, full_name").in("id", tutorIds)
      : { data: [] };

    setSessionQueue(sq  ?? []);
    setChangeQueue(cq   ?? []);
    setTutorMap(Object.fromEntries((names ?? []).map(t => [t.id, t.full_name])));
    setAllTutors(tutors ?? []);
    setSessionSlots((slots ?? []).map(s => s.session_time).filter(Boolean));
    setLoading(false);
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { fetchAll(); }, [fetchAll]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!transferQuery.trim() || transferQuery.length < 2) { setTransferMatches([]); return; }
    const t = setTimeout(async () => {
      const { data } = await supabase
        .from("profiles")
        .select("student_id, full_name, year_group, school, session_time, tutor_id")
        .ilike("full_name", `%${transferQuery}%`)
        .is("archived_at", null)
        .limit(8);
      setTransferMatches(data ?? []);
    }, 300);
    return () => clearTimeout(t);
  }, [transferQuery]);

  async function handleBulkApprove() {
    const { data, error } = await supabase.rpc("bulk_approve_session_enrollments");
    if (error) { toast.error("Bulk approve failed", { description: error.message }); return; }
    const n = Number(data);
    toast.success(`${n} walk-in${n !== 1 ? "s" : ""} approved`);
    fetchAll();
  }

  async function handleApproveSession(id) {
    const { error } = await supabase.rpc("approve_session_enrollment", { p_id: id });
    if (error) { toast.error("Failed to approve", { description: error.message }); return; }
    toast.success("Walk-in approved");
    fetchAll();
  }

  async function handleApproveChange(id) {
    const { error } = await supabase.rpc("apply_enrollment_request", { request_id: id });
    if (error) { toast.error("Failed to approve", { description: error.message }); return; }
    toast.success("Request approved");
    fetchAll();
  }

  async function handleRejectConfirm(note) {
    if (!rejectTarget) return;
    let error;
    if (rejectTarget.type === "session") {
      ({ error } = await supabase.rpc("reject_session_enrollment", { p_id: rejectTarget.id, p_note: note }));
    } else {
      ({ error } = await supabase.rpc("reject_enrollment_request", { request_id: rejectTarget.id, note }));
    }
    if (error) { toast.error("Failed to reject", { description: error.message }); return; }
    toast.success("Rejected");
    setRejectTarget(null);
    fetchAll();
  }

  const ASSIGN_REASONS = [
    { value: "parent_requested",  label: "Parent requested this tutor",  points: 10 },
    { value: "student_requested", label: "Student requested this tutor", points: 8  },
    { value: "extra_student",     label: "Taking an extra student",       points: 5  },
    { value: "other",             label: "Other",                         points: 0  },
  ];

  function resetTransferForm() {
    setTransferStudent(null);
    setTransferQuery("");
    setTransferMatches([]);
    setTransferTutor("");
    setTransferSession("");
    setTransferAssignReason("");
    setTransferOtherReason("");
  }

  const transferValid =
    transferStudent &&
    transferTutor &&
    transferSession &&
    transferAssignReason &&
    (transferAssignReason !== "other" || transferOtherReason.trim().length > 0);

  async function handleTransfer() {
    if (!transferValid) return;
    setTransferSaving(true);
    const { error } = await supabase.rpc("execute_transfer", {
      p_student_id:          transferStudent.student_id,
      p_to_tutor_id:         transferTutor,
      p_target_session:      transferSession,
      p_assignment_reason:   transferAssignReason,
      p_other_reason:        transferAssignReason === "other" ? transferOtherReason.trim() : null,
    });
    setTransferSaving(false);
    if (error) { toast.error("Transfer failed", { description: error.message }); return; }
    const pts = ASSIGN_REASONS.find(r => r.value === transferAssignReason)?.points ?? 0;
    toast.success(
      `${transferStudent.full_name} transferred` +
      (pts > 0 ? ` · +${pts} pts awarded` : "")
    );
    setTransferOpen(false);
    resetTransferForm();
    fetchAll();
  }

  function fmtTime(iso) {
    return new Date(iso).toLocaleTimeString("en-AU", { hour: "2-digit", minute: "2-digit" });
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-da-navy/40 dark:text-white/30 text-sm">
        Loading…
      </div>
    );
  }

  const todayStr   = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
  const todayQueue = sessionQueue.filter(s => s.session_date === todayStr);
  const olderQueue = sessionQueue.filter(s => s.session_date <  todayStr);

  return (
    <div className="p-4 md:p-6 space-y-6 max-w-4xl mx-auto">

      {/* ── Header ── */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-cinzel font-semibold text-da-navy dark:text-slate-100 text-2xl md:text-3xl tracking-wide">Enrollment Queue</h1>
          <p className="text-sm text-da-navy/50 dark:text-white/40 mt-0.5">
            Review walk-ins and approve pending roster changes
          </p>
        </div>
        <button
          onClick={() => setTransferOpen(o => !o)}
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-da-gold text-da-navy text-sm font-semibold hover:opacity-90 transition-opacity"
        >
          <ArrowRightLeft size={15} />
          Transfer Student
          {transferOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>

      {/* ── Transfer panel ── */}
      {transferOpen && (
        <div className="bg-white dark:bg-white/5 rounded-2xl border border-da-navy/10 dark:border-white/10 p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-da-navy dark:text-slate-100 flex items-center gap-2">
              <ArrowRightLeft size={15} className="text-da-gold" />
              Permanent Transfer
            </h2>
            <p className="text-xs text-da-navy/50 dark:text-white/40 mt-1">
              Immediately moves a student to a new tutor. The previous tutor loses access to this student's data.
            </p>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-da-navy/60 dark:text-white/50">Student</label>
            {transferStudent ? (
              <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-da-navy/5 dark:bg-white/5">
                <div>
                  <p className="text-sm font-medium text-da-navy dark:text-slate-100">{transferStudent.full_name}</p>
                  {transferStudent.session_time && (
                    <p className="text-xs text-da-navy/50 dark:text-white/40">Current: {transferStudent.session_time}</p>
                  )}
                  <p className="text-xs text-da-navy/50 dark:text-white/40">{transferStudent.year_group} · {transferStudent.school}</p>
                </div>
                <button
                  onClick={() => { setTransferStudent(null); setTransferQuery(""); setTransferSession(""); }}
                  className="text-xs text-da-navy/40 dark:text-white/30 hover:text-red-500 transition-colors"
                >
                  Change
                </button>
              </div>
            ) : (
              <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-da-navy/30 dark:text-white/30 pointer-events-none" />
                <input
                  className="w-full pl-8 pr-3 py-2 rounded-lg border border-da-navy/15 dark:border-white/10 bg-transparent text-sm text-da-navy dark:text-slate-100 placeholder:text-da-navy/35 dark:placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-da-gold/50"
                  placeholder="Search student name…"
                  value={transferQuery}
                  onChange={e => setTransferQuery(e.target.value)}
                />
                {transferMatches.length > 0 && (
                  <ul className="absolute z-10 mt-1 w-full bg-white dark:bg-slate-800 rounded-xl border border-da-navy/10 dark:border-white/10 shadow-lg overflow-hidden">
                    <AnimatePresence mode="popLayout">
                    {transferMatches.map(s => (
                      <Motion.li
                        key={s.student_id}
                        layout
                        initial={{ opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0, transition: { duration: 0.12, ease: [0.4,0,0.2,1] } }}
                        exit={{ opacity: 0, y: -4, transition: { duration: 0.10, ease: [0.4,0,1,1] } }}
                      >
                        <button
                          className="w-full text-left px-3 py-2.5 hover:bg-da-navy/5 dark:hover:bg-white/5 transition-colors"
                          onClick={() => { setTransferStudent(s); setTransferQuery(""); setTransferMatches([]); setTransferSession(""); }}
                        >
                          <p className="text-sm font-medium text-da-navy dark:text-slate-100">{s.full_name}</p>
                          {s.session_time && (
                            <p className="text-xs text-da-navy/50 dark:text-white/40">Current: {s.session_time}</p>
                          )}
                          <p className="text-xs text-da-navy/50 dark:text-white/40">{s.year_group} · {s.school}</p>
                        </button>
                      </Motion.li>
                    ))}
                    </AnimatePresence>
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-da-navy/60 dark:text-white/50">Transfer to</label>
            <select
              className="w-full px-3 py-2 rounded-lg border border-da-navy/15 dark:border-white/10 bg-white dark:bg-slate-800 text-sm text-da-navy dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-da-gold/50"
              value={transferTutor}
              onChange={e => setTransferTutor(e.target.value)}
            >
              <option value="">Select tutor…</option>
              {allTutors.map(t => (
                <option key={t.id} value={t.id}>{t.full_name}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-da-navy/60 dark:text-white/50">New time slot</label>
            <select
              className="w-full px-3 py-2 rounded-lg border border-da-navy/15 dark:border-white/10 bg-white dark:bg-slate-800 text-sm text-da-navy dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-da-gold/50"
              value={transferSession}
              onChange={e => setTransferSession(e.target.value)}
            >
              <option value="">Select time slot...</option>
              {sessionSlots.map(slot => (
                <option key={slot} value={slot}>{slot}</option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-da-navy/60 dark:text-white/50">
              Reason for Assignment <span className="text-red-500">*</span>
            </label>
            <select
              className="w-full px-3 py-2 rounded-lg border border-da-navy/15 dark:border-white/10 bg-white dark:bg-slate-800 text-sm text-da-navy dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-da-gold/50"
              value={transferAssignReason}
              onChange={e => { setTransferAssignReason(e.target.value); setTransferOtherReason(""); }}
              required
            >
              <option value="">Select a reason…</option>
              {ASSIGN_REASONS.map(r => (
                <option key={r.value} value={r.value}>
                  {r.label}{r.points > 0 ? ` (+${r.points} pts)` : ""}
                </option>
              ))}
            </select>
          </div>

          {transferAssignReason === "other" && (
            <div className="space-y-1">
              <label className="text-xs font-medium text-da-navy/60 dark:text-white/50">
                Explanation <span className="text-red-500">*</span>
              </label>
              <input
                className="w-full px-3 py-2 rounded-lg border border-da-navy/15 dark:border-white/10 bg-transparent text-sm text-da-navy dark:text-slate-100 placeholder:text-da-navy/35 dark:placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-da-gold/50"
                placeholder="Brief explanation required…"
                value={transferOtherReason}
                onChange={e => setTransferOtherReason(e.target.value)}
                maxLength={200}
                autoFocus
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            {transferAssignReason && transferAssignReason !== "other" && (
              <p className="text-xs text-da-navy/40 dark:text-white/30">
                {ASSIGN_REASONS.find(r => r.value === transferAssignReason)?.points > 0
                  ? `Tutor will receive +${ASSIGN_REASONS.find(r => r.value === transferAssignReason).points} points`
                  : "No points awarded for this reason"}
              </p>
            )}
            <div className="ml-auto">
              <button
                disabled={!transferValid || transferSaving}
                onClick={handleTransfer}
                className="px-5 py-2 rounded-xl bg-da-gold text-da-navy text-sm font-semibold hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
              >
                {transferSaving ? "Transferring…" : "Execute Transfer"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Walk-in queue ── */}
      <div className="bg-white dark:bg-white/5 rounded-2xl border border-da-navy/10 dark:border-white/10 overflow-hidden">
        <div className="px-5 py-4 border-b border-da-navy/8 dark:border-white/8 flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-2">
            <Clock size={15} className="text-da-gold" />
            <h2 className="text-sm font-semibold text-da-navy dark:text-slate-100">Walk-in Queue</h2>
            {sessionQueue.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-400 text-xs font-semibold">
                {sessionQueue.length}
              </span>
            )}
          </div>
          {todayQueue.length > 0 && (
            <button
              onClick={handleBulkApprove}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-green-500/10 text-green-700 dark:text-green-400 text-xs font-semibold hover:bg-green-500/20 transition-colors"
            >
              <CheckCircle size={13} />
              Approve all today ({todayQueue.length})
            </button>
          )}
        </div>

        {sessionQueue.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-slate-500">No pending walk-ins</p>
        ) : (
          <div className="divide-y divide-da-navy/6 dark:divide-white/6">
            {olderQueue.length > 0 && (
              <div className="px-5 py-2 flex items-center gap-2 bg-amber-500/5">
                <AlertCircle size={13} className="text-amber-600 dark:text-amber-400 shrink-0" />
                <span className="text-xs text-amber-700 dark:text-amber-400 font-medium">
                  {olderQueue.length} unreviewed from previous days
                </span>
              </div>
            )}
            {sessionQueue.map(row => (
              <div key={row.id} className="px-5 py-3.5 flex items-center gap-3 hover:bg-da-navy/2 dark:hover:bg-white/2">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-da-navy dark:text-slate-100 truncate">
                    {row.profiles?.full_name ?? row.student_id}
                  </p>
                  <p className="text-xs text-da-navy/50 dark:text-white/40 mt-0.5">
                    {row.profiles?.year_group} · {row.profiles?.school}
                  </p>
                </div>
                <div className="text-right shrink-0 hidden sm:block">
                  <p className="text-xs font-medium text-da-navy/70 dark:text-white/60">
                    {tutorMap[row.tutor_id] ?? "Unknown tutor"}
                  </p>
                  <p className="text-xs text-da-navy/40 dark:text-white/30 mt-0.5">
                    {row.session_date === todayStr ? `Today · ${fmtTime(row.created_at)}` : row.session_date}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => handleApproveSession(row.id)}
                    className="p-1.5 rounded-lg text-green-600 dark:text-green-400 hover:bg-green-500/10 transition-colors"
                    title="Approve"
                  >
                    <CheckCircle size={17} />
                  </button>
                  <button
                    onClick={() => setRejectTarget({ type: "session", id: row.id, name: row.profiles?.full_name ?? row.student_id })}
                    className="p-1.5 rounded-lg text-red-500 dark:text-red-400 hover:bg-red-500/10 transition-colors"
                    title="Reject"
                  >
                    <XCircle size={17} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Pending roster changes ── */}
      <div className="bg-white dark:bg-white/5 rounded-2xl border border-da-navy/10 dark:border-white/10 overflow-hidden">
        <div className="px-5 py-4 border-b border-da-navy/8 dark:border-white/8 flex items-center gap-2">
          <Users size={15} className="text-da-gold" />
          <h2 className="text-sm font-semibold text-da-navy dark:text-slate-100">Pending Changes</h2>
          {changeQueue.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-md bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-semibold">
              {changeQueue.length}
            </span>
          )}
        </div>

        {changeQueue.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-slate-500">No pending requests</p>
        ) : (
          <div className="divide-y divide-da-navy/6 dark:divide-white/6">
            {changeQueue.map(row => (
              <div key={row.id} className="px-5 py-3.5 flex items-center gap-3 hover:bg-da-navy/2 dark:hover:bg-white/2">
                <div className="flex-1 min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-medium text-da-navy dark:text-slate-100">
                      {row.profiles?.full_name ?? row.student_id}
                    </p>
                    <ActionBadge action={row.action} />
                  </div>
                  <p className="text-xs text-da-navy/50 dark:text-white/40">
                    {tutorMap[row.tutor_id] ?? "Unknown tutor"}
                    {row.source_session  ? ` · from ${row.source_session}`                    : ""}
                    {row.target_session  ? ` → ${row.target_session}`                         : ""}
                    {row.target_tutor_id ? ` → ${tutorMap[row.target_tutor_id] ?? "new tutor"}` : ""}
                  </p>
                  {row.assignment_reason ? (
                    <p className="text-xs text-da-navy/40 dark:text-white/30 italic">
                      {ASSIGN_REASONS.find(r => r.value === row.assignment_reason)?.label ?? row.reason}
                      {row.other_reason ? ` — ${row.other_reason}` : ""}
                    </p>
                  ) : row.reason ? (
                    <p className="text-xs text-da-navy/40 dark:text-white/30 italic">{row.reason}</p>
                  ) : null}
                </div>
                <p className="text-xs text-da-navy/40 dark:text-white/30 shrink-0 hidden sm:block">
                  {new Date(row.created_at).toLocaleDateString("en-AU", { day: "numeric", month: "short" })}
                </p>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => handleApproveChange(row.id)}
                    className="p-1.5 rounded-lg text-green-600 dark:text-green-400 hover:bg-green-500/10 transition-colors"
                    title="Approve"
                  >
                    <CheckCircle size={17} />
                  </button>
                  <button
                    onClick={() => setRejectTarget({ type: "change", id: row.id, name: row.profiles?.full_name ?? row.student_id })}
                    className="p-1.5 rounded-lg text-red-500 dark:text-red-400 hover:bg-red-500/10 transition-colors"
                    title="Reject"
                  >
                    <XCircle size={17} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {rejectTarget && (
        <RejectModal
          target={rejectTarget}
          onConfirm={handleRejectConfirm}
          onCancel={() => setRejectTarget(null)}
        />
      )}
    </div>
  );
}
