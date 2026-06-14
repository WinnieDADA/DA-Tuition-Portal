import { useState, useEffect } from "react";
import { Skeleton } from "./ui/Skeleton";
import { AnimatePresence } from "framer-motion";
import AnimatedListItem from "./ui/AnimatedListItem";
import { supabase } from "./supabaseClient";
import {
  ChevronRight, UserCog, Mail,
  Check, X, Clock, Pencil, Copy, CheckCheck, Eye, EyeOff, KeyRound, RefreshCw,
  Archive, Search, ChevronDown, Star, MoreVertical, Tags, Download,
} from "lucide-react";
import Button       from "./ui/Button";
import { useToast }   from "./ui/Toast";
import { useConfirm } from "./ui/Confirm";

export const SUBJECT_GROUPS = [
  {
    group: "Junior (7–10)",
    options: ["Junior (All, 7–10)", "Maths (7–10)", "Science (7–10)", "English (7–10)"],
  },
  {
    group: "Mathematics (11–12)",
    options: [
      "Mathematics Standard 1",
      "Mathematics Standard 2",
      "Mathematics Advanced",
      "Mathematics Extension 1",
      "Mathematics Extension 2",
    ],
  },
  {
    group: "Science (11–12)",
    options: ["Biology", "Chemistry", "Physics", "Earth and Environmental Science"],
  },
  {
    group: "English (11–12)",
    options: [
      "English Studies",
      "English Standard",
      "English Advanced",
      "English Extension 1",
      "English Extension 2",
    ],
  },
  {
    group: "Humanities",
    options: ["Business Studies", "Legal Studies"],
  },
];

const SUBJECT_GROUP_COLORS = {
  "Junior (7–10)":       { chip: "bg-slate-100 text-slate-700 border-slate-300",   active: "bg-slate-200 text-slate-800 border-slate-400"  },
  "Mathematics (11–12)": { chip: "bg-blue-100 text-blue-700 border-blue-300",      active: "bg-blue-200 text-blue-800 border-blue-400"      },
  "Science (11–12)":     { chip: "bg-emerald-100 text-emerald-700 border-emerald-300", active: "bg-emerald-200 text-emerald-800 border-emerald-400" },
  "English (11–12)":     { chip: "bg-violet-100 text-violet-700 border-violet-300", active: "bg-violet-200 text-violet-800 border-violet-400" },
  "Humanities":          { chip: "bg-amber-100 text-amber-700 border-amber-300",   active: "bg-amber-200 text-amber-800 border-amber-400"   },
};

function getSubjectChipClass(subject) {
  for (const { group, options } of SUBJECT_GROUPS) {
    if (options.includes(subject)) return SUBJECT_GROUP_COLORS[group]?.chip || "bg-slate-100 text-slate-600 border-slate-200";
  }
  return "bg-slate-100 text-slate-600 border-slate-200";
}

function getSubjectActiveClass(subject) {
  for (const { group, options } of SUBJECT_GROUPS) {
    if (options.includes(subject)) return SUBJECT_GROUP_COLORS[group]?.active || "bg-slate-200 text-slate-700 border-slate-300";
  }
  return "bg-slate-200 text-slate-700 border-slate-300";
}

const AVATAR_COLORS = [
  "bg-blue-100 text-blue-700",
  "bg-violet-100 text-violet-700",
  "bg-emerald-100 text-emerald-700",
  "bg-amber-100 text-amber-700",
  "bg-rose-100 text-rose-700",
  "bg-cyan-100 text-cyan-700",
  "bg-orange-100 text-orange-700",
  "bg-teal-100 text-teal-700",
];

function avatarColor(id) {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function tutorInitials(name, email) {
  if (name) {
    const parts = name.trim().split(/\s+/);
    return parts.length >= 2 ? parts[0][0] + parts[parts.length - 1][0] : parts[0].slice(0, 2);
  }
  return (email || "?")[0].toUpperCase();
}

// Cryptographically random 10-char password (no ambiguous chars)
function generatePassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789abcdefghjkmnpqrstuvwxyz";
  const arr = new Uint8Array(10);
  crypto.getRandomValues(arr);
  return Array.from(arr).map(b => chars[b % chars.length]).join("");
}

export default function TutorDirectory({ onImpersonate }) {
  const toast   = useToast();
  const confirm = useConfirm();

  const [tab, setTab]                     = useState(() => sessionStorage.getItem("da_tutors_tab") ?? "active");
  const [tutors, setTutors]               = useState([]);
  const [pending, setPending]             = useState([]);
  const [archived, setArchived]           = useState([]);
  const [studentCounts, setStudentCounts] = useState({});
  const [loading, setLoading]             = useState(true);
  const [actionLoading, setActionLoading] = useState(null);
  const [inviteCode, setInviteCode]       = useState("");
  const [codeCopied, setCodeCopied]       = useState(false);
  const [editingCode, setEditingCode]     = useState(false);
  const [newCode, setNewCode]             = useState("");
  const [codeSaving, setCodeSaving]       = useState(false);

  // After approval — show generated credentials to admin
  const [approvedCred, setApprovedCred]   = useState(null); // { name, email, password }
  const [showPassword, setShowPassword]   = useState(false);
  const [credCopied, setCredCopied]       = useState(false);

  // View / reset credentials for existing tutors
  const [credModal,    setCredModal]      = useState(null);  // { id, name, email, last_password }
  const [modalShowPwd, setModalShowPwd]   = useState(false);
  const [modalCopied,  setModalCopied]    = useState(false);
  const [resetLoading, setResetLoading]   = useState(false);
  const [resetDone,    setResetDone]      = useState(false);

  // Search / filter / sort — persisted in sessionStorage across navigation
  const [search,       setSearch]         = useState(() => sessionStorage.getItem("da_tutors_search") ?? "");
  const [filterSubject, setFilterSubject] = useState(() => sessionStorage.getItem("da_tutors_subject") ?? "");
  const [sortBy,       setSortBy]         = useState(() => sessionStorage.getItem("da_tutors_sort") ?? "name");

  // Mobile overflow menu per card
  const [mobileMenu,   setMobileMenu]     = useState(null); // tutor.id
  const [selectMode,       setSelectMode]       = useState(false);
  const [selectedTutorIds, setSelectedTutorIds] = useState(new Set());

  useEffect(() => { sessionStorage.setItem("da_tutors_tab",     tab);           }, [tab]);
  useEffect(() => { sessionStorage.setItem("da_tutors_search",  search);        }, [search]);
  useEffect(() => { sessionStorage.setItem("da_tutors_subject", filterSubject); }, [filterSubject]);
  useEffect(() => { sessionStorage.setItem("da_tutors_sort",    sortBy);        }, [sortBy]);

  useEffect(() => { fetchAll(); }, []);

  async function fetchAll() {
    setLoading(true);
    const [
      { data: staffData },
      { data: profileData },
      { data: settingsData },
      { data: pendingData },
    ] = await Promise.all([
      supabase.from("staff_roles").select("id, full_name, email, role, status, last_password, subjects, is_head_tutor").eq("role", "teacher").order("full_name"),
      supabase.from("profiles").select("tutor_id").not("tutor_id", "is", null),
      supabase.from("app_settings").select("value").eq("key", "tutor_invite_code").maybeSingle(),
      supabase.from("pending_tutors").select("*").order("created_at"),
    ]);

    setTutors((staffData || []).filter(t => t.status !== "pending" && t.status !== "archived"));
    setArchived((staffData || []).filter(t => t.status === "archived"));
    setPending(pendingData || []);

    const counts = {};
    (profileData || []).forEach(p => {
      if (p.tutor_id) counts[p.tutor_id] = (counts[p.tutor_id] || 0) + 1;
    });
    setStudentCounts(counts);

    if (settingsData) setInviteCode(settingsData.value || "");
    setLoading(false);
  }

  async function handleRestoreTutor(tutor) {
    const display = tutor.full_name || tutor.email;
    const ok = await confirm(
      `Restore ${display}?`,
      {
        title: "Restore tutor",
        description: `${display} will immediately regain access with a new password. You will see the new credentials to share with them.`,
        confirmLabel: "Restore access",
        variant: "primary",
      }
    );
    if (!ok) return;

    setActionLoading(tutor.id + "_restore");
    try {
      const { data, error } = await supabase.functions.invoke("restore-tutor", {
        body: { tutorId: tutor.id },
      });
      if (error || !data?.success) {
        toast.error("Restore failed", {
          description: error?.message || data?.error || "Unknown error",
        });
        return;
      }
      setArchived(prev => prev.filter(t => t.id !== tutor.id));
      setTutors(prev => [...prev, {
        ...tutor,
        status: "active",
        archived_at: null,
        last_password: data.password,
      }].sort((a, b) => (a.full_name || "").localeCompare(b.full_name || "")));
      setApprovedCred({ name: data.name, email: data.email, password: data.password, isReactivation: true });
      setShowPassword(false);
      setCredCopied(false);
    } catch (err) {
      toast.error("Restore failed", { description: err.message });
    } finally {
      setActionLoading(null);
    }
  }

  async function handleArchiveTutor(tutor) {
    const display = tutor.full_name || tutor.email;
    const ok = await confirm(
      `Archive ${display}?`,
      {
        title: "Archive tutor",
        description: `${display} will immediately lose access to the portal.${(studentCounts[tutor.id] || 0) > 0 ? ` They currently have ${studentCounts[tutor.id]} student${studentCounts[tutor.id] !== 1 ? "s" : ""} assigned.` : ""} All student data and records are fully preserved.`,
        confirmLabel: "Archive tutor",
        variant: "danger",
      }
    );
    if (!ok) return;

    setActionLoading(tutor.id + "_archive");
    try {
      const { data, error } = await supabase.functions.invoke("archive-tutor", {
        body: { tutorId: tutor.id },
      });
      if (error || !data?.success) {
        toast.error("Archive failed", {
          description: error?.message || data?.error || "Unknown error",
        });
        return;
      }
      setTutors(prev => prev.filter(t => t.id !== tutor.id));
      setArchived(prev => [...prev, { ...tutor, archived_at: new Date().toISOString() }]);
      const orphans = studentCounts[tutor.id] || 0;
      toast.success(`${display} has been archived`, {
        description: orphans > 0 ? `${orphans} student${orphans !== 1 ? "s" : ""} still assigned — consider reassigning them.` : undefined,
      });
    } catch (err) {
      toast.error("Archive failed", { description: err.message });
    } finally {
      setActionLoading(null);
    }
  }

  async function approveTutor(tutor) {
    setActionLoading(tutor.id);
    const password = generatePassword();

    try {
      const { data, error } = await supabase.functions.invoke("approve-tutor", {
        body: { pendingTutorId: tutor.id, password },
      });

      if (error || !data?.success) {
        toast.error("Approval failed", {
          description: error?.message || data?.error || "Unknown error",
        });
        setActionLoading(null);
        return;
      }

      // Remove from pending list
      setPending(prev => prev.filter(t => t.id !== tutor.id));

      if (data.isReactivation) {
        // Remove from archived list and add back to active
        setArchived(prev => prev.filter(t => t.id !== data.tutorId));
      }

      // Add to active list
      setTutors(prev => [...prev, {
        id:        data.tutorId,
        role:      "teacher",
        status:    "active",
        full_name: tutor.full_name,
        email:     tutor.email,
        archived_at: null,
      }].sort((a, b) => (a.full_name || "").localeCompare(b.full_name || "")));

      // Show credentials to admin (always — tutor needs new password to log in)
      setApprovedCred({ name: tutor.full_name, email: tutor.email, password, isReactivation: data.isReactivation });
      setShowPassword(false);
      setCredCopied(false);
    } catch (err) {
      toast.error("Approval failed", { description: err.message });
    }
    setActionLoading(null);
  }

  async function declineTutor(id) {
    const ok = await confirm("Decline this application?", {
      title: "Decline application",
      description: "The tutor will need to re-apply from scratch.",
      confirmLabel: "Decline",
      variant: "danger",
    });
    if (!ok) return;
    setActionLoading(id);
    const { error } = await supabase.from("pending_tutors").delete().eq("id", id);
    if (error) {
      toast.error("Decline failed", { description: error.message });
    } else {
      setPending(prev => prev.filter(t => t.id !== id));
      toast.success("Application declined");
    }
    setActionLoading(null);
  }

  async function updateTutorName(tutorId, name) {
    const originalName = tutors.find(t => t.id === tutorId)?.full_name;
    setTutors(list => list.map(t => t.id === tutorId ? { ...t, full_name: name } : t));
    const { error } = await supabase.from("staff_roles").update({ full_name: name }).eq("id", tutorId);
    if (error) {
      toast.error("Name update failed", { description: error.message });
      setTutors(list => list.map(t => t.id === tutorId ? { ...t, full_name: originalName } : t));
    }
  }

  async function updateTutorHeadStatus(tutorId, isHead) {
    setTutors(list => list.map(t => t.id === tutorId ? { ...t, is_head_tutor: isHead } : t));
    const { error } = await supabase.from("staff_roles").update({ is_head_tutor: isHead }).eq("id", tutorId);
    if (error) {
      toast.error("Update failed", { description: error.message });
      setTutors(list => list.map(t => t.id === tutorId ? { ...t, is_head_tutor: !isHead } : t));
    }
  }

  async function updateTutorSubjects(tutorId, subjects) {
    const original = tutors.find(t => t.id === tutorId)?.subjects;
    setTutors(list => list.map(t => t.id === tutorId ? { ...t, subjects } : t));
    const { error } = await supabase.from("staff_roles").update({ subjects }).eq("id", tutorId);
    if (error) {
      toast.error("Subjects update failed", { description: error.message });
      setTutors(list => list.map(t => t.id === tutorId ? { ...t, subjects: original } : t));
    }
  }

  async function saveInviteCode() {
    if (!newCode.trim()) return;
    setCodeSaving(true);
    await supabase.from("app_settings").upsert(
      { key: "tutor_invite_code", value: newCode.trim().toUpperCase(), updated_at: new Date().toISOString() },
      { onConflict: "key" }
    );
    setInviteCode(newCode.trim().toUpperCase());
    setEditingCode(false);
    setCodeSaving(false);
  }

  function copyCode() {
    navigator.clipboard.writeText(inviteCode);
    setCodeCopied(true);
    setTimeout(() => setCodeCopied(false), 2000);
  }

  function copyCredentials() {
    if (!approvedCred) return;
    navigator.clipboard.writeText(
      `Tutor Portal Login\nEmail: ${approvedCred.email}\nPassword: ${approvedCred.password}\nLogin at: ${window.location.origin}`
    );
    setCredCopied(true);
    setTimeout(() => setCredCopied(false), 2000);
  }

  function openCredModal(tutor) {
    setCredModal({ id: tutor.id, name: tutor.full_name || tutor.email, email: tutor.email, last_password: tutor.last_password });
    setModalShowPwd(false);
    setModalCopied(false);
    setResetDone(false);
  }

  async function resetTutorPassword() {
    if (!credModal || resetLoading) return;
    const ok = await confirm(`Reset password for ${credModal.name}?`, {
      title: "Reset password",
      description: "A new password will be generated. The tutor's current password will stop working immediately.",
      confirmLabel: "Reset",
      variant: "danger",
    });
    if (!ok) return;
    setResetLoading(true);
    const newPassword = generatePassword();
    const { error } = await supabase.functions.invoke("reset-tutor-password", {
      body: { tutorId: credModal.id, password: newPassword },
    });
    if (error) {
      toast.error("Reset failed", { description: error.message });
      setResetLoading(false);
      return;
    }
    // Update local state so the new password is visible immediately
    setCredModal(prev => ({ ...prev, last_password: newPassword }));
    setTutors(prev => prev.map(t => t.id === credModal.id ? { ...t, last_password: newPassword } : t));
    setModalShowPwd(true);
    setResetDone(true);
    setResetLoading(false);
  }

  function copyModalCredentials() {
    if (!credModal) return;
    navigator.clipboard.writeText(
      `Tutor Portal Login\nEmail: ${credModal.email}\nPassword: ${credModal.last_password}\nLogin at: ${window.location.origin}`
    );
    setModalCopied(true);
    setTimeout(() => setModalCopied(false), 2000);
  }

  function exportTutorsCSV() {
    const selected = tutors.filter(t => selectedTutorIds.has(t.id));
    const rows = [
      ["Name", "Email", "Subjects", "Students", "Head Tutor"],
      ...selected.map(t => [
        t.full_name || "",
        t.email || "",
        (t.subjects || []).join("; "),
        studentCounts[t.id] || 0,
        t.is_head_tutor ? "Yes" : "No",
      ]),
    ];
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url  = URL.createObjectURL(blob);
    const a    = Object.assign(document.createElement("a"), { href: url, download: "tutors.csv" });
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${selected.length} tutor${selected.length !== 1 ? "s" : ""}`);
  }

  const allSubjects = [...new Set(tutors.flatMap(t => t.subjects || []))].sort();

  const visibleTutors = tutors
    .filter(t => {
      const q = search.toLowerCase();
      const matchSearch = !q || (t.full_name || "").toLowerCase().includes(q) || (t.email || "").toLowerCase().includes(q);
      const matchSubject = !filterSubject || (t.subjects || []).includes(filterSubject);
      return matchSearch && matchSubject;
    })
    .sort((a, b) => {
      if (sortBy === "most")   return (studentCounts[b.id] || 0) - (studentCounts[a.id] || 0);
      if (sortBy === "fewest") return (studentCounts[a.id] || 0) - (studentCounts[b.id] || 0);
      return (a.full_name || a.email || "").localeCompare(b.full_name || b.email || "");
    });

  return (
    <div className="p-6 md:p-10 max-w-4xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <h1 className="font-cinzel font-semibold text-da-navy text-2xl md:text-3xl tracking-wide mb-1">Tutors</h1>
        <p className="text-slate-500 text-sm">Manage tutors, approve applications, and view their student rosters.</p>
      </div>

      {/* Credentials modal — shown after approving a tutor */}
      {approvedCred && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl">
            <div className="w-12 h-12 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <Check size={24} className="text-emerald-600" />
            </div>
            <h2 className="text-lg font-black text-slate-900 text-center mb-1">
              {approvedCred.isReactivation ? "Tutor Reactivated!" : "Tutor Approved!"}
            </h2>
            <p className="text-sm text-slate-500 text-center mb-5">
              {approvedCred.isReactivation
                ? <>Access has been restored for <strong>{approvedCred.name}</strong>. Share the new credentials — their previous data is intact.</>
                : <>Share these credentials with <strong>{approvedCred.name}</strong>. You can view or reset their password anytime from the Credentials button.</>
              }
            </p>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3 mb-5">
              <div>
                <p className="text-xs font-black text-slate-400 uppercase tracking-widest mb-1">Email</p>
                <p className="text-sm font-bold text-slate-900">{approvedCred.email}</p>
              </div>
              <div>
                <p className="text-xs font-black text-slate-400 uppercase tracking-widest mb-1">Password</p>
                <div className="flex items-center gap-2">
                  <p className="text-sm font-bold text-slate-900 tracking-widest font-mono flex-1">
                    {showPassword ? approvedCred.password : "••••••••••"}
                  </p>
                  <button
                    onClick={() => setShowPassword(p => !p)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition-all"
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>
            </div>
            <div className="flex gap-3">
              <button
                onClick={copyCredentials}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-blue-600 text-white text-sm font-bold rounded-xl hover:bg-blue-700 transition-all"
              >
                {credCopied ? <CheckCheck size={15} /> : <Copy size={15} />}
                {credCopied ? "Copied!" : "Copy Credentials"}
              </button>
              <button
                onClick={() => setApprovedCred(null)}
                className="flex-1 py-2.5 bg-slate-100 text-slate-700 text-sm font-bold rounded-xl hover:bg-slate-200 transition-all"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Tutor credentials modal ── */}
      {credModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center">
                  <KeyRound size={18} className="text-blue-600" />
                </div>
                <div>
                  <h2 className="text-base font-black text-slate-900">{credModal.name}</h2>
                  <p className="text-xs text-slate-400 font-medium">Tutor credentials</p>
                </div>
              </div>
              <button onClick={() => setCredModal(null)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 transition-all">
                <X size={16} />
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3 mb-4">
              <div>
                <p className="text-xs font-black text-slate-400 uppercase tracking-widest mb-1">Email</p>
                <p className="text-sm font-bold text-slate-900">{credModal.email || "—"}</p>
              </div>
              <div>
                <p className="text-xs font-black text-slate-400 uppercase tracking-widest mb-1">Password</p>
                {credModal.last_password ? (
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-bold text-slate-900 tracking-widest font-mono flex-1">
                      {modalShowPwd ? credModal.last_password : "••••••••••"}
                    </p>
                    <button
                      onClick={() => setModalShowPwd(p => !p)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition-all"
                    >
                      {modalShowPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                ) : (
                  <p className="text-sm text-slate-400 font-medium italic">
                    Not on record — use Reset to generate a new one.
                  </p>
                )}
              </div>
            </div>

            {resetDone && (
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 mb-3">
                <Check size={13} className="shrink-0" />
                Password reset successfully. Share the new password with the tutor.
              </div>
            )}

            <div className="flex gap-2">
              {credModal.last_password && (
                <button
                  onClick={copyModalCredentials}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-blue-600 text-white text-sm font-bold rounded-xl hover:bg-blue-700 transition-all"
                >
                  {modalCopied ? <CheckCheck size={15} /> : <Copy size={15} />}
                  {modalCopied ? "Copied!" : "Copy credentials"}
                </button>
              )}
              <button
                onClick={resetTutorPassword}
                disabled={resetLoading}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white text-sm font-bold rounded-xl transition-all"
              >
                {resetLoading
                  ? <><RefreshCw size={14} className="animate-spin" /> Resetting…</>
                  : <><RefreshCw size={14} /> Reset password</>
                }
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invite code panel */}
      <div className="mb-6 p-4 bg-white border border-slate-200 rounded-2xl shadow-sm flex items-center gap-4 flex-wrap">
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold text-slate-500 uppercase tracking-wide mb-1">Tutor Invite Code</p>
          {editingCode ? (
            <div className="flex items-center gap-2">
              <input
                autoFocus
                value={newCode}
                onChange={e => setNewCode(e.target.value.toUpperCase())}
                className="px-3 py-1.5 border border-blue-300 rounded-xl text-sm font-black text-slate-900 tracking-widest bg-white focus:outline-none focus:border-blue-500 w-48"
                placeholder="NEW CODE"
              />
              <button
                onClick={saveInviteCode}
                disabled={codeSaving}
                className="px-3 py-1.5 bg-blue-600 text-white text-xs font-bold rounded-xl hover:bg-blue-700 transition-all disabled:opacity-50"
              >
                {codeSaving ? "Saving…" : "Save"}
              </button>
              <button
                onClick={() => { setEditingCode(false); setNewCode(""); }}
                className="px-3 py-1.5 bg-slate-200 text-slate-600 text-xs font-bold rounded-xl hover:bg-slate-300 transition-all"
              >
                Cancel
              </button>
            </div>
          ) : (
            <p className="text-xl font-black text-slate-900 tracking-widest">{inviteCode || "—"}</p>
          )}
        </div>
        {!editingCode && (
          <div className="flex items-center gap-2">
            <button
              onClick={copyCode}
              className="flex items-center gap-2 px-3 py-2 bg-white border border-slate-200 text-slate-600 text-xs font-bold rounded-xl hover:border-slate-300 hover:bg-slate-50 transition-all"
            >
              {codeCopied ? <CheckCheck size={14} /> : <Copy size={14} />}
              {codeCopied ? "Copied!" : "Copy"}
            </button>
            <button
              onClick={() => { setEditingCode(true); setNewCode(inviteCode); }}
              className="flex items-center gap-2 px-3 py-2 bg-white border border-slate-200 text-slate-600 text-xs font-bold rounded-xl hover:border-slate-300 hover:bg-slate-50 transition-all"
            >
              <Pencil size={14} /> Change
            </button>
          </div>
        )}
      </div>

      {/* Tab switcher */}
      <div className="flex bg-slate-100 rounded-2xl p-1.5 mb-6 w-fit">
        <button
          onClick={() => { setTab("active"); setSearch(""); setFilterSubject(""); setMobileMenu(null); setSelectMode(false); setSelectedTutorIds(new Set()); }}
          className={`px-5 py-2 rounded-xl font-bold text-sm transition-all ${tab === "active" ? "bg-white text-blue-600 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
        >
          Active Tutors
          <span className={`ml-2 text-xs px-2 py-0.5 rounded-full font-black ${tab === "active" ? "bg-blue-100 text-blue-700" : "bg-slate-200 text-slate-500"}`}>
            {tutors.length}
          </span>
        </button>
        <button
          onClick={() => { setTab("pending"); setSearch(""); setFilterSubject(""); setMobileMenu(null); }}
          className={`px-5 py-2 rounded-xl font-bold text-sm transition-all flex items-center gap-2 ${tab === "pending" ? "bg-white text-amber-600 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
        >
          Pending Approval
          {pending.length > 0 && (
            <span className={`text-xs px-2 py-0.5 rounded-full font-black ${tab === "pending" ? "bg-amber-100 text-amber-700" : "bg-amber-500 text-white"}`}>
              {pending.length}
            </span>
          )}
        </button>
        <button
          onClick={() => { setTab("archived"); setSearch(""); setFilterSubject(""); setMobileMenu(null); }}
          className={`px-5 py-2 rounded-xl font-bold text-sm transition-all flex items-center gap-2 ${tab === "archived" ? "bg-white text-slate-600 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
        >
          Archived
          {archived.length > 0 && (
            <span className={`text-xs px-2 py-0.5 rounded-full font-black ${tab === "archived" ? "bg-slate-200 text-slate-600" : "bg-slate-200 text-slate-500"}`}>
              {archived.length}
            </span>
          )}
        </button>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2, 3].map(i => (
            <div key={i} className="bg-white border border-slate-200 rounded-2xl p-5 flex items-center gap-4">
              <Skeleton className="w-12 h-12 rounded-2xl shrink-0" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-5 w-36 rounded" />
                <Skeleton className="h-3.5 w-48 rounded" />
                <Skeleton className="h-3.5 w-24 rounded" />
              </div>
              <div className="text-right shrink-0 space-y-1">
                <Skeleton className="h-8 w-8 rounded ml-auto" />
                <Skeleton className="h-3 w-14 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : tab === "active" ? (
        tutors.length === 0 ? (
          <div className="text-center py-16 bg-white border border-slate-200 rounded-2xl">
            <UserCog size={36} className="mx-auto text-slate-300 mb-3" />
            <p className="font-bold text-slate-500">No active tutors yet</p>
            <p className="text-sm text-slate-400 mt-1">Share the invite code so tutors can apply, then approve them here.</p>
          </div>
        ) : (
          <>
            {/* Search / filter / sort bar */}
            <div className="flex flex-wrap gap-2 mb-4">
              <button
                onClick={() => { setSelectMode(s => !s); setSelectedTutorIds(new Set()); }}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl font-bold text-sm border transition-all shrink-0 ${
                  selectMode ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"
                }`}
              >
                {selectMode ? <><X size={14} /> Cancel</> : <><CheckCheck size={14} /> Select</>}
              </button>
              <div className="relative flex-1 min-w-[180px]">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search name or email…"
                  className="w-full pl-8 pr-3 py-2 text-sm border border-slate-200 rounded-xl bg-white text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-300"
                />
              </div>
              {allSubjects.length > 0 && (
                <div className="relative">
                  <select
                    value={filterSubject}
                    onChange={e => setFilterSubject(e.target.value)}
                    className="appearance-none pl-3 pr-8 py-2 text-sm border border-slate-200 rounded-xl bg-white text-slate-700 focus:outline-none focus:border-blue-300"
                  >
                    <option value="">All subjects</option>
                    {allSubjects.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <ChevronDown size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                </div>
              )}
              <div className="relative">
                <select
                  value={sortBy}
                  onChange={e => setSortBy(e.target.value)}
                  className="appearance-none pl-3 pr-8 py-2 text-sm border border-slate-200 rounded-xl bg-white text-slate-700 focus:outline-none focus:border-blue-300"
                >
                  <option value="name">Name A–Z</option>
                  <option value="most">Most students</option>
                  <option value="fewest">Fewest students</option>
                </select>
                <ChevronDown size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              </div>
            </div>
          {/* Bulk action bar */}
          {selectMode && (
            <div className="flex items-center gap-3 mb-4 p-3 bg-slate-50 border border-slate-200 rounded-2xl">
              <button
                onClick={() => {
                  const allIds = new Set(visibleTutors.map(t => t.id));
                  setSelectedTutorIds(prev =>
                    visibleTutors.every(t => prev.has(t.id)) ? new Set() : allIds
                  );
                }}
                className="text-sm font-bold text-blue-600 hover:text-blue-700"
              >
                {visibleTutors.every(t => selectedTutorIds.has(t.id)) ? "Deselect all" : "Select all"}
              </button>
              <span className="text-sm font-bold text-slate-700">
                {selectedTutorIds.size > 0 ? `${selectedTutorIds.size} selected` : "None selected"}
              </span>
              {selectedTutorIds.size > 0 && (
                <button
                  onClick={exportTutorsCSV}
                  className="ml-auto flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm font-bold rounded-xl hover:bg-blue-700 transition-all"
                >
                  <Download size={14} /> Export CSV
                </button>
              )}
            </div>
          )}
          <div className="space-y-3">
            {visibleTutors.length === 0 && (
              <div className="text-center py-12 bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl">
                <UserCog size={32} className="mx-auto text-slate-300 mb-3" />
                <p className="text-slate-500 font-bold">No tutors match &ldquo;{search}&rdquo;</p>
                <p className="text-sm text-slate-400 mt-1">Try a different name or email, or clear the search.</p>
                <button
                  onClick={() => { setSearch(""); setFilterSubject(""); }}
                  className="mt-3 px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 text-sm font-bold transition-colors"
                >
                  Clear search
                </button>
              </div>
            )}
            <AnimatePresence mode="popLayout">
            {visibleTutors.map(tutor => {
              const count   = studentCounts[tutor.id] || 0;
              const display = tutor.full_name || tutor.email || tutor.id.slice(0, 8);
              return (
                <AnimatedListItem key={tutor.id}>
                <div
                  className={`bg-white border rounded-2xl p-5 flex items-center gap-4 hover:border-blue-200 hover:shadow-sm transition-all group ${selectedTutorIds.has(tutor.id) ? "border-blue-400 bg-blue-50/30" : "border-slate-200"}`}
                  onClick={selectMode ? () => setSelectedTutorIds(prev => { const next = new Set(prev); next.has(tutor.id) ? next.delete(tutor.id) : next.add(tutor.id); return next; }) : undefined}
                >
                  {selectMode && (
                    <div className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-all ${selectedTutorIds.has(tutor.id) ? "bg-blue-600 border-blue-600" : "border-slate-300"}`}>
                      {selectedTutorIds.has(tutor.id) && <Check size={12} className="text-white" strokeWidth={3} />}
                    </div>
                  )}
                  <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 text-sm font-black ${avatarColor(tutor.id)}`}>
                    {tutorInitials(tutor.full_name, tutor.email)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <TutorNameEditor
                      value={tutor.full_name || ""}
                      placeholder={tutor.email || tutor.id.slice(0, 12)}
                      onSave={name => updateTutorName(tutor.id, name)}
                    />
                    {tutor.email && (
                      <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
                        <Mail size={11} /> {tutor.email}
                      </p>
                    )}
                    <TutorSubjectEditor
                      value={tutor.subjects || []}
                      onSave={subjects => updateTutorSubjects(tutor.id, subjects)}
                    />
                  </div>
                  <button
                    onClick={() => onImpersonate({ id: tutor.id, name: display })}
                    className="text-right shrink-0 mr-1 hover:opacity-70 transition-opacity"
                    title="View tutor dashboard"
                  >
                    <p className="text-2xl font-black text-slate-900">{count}</p>
                    <p className="text-xs text-slate-400 font-medium">{count === 1 ? "student" : "students"}</p>
                  </button>
                  <button
                    onClick={() => updateTutorHeadStatus(tutor.id, !tutor.is_head_tutor)}
                    title={tutor.is_head_tutor ? "Remove head tutor status" : "Mark as head tutor"}
                    className={`hidden md:flex items-center justify-center w-8 h-8 rounded-xl transition-all shrink-0 ${tutor.is_head_tutor ? "bg-amber-100 text-amber-600 hover:bg-amber-200" : "text-slate-300 hover:bg-slate-100 hover:text-amber-400"}`}
                  >
                    <Star size={15} fill={tutor.is_head_tutor ? "currentColor" : "none"} />
                  </button>
                  <button
                    onClick={() => openCredModal(tutor)}
                    className="hidden md:flex items-center gap-2 px-4 py-2.5 bg-white border border-slate-200 text-slate-600 text-sm font-bold rounded-xl hover:border-slate-300 hover:bg-slate-50 transition-all shrink-0"
                  >
                    <KeyRound size={14} /> Credentials
                  </button>
                  <button
                    onClick={() => onImpersonate({ id: tutor.id, name: display })}
                    className="hidden md:flex items-center gap-2 px-4 py-2.5 bg-white border border-slate-200 text-slate-600 text-sm font-bold rounded-xl hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 transition-all shrink-0"
                  >
                    View Dashboard <ChevronRight size={15} />
                  </button>
                  <button
                    onClick={() => handleArchiveTutor(tutor)}
                    disabled={actionLoading === tutor.id + "_archive"}
                    className="hidden md:flex items-center gap-2 px-3 py-2 text-slate-400 text-sm font-bold rounded-xl hover:bg-rose-50 hover:text-rose-600 transition-all shrink-0 disabled:opacity-50"
                    title="Archive tutor"
                  >
                    <Archive size={14} />
                  </button>
                  {/* Mobile: dashboard shortcut + overflow menu */}
                  <button
                    onClick={() => onImpersonate({ id: tutor.id, name: display })}
                    className="flex md:hidden items-center justify-center w-9 h-9 bg-slate-100 text-slate-500 rounded-xl hover:bg-blue-600 hover:text-white transition-all shrink-0"
                  >
                    <ChevronRight size={16} />
                  </button>
                  <div className="relative flex md:hidden shrink-0">
                    <button
                      onClick={() => setMobileMenu(mobileMenu === tutor.id ? null : tutor.id)}
                      className="flex items-center justify-center w-9 h-9 text-slate-400 rounded-xl hover:bg-slate-100 transition-all"
                    >
                      <MoreVertical size={16} />
                    </button>
                    {mobileMenu === tutor.id && (
                      <div className="absolute right-0 top-10 z-20 bg-white border border-slate-200 rounded-2xl shadow-lg p-1 min-w-[160px]">
                        <button
                          onClick={() => { openCredModal(tutor); setMobileMenu(null); }}
                          className="flex items-center gap-2 w-full px-3 py-2 text-sm font-bold text-slate-700 rounded-xl hover:bg-slate-50 transition-all"
                        >
                          <KeyRound size={14} /> Credentials
                        </button>
                        <button
                          onClick={() => { handleArchiveTutor(tutor); setMobileMenu(null); }}
                          disabled={actionLoading === tutor.id + "_archive"}
                          className="flex items-center gap-2 w-full px-3 py-2 text-sm font-bold text-rose-600 rounded-xl hover:bg-rose-50 transition-all disabled:opacity-50"
                        >
                          <Archive size={14} /> Archive
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                </AnimatedListItem>
              );
            })}
            </AnimatePresence>
          </div>
          </>
        )
      ) : tab === "pending" ? (
        pending.length === 0 ? (
          <div className="text-center py-16 bg-white border border-slate-200 rounded-2xl">
            <Clock size={36} className="mx-auto text-slate-300 mb-3" />
            <p className="font-bold text-slate-500">No pending applications</p>
            <p className="text-sm text-slate-400 mt-1">New tutor applications will appear here for your review.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {pending.map(tutor => (
              <div key={tutor.id} className="bg-white border border-amber-200 rounded-2xl p-5 flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-amber-100 flex items-center justify-center shrink-0">
                  <Clock size={22} className="text-amber-600" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-base font-black text-slate-900">{tutor.full_name || "Unnamed"}</p>
                  {tutor.email && (
                    <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
                      <Mail size={11} /> {tutor.email}
                    </p>
                  )}
                  {tutor.created_at && (
                    <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
                      <Clock size={11} /> Applied {new Date(tutor.created_at).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="success"
                    icon={Check}
                    loading={actionLoading === tutor.id}
                    disabled={actionLoading === tutor.id}
                    onClick={() => approveTutor(tutor)}
                  >
                    {actionLoading === tutor.id ? "Approving…" : "Approve"}
                  </Button>
                  <Button
                    variant="secondary"
                    icon={X}
                    disabled={actionLoading === tutor.id}
                    onClick={() => declineTutor(tutor.id)}
                  >
                    Decline
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        archived.length === 0 ? (
          <div className="text-center py-16 bg-white border border-slate-200 rounded-2xl">
            <Archive size={36} className="mx-auto text-slate-300 mb-3" />
            <p className="font-bold text-slate-500">No archived tutors</p>
            <p className="text-sm text-slate-400 mt-1">Archived tutors will appear here.</p>
          </div>
        ) : (
          <>
            <div className="mb-4 p-4 bg-slate-50 border border-slate-200 rounded-2xl text-sm text-slate-600 font-medium">
              Archived tutors cannot log in. Click Restore to immediately reinstate a tutor with a new password, or they can re-apply using the invite code. All student data is fully intact.
            </div>
            <div className="space-y-3">
              {archived.map(tutor => {
                const count = studentCounts[tutor.id] || 0;
                return (
                  <div
                    key={tutor.id}
                    className="bg-white border border-slate-200 rounded-2xl p-5 flex items-center gap-4"
                  >
                    <div className="flex items-center gap-4 flex-1 min-w-0 opacity-60">
                      <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 text-sm font-black grayscale ${avatarColor(tutor.id)}`}>
                        {tutorInitials(tutor.full_name, tutor.email)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-base font-black text-slate-700">
                          {tutor.full_name || <span className="text-slate-400 font-medium italic">{tutor.email}</span>}
                        </p>
                        {tutor.email && (
                          <p className="text-xs text-slate-400 flex items-center gap-1 mt-0.5">
                            <Mail size={11} /> {tutor.email}
                          </p>
                        )}
                        {(tutor.subjects || []).length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {tutor.subjects.map(s => (
                              <span key={s} className={`text-xs font-medium px-1.5 py-0.5 rounded-full border ${getSubjectChipClass(s)}`}>{s}</span>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="text-right shrink-0 mr-2">
                        <p className="text-2xl font-black text-slate-400">{count}</p>
                        <p className="text-xs text-slate-400 font-medium">{count === 1 ? "student" : "students"}</p>
                      </div>
                    </div>
                    <button
                      onClick={() => handleRestoreTutor(tutor)}
                      disabled={actionLoading === tutor.id + "_restore"}
                      className="flex items-center gap-2 px-4 py-2.5 bg-white border border-slate-200 text-slate-600 text-sm font-bold rounded-xl hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 transition-all shrink-0 disabled:opacity-50"
                    >
                      <RefreshCw size={14} /> Restore
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )
      )}

      {mobileMenu && (
        <div className="fixed inset-0 z-10" onClick={() => setMobileMenu(null)} />
      )}

      {tab === "active" && tutors.length > 0 && (
        <div className="mt-6 p-4 bg-slate-50 border border-slate-200 rounded-2xl flex gap-6 text-sm">
          <div><span className="font-black text-slate-900">{tutors.length}</span> <span className="text-slate-500">active tutors</span></div>
          <div>
            <span className="font-black text-slate-900">
              {Object.values(studentCounts).reduce((a, v) => a + v, 0)}
            </span>
            <span className="text-slate-500"> students assigned</span>
          </div>
        </div>
      )}
    </div>
  );
}

function TutorSubjectEditor({ value, onSave }) {
  const [open, setOpen]         = useState(false);
  const [selected, setSelected] = useState([]);

  function handleOpen() {
    if (open) return;
    setSelected(value || []);
    setOpen(true);
  }

  function toggle(s) {
    setSelected(prev => prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s]);
  }

  function handleSave() {
    onSave(selected);
    setOpen(false);
  }

  function handleCancel() {
    setOpen(false);
  }

  return (
    <div className="relative mt-1">
      {open && <div className="fixed inset-0 z-20" onClick={handleCancel} />}

      {/* Tag display / trigger */}
      <button
        type="button"
        onClick={handleOpen}
        className="group/subj flex flex-wrap items-center gap-1 text-left"
      >
        {(value || []).length > 0
          ? (value).map(s => (
              <span key={s} className={`text-xs font-medium px-2 py-0.5 rounded-full border ${getSubjectChipClass(s)}`}>
                {s}
              </span>
            ))
          : <span className="text-xs text-slate-400 italic group-hover/subj:text-blue-500 transition-colors">No subjects</span>
        }
        {!open && <Pencil size={10} className="opacity-0 group-hover/subj:opacity-50 text-slate-400 transition-opacity shrink-0" />}
      </button>

      {/* Picker panel */}
      {open && (
        <div className="absolute left-0 top-full mt-1.5 z-30 bg-white border border-slate-200 rounded-2xl shadow-xl p-3.5 w-80 max-h-96 overflow-y-auto">
          <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-1.5">
            <Tags size={12} /> Select subjects
          </p>
          <div className="space-y-3">
            {SUBJECT_GROUPS.map(({ group, options }) => {
              const colors = SUBJECT_GROUP_COLORS[group];
              return (
                <div key={group}>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">{group}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {options.map(opt => {
                      const active = selected.includes(opt);
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={e => { e.stopPropagation(); toggle(opt); }}
                          className={`text-xs font-medium px-2.5 py-1 rounded-full border transition-all ${
                            active ? colors.active : "bg-white border-slate-200 text-slate-500 hover:border-slate-300 hover:bg-slate-50"
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-3.5 pt-3 border-t border-slate-100 flex items-center justify-between">
            <button
              type="button"
              onClick={e => { e.stopPropagation(); setSelected([]); }}
              className="text-xs font-bold text-slate-400 hover:text-slate-600 transition-colors"
            >
              Clear all
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={e => { e.stopPropagation(); handleCancel(); }}
                className="px-3 py-1.5 text-xs font-bold text-slate-600 bg-slate-100 rounded-xl hover:bg-slate-200 transition-all"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={e => { e.stopPropagation(); handleSave(); }}
                className="px-3 py-1.5 text-xs font-bold bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-all"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TutorNameEditor({ value, placeholder, onSave }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft]     = useState(value);

  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onBlur={() => { if (draft !== value) onSave(draft); setEditing(false); }}
        onKeyDown={e => {
          if (e.key === "Enter") { onSave(draft); setEditing(false); }
          if (e.key === "Escape") setEditing(false);
        }}
        className="text-base font-black text-slate-900 bg-transparent border-b border-blue-400 outline-none w-full"
      />
    );
  }
  return (
    <button
      type="button"
      className="group/name flex items-center gap-1 text-left"
      onClick={() => { setDraft(value); setEditing(true); }}
    >
      <span className="text-base font-black text-slate-900 group-hover/name:text-blue-600 transition-colors">
        {value || <span className="text-slate-400 font-medium italic">{placeholder}</span>}
      </span>
      <Pencil size={11} className="opacity-0 group-hover/name:opacity-50 text-slate-400 transition-opacity shrink-0" />
    </button>
  );
}
