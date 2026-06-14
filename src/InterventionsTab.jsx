import { useState, useEffect, useCallback } from "react";
import { supabase } from "./supabaseClient";
import { AnimatePresence } from "framer-motion";
import AnimatedListItem from "./ui/AnimatedListItem";
import Button from "./ui/Button";
import { useToast } from "./ui/Toast";
import {
  AlertTriangle, CheckCircle, Clock, Plus, X, Calendar,
  ChevronDown, ChevronRight, Flag, TrendingDown, RotateCcw, Settings,
  Search,
} from "lucide-react";
import { loadThresholds, saveThresholds } from "./lib/interventionThresholds";

// ── Default thresholds ────────────────────────────────────────────────────────
// Stored in localStorage so each tutor can override them.

// ── Trigger config ────────────────────────────────────────────────────────────

const TRIGGER_CONFIG = {
  low_accuracy: {
    label: "Low quiz accuracy",
    Icon:  TrendingDown,
    chip:  "text-red-700 bg-red-50 border border-red-200",
  },
  inactive: {
    label: "Inactive student",
    Icon:  Clock,
    chip:  "text-amber-700 bg-amber-50 border border-amber-200",
  },
  manual: {
    label: "Manual flag",
    Icon:  Flag,
    chip:  "text-blue-700 bg-blue-50 border border-blue-200",
  },
};

function daysSince(dateStr) {
  return Math.floor((Date.now() - new Date(dateStr).getTime()) / 86_400_000);
}

function fmtDate(dateStr) {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString("en-AU", {
    day: "numeric", month: "short", year: "numeric",
  });
}

function triggerDesc(ivn, thresholds) {
  const td = ivn.trigger_data || {};
  if (ivn.trigger_type === "low_accuracy")
    return `${td.accuracy ?? "?"}% quiz accuracy · ${td.attempts ?? "?"} attempts (threshold: below ${td.thresholdPct ?? thresholds.accuracyPct}% in ${td.dayWindow ?? thresholds.dayWindow} days)`;
  if (ivn.trigger_type === "inactive") {
    const days = td.daysInactive ?? td.days ?? thresholds.inactiveDays;
    return `No activity for ${days}+ days${td.lastActivityAt ? ` · last active ${fmtDate(td.lastActivityAt)}` : ""}`;
  }
  return "Manually flagged by tutor";
}

function priorityFor(ivn) {
  const td = ivn.trigger_data || {};
  if (ivn.trigger_type === "low_accuracy") {
    if ((td.accuracy ?? 100) < 40 || (td.attempts ?? 0) >= 20) return "high";
    return "medium";
  }
  if (ivn.trigger_type === "inactive") {
    if ((td.daysInactive ?? td.days ?? 0) >= 28) return "high";
    return "medium";
  }
  return "manual";
}

function priorityChip(priority) {
  if (priority === "high") return "bg-rose-50 text-rose-700 border border-rose-200";
  if (priority === "medium") return "bg-amber-50 text-amber-700 border border-amber-200";
  return "bg-blue-50 text-blue-700 border border-blue-200";
}

function suggestedGoals(ivn) {
  const td = ivn.trigger_data || {};
  if (ivn.trigger_type === "low_accuracy") {
    const subtopic = td.weakestSubtopics?.[0]?.subtopic;
    return [
      `Lift recent quiz accuracy to ${Math.max((td.thresholdPct ?? 55) + 10, 65)}% by the review date`,
      subtopic ? `Rebuild confidence on ${subtopic}` : "Identify and revise the weakest subtopic",
    ];
  }
  if (ivn.trigger_type === "inactive") {
    return [
      "Complete one short practice session before the review date",
      "Confirm the student has a clear study plan for the next week",
    ];
  }
  return [
    "Agree on one measurable academic goal",
    "Review progress at the next class",
  ];
}

function suggestedActions(ivn) {
  const td = ivn.trigger_data || {};
  if (ivn.trigger_type === "low_accuracy") {
    const weak = td.weakestSubtopics?.slice(0, 2).map(w => w.subtopic).filter(Boolean);
    return [
      weak?.length ? `Run a 10-minute diagnostic on ${weak.join(" and ")}` : "Run a short diagnostic on the weakest recent topic",
      "Assign targeted practice and check completion next lesson",
      "Record one misconception to revisit after the review date",
    ];
  }
  if (ivn.trigger_type === "inactive") {
    return [
      "Contact student or parent to confirm attendance/study blocker",
      "Set a small catch-up task before next lesson",
    ];
  }
  return [
    "Write the reason for the flag in notes",
    "Set one concrete tutor action",
  ];
}

// ── Tiny inline checkbox ──────────────────────────────────────────────────────

function Checkbox({ checked, onChange }) {
  return (
    <button
      onClick={onChange}
      className={`w-4 h-4 shrink-0 rounded border-2 flex items-center justify-center transition-colors
        ${checked ? "bg-green-500 border-green-500" : "border-gray-300 hover:border-green-400"}`}
    >
      {checked && (
        <svg className="w-2.5 h-2.5 text-white" fill="none" viewBox="0 0 24 24"
          stroke="currentColor" strokeWidth={3}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
      )}
    </button>
  );
}

// ── Threshold settings panel ──────────────────────────────────────────────────

function ThresholdSettings({ thresholds, onSave, onClose }) {
  const [draft, setDraft] = useState({ ...thresholds });

  const field = (key, label, min, max, unit) => (
    <div>
      <label className="block text-xs font-bold text-slate-500 mb-1.5 uppercase tracking-wide">
        {label}
      </label>
      <div className="flex items-center gap-3">
        <input
          type="range"
          min={min} max={max}
          value={draft[key]}
          onChange={e => setDraft(prev => ({ ...prev, [key]: Number(e.target.value) }))}
          className="flex-1"
        />
        <span className="text-sm font-bold text-slate-700 w-16 text-right">
          {draft[key]}{unit}
        </span>
      </div>
    </div>
  );

  return (
    <div className="mb-5 bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 bg-slate-50">
        <p className="text-sm font-black text-slate-700">Detection Thresholds</p>
        <button onClick={onClose} className="text-slate-400 hover:text-slate-600">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="p-4 space-y-4">
        {field("accuracyPct",  "Flag below accuracy",           30, 80, "%")}
        {field("minAttempts",  "Minimum quiz attempts required",  2, 20, " attempts")}
        {field("dayWindow",    "Look-back window",               7, 60, " days")}
        {field("inactiveDays", "Flag inactive after",            7, 60, " days")}

        <p className="text-xs text-slate-400 pt-1">
          Changes apply the next time the dashboard loads. Existing open interventions are unaffected.
        </p>
        <div className="flex gap-2 justify-end pt-1">
          <Button size="sm" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button size="sm" onClick={() => { onSave(draft); onClose(); }}>Save thresholds</Button>
        </div>
      </div>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export default function InterventionsTab({ tutorId, profiles, role, currentUserId, currentUserName, onOpenCountChange }) {
  const [interventions, setInterventions] = useState([]);
  const [actMap,        setActMap]        = useState({});
  const [directoryProfiles, setDirectoryProfiles] = useState([]);
  const [staffDirectory, setStaffDirectory] = useState([]);
  const [enrollmentRows, setEnrollmentRows] = useState([]);
  const [loading,       setLoading]       = useState(true);
  const [loadError,     setLoadError]     = useState(null);
  const [activeTab,     setActiveTab]     = useState("open");
  const [expanded,      setExpanded]      = useState({});
  const [draftGoal,     setDraftGoal]     = useState({});
  const [draftAction,   setDraftAction]   = useState({});
  const [notesState,    setNotesState]    = useState({});
  const [saving,        setSaving]        = useState({});
  const [pickingFor,    setPickingFor]    = useState(false);
  const [showSettings,  setShowSettings]  = useState(false);
  const [thresholds,    setThresholds]    = useState(loadThresholds);
  const [studentSearch, setStudentSearch] = useState("");
  const [interventionSearch, setInterventionSearch] = useState("");
  const [openTutorGroups, setOpenTutorGroups] = useState({});
  const [resolvedPage, setResolvedPage] = useState(1);
  // Inline confirm state (avoids needing the confirm hook here)
  const [confirmState,  setConfirmState]  = useState(null); // { message, onConfirm }

  const toast = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      let q = supabase.from("interventions").select("*").order("created_at", { ascending: false });
      if (tutorId) q = q.eq("tutor_id", tutorId);

      const { data: ivns, error } = await q;
      if (error) throw error;

      const interventionStudentIds = [...new Set((ivns || []).map(i => i.student_id).filter(Boolean))];
      const knownStudentIds = new Set((profiles || []).map(p => p.student_id));
      const missingStudentIds = interventionStudentIds.filter(id => !knownStudentIds.has(id));
      if (role === "admin" || missingStudentIds.length > 0) {
        let profileQuery = supabase
          .from("profiles")
          .select("student_id, full_name, year_group, level, school, session_time, tutor_id")
          .is("archived_at", null)
          .order("full_name");
        if (role !== "admin" && missingStudentIds.length > 0) {
          profileQuery = profileQuery.in("student_id", missingStudentIds);
        }
        const { data: profileRows, error: profileErr } = await profileQuery;
        if (profileErr) throw profileErr;
        setDirectoryProfiles(profileRows || []);
      } else {
        setDirectoryProfiles([]);
      }

      if (role === "admin") {
        const [
          { data: staffRows, error: staffErr },
          { data: enrollmentData, error: enrollmentErr },
        ] = await Promise.all([
          supabase.from("staff_roles").select("id, full_name, email, role").in("role", ["teacher", "admin"]).order("full_name"),
          supabase.from("tutor_student_enrollments").select("student_id, tutor_id, session_time"),
        ]);
        if (staffErr) throw staffErr;
        if (enrollmentErr) throw enrollmentErr;
        setStaffDirectory(staffRows || []);
        setEnrollmentRows(enrollmentData || []);
      } else {
        setStaffDirectory([]);
        setEnrollmentRows([]);
      }

      const ids = (ivns || []).map(i => i.id);
      let acts = [];
      if (ids.length > 0) {
        const { data, error: actErr } = await supabase
          .from("intervention_actions")
          .select("*")
          .in("intervention_id", ids)
          .order("created_at");
        if (actErr) throw actErr;
        acts = data || [];
      }

      const map = {};
      acts.forEach(a => {
        if (!map[a.intervention_id]) map[a.intervention_id] = [];
        map[a.intervention_id].push(a);
      });

      setInterventions(ivns || []);
      setActMap(map);
    } catch (err) {
      console.error("InterventionsTab load error:", err);
      setLoadError(err?.message || "Failed to load interventions");
    } finally {
      setLoading(false);
    }
  }, [tutorId, profiles, role]);

  useEffect(() => { load(); }, [load]);

  // ── Helpers ────────────────────────────────────────────────────────────────

  const profileDirectory = [...new Map([...(profiles || []), ...directoryProfiles].map(p => [p.student_id, p])).values()];
  const studentFor = sid => profileDirectory.find(p => p.student_id === sid);
  const primaryTutorId = tutorId || currentUserId || null;
  const tutorFor = id => staffDirectory.find(t => t.id === id);
  const tutorNameFor = id => {
    if (!id) return "Unassigned";
    if (id === currentUserId) return "You";
    return tutorFor(id)?.full_name || "Unknown tutor";
  };
  const currentNameKey = (currentUserName || "").trim().toLowerCase();
  const ownTutorIds = new Set([
    currentUserId,
    ...staffDirectory
      .filter(t => currentNameKey && (t.full_name || "").trim().toLowerCase() === currentNameKey)
      .map(t => t.id),
  ].filter(Boolean));
  const studentTutorIds = studentId => {
    const ids = enrollmentRows
      .filter(row => row.student_id === studentId && row.tutor_id)
      .map(row => row.tutor_id);
    const profileTutor = studentFor(studentId)?.tutor_id;
    if (profileTutor) ids.push(profileTutor);
    return [...new Set(ids)];
  };
  const studentSessionsForTutor = (studentId, ownerTutorId) => {
    const sessions = enrollmentRows
      .filter(row => row.student_id === studentId && row.tutor_id === ownerTutorId)
      .map(row => row.session_time)
      .filter(Boolean);
    return [...new Set(sessions)];
  };
  const studentMatchesSearch = (student, ownerTutorId = null) => {
    const term = studentSearch.trim().toLowerCase();
    if (!term) return true;
    const haystack = [
      student.full_name,
      student.student_id,
      student.year_group,
      student.level,
      student.school,
      student.session_time,
      ownerTutorId ? tutorNameFor(ownerTutorId) : "",
    ].filter(Boolean).join(" ").toLowerCase();
    return haystack.includes(term);
  };
  const adminOwnedStudentIds = new Set(
    profileDirectory
      .filter(p => studentTutorIds(p.student_id).some(id => ownTutorIds.has(id)))
      .map(p => p.student_id)
  );
  const ownerTutorIdForStudent = studentId => {
    const ownedId = studentTutorIds(studentId).find(id => ownTutorIds.has(id));
    return ownedId || primaryTutorId;
  };
  const ownStudents = profileDirectory
    .filter(p => adminOwnedStudentIds.has(p.student_id))
    .filter(p => studentMatchesSearch(p, ownerTutorIdForStudent(p.student_id)));
  const otherTutorGroups = staffDirectory
    .filter(t => !ownTutorIds.has(t.id))
    .map(tutor => ({
      tutor,
      students: profileDirectory
        .filter(p => studentTutorIds(p.student_id).includes(tutor.id))
        .filter(p => studentMatchesSearch(p, tutor.id)),
    }))
    .filter(group => group.students.length > 0);
  const unassignedStudents = role === "admin"
    ? profileDirectory
      .filter(p => studentTutorIds(p.student_id).length === 0 && studentMatchesSearch(p, null))
    : [];
  const ownVisibleCount = ownStudents.length + unassignedStudents.length;
  const regularStudentResults = profileDirectory.filter(p => studentMatchesSearch(p, primaryTutorId));

  function askConfirm(message, onConfirm) {
    setConfirmState({ message, onConfirm });
  }

  // ── Goals (jsonb array on interventions row) ───────────────────────────────

  async function addGoal(ivn) {
    const text = (draftGoal[ivn.id] || "").trim();
    if (!text) return;
    const newGoals = [...(ivn.goals || []), { id: crypto.randomUUID(), text, done: false }];
    const updates = { goals: newGoals, ...(ivn.status === "open" ? { status: "in_progress" } : {}) };
    const { error } = await supabase.from("interventions").update(updates).eq("id", ivn.id);
    if (error) { toast.error("Failed to add goal"); return; }
    setInterventions(prev => prev.map(i => i.id === ivn.id ? { ...i, ...updates } : i));
    setDraftGoal(prev => ({ ...prev, [ivn.id]: "" }));
  }

  async function toggleGoal(ivn, goalId) {
    const newGoals = (ivn.goals || []).map(g =>
      g.id === goalId ? { ...g, done: !g.done } : g
    );
    const { error } = await supabase.from("interventions").update({ goals: newGoals }).eq("id", ivn.id);
    if (error) { toast.error("Failed to update goal"); return; }
    setInterventions(prev => prev.map(i => i.id === ivn.id ? { ...i, goals: newGoals } : i));
  }

  async function removeGoal(ivn, goalId) {
    const newGoals = (ivn.goals || []).filter(g => g.id !== goalId);
    const { error } = await supabase.from("interventions").update({ goals: newGoals }).eq("id", ivn.id);
    if (error) { toast.error("Failed to remove goal"); return; }
    setInterventions(prev => prev.map(i => i.id === ivn.id ? { ...i, goals: newGoals } : i));
  }

  // ── Actions (separate table) ───────────────────────────────────────────────

  async function addAction(ivn) {
    const desc = (draftAction[ivn.id] || "").trim();
    if (!desc) return;
    const { data, error } = await supabase
      .from("intervention_actions")
      .insert({ intervention_id: ivn.id, description: desc })
      .select().single();
    if (error) { toast.error("Failed to add action"); return; }
    if (ivn.status === "open") {
      const { error: statusErr } = await supabase.from("interventions").update({ status: "in_progress" }).eq("id", ivn.id);
      if (statusErr) toast.error("Action added, but status update failed");
      setInterventions(prev => prev.map(i => i.id === ivn.id ? { ...i, status: "in_progress" } : i));
    }
    setActMap(prev => ({ ...prev, [ivn.id]: [...(prev[ivn.id] || []), data] }));
    setDraftAction(prev => ({ ...prev, [ivn.id]: "" }));
  }

  async function toggleAction(action) {
    const completed    = !action.completed;
    const completed_at = completed ? new Date().toISOString() : null;
    const { error } = await supabase.from("intervention_actions")
      .update({ completed, completed_at }).eq("id", action.id);
    if (error) { toast.error("Failed to update action"); return; }
    setActMap(prev => ({
      ...prev,
      [action.intervention_id]: (prev[action.intervention_id] || []).map(a =>
        a.id === action.id ? { ...a, completed, completed_at } : a
      ),
    }));
  }

  async function removeAction(action) {
    const { error } = await supabase.from("intervention_actions").delete().eq("id", action.id);
    if (error) { toast.error("Failed to remove action"); return; }
    setActMap(prev => ({
      ...prev,
      [action.intervention_id]: (prev[action.intervention_id] || []).filter(a => a.id !== action.id),
    }));
  }

  // ── Notes ──────────────────────────────────────────────────────────────────

  async function addSuggestedPlan(ivn) {
    const goals = [
      ...(ivn.goals || []),
      ...suggestedGoals(ivn).map(text => ({ id: crypto.randomUUID(), text, done: false })),
    ];
    const actions = suggestedActions(ivn).map(description => ({ intervention_id: ivn.id, description }));
    const updates = { goals, ...(ivn.status === "open" ? { status: "in_progress" } : {}) };

    setSaving(prev => ({ ...prev, [ivn.id]: true }));
    const { data: createdActions, error: actionErr } = actions.length
      ? await supabase.from("intervention_actions").insert(actions).select()
      : { data: [], error: null };
    const { error: ivnErr } = await supabase.from("interventions").update(updates).eq("id", ivn.id);
    setSaving(prev => ({ ...prev, [ivn.id]: false }));

    if (actionErr || ivnErr) {
      toast.error("Failed to add suggested plan");
      return;
    }
    setInterventions(prev => prev.map(i => i.id === ivn.id ? { ...i, ...updates } : i));
    setActMap(prev => ({ ...prev, [ivn.id]: [...(prev[ivn.id] || []), ...(createdActions || [])] }));
    toast.success("Suggested plan added");
  }

  async function saveNotes(ivn) {
    setSaving(prev => ({ ...prev, [ivn.id]: true }));
    const notes = notesState[ivn.id] ?? ivn.notes ?? "";
    const { error } = await supabase.from("interventions").update({ notes }).eq("id", ivn.id);
    setSaving(prev => ({ ...prev, [ivn.id]: false }));
    if (error) { toast.error("Failed to save notes"); return; }
    setInterventions(prev => prev.map(i => i.id === ivn.id ? { ...i, notes } : i));
    toast.success("Notes saved");
  }

  // ── Review date ────────────────────────────────────────────────────────────

  async function updateReviewDate(ivn, date) {
    const { error } = await supabase.from("interventions")
      .update({ review_date: date || null }).eq("id", ivn.id);
    if (!error)
      setInterventions(prev => prev.map(i => i.id === ivn.id ? { ...i, review_date: date } : i));
  }

  // ── Resolve / Reopen ───────────────────────────────────────────────────────

  function markResolved(ivn) {
    askConfirm(
      `Mark the intervention for ${studentFor(ivn.student_id)?.full_name ?? "this student"} as resolved?`,
      async () => {
        const resolvedAt = new Date().toISOString();
        const { error } = await supabase.from("interventions")
          .update({ status: "resolved", resolved_at: resolvedAt }).eq("id", ivn.id);
        if (error) { toast.error("Failed to resolve"); return; }
        setInterventions(prev =>
          prev.map(i => i.id === ivn.id
            ? { ...i, status: "resolved", resolved_at: resolvedAt } : i)
        );
        toast.success("Intervention resolved");
      }
    );
  }

  async function reopenIntervention(ivn) {
    const { error } = await supabase.from("interventions")
      .update({ status: "in_progress", resolved_at: null }).eq("id", ivn.id);
    if (!error) {
      setInterventions(prev =>
        prev.map(i => i.id === ivn.id ? { ...i, status: "in_progress", resolved_at: null } : i)
      );
      toast.success("Intervention reopened");
    }
  }

  // ── Manual create ──────────────────────────────────────────────────────────

  async function createManual(studentId, ownerTutorId = primaryTutorId) {
    const existing = interventions.find(i =>
      i.student_id === studentId
      && i.status !== "resolved"
      && (ownerTutorId ? i.tutor_id === ownerTutorId : i.tutor_id == null)
    );
    if (existing) {
      setActiveTab("open");
      setExpanded(prev => ({ ...prev, [existing.id]: true }));
      setPickingFor(false);
      toast.info("This student already has an open intervention");
      return;
    }

    const reviewDate = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
    const { data, error } = await supabase.from("interventions")
      .insert({
        student_id: studentId, tutor_id: ownerTutorId || null,
        trigger_type: "manual", trigger_data: {}, status: "open",
        goals: [], review_date: reviewDate,
        created_by: currentUserId || tutorId || null,
      }).select().single();
    if (error) { toast.error("Failed to create intervention"); return; }
    setInterventions(prev => [data, ...prev]);
    setActMap(prev => ({ ...prev, [data.id]: [] }));
    setExpanded(prev => ({ ...prev, [data.id]: true }));
    setPickingFor(false);
    setActiveTab("open");
  }

  // ── Thresholds save ────────────────────────────────────────────────────────

  function handleSaveThresholds(updated) {
    saveThresholds(updated);
    setThresholds(updated);
    toast.success("Thresholds saved — they'll apply on next dashboard load");
  }

  // ── Derived ────────────────────────────────────────────────────────────────

  const openCount     = interventions.filter(i => i.status !== "resolved").length;
  const resolvedCount = interventions.filter(i => i.status === "resolved").length;
  const rawDisplayed  = interventions.filter(i =>
    activeTab === "open" ? i.status !== "resolved" : i.status === "resolved"
  );
  const interventionMatchesSearch = ivn => {
    const term = interventionSearch.trim().toLowerCase();
    if (!term) return true;
    const student = studentFor(ivn.student_id);
    const trig = TRIGGER_CONFIG[ivn.trigger_type] || TRIGGER_CONFIG.manual;
    const haystack = [
      student?.full_name,
      student?.student_id,
      student?.year_group,
      student?.level,
      student?.school,
      student?.session_time,
      tutorNameFor(ivn.tutor_id),
      trig.label,
      triggerDesc(ivn, thresholds),
      ivn.notes,
      ivn.status,
    ].filter(Boolean).join(" ").toLowerCase();
    return haystack.includes(term);
  };
  const displayed = rawDisplayed
    .filter(interventionMatchesSearch)
    .sort((a, b) => {
      const aOwn = ownTutorIds.has(a.tutor_id) || (role === "admin" && a.tutor_id == null);
      const bOwn = ownTutorIds.has(b.tutor_id) || (role === "admin" && b.tutor_id == null);
      if (aOwn !== bOwn) return aOwn ? -1 : 1;
      const aTutor = tutorNameFor(a.tutor_id);
      const bTutor = tutorNameFor(b.tutor_id);
      if (aTutor !== bTutor) return aTutor.localeCompare(bTutor);
      return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
    });
  const resolvedPageSize = 5;
  const resolvedPageCount = Math.max(1, Math.ceil(displayed.length / resolvedPageSize));
  const pagedDisplayed = activeTab === "resolved"
    ? displayed.slice((resolvedPage - 1) * resolvedPageSize, resolvedPage * resolvedPageSize)
    : displayed;

  useEffect(() => {
    onOpenCountChange?.(openCount);
  }, [openCount, onOpenCountChange]);

  useEffect(() => {
    setResolvedPage(1);
  }, [activeTab, interventionSearch]);

  useEffect(() => {
    setResolvedPage(page => Math.min(page, resolvedPageCount));
  }, [resolvedPageCount]);

  const renderStudentButton = (p, ownerTutorId = primaryTutorId, keySuffix = "") => {
    const sessions = ownerTutorId ? studentSessionsForTutor(p.student_id, ownerTutorId) : [];
    const sessionText = sessions.length > 0 ? sessions.join(", ") : p.session_time;
    return (
      <button
        key={`${p.student_id}-${ownerTutorId || "none"}-${keySuffix}`}
        onClick={() => createManual(p.student_id, ownerTutorId)}
        className="text-left px-3 py-2.5 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50 transition-colors"
      >
        <div className="text-sm font-bold text-slate-800">{p.full_name}</div>
        <div className="text-xs text-slate-400 mt-0.5">
          {p.year_group}{sessionText ? " · " + sessionText : ""}
        </div>
      </button>
    );
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div>

      {/* Inline confirm dialog */}
      {confirmState && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl p-6 max-w-sm w-full">
            <p className="font-bold text-slate-900 mb-4">{confirmState.message}</p>
            <div className="flex gap-2 justify-end">
              <Button size="sm" variant="secondary" onClick={() => setConfirmState(null)}>
                Cancel
              </Button>
              <Button size="sm" onClick={() => { confirmState.onConfirm(); setConfirmState(null); }}>
                Confirm
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Header row */}
      <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
        <div className="flex gap-1 bg-slate-100 rounded-2xl p-1">
          <button
            onClick={() => setActiveTab("open")}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-bold transition-all ${
              activeTab === "open"
                ? "bg-white shadow text-slate-900"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            Open
            {openCount > 0 && (
              <span className={`text-xs font-black px-1.5 py-0.5 rounded-full ${
                activeTab === "open" ? "bg-red-100 text-red-600" : "bg-slate-200 text-slate-500"
              }`}>
                {openCount}
              </span>
            )}
          </button>
          <button
            onClick={() => setActiveTab("resolved")}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-bold transition-all ${
              activeTab === "resolved"
                ? "bg-white shadow text-slate-900"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            Resolved
            {resolvedCount > 0 && (
              <span className="text-xs font-black px-1.5 py-0.5 rounded-full bg-slate-200 text-slate-500">
                {resolvedCount}
              </span>
            )}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowSettings(s => !s)}
            title="Detection thresholds"
            className={`p-2 rounded-xl transition-colors ${
              showSettings ? "bg-slate-200 text-slate-700" : "text-slate-400 hover:bg-slate-100"
            }`}
          >
            <Settings className="w-4 h-4" />
          </button>
          <Button size="sm" onClick={() => setPickingFor(p => !p)}>
            <Plus className="w-3.5 h-3.5" />
            Flag a student
          </Button>
        </div>
      </div>

      {/* Threshold settings panel */}
      {showSettings && (
        <ThresholdSettings
          thresholds={thresholds}
          onSave={handleSaveThresholds}
          onClose={() => setShowSettings(false)}
        />
      )}

      {/* Student picker */}
      {pickingFor && (
        <div className="mb-5 bg-white border border-blue-200 rounded-2xl p-4 shadow-sm">
          <div className="flex items-center justify-between gap-3 mb-3">
            <p className="text-sm font-bold text-slate-700">Select a student to flag</p>
            <div className="relative w-full max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={studentSearch}
                onChange={e => setStudentSearch(e.target.value)}
                placeholder="Search students, tutor, year..."
                className="w-full text-sm border border-slate-200 rounded-xl pl-9 pr-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-300"
              />
            </div>
          </div>
          {role === "admin" && (
            <div className="max-h-80 overflow-y-auto pr-1 space-y-4">
              <section>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-xs font-black text-slate-400 uppercase tracking-wide">Your students</p>
                  <span className="text-xs font-bold text-slate-400">{ownVisibleCount}</span>
                </div>
                {ownVisibleCount > 0 ? (
                  <div className="grid grid-cols-2 gap-2">
                    {ownStudents.map(p => renderStudentButton(p, ownerTutorIdForStudent(p.student_id), "own"))}
                    {unassignedStudents.map(p => renderStudentButton(p, null, "admin-roster"))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400 italic">No matching students in your classes.</p>
                )}
              </section>

              <section>
                <p className="text-xs font-black text-slate-400 uppercase tracking-wide mb-2">Other tutors</p>
                <div className="space-y-2">
                  {otherTutorGroups.map(group => {
                    const isOpen = openTutorGroups[group.tutor.id] ?? !!studentSearch.trim();
                    return (
                      <div key={group.tutor.id} className="border border-slate-200 rounded-xl overflow-hidden">
                        <button
                          onClick={() => setOpenTutorGroups(prev => ({ ...prev, [group.tutor.id]: !isOpen }))}
                          className="w-full flex items-center justify-between gap-3 px-3 py-2.5 bg-slate-50 hover:bg-slate-100 text-left"
                        >
                          <span className="text-sm font-bold text-slate-700">{group.tutor.full_name || "Unknown tutor"}</span>
                          <span className="flex items-center gap-2 text-xs font-bold text-slate-400">
                            {group.students.length} students
                            {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                          </span>
                        </button>
                        {isOpen && (
                          <div className="grid grid-cols-2 gap-2 p-2 bg-white">
                            {group.students.map(p => renderStudentButton(p, group.tutor.id, "other"))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {otherTutorGroups.length === 0 && (
                    <p className="text-xs text-slate-400 italic">No matching students under other tutors.</p>
                  )}
                </div>
              </section>

            </div>
          )}
          {role !== "admin" && (
          <div className="grid grid-cols-2 gap-2 max-h-52 overflow-y-auto">
            <AnimatePresence mode="popLayout">
            {regularStudentResults.map(p => (
              <AnimatedListItem key={p.student_id}>
              <button
                onClick={() => createManual(p.student_id)}
                className="w-full text-left px-3 py-2.5 rounded-xl border border-slate-200 hover:border-blue-400 hover:bg-blue-50 transition-colors"
              >
                <div className="text-sm font-bold text-slate-800">{p.full_name}</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  {p.year_group}{p.session_time ? " · " + p.session_time : ""}
                </div>
              </button>
              </AnimatedListItem>
            ))}
            </AnimatePresence>
          </div>
          )}
          <button
            onClick={() => setPickingFor(false)}
            className="mt-3 text-xs text-slate-400 hover:text-slate-600"
          >
            Cancel
          </button>
        </div>
      )}

      {!loading && !loadError && rawDisplayed.length > 0 && (
        <div className="relative mb-4">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={interventionSearch}
            onChange={e => setInterventionSearch(e.target.value)}
            placeholder={activeTab === "resolved" ? "Search resolved flags..." : "Search open flags..."}
            className="w-full text-sm border border-slate-200 rounded-xl pl-9 pr-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-blue-300"
          />
        </div>
      )}

      {/* Error state */}
      {loadError && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 mb-4">
          <p className="text-sm font-bold text-amber-700 mb-1">Could not load interventions</p>
          <p className="text-xs text-amber-600 mb-3">{loadError}</p>
          <p className="text-xs text-amber-500">
            If you haven't run the SQL migration yet, open <code className="bg-amber-100 px-1 rounded">add_interventions.sql</code> in Supabase → SQL Editor and run it.
          </p>
          <button
            onClick={load}
            className="mt-3 text-xs font-bold text-amber-700 hover:underline"
          >
            Retry
          </button>
        </div>
      )}

      {/* Content */}
      {loading ? (
        <div className="text-center py-16 text-slate-400 text-sm">Loading interventions…</div>
      ) : !loadError && displayed.length === 0 ? (
        <div className="text-center py-16">
          {interventionSearch.trim() ? (
            <>
              <Search className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <p className="text-sm font-bold text-slate-500">No matching interventions found.</p>
              <button
                onClick={() => setInterventionSearch("")}
                className="text-xs font-bold text-blue-600 hover:text-blue-800 mt-2"
              >
                Clear search
              </button>
            </>
          ) : activeTab === "open" ? (
            <>
              <CheckCircle className="w-10 h-10 text-emerald-400 mx-auto mb-3" />
              <p className="text-sm font-bold text-slate-600">All clear</p>
              <p className="text-xs text-slate-400 mt-1">No open interventions — all students are on track.</p>
            </>
          ) : (
            <>
              <Clock className="w-10 h-10 text-slate-300 mx-auto mb-3" />
              <p className="text-sm font-bold text-slate-500">No resolved interventions yet.</p>
            </>
          )}
        </div>
      ) : !loadError ? (
        <div className="space-y-3">
          {pagedDisplayed.map((ivn, idx) => {
            const student    = studentFor(ivn.student_id);
            const isOpen     = expanded[ivn.id];
            const acts       = actMap[ivn.id] || [];
            const goals      = ivn.goals || [];
            const trig       = TRIGGER_CONFIG[ivn.trigger_type] || TRIGGER_CONFIG.manual;
            const isResolved = ivn.status === "resolved";
            const reviewDue  = !isResolved && ivn.review_date && new Date(ivn.review_date) <= new Date();
            const allActsDone  = acts.length > 0 && acts.every(a => a.completed);
            const allGoalsDone = goals.length > 0 && goals.every(g => g.done);
            const priority = priorityFor(ivn);
            const td = ivn.trigger_data || {};
            const isOwnIntervention = ownTutorIds.has(ivn.tutor_id) || (role === "admin" && ivn.tutor_id == null);
            const previous = pagedDisplayed[idx - 1];
            const startsOtherTutorSection = role === "admin"
              && idx > 0
              && !isOwnIntervention
              && (ownTutorIds.has(previous?.tutor_id) || previous?.tutor_id == null);

            return (
              <div key={ivn.id} className="space-y-3">
              {startsOtherTutorSection && (
                <div className="pt-2">
                  <p className="text-xs font-black text-slate-400 uppercase tracking-wide">Other tutor flags</p>
                </div>
              )}
              <div
                className={`bg-white border rounded-2xl overflow-hidden shadow-sm ${
                  isResolved  ? "border-slate-200 opacity-80"
                  : reviewDue ? "border-amber-300"
                  : "border-slate-200"
                }`}
              >
                {/* Card header */}
                <button
                  onClick={() => setExpanded(prev => ({ ...prev, [ivn.id]: !prev[ivn.id] }))}
                  className="w-full flex items-start justify-between p-4 text-left hover:bg-slate-50 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div className={`mt-0.5 p-1.5 rounded-xl shrink-0 ${isResolved ? "bg-emerald-50" : "bg-red-50"}`}>
                      {isResolved
                        ? <CheckCircle className="w-4 h-4 text-emerald-500" />
                        : <AlertTriangle className="w-4 h-4 text-red-500" />
                      }
                    </div>
                    <div className="min-w-0">
                      <div className="font-black text-slate-900">{student?.full_name ?? ivn.student_id}</div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {student?.year_group}{student?.session_time ? " · " + student.session_time : ""}
                      </div>
                      <div className="flex items-center gap-2 mt-2 flex-wrap">
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${trig.chip}`}>
                          {trig.label}
                        </span>
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${priorityChip(priority)}`}>
                          {priority === "high" ? "High priority" : priority === "medium" ? "Watch closely" : "Manual"}
                        </span>
                        {role === "admin" && (
                          <span className={`text-xs font-bold px-2 py-0.5 rounded-full border ${
                            isOwnIntervention
                              ? "bg-blue-50 text-blue-700 border-blue-200"
                              : "bg-slate-50 text-slate-600 border-slate-200"
                          }`}>
                            {isOwnIntervention ? "Your student" : tutorNameFor(ivn.tutor_id)}
                          </span>
                        )}
                        <span className="text-xs text-slate-400">{triggerDesc(ivn, thresholds)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 ml-3">
                    <div className="text-right">
                      {isResolved ? (
                        <div className="text-xs font-semibold text-emerald-600">
                          Resolved {fmtDate(ivn.resolved_at)}
                        </div>
                      ) : (
                        <>
                          <div className="text-xs text-slate-400">{daysSince(ivn.created_at)}d open</div>
                          {ivn.review_date && (
                            <div className={`text-xs font-semibold mt-0.5 ${reviewDue ? "text-amber-600" : "text-slate-500"}`}>
                              {reviewDue ? "⚠ Review overdue" : "Review " + fmtDate(ivn.review_date)}
                            </div>
                          )}
                          {(acts.length > 0 || goals.length > 0) && (
                            <div className="flex gap-1 mt-1.5 justify-end">
                              {goals.length > 0 && (
                                <span className={`text-xs px-1.5 py-0.5 rounded-full font-semibold ${
                                  allGoalsDone ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-500"
                                }`}>
                                  {goals.filter(g => g.done).length}/{goals.length} goals
                                </span>
                              )}
                              {acts.length > 0 && (
                                <span className={`text-xs px-1.5 py-0.5 rounded-full font-semibold ${
                                  allActsDone ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-500"
                                }`}>
                                  {acts.filter(a => a.completed).length}/{acts.length} actions
                                </span>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                    {isOpen
                      ? <ChevronDown className="w-4 h-4 text-slate-400" />
                      : <ChevronRight className="w-4 h-4 text-slate-400" />
                    }
                  </div>
                </button>

                {/* Expanded body */}
                {isOpen && (
                  <div className="border-t border-slate-100 p-4 pt-5 space-y-5">

                    {(td.weakestSubtopics?.length > 0 || td.sourceBreakdown) && (
                      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                        <p className="text-xs font-black text-slate-400 uppercase tracking-wide mb-2">Evidence</p>
                        {td.weakestSubtopics?.length > 0 && (
                          <div className="flex flex-wrap gap-2 mb-2">
                            {td.weakestSubtopics.map(w => (
                              <span key={w.subtopic} className="text-xs font-bold px-2 py-1 rounded-full bg-white border border-slate-200 text-slate-600">
                                {w.subtopic}: {w.accuracy}% ({w.score}/{w.total})
                              </span>
                            ))}
                          </div>
                        )}
                        {td.sourceBreakdown && (
                          <p className="text-xs text-slate-500">
                            Sources: {Object.entries(td.sourceBreakdown).map(([source, total]) => `${source}: ${total}`).join(" · ")}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Review date */}
                    {!isResolved && (
                      <div className="flex items-center gap-3">
                        <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
                        <span className="text-xs font-bold text-slate-500 uppercase tracking-wide w-24 shrink-0">
                          Review date
                        </span>
                        <input
                          type="date"
                          defaultValue={ivn.review_date || ""}
                          onChange={e => updateReviewDate(ivn, e.target.value)}
                          className="text-sm border border-slate-200 rounded-xl px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-300"
                        />
                      </div>
                    )}

                    {!isResolved && goals.length === 0 && acts.length === 0 && (
                      <div className="rounded-2xl border border-blue-100 bg-blue-50 p-3 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-black text-blue-900">Suggested intervention plan available</p>
                          <p className="text-xs text-blue-700 mt-0.5">Adds measurable goals and tutor actions based on the trigger.</p>
                        </div>
                        <Button size="sm" onClick={() => addSuggestedPlan(ivn)} disabled={saving[ivn.id]}>
                          Add plan
                        </Button>
                      </div>
                    )}

                    {/* Goals */}
                    <div>
                      <p className="text-xs font-black text-slate-400 uppercase tracking-wide mb-3">Goals</p>
                      {goals.length === 0 && <p className="text-xs text-slate-400 italic mb-2">No goals set.</p>}
                      <div className="space-y-2">
                        {goals.map(g => (
                          <div key={g.id} className="flex items-center gap-2.5 group">
                            <Checkbox checked={g.done} onChange={() => toggleGoal(ivn, g.id)} />
                            <span className={`text-sm flex-1 ${g.done ? "line-through text-slate-400" : "text-slate-700"}`}>
                              {g.text}
                            </span>
                            {!isResolved && (
                              <button onClick={() => removeGoal(ivn, g.id)}
                                className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-red-400 transition-all">
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                      {!isResolved && (
                        <div className="flex gap-2 mt-3">
                          <input
                            value={draftGoal[ivn.id] || ""}
                            onChange={e => setDraftGoal(prev => ({ ...prev, [ivn.id]: e.target.value }))}
                            onKeyDown={e => e.key === "Enter" && addGoal(ivn)}
                            placeholder="e.g. Reach 65% on Integration by review date"
                            className="flex-1 text-sm border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-300"
                          />
                          <button onClick={() => addGoal(ivn)}
                            className="px-3 py-2 bg-blue-600 text-white rounded-xl text-sm font-bold hover:bg-blue-700">
                            Add
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Tutor actions */}
                    <div>
                      <p className="text-xs font-black text-slate-400 uppercase tracking-wide mb-3">Tutor Actions</p>
                      {acts.length === 0 && <p className="text-xs text-slate-400 italic mb-2">No actions assigned.</p>}
                      <div className="space-y-2">
                        {acts.map(a => (
                          <div key={a.id} className="flex items-center gap-2.5 group">
                            <Checkbox checked={a.completed} onChange={() => toggleAction(a)} />
                            <span className={`text-sm flex-1 ${a.completed ? "line-through text-slate-400" : "text-slate-700"}`}>
                              {a.description}
                            </span>
                            {a.completed && a.completed_at && (
                              <span className="text-[10px] text-slate-400 shrink-0">{fmtDate(a.completed_at)}</span>
                            )}
                            {!isResolved && (
                              <button onClick={() => removeAction(a)}
                                className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-red-400 transition-all">
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                      {!isResolved && (
                        <div className="flex gap-2 mt-3">
                          <input
                            value={draftAction[ivn.id] || ""}
                            onChange={e => setDraftAction(prev => ({ ...prev, [ivn.id]: e.target.value }))}
                            onKeyDown={e => e.key === "Enter" && addAction(ivn)}
                            placeholder="e.g. Cover worked examples in next session"
                            className="flex-1 text-sm border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-300"
                          />
                          <button onClick={() => addAction(ivn)}
                            className="px-3 py-2 bg-blue-600 text-white rounded-xl text-sm font-bold hover:bg-blue-700">
                            Add
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Notes */}
                    <div>
                      <p className="text-xs font-black text-slate-400 uppercase tracking-wide mb-2">Notes</p>
                      <textarea
                        value={notesState[ivn.id] ?? ivn.notes ?? ""}
                        onChange={e => setNotesState(prev => ({ ...prev, [ivn.id]: e.target.value }))}
                        placeholder="Context, parent communication, background…"
                        rows={3}
                        disabled={isResolved}
                        className="w-full text-sm border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-blue-300 resize-none disabled:bg-slate-50 disabled:text-slate-400"
                      />
                    </div>

                    {/* Footer */}
                    <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                      {isResolved ? (
                        <button onClick={() => reopenIntervention(ivn)}
                          className="flex items-center gap-1.5 text-xs text-blue-600 hover:text-blue-800 font-semibold">
                          <RotateCcw className="w-3.5 h-3.5" /> Reopen
                        </button>
                      ) : (
                        <>
                          <span className="text-xs text-slate-400 italic">
                            {ivn.status === "in_progress" ? "In progress" : "Newly opened"}
                          </span>
                          <div className="flex gap-2">
                            <Button size="sm" variant="secondary" onClick={() => saveNotes(ivn)} disabled={saving[ivn.id]}>
                              {saving[ivn.id] ? "Saving…" : "Save notes"}
                            </Button>
                            <Button size="sm" onClick={() => markResolved(ivn)}>
                              <CheckCircle className="w-3.5 h-3.5" />
                              Mark resolved
                            </Button>
                          </div>
                        </>
                      )}
                    </div>

                  </div>
                )}
              </div>
              </div>
            );
          })}
          {activeTab === "resolved" && displayed.length > resolvedPageSize && (
            <div className="flex items-center justify-between pt-2">
              <p className="text-xs font-bold text-slate-400">
                Showing {(resolvedPage - 1) * resolvedPageSize + 1}-{Math.min(resolvedPage * resolvedPageSize, displayed.length)} of {displayed.length}
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setResolvedPage(page => Math.max(1, page - 1))}
                  disabled={resolvedPage <= 1}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setResolvedPage(page => Math.min(resolvedPageCount, page + 1))}
                  disabled={resolvedPage >= resolvedPageCount}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : null}

    </div>
  );
}
