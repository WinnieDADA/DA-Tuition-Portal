import { useState, useEffect, useCallback } from "react";
import { supabase } from "./supabaseClient";
import { useToast } from "./ui/Toast";
import {
  AlertTriangle, CheckCircle, Clock, XCircle, Search,
  ChevronDown, ChevronUp, UserCheck, UserX, CalendarX, Loader2,
} from "lucide-react";

const STATUS_META = {
  open:             { label: "Open",             color: "bg-amber-100 text-amber-800 border-amber-200"    },
  self_organising:  { label: "Self-organising",  color: "bg-blue-100 text-blue-800 border-blue-200"      },
  pending_approval: { label: "Pending approval", color: "bg-violet-100 text-violet-800 border-violet-200" },
  approved:         { label: "Approved",         color: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  cancelled:        { label: "Cancelled",        color: "bg-slate-100 text-slate-500 border-slate-200"   },
  failed:           { label: "Failed",           color: "bg-rose-100 text-rose-800 border-rose-200"      },
};

const CAND_STATUS_LABELS = {
  notified:          "Notified",
  accepted:          "Accepted",
  declined:          "Declined",
  approved:          "Approved",
  rejected_by_admin: "Rejected",
};

function fmtDate(iso) {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

function Badge({ status }) {
  const m = STATUS_META[status] || { label: status, color: "bg-slate-100 text-slate-700 border-slate-200" };
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${m.color}`}>
      {m.label}
    </span>
  );
}

export default function CoverQueue() {
  const toast = useToast();
  const [jobs, setJobs]               = useState([]);
  const [loading, setLoading]         = useState(true);
  const [tab, setTab]                 = useState("needs_action");
  const [expanded, setExpanded]       = useState(null);
  const [candidates, setCandidates]   = useState({});    // job_id → []
  const [finding, setFinding]         = useState(null);  // job_id
  const [suggestions, setSuggestions] = useState({});    // job_id → []
  const [acting, setActing]           = useState(null);  // candidate_id | tutor_id

  const fetchJobs = useCallback(async () => {
    setLoading(true);
    const [{ data: jobsRaw, error }, { data: staffRaw }] = await Promise.all([
      supabase
        .from("cover_jobs")
        .select("*")
        .not("status", "in", "(cancelled,failed)")
        .order("cover_date", { ascending: true })
        .order("created_at",  { ascending: true }),
      supabase.from("staff_roles").select("id, full_name, subject"),
    ]);

    if (error) { toast.error("Failed to load cover queue"); setLoading(false); return; }

    const nameMap = {};
    (staffRaw || []).forEach(s => { nameMap[s.id] = { full_name: s.full_name, subject: s.subject }; });

    const enriched = (jobsRaw || []).map(j => ({
      ...j,
      absent_tutor: nameMap[j.absent_tutor_id] || null,
      approver:     j.admin_approved_by ? nameMap[j.admin_approved_by] || null : null,
    }));

    setJobs(enriched);
    setLoading(false);
  }, [toast]);

  useEffect(() => { fetchJobs(); }, [fetchJobs]);

  async function loadCandidates(jobId) {
    if (candidates[jobId]) return;
    const [{ data: candRaw }, { data: staffRaw }] = await Promise.all([
      supabase.from("cover_job_candidates").select("*").eq("job_id", jobId).order("notified_at"),
      supabase.from("staff_roles").select("id, full_name, subject"),
    ]);
    const nameMap = {};
    (staffRaw || []).forEach(s => { nameMap[s.id] = { full_name: s.full_name, subject: s.subject }; });
    const enriched = (candRaw || []).map(c => ({ ...c, tutor: nameMap[c.tutor_id] || null }));
    setCandidates(prev => ({ ...prev, [jobId]: enriched }));
  }

  function toggleExpand(jobId) {
    if (expanded === jobId) { setExpanded(null); return; }
    setExpanded(jobId);
    loadCandidates(jobId);
  }

  async function findCandidates(job) {
    setFinding(job.id);
    setSuggestions(prev => ({ ...prev, [job.id]: null }));
    try {
      const { data, error } = await supabase.rpc("find_cover_candidates", {
        p_absent_tutor_id: job.absent_tutor_id,
        p_session_time:    job.session_time,
        p_cover_date:      job.cover_date,
        p_subject:         job.subject || null,
      });
      if (error) throw error;
      setSuggestions(prev => ({ ...prev, [job.id]: data || [] }));
      if (!expanded) setExpanded(job.id);
    } catch (err) {
      toast.error("Could not find candidates", { description: err.message });
    } finally {
      setFinding(null);
    }
  }

  async function notifyCandidate(jobId, tutorId, tutorName) {
    setActing(tutorId);
    try {
      const { error } = await supabase.rpc("add_cover_candidate", {
        p_job_id:   jobId,
        p_tutor_id: tutorId,
        p_source:   "admin",
      });
      if (error) throw error;
      toast.success(`${tutorName} notified`);
      setSuggestions(prev => ({ ...prev, [jobId]: null }));
      setCandidates(prev => ({ ...prev, [jobId]: null }));
      await Promise.all([loadCandidates(jobId), fetchJobs()]);
    } catch (err) {
      toast.error("Failed to notify", { description: err.message });
    } finally {
      setActing(null);
    }
  }

  async function approve(candidateId) {
    setActing(candidateId);
    try {
      const { error } = await supabase.rpc("admin_approve_cover", { p_candidate_id: candidateId });
      if (error) throw error;
      toast.success("Cover approved");
      setCandidates({});
      await fetchJobs();
    } catch (err) {
      toast.error("Approval failed", { description: err.message });
    } finally {
      setActing(null);
    }
  }

  async function reject(candidateId) {
    setActing(candidateId);
    try {
      const { error } = await supabase.rpc("admin_reject_cover", { p_candidate_id: candidateId });
      if (error) throw error;
      toast.success("Candidate rejected — job reopened");
      setCandidates({});
      await fetchJobs();
    } catch (err) {
      toast.error("Rejection failed", { description: err.message });
    } finally {
      setActing(null);
    }
  }

  async function cancelJob(jobId) {
    try {
      const { error } = await supabase.rpc("cancel_cover_job", { p_job_id: jobId });
      if (error) throw error;
      toast.success("Cover job cancelled");
      await fetchJobs();
    } catch (err) {
      toast.error("Could not cancel", { description: err.message });
    }
  }

  const counts = {
    needs_action:    jobs.filter(j => ["open", "pending_approval"].includes(j.status)).length,
    self_organising: jobs.filter(j => j.status === "self_organising").length,
    approved:        jobs.filter(j => j.status === "approved").length,
  };

  const visibleJobs = jobs.filter(j => {
    if (tab === "needs_action")    return ["open", "pending_approval"].includes(j.status);
    if (tab === "self_organising") return j.status === "self_organising";
    if (tab === "approved")        return j.status === "approved";
    return true;
  });

  const specialistAlerts = jobs.filter(j =>
    ["open", "self_organising"].includes(j.status) && j.subject
  );

  const TABS = [
    { id: "needs_action",    label: "Needs Action",    count: counts.needs_action    },
    { id: "self_organising", label: "Self-organising", count: counts.self_organising },
    { id: "approved",        label: "Approved",        count: counts.approved        },
    { id: "all",             label: "All",             count: null                   },
  ];

  return (
    <div className="p-8 max-w-7xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="font-cinzel font-semibold text-da-navy dark:text-slate-100 text-2xl md:text-3xl tracking-wide">Cover Queue</h2>
        <button
          onClick={fetchJobs}
          className="text-xs font-bold text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 border border-slate-200 dark:border-slate-600 rounded-xl px-3 py-1.5 transition-all"
        >
          Refresh
        </button>
      </div>

      {/* Stat strip */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "Needs action",    value: counts.needs_action,    color: "text-amber-600"   },
          { label: "Self-organising", value: counts.self_organising, color: "text-blue-600"    },
          { label: "Approved",        value: counts.approved,        color: "text-emerald-600" },
        ].map(({ label, value, color }) => (
          <div key={label} className="rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 p-4 text-center">
            <p className={`text-2xl font-black ${color}`}>{value}</p>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5">{label}</p>
          </div>
        ))}
      </div>

      {/* Specialist alert banner */}
      {specialistAlerts.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-700/50 p-4 flex gap-3">
          <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-bold text-amber-800 dark:text-amber-300">
              {specialistAlerts.length} specialist cover{specialistAlerts.length > 1 ? "s" : ""} need attention
            </p>
            <p className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">
              These jobs have a subject on record — candidate pool may be limited.
            </p>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 border-b border-slate-200 dark:border-slate-700">
        {TABS.map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 py-2.5 text-sm font-bold border-b-2 -mb-px transition-all flex items-center gap-1.5 ${
              tab === t.id
                ? "border-da-navy text-da-navy dark:border-da-gold dark:text-da-gold"
                : "border-transparent text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
            }`}
          >
            {t.label}
            {t.count !== null && t.count > 0 && (
              <span className="rounded-full bg-slate-200 dark:bg-slate-600 text-slate-700 dark:text-slate-200 text-[10px] font-black px-1.5 py-0.5 min-w-[18px] text-center">
                {t.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Job list */}
      {loading ? (
        <div className="flex items-center justify-center py-16 text-slate-400">
          <Loader2 size={24} className="animate-spin mr-2" /> Loading…
        </div>
      ) : visibleJobs.length === 0 ? (
        <div className="text-center py-16 bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl">
          {jobs.length === 0 ? (
            <>
              <CheckCircle size={32} className="mx-auto mb-3 text-emerald-400" />
              <p className="text-slate-500 font-bold">No cover jobs yet</p>
              <p className="text-sm text-slate-400 mt-1">Cover requests submitted by tutors will appear here.</p>
            </>
          ) : tab === "needs_action" ? (
            <>
              <CheckCircle size={32} className="mx-auto mb-3 text-emerald-400" />
              <p className="text-slate-500 font-bold">All clear — nothing needs action</p>
              <p className="text-sm text-slate-400 mt-1">No cover jobs are waiting for a decision right now.</p>
            </>
          ) : (
            <>
              <CalendarX size={32} className="mx-auto mb-3 text-slate-300" />
              <p className="text-slate-500 font-bold">No jobs in this category</p>
              <p className="text-sm text-slate-400 mt-1">Switch tabs to see pending or approved cover jobs.</p>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {visibleJobs.map(job => {
            const isExp    = expanded === job.id;
            const jobCands = candidates[job.id] || [];
            const jobSugs  = suggestions[job.id];

            return (
              <div key={job.id} className="rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 overflow-hidden">

                {/* Card header */}
                <div
                  className="flex items-start gap-3 p-4 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-700/50 transition-colors"
                  onClick={() => toggleExpand(job.id)}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1.5">
                      <Badge status={job.status} />
                      {job.urgency === "emergency" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 border border-rose-200 px-2 py-0.5 text-xs font-bold text-rose-700">
                          <AlertTriangle size={10} /> Emergency
                        </span>
                      )}
                      {job.cover_type !== "standard" && (
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                          {job.cover_type}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {job.absent_tutor?.full_name || "Unknown tutor"}
                      <span className="font-normal text-slate-500 dark:text-slate-400"> · {job.session_time}</span>
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {fmtDate(job.cover_date)}
                      {job.subject ? ` · ${job.subject}` : ""}
                      {job.notes ? ` · "${job.notes}"` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {jobCands.length > 0 && (
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        {jobCands.length} candidate{jobCands.length !== 1 ? "s" : ""}
                      </span>
                    )}
                    {isExp ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
                  </div>
                </div>

                {/* Expanded panel */}
                {isExp && (
                  <div className="border-t border-slate-100 dark:border-slate-700 p-4 space-y-4">

                    {/* Current candidates */}
                    {jobCands.length > 0 && (
                      <div>
                        <p className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide mb-2">
                          Candidates
                        </p>
                        <div className="space-y-2">
                          {jobCands.map(c => (
                            <div key={c.id} className="flex items-center gap-3 rounded-lg bg-slate-50 dark:bg-slate-700/50 px-3 py-2.5">
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                  {c.tutor?.full_name || "—"}
                                </p>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  {CAND_STATUS_LABELS[c.status] || c.status}
                                  {c.preference_rank ? ` · Pref #${c.preference_rank}` : ""}
                                  {c.tutor?.subject ? ` · ${c.tutor.subject}` : ""}
                                  {c.source === "admin" ? " · Admin-assigned" : ""}
                                </p>
                              </div>
                              {c.status === "accepted" && (
                                <div className="flex gap-2 shrink-0">
                                  <button
                                    onClick={e => { e.stopPropagation(); approve(c.id); }}
                                    disabled={acting === c.id}
                                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50 transition-all"
                                  >
                                    {acting === c.id ? <Loader2 size={11} className="animate-spin" /> : <UserCheck size={11} />}
                                    Approve
                                  </button>
                                  <button
                                    onClick={e => { e.stopPropagation(); reject(c.id); }}
                                    disabled={acting === c.id}
                                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-bold disabled:opacity-50 transition-all"
                                  >
                                    <UserX size={11} /> Reject
                                  </button>
                                </div>
                              )}
                              {c.status === "notified" && (
                                <span className="text-[11px] text-slate-400 italic shrink-0">Awaiting…</span>
                              )}
                              {c.status === "approved"          && <CheckCircle size={16} className="text-emerald-500 shrink-0" />}
                              {c.status === "declined"          && <span className="text-[11px] text-slate-400 shrink-0">Declined</span>}
                              {c.status === "rejected_by_admin" && <XCircle size={16} className="text-rose-400 shrink-0" />}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Suggested tutors from RPC */}
                    {jobSugs && (
                      <div>
                        <p className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide mb-2">
                          Available tutors {jobSugs.length === 0 ? "— none found" : `(${jobSugs.length})`}
                        </p>
                        {jobSugs.length === 0 ? (
                          <p className="text-xs text-slate-500 italic">
                            No subject-compatible free tutors found. Consider a cascade or relaxing subject filter.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {jobSugs.map(s => (
                              <div key={s.tutor_id} className="flex items-center gap-3 rounded-lg border border-slate-200 dark:border-slate-600 px-3 py-2">
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                    {s.full_name || "—"}
                                  </p>
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    {s.is_free ? "✓ Free this slot" : "⚠ Has a class"}
                                    {s.preference_rank ? ` · Pref #${s.preference_rank}` : ""}
                                    {s.subject ? ` · ${s.subject}` : ""}
                                    {s.active_cover_count > 0 ? ` · ${s.active_cover_count} covers this month` : ""}
                                  </p>
                                </div>
                                <button
                                  onClick={e => { e.stopPropagation(); notifyCandidate(job.id, s.tutor_id, s.full_name); }}
                                  disabled={!!acting}
                                  className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-da-navy hover:bg-da-navy/90 text-white text-xs font-bold disabled:opacity-50 transition-all"
                                >
                                  {acting === s.tutor_id ? <Loader2 size={11} className="animate-spin" /> : null}
                                  Notify
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Admin actions */}
                    {!["approved", "cancelled"].includes(job.status) && (
                      <div className="flex flex-wrap gap-2 pt-1 border-t border-slate-100 dark:border-slate-700">
                        <button
                          onClick={e => { e.stopPropagation(); findCandidates(job); }}
                          disabled={finding === job.id}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-da-navy/20 text-da-navy dark:text-da-gold dark:border-da-gold/30 text-xs font-bold hover:bg-da-navy/5 dark:hover:bg-da-gold/10 disabled:opacity-50 transition-all"
                        >
                          {finding === job.id ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />}
                          Find candidates
                        </button>
                        <button
                          onClick={e => { e.stopPropagation(); cancelJob(job.id); }}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-600 text-slate-500 dark:text-slate-400 text-xs font-bold hover:border-rose-300 hover:text-rose-600 transition-all"
                        >
                          <CalendarX size={12} /> Cancel job
                        </button>
                      </div>
                    )}

                    {job.status === "approved" && job.admin_approved_at && (
                      <p className="text-xs text-slate-400 dark:text-slate-500">
                        Approved {new Date(job.admin_approved_at).toLocaleDateString("en-AU")}
                        {job.approver?.full_name ? ` by ${job.approver.full_name}` : ""}
                      </p>
                    )}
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
