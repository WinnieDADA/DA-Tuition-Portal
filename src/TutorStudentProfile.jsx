import { useState, useEffect } from "react";
import { supabase } from "./supabaseClient";
import { useToast } from "./ui/Toast";
import { recommendBooklets } from "./lib/recommendBooklet";
import {
  ArrowLeft, Target, CheckCircle, Zap, Star, TrendingUp,
  AlertTriangle, History, BookOpen, Trash2, Sparkles,
  NotebookPen, Save, ChevronRight, ChevronDown, Flame, RefreshCw,
  ExternalLink, Award, X, ClipboardList, Plus, Calendar, XCircle,
} from "lucide-react";
import { InlineMath } from "react-katex";
import {
  DIFF_ORDER,
  calculateBaseSkillMMR,
  calculateMmrBreakdown,
  getCurrentRank,
  getNextRank,
  schoolEvidenceBonus,
} from "./lib/mmr.js";
import { getSyllabusCoverageMap, getSyllabusDotPoints, getSyllabusTopicMeta } from "./syllabusData";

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

/** Normalise double-escaped backslashes stored in the DB (\\frac → \frac for KaTeX). */
// ── Syllabus by year group (NSW/Australian curriculum) ────────────────────────
/**
 * Extract the primary display topic from a booklet.
 * Uses the stored topics[] array first; falls back to parsing the name
 * by stripping year numbers, abbreviations and noise words.
 */
function extractBookletTopic(bk) {
  if (bk.topics && bk.topics.length > 0) return bk.topics[0];
  const cleaned = bk.name
    .replace(/\bYear\s*\d+\b/gi, "")
    .replace(/\b(Vol|Volume|Part)\s*\d+\b/gi, "")
    .replace(/\b(MS|NC|Student|Teacher|with\s+ANSWERS?|ANSWERS?|Exercises?|Pack|Booklet|Worksheet|Revision|Test|Exam|Assessment|Student)\b/gi, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned || "Other";
}

function normaliseYear(yearGroup) {
  if (!yearGroup) return null;
  const str = String(yearGroup).trim();
  // Matches "Year 7", "7", "Yr7", etc.
  const m = str.match(/\d+/);
  if (!m) return null;
  const n = parseInt(m[0]);
  if (n >= 7 && n <= 12) return `Year ${n}`;
  return null;
}

function levelMatches(bookletLevel, studentLevel, yearGroup) {
  if (!bookletLevel || !studentLevel) return true;
  if (bookletLevel === studentLevel) return true;
  if (yearGroup === "Year 12") {
    const pair = new Set([bookletLevel, studentLevel]);
    return pair.has("Standard") && (pair.has("Standard 1") || pair.has("Standard 2"));
  }
  return false;
}

function getStudentSyllabusMap(student) {
  const yearKey = normaliseYear(student?.year_group);
  if (!yearKey) return {};
  return getSyllabusCoverageMap(yearKey, student?.level || "");
}

function syllabusBadgeLabel(student, topic) {
  const yearKey = normaliseYear(student?.year_group);
  const meta = yearKey ? getSyllabusTopicMeta(yearKey, student?.level || "", topic) : { level: "" };
  return meta.level || student?.level || "";
}

// ── Constants ─────────────────────────────────────────────────────────────────
const SKILL_PREREQS = {
  "Decimals":                        ["Fractions"],
  "Percentages":                     ["Fractions", "Decimals"],
  "Ratios & Rates":                  ["Fractions", "Percentages"],
  "Linear Equations":                ["Fractions", "Directed Numbers"],
  "Pythagoras":                      ["Area"],
  "Congruence":                      ["Angles"],
  "Algebraic Techniques":            ["Linear Equations", "Directed Numbers"],
  "Linear Relationships":            ["Algebraic Techniques"],
  "Non-linear Relationships":        ["Algebraic Techniques", "Linear Relationships"],
  "Trigonometry":                    ["Pythagoras", "Ratios & Rates"],
  "Surface Area & Volume":           ["Area", "Volume"],
  "Quadratic Equations":             ["Algebraic Techniques", "Non-linear Relationships"],
  "Logarithms":                      ["Quadratic Equations"],
  "Polynomials":                     ["Quadratic Equations", "Algebraic Techniques"],
  "Introduction to Differentiation": ["Graphing Techniques", "Algebraic Techniques"],
  "Integration":                     ["Introduction to Differentiation"],
};

// ── Helpers ───────────────────────────────────────────────────────────────────
const SYLLABUS_COMPLETE_PALETTES = [
  { bg: "#f7e1f1", bgSoft: "#fcf3fa", border: "#d9afd0", ink: "#5f3157", check: "#b96aa8" },
  { bg: "#dcecfb", bgSoft: "#f2f8fe", border: "#9cc9ec", ink: "#294f78", check: "#5d9fd0" },
  { bg: "#d8d2f6", bgSoft: "#f3f1ff", border: "#afa6e7", ink: "#403a78", check: "#8276d7" },
  { bg: "#f2aeb8", bgSoft: "#fff1f3", border: "#dc8995", ink: "#74343e", check: "#c85f70" },
  { bg: "#dfa8eb", bgSoft: "#fbf0ff", border: "#c27bd3", ink: "#62336e", check: "#a856bc" },
  { bg: "#ffe8bf", bgSoft: "#fff9ec", border: "#e6c272", ink: "#67491a", check: "#c89428" },
];

function syllabusPaletteFor(seed, key, offset = 0) {
  let hash = seed + offset;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) % 2147483647;
  }
  return SYLLABUS_COMPLETE_PALETTES[Math.abs(hash) % SYLLABUS_COMPLETE_PALETTES.length];
}

function calcMMR(results) {
  return calculateBaseSkillMMR(results);
}

function MmrLabel({ className = "" }) {
  return (
    <span className={`inline-flex items-center gap-1 ${className}`} aria-label="MMR">
      <span aria-hidden="true">M</span>
      <span aria-hidden="true">M</span>
      <span aria-hidden="true">R</span>
    </span>
  );
}

function weeklyAccuracy(results) {
  if (!results.length) return [];
  const sorted = [...results].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const t0 = new Date(sorted[0].created_at).getTime();
  const buckets = {};
  sorted.forEach(r => {
    const w = Math.floor((new Date(r.created_at).getTime() - t0) / (7 * 864e5)) + 1;
    if (!buckets[w]) buckets[w] = { c: 0, t: 0 };
    buckets[w].c += r.score || 0;
    buckets[w].t += r.total || 1;
  });
  return Object.entries(buckets).sort(([a], [b]) => +a - +b)
    .map(([w, d]) => ({ label: `W${w}`, value: Math.round(d.c / d.t * 100) }));
}

function weeklyMMR(results) {
  if (!results.length) return [];
  const sorted = [...results].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const t0 = new Date(sorted[0].created_at).getTime();
  const buckets = {};
  sorted.forEach(r => {
    const w = Math.floor((new Date(r.created_at).getTime() - t0) / (7 * 864e5)) + 1;
    if (!buckets[w]) buckets[w] = [];
    buckets[w].push(r);
  });
  let sofar = [];
  return Object.entries(buckets).sort(([a], [b]) => +a - +b).map(([w, rows]) => {
    sofar = sofar.concat(rows);
    return { label: `W${w}`, value: calcMMR(sofar) };
  });
}

function calcStreak(results) {
  if (!results.length) return 0;
  const dateStrs = new Set(results.map(r => new Date(r.created_at).toLocaleDateString("en-AU")));
  let d = new Date();
  if (!dateStrs.has(d.toLocaleDateString("en-AU"))) d.setDate(d.getDate() - 1);
  let streak = 0;
  while (dateStrs.has(d.toLocaleDateString("en-AU"))) {
    streak++;
    d.setDate(d.getDate() - 1);
    if (streak > 365) break;
  }
  return streak;
}

// Deterministic codename (same as StudentDashboard)
const CN_ADJ  = ["Azure","Bold","Calm","Dark","Epic","Fast","Gold","Iron","Jade","Keen","Lunar","Mystic","Nova","Onyx","Pure","Quick","Royal","Steel","Teal","Ultra","Vivid","Wild","Xenon","Young","Zinc"];
const CN_NOUN = ["Bear","Crane","Drake","Eagle","Fox","Ghost","Hawk","Iris","Jaguar","Kite","Lynx","Moth","Orca","Puma","Quail","Raven","Shark","Tiger","Umbra","Viper","Wolf","Xerus","Yak","Zeal","Apex"];
function getCodename(id) {
  let h = 5381;
  for (let i = 0; i < id.length; i++) h = (((h << 5) + h) ^ id.charCodeAt(i)) | 0;
  const abs = Math.abs(h);
  return `${CN_ADJ[abs % CN_ADJ.length]}${CN_NOUN[(abs >> 4) % CN_NOUN.length]}${(abs >> 8) % 90 + 10}`;
}

// ── Booklet student-match filter ──────────────────────────────────────────────
function matchesStudent(bk, student) {
  // No year group on booklet → show to all students
  if (!bk.year_group || bk.year_group === "Any") return true;
  // Year group must match
  if (bk.year_group !== student.year_group) return false;
  // For Year 11/12, if BOTH the booklet and student have a level they must agree
  const isSenior = bk.year_group === "Year 11" || bk.year_group === "Year 12";
  if (isSenior && !levelMatches(bk.level, student.level, bk.year_group)) return false;
  return true;
}

// ── Mini line chart ───────────────────────────────────────────────────────────
function MiniLineChart({ data, color = "#3b82f6", unit = "" }) {
  if (!data || data.length < 2) {
    return (
      <div className="flex items-center justify-center h-28 text-xs text-slate-400 font-medium">
        Not enough data yet
      </div>
    );
  }
  const W = 400, H = 100, px = 28, py = 10;
  const cw = W - px * 2, ch = H - py * 2;
  const vals  = data.map(d => d.value);
  const minV  = Math.min(...vals);
  const maxV  = Math.max(...vals) || 1;
  const range = maxV - minV || 1;
  const pts   = data.map((d, i) => [
    px + (i / (data.length - 1)) * cw,
    py + ch - ((d.value - minV) / range) * ch,
  ]);
  const path = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const fill = [...pts, [pts[pts.length - 1][0], py + ch], [pts[0][0], py + ch]];
  const fillPath = fill.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ") + "Z";

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: 112 }}>
      <defs>
        <linearGradient id={`g${color.replace("#","")}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.18" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={fillPath} fill={`url(#g${color.replace("#","")})`} />
      <path d={path} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      {pts.map((p, i) => (
        <circle key={i} cx={p[0]} cy={p[1]} r="3.5" fill={color} />
      ))}
      {data.map((d, i) => (
        <text key={i} x={pts[i][0]} y={H - 1} textAnchor="middle" fontSize="9" fill="#94a3b8" fontWeight="700">
          {d.label}
        </text>
      ))}
      <text x={pts[pts.length - 1][0]} y={pts[pts.length - 1][1] - 8}
        textAnchor="middle" fontSize="10" fill={color} fontWeight="900">
        {vals[vals.length - 1]}{unit}
      </text>
    </svg>
  );
}

// ── Stat card ─────────────────────────────────────────────────────────────────
function StatCard({ label, value, color, icon, sub }) {
  const colorMap = {
    blue:   "bg-blue-50   border-blue-100   text-blue-600",
    purple: "bg-purple-50 border-purple-100 text-purple-600",
    green:  "bg-emerald-50 border-emerald-100 text-emerald-600",
    amber:  "bg-amber-50  border-amber-100  text-amber-600",
    rose:   "bg-rose-50   border-rose-100   text-rose-600",
    slate:  "bg-slate-100 border-slate-200  text-slate-500",
  };
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
      <div className="flex items-center gap-3 mb-1">
        <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${colorMap[color] || colorMap.slate}`}>
          {icon}
        </div>
        <p className="font-black text-slate-900 text-xl leading-tight">{value}</p>
      </div>
      <p className="text-[11px] text-slate-400 font-medium pl-12 leading-tight">{label}</p>
      {sub && <p className="text-[10px] text-slate-300 font-medium pl-12 mt-0.5">{sub}</p>}
    </div>
  );
}

// ── Difficulty stars ──────────────────────────────────────────────────────────
function DiffStars({ n }) {
  return (
    <div className="flex gap-0.5">
      {[1,2,3,4,5].map(i => (
        <Star key={i} size={11} className={i <= n ? "text-amber-400 fill-amber-400" : "text-slate-200 fill-slate-200"} />
      ))}
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
export default function TutorStudentProfile({ student, onBack }) {
  const toast = useToast();
  const [tab,            setTab]            = useState("overview");
  const [perfView,       setPerfView]       = useState("year");  // "year" | "mastery"
  const [archiveTab,     setArchiveTab]     = useState(null);    // selected archive year
  const [expandedTopics, setExpandedTopics] = useState({});      // topic key → bool
  const [results,        setResults]        = useState([]);
  const [masteryList,    setMasteryList]     = useState([]);
  const [allBooklets,    setAllBooklets]     = useState([]);
  const [doneIds,        setDoneIds]         = useState(new Set());
  const [studentBooklets,setStudentBooklets] = useState([]);
  const [loading,        setLoading]         = useState(true);
  const [notes,          setNotes]           = useState(student.notes || "");
  const [notesDirty,     setNotesDirty]      = useState(false);
  const [savingNotes,    setSavingNotes]     = useState(false);
  const [wipeStage,      setWipeStage]       = useState(null); // null | "confirm" | "wiping"
  const [aiSuggestion,   setAiSuggestion]    = useState(null); // legacy — kept so reset still works
  const [aiLoading,      setAiLoading]       = useState(false);
  const [aiError,        setAiError]         = useState(null);
  const [recommendation, setRecommendation]  = useState(null); // { morePractice, nextTopic, … }
  const [collapsedTopics, setCollapsedTopics] = useState(new Set()); // topic keys that are collapsed
  const [parentContact,     setParentContact]     = useState(student.parent_contact || "");
  const [parentContactDirty, setParentContactDirty] = useState(false);
  const [savingParent,       setSavingParent]       = useState(false);
  const [notifOpen,      setNotifOpen]       = useState(false);
  const [notifTitle,     setNotifTitle]      = useState("");
  const [notifMsg,       setNotifMsg]        = useState("");
  const [notifType,      setNotifType]       = useState("info");
  const [notifSending,   setNotifSending]    = useState(false);
  const [notifSent,      setNotifSent]       = useState(false);
  const [qotdBonus,      setQotdBonus]       = useState(0);
  const [senderName,     setSenderName]      = useState("");
  const [profileUpdaterName, setProfileUpdaterName] = useState("");

  // Syllabus tracker
  const [syllabus,       setSyllabus]        = useState({}); // { topic: bool }
  const [subtopicCoverage, setSubtopicCoverage] = useState({}); // { topic: { subtopic: bool } }
  const [subtopicCoverageEnabled, setSubtopicCoverageEnabled] = useState(true);
  const [syllabusPaletteSeed] = useState(() => Math.floor(Math.random() * 100000));

  // Homework
  const [homework,       setHomework]        = useState([]);
  const [hwCompletions,  setHwCompletions]   = useState(new Set()); // Set of assignment_ids
  const [schoolEvidence, setSchoolEvidence]  = useState([]);
  const [hwForm,         setHwForm]          = useState(false);
  const [hwTitle,        setHwTitle]         = useState("");
  const [hwNotes,        setHwNotes]         = useState("");
  const [hwDue,          setHwDue]           = useState("");
  const [hwBookletId,    setHwBookletId]     = useState("");
  const [hwSaving,       setHwSaving]        = useState(false);

  // Exams
  const [exams,          setExams]           = useState([]);
  const [examForm,       setExamForm]        = useState(false);
  const [examName,       setExamName]        = useState("");
  const [examDate,       setExamDate]        = useState("");
  const [examSubject,    setExamSubject]     = useState("");
  const [savingExam,     setSavingExam]      = useState(false);

  useEffect(() => { fetchAll(); }, []); // eslint-disable-line

  async function fetchAll() {
    setLoading(true);

    // Get current user's name for notification sender attribution
    const { data: { user } } = await supabase.auth.getUser();

    const [r, m, b, sb, par, qotd, staff, syl, subSyl, hwInd, hwCls, hwc, ex, ev] = await Promise.all([
      supabase.from("student_results").select("*").eq("student_id", student.student_id).order("created_at"),
      supabase.from("topic_mastery").select("*").eq("student_id", student.student_id).order("points", { ascending: false }),
      supabase.from("booklets").select("*").order("difficulty"),
      supabase.from("student_booklets").select("*").eq("student_id", student.student_id),
      supabase.from("parent_profiles").select("email").eq("student_id", student.student_id).maybeSingle(),
      supabase.from("qotd_attempts").select("mmr_bonus").eq("student_id", student.student_id).eq("correct", true),
      user ? supabase.from("staff_roles").select("full_name").eq("id", user.id).maybeSingle() : Promise.resolve({ data: null }),
      supabase.from("syllabus_coverage").select("topic, covered").eq("student_id", student.student_id),
      supabase.from("syllabus_subtopic_coverage").select("topic, subtopic, covered").eq("student_id", student.student_id),
      supabase.from("homework_assignments").select("*, booklets(name)").eq("student_id", student.student_id).order("created_at", { ascending: false }),
      student.session_time
        ? supabase.from("homework_assignments").select("*, booklets(name)").eq("scope", "class").eq("session_time", student.session_time).order("created_at", { ascending: false })
        : Promise.resolve({ data: [] }),
      supabase.from("homework_completions").select("assignment_id").eq("student_id", student.student_id),
      supabase.from("student_exams").select("*").eq("student_id", student.student_id).order("exam_date"),
      supabase.from("school_result_evidence").select("*").eq("student_id", student.student_id).order("created_at", { ascending: false }),
    ]);
    setResults(r.data || []);
    setMasteryList(m.data || []);
    setAllBooklets(b.data || []);
    const sbData = sb.data || [];
    setStudentBooklets(sbData);
    setDoneIds(new Set(sbData.map(x => x.booklet_id)));
    if (par.data?.email) setParentContact(par.data.email);
    const bonus = (qotd.data || []).reduce((s, a) => s + (a.mmr_bonus || 0), 0);
    setQotdBonus(bonus);
    if (staff.data?.full_name) setSenderName(staff.data.full_name);

    // Resolve who last updated this student profile
    if (student.updated_by) {
      const { data: updater } = await supabase
        .from("staff_roles")
        .select("full_name")
        .eq("id", student.updated_by)
        .maybeSingle();
      if (updater?.full_name) setProfileUpdaterName(updater.full_name);
    }
    // Syllabus
    const sylMap = {};
    (syl.data || []).forEach(row => { sylMap[row.topic] = row.covered; });
    setSyllabus(sylMap);
    const subSylMap = {};
    (subSyl.data || []).forEach(row => {
      if (!subSylMap[row.topic]) subSylMap[row.topic] = {};
      subSylMap[row.topic][row.subtopic] = row.covered;
    });
    setSubtopicCoverage(subSylMap);
    setSubtopicCoverageEnabled(!subSyl.error);
    // Homework — merge individual and class assignments, deduplicate by id
    const hwMap = new Map();
    for (const h of [...(hwInd.data || []), ...(hwCls.data || [])]) hwMap.set(h.id, h);
    setHomework([...hwMap.values()].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)));
    setHwCompletions(new Set((hwc.data || []).map(x => x.assignment_id)));
    setExams(ex.data || []);
    setSchoolEvidence(ev.data || []);
    setLoading(false);
  }

  async function saveParentContact() {
    setSavingParent(true);
    await supabase
      .from("profiles")
      .update({ parent_contact: parentContact.trim() || null })
      .eq("student_id", student.student_id);
    setParentContactDirty(false);
    setSavingParent(false);
  }

  async function wipeData() {
    setWipeStage("wiping");
    await Promise.all([
      supabase.from("student_results").delete().eq("student_id", student.student_id),
      supabase.from("topic_mastery").delete().eq("student_id", student.student_id),
      supabase.from("student_goals").delete().eq("student_id", student.student_id),
      supabase.from("qotd_attempts").delete().eq("student_id", student.student_id),
    ]);
    setResults([]);
    setMasteryList([]);
    setWipeStage(null);
  }

  async function saveNotes() {
    setSavingNotes(true);
    await supabase.from("profiles").update({ notes }).eq("student_id", student.student_id);
    setNotesDirty(false);
    setSavingNotes(false);
  }

  async function addExam() {
    if (!examName.trim() || !examDate) return;
    setSavingExam(true);
    const { data } = await supabase.from("student_exams").insert({
      student_id: student.student_id,
      exam_name:  examName.trim(),
      exam_date:  examDate,
      subject:    examSubject.trim() || null,
    }).select().single();
    if (data) setExams(prev => [...prev, data].sort((a, b) => a.exam_date.localeCompare(b.exam_date)));
    setExamName(""); setExamDate(""); setExamSubject(""); setExamForm(false); setSavingExam(false);
  }

  async function deleteExam(id) {
    await supabase.from("student_exams").delete().eq("id", id);
    setExams(prev => prev.filter(e => e.id !== id));
  }

  async function openEvidence(row) {
    const { data, error } = await supabase.storage.from("exam-evidence").createSignedUrl(row.file_path, 300);
    if (error || !data?.signedUrl) {
      toast.error("Couldn't open evidence", { description: error?.message || "No signed URL returned." });
      return;
    }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  async function reviewEvidence(row, status) {
    const { data: { user } } = await supabase.auth.getUser();
    const patch = {
      status,
      approved_by: status === "approved" ? user?.id || null : null,
      approved_at: status === "approved" ? new Date().toISOString() : null,
    };
    const { data, error } = await supabase
      .from("school_result_evidence")
      .update(patch)
      .eq("id", row.id)
      .select()
      .single();
    if (error) {
      toast.error("Couldn't review result", { description: error.message });
      return;
    }
    setSchoolEvidence(prev => prev.map(item => item.id === row.id ? data : item));
  }

  async function toggleBooklet(bookletId) {
    if (doneIds.has(bookletId)) {
      // Optimistic remove
      setDoneIds(prev => { const s = new Set(prev); s.delete(bookletId); return s; });
      setStudentBooklets(prev => prev.filter(x => x.booklet_id !== bookletId));
      const { error } = await supabase.from("student_booklets")
        .delete().eq("student_id", student.student_id).eq("booklet_id", bookletId);
      if (error) {
        // Revert
        setDoneIds(prev => new Set([...prev, bookletId]));
        toast.error("Couldn't unmark booklet", { description: error.message });
      }
    } else {
      // Optimistic add
      setDoneIds(prev => new Set([...prev, bookletId]));
      const { data, error } = await supabase.from("student_booklets")
        .insert({ student_id: student.student_id, booklet_id: bookletId })
        .select().single();
      if (error) {
        // Revert
        setDoneIds(prev => { const s = new Set(prev); s.delete(bookletId); return s; });
        toast.error("Couldn't mark booklet", { description: error.message });
      } else if (data) {
        setStudentBooklets(prev => [...prev, data]);
      }
    }
    setAiSuggestion(null);
    setRecommendation(null);
  }

  async function sendNotification() {
    if (!notifTitle.trim()) return;
    setNotifSending(true);
    const subject = [student.year_group, student.level].filter(Boolean).join(' ').trim() || null;
    await supabase.from("notifications").insert({
      student_id:   student.student_id,
      title:        notifTitle.trim(),
      message:      notifMsg.trim() || null,
      type:         notifType,
      read:         false,
      sender_name:  senderName || null,
      session_time: student.session_time || null,
      subject:      subject,
    });
    setNotifSending(false);
    setNotifSent(true);
    setNotifTitle("");
    setNotifMsg("");
    setTimeout(() => { setNotifSent(false); setNotifOpen(false); }, 2000);
  }

  async function openPdf(path) {
    if (!path) return;
    const { data, error } = await supabase.storage
      .from("booklets")
      .createSignedUrl(path, 3600);
    if (error) { toast.error("Could not open PDF", { description: error.message }); return; }
    window.open(data.signedUrl, "_blank", "noreferrer");
  }

  function getAISuggestion() {
    setAiLoading(true);
    setAiError(null);
    setRecommendation(null);

    const pendingBooklets = filteredBooklets.filter(b => !doneIds.has(b.id));

    if (pendingBooklets.length === 0) {
      setAiSuggestion([]);
      setAiLoading(false);
      return;
    }

    try {
      const yearKey = normaliseYear(student.year_group);
      const rec = recommendBooklets({
        results:       results,
        masteryList,
        syllabusState: syllabus,
        yearGroup:     yearKey,
        pendingBooklets,
        SYLLABUS:      yearKey ? { [yearKey]: getStudentSyllabusMap(student) } : {},
      });
      setRecommendation(rec);
    } catch (err) {
      setAiError("Could not generate recommendation. " + (err.message || ""));
    }

    setAiLoading(false);
  }

  // ── Syllabus toggle ───────────────────────────────────────────────────────
  async function toggleTopic(topic) {
    const yearKey = normaliseYear(student.year_group);
    const subtopics = yearKey ? getSyllabusDotPoints(yearKey, student.level || "", topic) : [];
    const topicState = getTopicCoverageState(topic, subtopics);
    const newVal = topicState.status !== "complete";

    setSyllabus(prev => ({ ...prev, [topic]: newVal }));
    if (subtopics.length > 0 && subtopicCoverageEnabled) {
      setSubtopicCoverage(prev => ({
        ...prev,
        [topic]: subtopics.reduce((acc, subtopic) => ({ ...acc, [subtopic]: newVal }), {}),
      }));
    }

    await supabase.from("syllabus_coverage").upsert(
      { student_id: student.student_id, topic, covered: newVal, date_covered: newVal ? new Date().toISOString().slice(0,10) : null },
      { onConflict: "student_id,topic" }
    );

    if (subtopics.length > 0 && subtopicCoverageEnabled) {
      const today = new Date().toISOString().slice(0,10);
      const { error } = await supabase.from("syllabus_subtopic_coverage").upsert(
        subtopics.map(subtopic => ({
          student_id: student.student_id,
          topic,
          subtopic,
          covered: newVal,
          date_covered: newVal ? today : null,
        })),
        { onConflict: "student_id,topic,subtopic" }
      );
      if (error) {
        setSubtopicCoverageEnabled(false);
        toast.error("Subtopic coverage was not saved", {
          description: "Run the syllabus_subtopic_coverage migration to enable subtopic checkboxes.",
        });
      }
    }
  }

  function getSubtopicCovered(topic, subtopic) {
    if (subtopicCoverage[topic]?.[subtopic] !== undefined) return !!subtopicCoverage[topic][subtopic];
    return !!syllabus[topic];
  }

  function getTopicCoverageState(topic, subtopics = []) {
    if (!subtopics.length) {
      const complete = !!syllabus[topic];
      return { covered: complete ? 1 : 0, total: 1, status: complete ? "complete" : "empty" };
    }

    const covered = subtopics.filter(subtopic => getSubtopicCovered(topic, subtopic)).length;
    return {
      covered,
      total: subtopics.length,
      status: covered === 0 ? "empty" : covered === subtopics.length ? "complete" : "partial",
    };
  }

  async function toggleSubtopic(topic, subtopic, allSubtopics) {
    if (!subtopicCoverageEnabled) {
      toast.error("Subtopic coverage is not enabled yet", {
        description: "Run supabase/migrations/202605280003_syllabus_subtopic_coverage.sql first.",
      });
      return;
    }

    const current = getSubtopicCovered(topic, subtopic);
    const newVal = !current;
    const today = new Date().toISOString().slice(0,10);
    const nextTopicCoverage = {
      ...(subtopicCoverage[topic] || {}),
      [subtopic]: newVal,
    };
    const nextState = allSubtopics.map(s => nextTopicCoverage[s] ?? !!syllabus[topic]);
    const topicComplete = nextState.length > 0 && nextState.every(Boolean);

    setSubtopicCoverage(prev => ({
      ...prev,
      [topic]: nextTopicCoverage,
    }));
    setSyllabus(prev => ({ ...prev, [topic]: topicComplete }));

    const { error } = await supabase.from("syllabus_subtopic_coverage").upsert(
      {
        student_id: student.student_id,
        topic,
        subtopic,
        covered: newVal,
        date_covered: newVal ? today : null,
      },
      { onConflict: "student_id,topic,subtopic" }
    );
    if (error) {
      setSubtopicCoverageEnabled(false);
      toast.error("Subtopic coverage was not saved", {
        description: "Run the syllabus_subtopic_coverage migration to enable subtopic checkboxes.",
      });
      return;
    }

    await supabase.from("syllabus_coverage").upsert(
      {
        student_id: student.student_id,
        topic,
        covered: topicComplete,
        date_covered: topicComplete ? today : null,
      },
      { onConflict: "student_id,topic" }
    );
  }

  // ── Homework ──────────────────────────────────────────────────────────────
  async function assignHomework() {
    if (!hwTitle.trim()) return;
    setHwSaving(true);
    const { data: { user } } = await supabase.auth.getUser();
    const { data: newHw, error } = await supabase
      .from("homework_assignments")
      .insert({
        tutor_id:     user?.id,
        scope:        "individual",
        student_id:   student.student_id,
        booklet_id:   hwBookletId || null,
        title:        hwTitle.trim(),
        notes:        hwNotes.trim() || null,
        due_date:     hwDue || null,
      })
      .select("*, booklets(name)")
      .single();
    setHwSaving(false);

    if (error || !newHw) {
      console.error("assignHomework failed:", error);
      toast.error("Couldn't assign homework", {
        description: error?.message || "The insert returned no row. Check RLS on homework_assignments.",
      });
      return;
    }

    setHomework(prev => [newHw, ...prev]);
    setHwTitle(""); setHwNotes(""); setHwDue(""); setHwBookletId(""); setHwForm(false);
    toast.success("Homework assigned");
  }

  async function toggleHwComplete(assignmentId) {
    const wasComplete = hwCompletions.has(assignmentId);
    const { error } = wasComplete
      ? await supabase.from("homework_completions").delete()
          .eq("assignment_id", assignmentId).eq("student_id", student.student_id)
      : await supabase.from("homework_completions").insert({
          assignment_id: assignmentId, student_id: student.student_id,
        });
    if (error) {
      console.error("toggleHwComplete failed:", error);
      toast.error(wasComplete ? "Couldn't mark incomplete" : "Couldn't mark complete", {
        description: error.message,
      });
      return;
    }
    setHwCompletions(prev => {
      const s = new Set(prev);
      wasComplete ? s.delete(assignmentId) : s.add(assignmentId);
      return s;
    });
  }

  async function deleteHomework(id) {
    const { error } = await supabase.from("homework_assignments").delete().eq("id", id);
    if (error) {
      console.error("deleteHomework failed:", error);
      toast.error("Couldn't delete homework", { description: error.message });
      return;
    }
    setHomework(prev => prev.filter(h => h.id !== id));
    setHwCompletions(prev => { const s = new Set(prev); s.delete(id); return s; });
    toast.success("Homework removed");
  }

  // ── Derived stats ─────────────────────────────────────────────────────────
  const totalAtt   = results.reduce((a, r) => a + (r.total || 1), 0);
  const totalCor   = results.reduce((a, r) => a + (r.score  || 0), 0);
  const overallPct = totalAtt > 0 ? Math.round(totalCor / totalAtt * 100) : null;
  const mmrBreakdown = calculateMmrBreakdown({
    results,
    qotdAttempts: qotdBonus ? [{ correct: true, mmr_bonus: qotdBonus }] : [],
    schoolEvidence,
  });
  const mmr = mmrBreakdown.total;

  // ── Year-grouped stats for archive tabs ───────────────────────────────────
  // Collect all distinct year_groups present in results, sorted Year 7→12.
  const YEAR_ORDER = ["Year 7","Year 8","Year 9","Year 10","Year 11","Year 12",
                      "Year 11 Extension 1","Year 12 Extension 1","Year 12 Extension 2"];
  const currentYear = student?.year_group || null;

  // Build a map: year_group → { att, cor, byTopic: { topic → { att, cor, subtopics: { sub → {att,cor} } } } }
  const yearStats = {};
  results.forEach(r => {
    const yg = r.year_group || "Unknown year";
    if (!yearStats[yg]) yearStats[yg] = { att: 0, cor: 0, byTopic: {} };
    yearStats[yg].att += r.total || 1;
    yearStats[yg].cor += r.score || 0;
    const topic = r.topic || "Unknown topic";
    if (!yearStats[yg].byTopic[topic]) yearStats[yg].byTopic[topic] = { att: 0, cor: 0, subtopics: {} };
    yearStats[yg].byTopic[topic].att += r.total || 1;
    yearStats[yg].byTopic[topic].cor += r.score || 0;
    const sub = r.subtopic || "General";
    if (!yearStats[yg].byTopic[topic].subtopics[sub])
      yearStats[yg].byTopic[topic].subtopics[sub] = { att: 0, cor: 0 };
    yearStats[yg].byTopic[topic].subtopics[sub].att += r.total || 1;
    yearStats[yg].byTopic[topic].subtopics[sub].cor += r.score || 0;
  });

  // Sort year groups: current year first, then archive years descending
  const allYears = Object.keys(yearStats).sort((a, b) => {
    if (a === currentYear) return -1;
    if (b === currentYear) return 1;
    return YEAR_ORDER.indexOf(b) - YEAR_ORDER.indexOf(a);
  });
  const archiveYears = allYears.filter(y => y !== currentYear && y !== "Unknown year");
  const streak     = calcStreak(results);
  const currentRank = getCurrentRank(mmr, mmrBreakdown);
  const nextRank    = getNextRank(mmr, mmrBreakdown);
  const rankPct     = nextRank ? ((mmr - currentRank.minMMR) / (nextRank.minMMR - currentRank.minMMR)) * 100 : 100;

  const accOverTime = weeklyAccuracy(results);
  const mmrOverTime = weeklyMMR(results);

  // Session grouping
  const GAP_MS = 20 * 60 * 1000;
  const sortedR = [...results].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const sessions = [];
  let curr = null;
  sortedR.forEach(r => {
    const t = new Date(r.created_at).getTime();
    if (!curr || t - curr.lastTime > GAP_MS) {
      curr = { correct: 0, total: 0, date: new Date(r.created_at), topics: new Set(), lastTime: t };
      sessions.push(curr);
    }
    curr.correct += r.score || 0;
    curr.total   += r.total  || 1;
    curr.lastTime = t;
    if (r.topic) curr.topics.add(r.topic);
  });
  const recentSessions = [...sessions].reverse().slice(0, 8);

  // Weak areas
  const subStats = {};
  results.forEach(r => {
    if (!r.subtopic) return;
    if (!subStats[r.subtopic]) subStats[r.subtopic] = { topic: r.topic, correct: 0, total: 0 };
    subStats[r.subtopic].correct += r.score || 0;
    subStats[r.subtopic].total   += r.total  || 1;
  });
  const weakAreas = Object.entries(subStats)
    .filter(([, s]) => s.total >= 3 && s.correct / s.total < 0.60)
    .map(([sub, s]) => ({ sub, ...s, pct: Math.round(s.correct / s.total * 100) }))
    .sort((a, b) => a.pct - b.pct);

  const pctColor = overallPct === null ? "slate" : overallPct >= 70 ? "green" : overallPct >= 50 ? "amber" : "rose";

  // Booklets filtered to this student's year group + level
  const filteredBooklets = allBooklets.filter(bk => matchesStudent(bk, student));

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full text-slate-400 font-medium">
        Loading profile…
      </div>
    );
  }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="bg-slate-50 min-h-full">

      {/* ── Header ── */}
      <div className="bg-white border-b border-slate-200 px-6 py-5 sticky top-0 z-10">
        <div className="max-w-6xl mx-auto flex items-start justify-between gap-4 flex-wrap">
          <div className="flex items-start gap-4">
            <button
              onClick={onBack}
              className="mt-1 flex items-center gap-1.5 text-sm font-bold text-slate-500 hover:text-slate-800 transition-colors shrink-0"
            >
              <ArrowLeft size={16} /> Back
            </button>
            <div>
              <h1 className="text-2xl font-black text-slate-900">{student.full_name}</h1>
              <div className="flex items-center gap-2 mt-1 flex-wrap">
                <span className="text-xs font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">{student.year_group}</span>
                {student.school && <span className="text-xs font-medium text-slate-400">{student.school}</span>}
                {student.session_time && <span className="text-xs font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">{student.session_time}</span>}
                <span className="text-xs font-medium text-slate-300">· {getCodename(student.student_id)}</span>
              </div>
              {student.updated_at && (
                <p className="text-xs text-slate-300 mt-1">
                  Profile updated {relativeTime(student.updated_at)}{profileUpdaterName ? ` by ${profileUpdaterName}` : ""}
                </p>
              )}
            </div>
          </div>

          {/* Send notification + Danger zone */}
          <div className="flex items-center gap-2 flex-wrap justify-end">
            {/* Send notification */}
            {notifOpen ? (
              <div className="bg-white border border-slate-200 rounded-2xl shadow-lg p-4 w-72 space-y-2 z-20">
                <p className="text-xs font-black text-slate-700 mb-1">Send notification to {student.full_name}</p>
                <input
                  value={notifTitle}
                  onChange={e => setNotifTitle(e.target.value)}
                  placeholder="Title (e.g. Don't forget homework!)"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-blue-400 transition-all"
                />
                <textarea
                  value={notifMsg}
                  onChange={e => setNotifMsg(e.target.value)}
                  placeholder="Message (optional)"
                  rows={2}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium resize-none focus:outline-none focus:border-blue-400 transition-all"
                />
                <select
                  value={notifType}
                  onChange={e => setNotifType(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-blue-400 transition-all"
                >
                  <option value="info">ℹ️ Info</option>
                  <option value="homework">📚 Homework</option>
                  <option value="exam">⏰ Exam / test</option>
                  <option value="achievement">🏆 Achievement</option>
                </select>
                <div className="flex gap-2">
                  <button
                    onClick={sendNotification}
                    disabled={notifSending || !notifTitle.trim()}
                    className="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-black rounded-xl transition-all disabled:opacity-50"
                  >
                    {notifSent ? "Sent ✓" : notifSending ? "Sending…" : "Send"}
                  </button>
                  <button
                    onClick={() => { setNotifOpen(false); setNotifTitle(""); setNotifMsg(""); }}
                    className="px-3 py-2 bg-slate-100 text-slate-600 text-xs font-bold rounded-xl hover:bg-slate-200 transition-all"
                  >Cancel</button>
                </div>
              </div>
            ) : (
              <button
                onClick={() => setNotifOpen(true)}
                className="flex items-center gap-1.5 px-4 py-2 border border-blue-200 text-blue-600 text-xs font-black rounded-xl hover:bg-blue-50 transition-all"
              >
                🔔 Notify
              </button>
            )}

            {wipeStage === "confirm" ? (
              <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 px-4 py-2 rounded-xl">
                <AlertTriangle size={14} className="text-rose-500 shrink-0" />
                <span className="text-xs font-bold text-rose-700">Wipe all quiz data? This cannot be undone.</span>
                <button onClick={wipeData}
                  className="px-3 py-1.5 bg-rose-600 text-white rounded-lg text-xs font-black hover:bg-rose-700 transition-all">
                  Yes, wipe
                </button>
                <button onClick={() => setWipeStage(null)}
                  className="px-3 py-1.5 bg-white border border-rose-200 text-rose-600 rounded-lg text-xs font-black hover:bg-rose-50 transition-all">
                  Cancel
                </button>
              </div>
            ) : wipeStage === "wiping" ? (
              <span className="text-xs text-rose-500 font-bold animate-pulse">Wiping…</span>
            ) : (
              <button onClick={() => setWipeStage("confirm")}
                className="flex items-center gap-1.5 px-4 py-2 border border-rose-200 text-rose-600 text-xs font-black rounded-xl hover:bg-rose-50 transition-all">
                <Trash2 size={13} /> Wipe Data
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto p-6">

        {/* ── Stats row ── */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
          <StatCard label="Questions answered" value={totalAtt || "—"} color="blue" icon={<Target size={16} />} />
          <StatCard
            label="Overall accuracy"
            value={overallPct !== null ? `${overallPct}%` : "—"}
            color={pctColor}
            icon={<CheckCircle size={16} />}
          />
          <StatCard label="Current MMR" value={mmr} color="purple" icon={<Zap size={16} />} sub={`${currentRank.title} Rank`} />
          <StatCard label="Topics practised" value={masteryList.length} color="amber" icon={<BookOpen size={16} />} />
          {streak > 0 && (
            <StatCard label={`Day streak`} value={`${streak} 🔥`} color="amber" icon={<Flame size={16} />} />
          )}
        </div>

        {/* ── Tabs ── */}
        <div className="flex flex-wrap gap-1 mb-6 bg-white border border-slate-200 rounded-2xl p-1 w-fit">
          {[
            { id: "overview",     label: "Overview",    icon: <TrendingUp size={14} /> },
            { id: "performance",  label: "Performance", icon: <Star size={14} /> },
            ...(archiveYears.length > 0 ? [{ id: "archive", label: "Archive", icon: <BookOpen size={14} />, badge: archiveYears.length }] : []),
            { id: "booklets",     label: "Booklets",    icon: <BookOpen size={14} /> },
            { id: "syllabus",     label: "Syllabus",    icon: <ClipboardList size={14} /> },
            { id: "homework",     label: "Homework",    icon: <Calendar size={14} />, badge: homework.filter(h => !hwCompletions.has(h.id)).length || null },
            { id: "details",      label: "Details",     icon: <NotebookPen size={14} />, badge: schoolEvidence.filter(r => r.status === "pending").length || null },
          ].map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`relative flex items-center gap-1.5 px-4 py-2.5 rounded-xl font-black text-sm transition-all ${
                tab === t.id ? "bg-blue-600 text-white shadow-sm" : "text-slate-500 hover:text-slate-800"
              }`}>
              {t.icon} {t.label}
              {t.badge ? (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center">
                  {t.badge}
                </span>
              ) : null}
            </button>
          ))}
        </div>

        {/* ══ OVERVIEW TAB ══ */}
        {tab === "overview" && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

            {/* Left 2/3 */}
            <div className="lg:col-span-2 space-y-6">

              {/* Charts */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <h3 className="font-black text-slate-900 text-sm mb-1 flex items-center gap-2">
                    <TrendingUp size={14} className="text-blue-500" /> Accuracy over time
                  </h3>
                  <p className="text-[10px] text-slate-400 font-medium mb-2 uppercase tracking-wide">Weekly % correct</p>
                  <MiniLineChart data={accOverTime} color="#3b82f6" unit="%" />
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <h3 className="font-black text-slate-900 text-sm mb-1 flex items-center gap-2">
                    <Zap size={14} className="text-purple-500" /> MMR over time
                  </h3>
                  <p className="text-[10px] text-slate-400 font-medium mb-2 uppercase tracking-wide">Cumulative rating</p>
                  <MiniLineChart data={mmrOverTime} color="#8b5cf6" />
                </div>
              </div>

              {/* Weak areas */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <h3 className="font-black text-slate-900 text-sm mb-4 flex items-center gap-2">
                  <AlertTriangle size={14} className="text-amber-500" /> Weak Areas
                  {weakAreas.length > 0 && (
                    <span className="ml-auto text-[10px] font-black text-amber-600 bg-amber-50 border border-amber-100 px-2 py-0.5 rounded-full">
                      {weakAreas.length} flagged
                    </span>
                  )}
                </h3>
                {weakAreas.length === 0 ? (
                  <p className="text-sm text-slate-400 font-medium text-center py-4">
                    {results.length === 0 ? "No quiz data yet." : "No weak areas — great work!"}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {weakAreas.map(s => (
                      <div key={s.sub} className="flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex justify-between mb-1">
                            <span className="text-xs font-bold text-slate-800 truncate">{s.sub}</span>
                            <span className="text-xs font-black text-rose-600 ml-2 shrink-0">{s.pct}%</span>
                          </div>
                          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div className={`h-full rounded-full ${s.pct < 40 ? "bg-rose-500" : "bg-amber-400"}`}
                              style={{ width: `${s.pct}%` }} />
                          </div>
                          <p className="text-[10px] text-slate-400 mt-0.5">{s.topic} · {s.correct}/{s.total} correct</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Accuracy by difficulty */}
              {(() => {
                const diffBreak = {};
                results.forEach(r => {
                  const d = r.difficulty || "Unknown";
                  if (!diffBreak[d]) diffBreak[d] = { c: 0, t: 0 };
                  diffBreak[d].c += r.score || 0;
                  diffBreak[d].t += r.total || 1;
                });
                if (Object.keys(diffBreak).length === 0) return null;
                return (
                  <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                    <h3 className="font-black text-slate-900 text-sm mb-4 flex items-center gap-2">
                      <Target size={14} className="text-blue-500" /> Accuracy by difficulty
                    </h3>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      {DIFF_ORDER.filter(d => diffBreak[d]).map(d => {
                        const pct = Math.round(diffBreak[d].c / diffBreak[d].t * 100);
                        const col = pct >= 80 ? "emerald" : pct >= 60 ? "blue" : pct >= 40 ? "amber" : "rose";
                        return (
                          <div key={d} className={`p-3 rounded-xl bg-${col}-50 border border-${col}-100`}>
                            <p className={`text-[10px] font-black uppercase tracking-wider text-${col}-600 mb-0.5`}>{d}</p>
                            <p className={`text-2xl font-black text-${col}-700`}>{pct}%</p>
                            <p className={`text-[10px] font-medium text-${col}-500`}>{diffBreak[d].c}/{diffBreak[d].t}</p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Right 1/3 */}
            <div className="space-y-6">

              {/* MMR card */}
              <div className="pastel-hero-card bg-gradient-to-br from-da-navy to-da-navy-800 rounded-2xl p-5 text-slate-900 shadow-xl relative overflow-hidden">
                <Zap className="absolute -right-3 -bottom-3 w-24 h-24 text-white/5 rotate-12" />
                <p className="text-[10px] font-bold uppercase tracking-widest text-da-gold/70 mb-1">Global Rating</p>
                <div className="text-4xl font-black tracking-tighter mb-1">
                  {mmr} <MmrLabel className="text-base font-bold text-slate-600" />
                </div>
                <div className="w-full bg-white/50 h-1.5 rounded-full mt-3 overflow-hidden">
                  <div className="h-full bg-da-gold rounded-full" style={{ width: `${rankPct}%` }} />
                </div>
                <div className="flex justify-between mt-1.5">
                  <span className="text-xs font-bold text-da-gold/80">{currentRank.title} (Lvl {currentRank.level})</span>
                  <span className="text-xs text-slate-600 font-bold">{nextRank?.title || "Max"}</span>
                </div>
              </div>

              {/* Recent sessions */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <h3 className="font-black text-slate-900 text-xs uppercase tracking-widest mb-4 flex items-center gap-2 text-slate-400">
                  <History size={13} /> Recent Sessions
                </h3>
                {recentSessions.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-4 font-medium">No sessions yet</p>
                ) : (
                  <div className="space-y-2.5">
                    {recentSessions.map((sess, i) => {
                      const pct = Math.round(sess.correct / sess.total * 100);
                      return (
                        <div key={i} className="flex items-center gap-2.5">
                          <div className={`w-9 h-9 rounded-lg flex items-center justify-center font-black text-xs border shrink-0 ${
                            pct >= 70 ? "bg-emerald-50 border-emerald-200 text-emerald-700" :
                            pct >= 50 ? "bg-amber-50 border-amber-200 text-amber-700" :
                                        "bg-rose-50 border-rose-200 text-rose-700"
                          }`}>{pct}%</div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold text-slate-800 truncate">
                              {[...sess.topics].join(", ") || "Quiz"}
                            </p>
                            <p className="text-[10px] text-slate-400 font-medium">
                              {sess.date.toLocaleDateString("en-AU")} · {sess.total}q
                            </p>
                          </div>
                          <span className="text-xs font-black text-slate-500 shrink-0">{sess.correct}/{sess.total}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>


            </div>
          </div>
        )}

        {/* ══ MASTERY TAB ══ */}
        {tab === "performance" && (
          <div className="space-y-4">
            {/* Internal toggle */}
            <div className="flex bg-slate-100 rounded-2xl p-1 gap-1 w-full sm:w-fit">
              {[["year", currentYear ? `${currentYear} Topics` : "By Year"], ["mastery", "All Mastery"]].map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setPerfView(id)}
                  className={`flex-1 sm:flex-none whitespace-nowrap px-4 py-2 rounded-xl font-black text-sm transition-all ${
                    perfView === id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* ── Year Topics view ── */}
            {perfView === "year" && (() => {
              const yg = currentYear;
              const ys = yg ? yearStats[yg] : null;
              const overallAcc = ys && ys.att > 0 ? Math.round(ys.cor / ys.att * 100) : null;
              const topics = ys ? Object.entries(ys.byTopic).sort((a, b) => a[0].localeCompare(b[0])) : [];
              const toggleTopic = (key) => setExpandedTopics(prev => ({ ...prev, [key]: !prev[key] }));
              return (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-4">
                    <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm text-center">
                      <p className="text-2xl font-black text-slate-900">{ys ? ys.att : 0}</p>
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-0.5">Questions</p>
                    </div>
                    <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm text-center">
                      <p className={`text-2xl font-black ${overallAcc === null ? "text-slate-300" : overallAcc >= 70 ? "text-emerald-600" : overallAcc >= 50 ? "text-amber-600" : "text-rose-600"}`}>
                        {overallAcc !== null ? `${overallAcc}%` : "—"}
                      </p>
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-0.5">Accuracy</p>
                    </div>
                    <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm text-center">
                      <p className="text-2xl font-black text-slate-900">{topics.length}</p>
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-0.5">Topics</p>
                    </div>
                  </div>
                  {topics.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-sm">
                      <ClipboardList size={36} className="mx-auto text-slate-200 mb-3" />
                      <p className="font-black text-slate-400 text-base">No results for {yg || "this year"} yet</p>
                      <p className="text-xs text-slate-400 font-medium mt-1">Results are stamped with the student's year group when questions are answered.</p>
                    </div>
                  ) : (
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                      <div className="px-5 py-3 border-b border-slate-100 bg-slate-50">
                        <p className="text-xs font-black text-slate-500 uppercase tracking-widest">{yg} — Topic Breakdown</p>
                      </div>
                      <div className="divide-y divide-slate-100">
                        {topics.map(([topic, ts]) => {
                          const topicAcc = ts.att > 0 ? Math.round(ts.cor / ts.att * 100) : null;
                          const isExpanded = expandedTopics[`yv-${topic}`];
                          const subtopics = Object.entries(ts.subtopics).sort((a, b) => a[0].localeCompare(b[0]));
                          const isWeak = topicAcc !== null && topicAcc < 60;
                          return (
                            <div key={topic}>
                              <button onClick={() => toggleTopic(`yv-${topic}`)} className="w-full flex items-center gap-3 px-5 py-3.5 hover:bg-slate-50 transition-colors text-left">
                                <div className={`w-1.5 h-6 rounded-full shrink-0 ${topicAcc === null ? "bg-slate-200" : topicAcc >= 70 ? "bg-emerald-400" : topicAcc >= 50 ? "bg-amber-400" : "bg-rose-400"}`} />
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <p className="font-black text-slate-900 text-sm">{topic}</p>
                                    {isWeak && <span className="text-[9px] font-black bg-rose-100 text-rose-600 px-1.5 py-0.5 rounded-full uppercase tracking-wider">Needs work</span>}
                                  </div>
                                  <p className="text-[10px] text-slate-400 font-medium mt-0.5">{ts.att} question{ts.att !== 1 ? "s" : ""} · {subtopics.length} subtopic{subtopics.length !== 1 ? "s" : ""}</p>
                                </div>
                                <div className="flex items-center gap-3 shrink-0">
                                  {topicAcc !== null && (
                                    <div className="flex items-center gap-2">
                                      <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden hidden sm:block">
                                        <div className={`h-full rounded-full ${topicAcc >= 70 ? "bg-emerald-400" : topicAcc >= 50 ? "bg-amber-400" : "bg-rose-400"}`} style={{ width: `${topicAcc}%` }} />
                                      </div>
                                      <span className={`text-sm font-black ${topicAcc >= 70 ? "text-emerald-600" : topicAcc >= 50 ? "text-amber-600" : "text-rose-600"}`}>{topicAcc}%</span>
                                    </div>
                                  )}
                                  <ChevronDown size={14} className={`text-slate-400 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                                </div>
                              </button>
                              {isExpanded && (
                                <div className="bg-slate-50 border-t border-slate-100 divide-y divide-slate-100">
                                  {subtopics.map(([sub, ss]) => {
                                    const subAcc = ss.att > 0 ? Math.round(ss.cor / ss.att * 100) : null;
                                    return (
                                      <div key={sub} className="flex items-center gap-3 px-8 py-2.5">
                                        <div className={`w-1 h-4 rounded-full shrink-0 ${subAcc === null ? "bg-slate-200" : subAcc >= 70 ? "bg-emerald-300" : subAcc >= 50 ? "bg-amber-300" : "bg-rose-300"}`} />
                                        <p className="flex-1 text-xs font-bold text-slate-700 min-w-0 truncate">{sub}</p>
                                        <span className="text-[10px] text-slate-400 font-medium">{ss.att}q</span>
                                        {subAcc !== null
                                          ? <span className={`text-xs font-black w-10 text-right ${subAcc >= 70 ? "text-emerald-600" : subAcc >= 50 ? "text-amber-600" : "text-rose-600"}`}>{subAcc}%</span>
                                          : <span className="text-xs text-slate-300 font-bold w-10 text-right">—</span>
                                        }
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* ── All Mastery view ── */}
            {perfView === "mastery" && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            {masteryList.length === 0 ? (
              <div className="text-center py-20">
                <Star size={40} className="mx-auto text-slate-200 mb-4" />
                <p className="font-black text-slate-400 text-lg">No mastery data yet</p>
                <p className="text-sm text-slate-400 font-medium mt-1">Complete some quizzes to populate this view.</p>
              </div>
            ) : (
              <>
                <div className="px-6 py-4 border-b border-slate-100 bg-slate-50">
                  <p className="text-xs font-black text-slate-500 uppercase tracking-widest">
                    {masteryList.length} subtopics tracked
                  </p>
                </div>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-100">
                      <th className="text-left px-5 py-3 text-[10px] font-black uppercase tracking-widest text-slate-400">Subtopic</th>
                      <th className="text-left px-4 py-3 text-[10px] font-black uppercase tracking-widest text-slate-400 hidden md:table-cell">Topic</th>
                      <th className="text-left px-4 py-3 text-[10px] font-black uppercase tracking-widest text-slate-400">Level</th>
                      <th className="text-right px-4 py-3 text-[10px] font-black uppercase tracking-widest text-slate-400">Attempts</th>
                      <th className="text-right px-5 py-3 text-[10px] font-black uppercase tracking-widest text-slate-400">Accuracy</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {masteryList.map(m => {
                      const acc = m.attempted_count > 0 ? Math.round(m.correct_count / m.attempted_count * 100) : null;
                      const prereqs = SKILL_PREREQS[m.subtopic] || [];
                      const masteryMap = {};
                      masteryList.forEach(x => { masteryMap[x.subtopic] = x.mastery_level; });
                      const weakPrereqs = prereqs.filter(p => !masteryMap[p] || masteryMap[p] === "Novice");
                      const showAlert = m.mastery_level === "Novice" && weakPrereqs.length > 0;

                      return (
                        <tr key={m.id} className={`transition-colors ${showAlert ? "bg-amber-50/40" : "hover:bg-slate-50"}`}>
                          <td className="px-5 py-3.5">
                            <p className="font-bold text-slate-900">{m.subtopic}</p>
                            {showAlert && (
                              <p className="text-[10px] text-amber-600 font-bold mt-0.5 flex items-center gap-1">
                                <AlertTriangle size={9} /> Needs: {weakPrereqs.join(", ")}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-slate-500 font-medium hidden md:table-cell text-xs">{m.topic}</td>
                          <td className="px-4 py-3.5">
                            <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full border ${
                              m.mastery_level === "Master"     ? "bg-amber-100 border-amber-200 text-amber-700"   :
                              m.mastery_level === "Scholar"    ? "bg-purple-100 border-purple-200 text-purple-700" :
                              m.mastery_level === "Apprentice" ? "bg-blue-100 border-blue-200 text-blue-700"      :
                              "bg-slate-100 border-slate-200 text-slate-500"
                            }`}>{m.mastery_level}</span>
                          </td>
                          <td className="px-4 py-3.5 text-right font-bold text-slate-500 text-sm">{m.attempted_count}</td>
                          <td className="px-5 py-3.5 text-right">
                            {acc !== null ? (
                              <div className="flex items-center justify-end gap-2">
                                <div className="w-14 h-1.5 bg-slate-100 rounded-full overflow-hidden hidden sm:block">
                                  <div className={`h-full rounded-full ${acc >= 70 ? "bg-emerald-500" : acc >= 50 ? "bg-amber-400" : "bg-rose-500"}`}
                                    style={{ width: `${acc}%` }} />
                                </div>
                                <span className={`font-black text-sm ${acc >= 70 ? "text-emerald-600" : acc >= 50 ? "text-amber-600" : "text-rose-600"}`}>
                                  {acc}%
                                </span>
                              </div>
                            ) : <span className="text-slate-300 font-bold text-xs">—</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </>
            )}
            </div>
            )}
          </div>
        )}

        {/* ══ BOOKLETS TAB ══ */}
        {tab === "booklets" && (
          <div className="space-y-6">

            {/* ── Booklet Recommendation panel ── */}
            <div className="bg-gradient-to-br from-violet-50 to-blue-50 border border-violet-100 rounded-2xl p-6">
              <div className="flex items-start justify-between gap-4 mb-4">
                <div>
                  <h3 className="font-black text-violet-900 text-base flex items-center gap-2">
                    <Sparkles size={16} className="text-violet-500" /> Booklet Recommendation
                  </h3>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    Based on syllabus order, quiz accuracy &amp; difficulty
                  </p>
                </div>
                <button
                  onClick={getAISuggestion}
                  disabled={aiLoading || filteredBooklets.filter(b => !doneIds.has(b.id)).length === 0}
                  className="flex items-center gap-2 px-5 py-2.5 bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white font-black text-sm rounded-xl transition-all shadow-md shadow-violet-200 shrink-0"
                >
                  {aiLoading
                    ? <><RefreshCw size={14} className="animate-spin" /> Analysing…</>
                    : <><Sparkles size={14} /> Get Recommendation</>}
                </button>
              </div>

              {/* Error */}
              {aiError && (
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 flex items-center gap-2 text-xs text-rose-700 font-bold">
                  <X size={13} /> {aiError}
                </div>
              )}

              {/* All booklets completed */}
              {aiSuggestion !== null && aiSuggestion.length === 0 && !recommendation && (
                <p className="text-sm text-slate-400 font-medium">All booklets have been completed! Add more to the library.</p>
              )}

              {/* ── Two recommendation cards ── */}
              {recommendation && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">

                  {/* Card 1 — More Practice (same topic, adjusted difficulty) */}
                  {(() => {
                    const s = recommendation.morePractice;
                    if (!s) {
                      return (
                        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col gap-2">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-[10px] font-black uppercase tracking-widest text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">📚 Keep Practising</span>
                          </div>
                          <p className="text-xs text-slate-400 font-medium">
                            {recommendation.currentTopic
                              ? `No pending booklet found for "${recommendation.currentTopic}" yet.`
                              : "No recent quiz data — complete some questions first."}
                          </p>
                        </div>
                      );
                    }
                    const bk = s.booklet;
                    const accPct = s.accuracy !== null ? Math.round(s.accuracy * 100) : null;
                    return (
                      <div className="bg-white rounded-xl border border-blue-100 p-4 flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-[10px] font-black uppercase tracking-widest text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">📚 Keep Practising</span>
                          {accPct !== null && (
                            <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                              accPct >= 75 ? "bg-emerald-50 text-emerald-700"
                              : accPct >= 50 ? "bg-amber-50 text-amber-700"
                              : "bg-rose-50 text-rose-700"
                            }`}>{accPct}% accuracy</span>
                          )}
                        </div>
                        <div className="flex items-start gap-2">
                          <div className="flex-1 min-w-0">
                            <p className="font-black text-slate-900 text-sm leading-snug">{bk.name}</p>
                            <div className="flex gap-0.5 mt-1">
                              {[1,2,3,4,5].map(i => (
                                <Star key={i} size={11} className={i <= bk.difficulty ? "text-amber-400 fill-amber-400" : "text-slate-200 fill-slate-200"} />
                              ))}
                              <span className="text-[10px] text-slate-400 ml-1 font-bold">
                                {s.targetDiff > (bk.difficulty - 1) && s.targetDiff < (bk.difficulty + 1) ? "" : s.targetDiff > bk.difficulty ? "↑ harder" : "↓ easier"}
                              </span>
                            </div>
                          </div>
                          {bk.file_url && (
                            <button onClick={() => openPdf(bk.file_url)}
                              className="shrink-0 p-2 bg-blue-50 text-blue-600 rounded-lg hover:bg-blue-100 transition-all" title="Open PDF">
                              <ExternalLink size={13} />
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 font-medium leading-relaxed">{s.reason}</p>
                      </div>
                    );
                  })()}

                  {/* Card 2 — Next Topic (next in syllabus) */}
                  {(() => {
                    const s = recommendation.nextTopic;
                    if (!s) {
                      return (
                        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col gap-2">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-[10px] font-black uppercase tracking-widest text-violet-600 bg-violet-50 px-2 py-0.5 rounded-full">➡ Move On</span>
                          </div>
                          <p className="text-xs text-slate-400 font-medium">
                            {recommendation.nextSyllabusTopic
                              ? `Next topic is "${recommendation.nextSyllabusTopic}" but no matching booklet found in the library yet.`
                              : "All syllabus topics covered — nothing left to suggest!"}
                          </p>
                        </div>
                      );
                    }
                    const bk = s.booklet;
                    return (
                      <div className="bg-white rounded-xl border border-violet-100 p-4 flex flex-col gap-2">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-[10px] font-black uppercase tracking-widest text-violet-600 bg-violet-50 px-2 py-0.5 rounded-full">➡ Move On</span>
                          <span className="text-[10px] font-bold text-slate-400 truncate">{s.targetTopic}</span>
                        </div>
                        <div className="flex items-start gap-2">
                          <div className="flex-1 min-w-0">
                            <p className="font-black text-slate-900 text-sm leading-snug">{bk.name}</p>
                            <div className="flex gap-0.5 mt-1">
                              {[1,2,3,4,5].map(i => (
                                <Star key={i} size={11} className={i <= bk.difficulty ? "text-amber-400 fill-amber-400" : "text-slate-200 fill-slate-200"} />
                              ))}
                            </div>
                          </div>
                          {bk.file_url && (
                            <button onClick={() => openPdf(bk.file_url)}
                              className="shrink-0 p-2 bg-violet-50 text-violet-600 rounded-lg hover:bg-violet-100 transition-all" title="Open PDF">
                              <ExternalLink size={13} />
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 font-medium leading-relaxed">{s.reason}</p>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>

            {/* All booklets list — grouped by topic */}
            {filteredBooklets.length === 0 ? (
              <div className="text-center py-16 bg-white rounded-2xl border border-dashed border-slate-200">
                <BookOpen size={36} className="mx-auto text-slate-200 mb-3" />
                <p className="font-black text-slate-400">
                  {allBooklets.length === 0 ? "No booklets in library yet" : "No booklets match this student's year group"}
                </p>
                <p className="text-sm text-slate-400 font-medium mt-1">
                  {allBooklets.length === 0
                    ? "Add booklets in the Booklets section of the main menu."
                    : `Upload booklets for ${student.year_group}${student.level ? ` (${student.level})` : ""} in the Booklets section.`}
                </p>
              </div>
            ) : (() => {
              // Group booklets by topic, sorted by difficulty within each group
              const topicMap = new Map();
              [...filteredBooklets]
                .sort((a, b) => (a.difficulty || 3) - (b.difficulty || 3))
                .forEach(bk => {
                  const topic = extractBookletTopic(bk);
                  if (!topicMap.has(topic)) topicMap.set(topic, []);
                  topicMap.get(topic).push(bk);
                });
              const topicGroups = [...topicMap.entries()].sort(([a], [b]) => a.localeCompare(b));

              return (
                <div className="space-y-2">
                  {/* Summary header */}
                  <div className="px-4 py-2 bg-white rounded-xl border border-slate-200 flex items-center justify-between">
                    <p className="text-xs font-black text-slate-500 uppercase tracking-widest">All Booklets</p>
                    <p className="text-xs text-slate-400 font-medium">
                      {filteredBooklets.filter(b => doneIds.has(b.id)).length} of {filteredBooklets.length} completed
                    </p>
                  </div>

                  {topicGroups.map(([topic, booklets]) => {
                    const isCollapsed = collapsedTopics.has(topic);
                    const doneCount = booklets.filter(b => doneIds.has(b.id)).length;
                    const allDone = doneCount === booklets.length;

                    return (
                      <div key={topic} className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                        {/* Topic header — clickable to expand/collapse */}
                        <button
                          onClick={() => setCollapsedTopics(prev => {
                            const next = new Set(prev);
                            next.has(topic) ? next.delete(topic) : next.add(topic);
                            return next;
                          })}
                          className="w-full flex items-center justify-between px-5 py-3 bg-slate-50 hover:bg-slate-100 transition-colors border-b border-slate-100"
                        >
                          <div className="flex items-center gap-2">
                            <ChevronDown
                              size={14}
                              className={`text-slate-400 transition-transform ${isCollapsed ? "-rotate-90" : ""}`}
                            />
                            <span className="font-black text-sm text-slate-800">{topic}</span>
                            {allDone && (
                              <span className="text-[10px] font-black text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded-full">All done</span>
                            )}
                          </div>
                          <span className="text-xs text-slate-400 font-medium shrink-0">
                            {doneCount}/{booklets.length}
                          </span>
                        </button>

                        {/* Booklet rows */}
                        {!isCollapsed && (
                          <div className="divide-y divide-slate-50">
                            {booklets.map(bk => {
                              const done = doneIds.has(bk.id);
                              const doneEntry = studentBooklets.find(x => x.booklet_id === bk.id);
                              return (
                                <div key={bk.id}
                                  className={`flex items-center gap-4 px-5 py-4 transition-colors ${done ? "bg-emerald-50/30" : "hover:bg-slate-50"}`}
                                >
                                  {/* Checkbox */}
                                  <button onClick={() => toggleBooklet(bk.id)}
                                    className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition-all ${
                                      done ? "bg-emerald-500 border-emerald-500 text-white" : "border-slate-300 hover:border-emerald-400"
                                    }`}>
                                    {done && <CheckCircle size={14} />}
                                  </button>

                                  {/* Info */}
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 mb-0.5">
                                      <p className={`font-bold text-sm ${done ? "text-slate-400 line-through" : "text-slate-900"}`}>
                                        {bk.name}
                                      </p>
                                      {bk.year_group && (
                                        <span className="text-[10px] font-black text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded-full">{bk.year_group}</span>
                                      )}
                                    </div>
                                    <DiffStars n={bk.difficulty} />
                                    {done && doneEntry?.completed_at && (
                                      <p className="text-[10px] text-emerald-600 font-bold mt-0.5">
                                        ✓ Completed {new Date(doneEntry.completed_at).toLocaleDateString("en-AU")}
                                      </p>
                                    )}
                                  </div>

                                  {/* PDF link */}
                                  {bk.file_url && (
                                    <button onClick={() => openPdf(bk.file_url)}
                                      className="shrink-0 flex items-center gap-1 px-3 py-1.5 bg-slate-100 text-slate-600 rounded-lg hover:bg-blue-50 hover:text-blue-600 text-xs font-bold transition-all">
                                      <ExternalLink size={12} /> Open
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        )}

        {/* ══ SYLLABUS TAB ══ */}
        {tab === "syllabus" && (() => {
          const yearKey = normaliseYear(student.year_group);
          const topics  = getStudentSyllabusMap(student);
          if (!topics) {
            return (
              <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center shadow-sm">
                <ClipboardList size={40} className="mx-auto text-slate-200 mb-4" />
                <p className="font-black text-slate-400 text-lg">No syllabus available</p>
                <p className="text-sm text-slate-400 font-medium mt-1">
                  Set the student's year group to a Year 7–12 value to see their topic checklist.
                </p>
              </div>
            );
          }
          const allTopics  = Object.values(topics).flat();
          if (allTopics.length === 0) {
            return (
              <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center shadow-sm">
                <ClipboardList size={40} className="mx-auto text-slate-200 mb-4" />
                <p className="font-black text-slate-400 text-lg">No syllabus available</p>
                <p className="text-sm text-slate-400 font-medium mt-1">
                  Check the student's year group and course level.
                </p>
              </div>
            );
          }
          const coverageRows = allTopics.map(topic => {
            const dotPoints = getSyllabusDotPoints(yearKey, student.level || "", topic);
            return getTopicCoverageState(topic, dotPoints);
          });
          const doneCnt = coverageRows.reduce((sum, state) => sum + state.covered, 0);
          const totalCnt = coverageRows.reduce((sum, state) => sum + state.total, 0);
          const pct = totalCnt > 0 ? Math.round(doneCnt / totalCnt * 100) : 0;
          return (
            <div className="space-y-4">
              {/* Progress bar */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-black text-slate-900 text-sm">{yearKey} Curriculum Coverage</h3>
                  <span className="text-sm font-black text-blue-600">{doneCnt}/{totalCnt} subtopics</span>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full bg-blue-500 rounded-full transition-all" style={{ width: `${pct}%` }} />
                </div>
                <p className="text-xs text-slate-400 font-medium mt-1.5">{pct}% complete</p>
              </div>
              {/* Topic areas */}
              {Object.entries(topics).map(([area, items]) => (
                <div key={area} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
                    <h4 className="font-black text-slate-700 text-sm">{area}</h4>
                    {(() => {
                      const areaStates = items.map(topic => {
                        const dotPoints = getSyllabusDotPoints(yearKey, student.level || "", topic);
                        return getTopicCoverageState(topic, dotPoints);
                      });
                      const areaDone = areaStates.reduce((sum, state) => sum + state.covered, 0);
                      const areaTotal = areaStates.reduce((sum, state) => sum + state.total, 0);
                      return (
                        <span className="text-[10px] font-black text-slate-400">
                          {areaDone}/{areaTotal}
                        </span>
                      );
                    })()}
                  </div>
                  <div className="p-3 space-y-2">
                    {items.map(topic => {
                      const detailKey = `syllabus-${yearKey}-${student.level || "all"}-${topic}`;
                      const isOpen = !!expandedTopics[detailKey];
                      const badge = syllabusBadgeLabel(student, topic);
                      const meta = getSyllabusTopicMeta(yearKey, student.level || "", topic);
                      const dotPoints = getSyllabusDotPoints(yearKey, student.level || "", topic);
                      const topicState = getTopicCoverageState(topic, dotPoints);
                      const done = topicState.status === "complete";
                      const partial = topicState.status === "partial";
                      const topicPalette = syllabusPaletteFor(syllabusPaletteSeed, topic);
                      return (
                        <div
                          key={topic}
                          className={`rounded-xl border transition-all ${
                            done ? "" : partial ? "bg-blue-50/40 border-blue-200" : "bg-white border-slate-200"
                          }`}
                          style={done ? { backgroundColor: topicPalette.bgSoft, borderColor: topicPalette.border } : undefined}
                        >
                          <div className="flex items-center gap-2 px-3 py-2.5">
                            <button
                              onClick={() => toggleTopic(topic)}
                              className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 transition-all ${
                                done ? "" : partial ? "bg-blue-500 border-blue-500" : "border-slate-300 hover:border-blue-400"
                              }`}
                              style={done ? { backgroundColor: topicPalette.check, borderColor: topicPalette.check } : undefined}
                              title={done ? "Clear all subtopics" : "Mark all subtopics covered"}
                            >
                              {done && <CheckCircle size={13} className="text-white fill-white" />}
                              {partial && <span className="w-2.5 h-0.5 bg-white rounded-full" />}
                            </button>
                            <button
                              onClick={() => setExpandedTopics(prev => ({ ...prev, [detailKey]: !prev[detailKey] }))}
                              className="flex-1 min-w-0 flex items-center justify-between gap-3 text-left"
                            >
                              <span className="min-w-0">
                                <span
                                  className={`block font-black text-sm leading-snug ${done ? "" : "text-slate-800"}`}
                                  style={done ? { color: topicPalette.ink } : undefined}
                                >
                                  {topic}
                                </span>
                                {meta.aliases.length > 0 && (
                                  <span className="block text-[10px] text-slate-400 font-bold truncate mt-0.5">
                                    Also known as: {meta.aliases.slice(0, 3).join(", ")}
                                  </span>
                                )}
                                <span className="block text-[10px] text-slate-400 font-black mt-0.5">
                                  {topicState.covered}/{topicState.total} subtopic{topicState.total === 1 ? "" : "s"} covered
                                </span>
                              </span>
                              <span className="flex items-center gap-2 shrink-0">
                                {badge && (
                                  <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                                    badge === "Core" || badge.startsWith("Standard")
                                      ? "bg-blue-50 text-blue-700 border-blue-100"
                                      : badge === "Path"
                                        ? "bg-violet-50 text-violet-700 border-violet-100"
                                        : "bg-slate-50 text-slate-600 border-slate-200"
                                  }`}>
                                    {badge}
                                  </span>
                                )}
                                <ChevronDown size={15} className={`text-slate-400 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                              </span>
                            </button>
                          </div>
                          {isOpen && (
                            <div className="px-11 pb-4 pt-1 border-t border-slate-100">
                              {meta.aliases.length > 0 && (
                                <div className="mb-3">
                                  <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">Common names</p>
                                  <div className="flex flex-wrap gap-1.5">
                                    {meta.aliases.map(alias => (
                                      <span key={alias} className="text-[10px] font-bold text-slate-600 bg-slate-100 border border-slate-200 rounded-full px-2 py-1">
                                        {alias}
                                      </span>
                                    ))}
                                  </div>
                                </div>
                              )}
                              <div>
                                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">Includes</p>
                                {dotPoints.length > 0 ? (
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-1.5">
                                    {dotPoints.map((point, pointIndex) => {
                                      const pointDone = getSubtopicCovered(topic, point);
                                      const pointPalette = syllabusPaletteFor(syllabusPaletteSeed, `${topic}-${point}`, pointIndex);
                                      return (
                                        <button
                                          key={point}
                                          onClick={() => toggleSubtopic(topic, point, dotPoints)}
                                          className={`flex items-start gap-2 text-left text-xs font-medium leading-snug rounded-lg px-2 py-1.5 border transition-all ${
                                            pointDone
                                              ? ""
                                              : "bg-white border-slate-100 text-slate-600 hover:border-blue-200 hover:bg-blue-50"
                                          }`}
                                          style={pointDone ? {
                                            backgroundColor: pointPalette.bgSoft,
                                            borderColor: pointPalette.border,
                                            color: pointPalette.ink,
                                          } : undefined}
                                        >
                                          <span
                                            className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                                              pointDone ? "" : "border-slate-300"
                                            }`}
                                            style={pointDone ? {
                                              backgroundColor: pointPalette.check,
                                              borderColor: pointPalette.check,
                                            } : undefined}
                                          >
                                            {pointDone && <CheckCircle size={10} className="text-white fill-white" />}
                                          </span>
                                          <span>{point}</span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <p className="text-xs text-slate-400 font-medium">No dot points listed yet.</p>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          );
        })()}

        {/* ══ HOMEWORK TAB ══ */}
        {tab === "homework" && (
          <div className="space-y-4">

            {/* Assign form */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-black text-slate-900 text-sm flex items-center gap-2">
                  <Calendar size={15} className="text-blue-500" /> Homework Assignments
                </h3>
                <button
                  onClick={() => setHwForm(f => !f)}
                  className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-black text-xs rounded-xl transition-all"
                >
                  <Plus size={13} /> Assign
                </button>
              </div>

              {hwForm && (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 mb-4 space-y-3">
                  <input
                    value={hwTitle}
                    onChange={e => setHwTitle(e.target.value)}
                    placeholder="Title (e.g. Fractions worksheet)"
                    className="w-full px-4 py-2.5 border border-slate-200 bg-white rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-300"
                  />
                  <textarea
                    value={hwNotes}
                    onChange={e => setHwNotes(e.target.value)}
                    placeholder="Notes (e.g. Pages 5–10, Exercise B only)"
                    rows={2}
                    className="w-full px-4 py-2.5 border border-slate-200 bg-white rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-300 resize-none"
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1 block">Due date (optional)</label>
                      <input
                        type="date"
                        value={hwDue}
                        onChange={e => setHwDue(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-200 bg-white rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-300"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1 block">Link booklet (optional)</label>
                      <select
                        value={hwBookletId}
                        onChange={e => setHwBookletId(e.target.value)}
                        className="w-full px-3 py-2 border border-slate-200 bg-white rounded-xl text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-300"
                      >
                        <option value="">No booklet</option>
                        {allBooklets.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={assignHomework}
                      disabled={!hwTitle.trim() || hwSaving}
                      className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-black text-sm rounded-xl transition-all"
                    >
                      {hwSaving ? "Saving…" : "Assign homework"}
                    </button>
                    <button
                      onClick={() => setHwForm(false)}
                      className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 font-black text-sm rounded-xl transition-all"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Assignment list */}
              {homework.length === 0 ? (
                <div className="text-center py-8 text-sm text-slate-400 font-medium">
                  No homework assigned yet. Use the Assign button above.
                </div>
              ) : (
                <div className="space-y-2">
                  {homework.map(h => {
                    const done = hwCompletions.has(h.id);
                    const bookletName = h.booklets?.title || null;
                    const isClass = h.scope === "class";
                    return (
                      <div key={h.id} className={`flex items-start gap-3 p-4 rounded-2xl border transition-all ${
                        done ? "bg-emerald-50 border-emerald-200" : "bg-white border-slate-200"
                      }`}>
                        <button
                          onClick={() => toggleHwComplete(h.id)}
                          className={`mt-0.5 w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-all ${
                            done ? "bg-emerald-500 border-emerald-500" : "border-slate-300 hover:border-emerald-400"
                          }`}
                        >
                          {done && <CheckCircle size={12} className="text-white fill-white" />}
                        </button>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className={`font-black text-sm ${done ? "line-through text-slate-400" : "text-slate-900"}`}>
                              {h.title}
                            </p>
                            {isClass && (
                              <span className="text-[10px] font-black bg-violet-100 text-violet-700 px-2 py-0.5 rounded-full">Class-wide</span>
                            )}
                            {bookletName && (
                              <span className="text-[10px] font-bold bg-blue-50 text-blue-600 px-2 py-0.5 rounded-full flex items-center gap-1">
                                <BookOpen size={9} /> {bookletName}
                              </span>
                            )}
                          </div>
                          {h.notes && <p className="text-xs text-slate-500 font-medium mt-0.5">{h.notes}</p>}
                          <div className="flex items-center gap-3 mt-1">
                            {h.due_date && (
                              <span className={`text-[10px] font-bold ${
                                !done && new Date(h.due_date) < new Date() ? "text-rose-600" : "text-slate-400"
                              }`}>
                                Due {new Date(h.due_date).toLocaleDateString("en-AU")}
                              </span>
                            )}
                            <span className="text-[10px] text-slate-300 font-medium">
                              Set {new Date(h.created_at).toLocaleDateString("en-AU")}
                            </span>
                          </div>
                        </div>
                        <button
                          onClick={() => deleteHomework(h.id)}
                          className="shrink-0 p-1.5 rounded-lg text-slate-300 hover:text-rose-500 hover:bg-rose-50 transition-all"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ══ YEAR VIEW TAB ══ */}
        {/* Results moved into Details tab */}

        {tab === "__legacy_yearview" && (() => {
          // yearview is now embedded inside the Performance tab — kept as dead branch
          const yg = currentYear;
          const ys = yg ? yearStats[yg] : null;
          const overallAcc = ys && ys.att > 0 ? Math.round(ys.cor / ys.att * 100) : null;
          const topics = ys ? Object.entries(ys.byTopic).sort((a, b) => a[0].localeCompare(b[0])) : [];

          const toggleTopic = (key) =>
            setExpandedTopics(prev => ({ ...prev, [key]: !prev[key] }));

          return (
            <div className="space-y-4">
              {/* Header stats */}
              <div className="grid grid-cols-3 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm text-center">
                  <p className="text-2xl font-black text-slate-900">{ys ? ys.att : 0}</p>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-0.5">Questions</p>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm text-center">
                  <p className={`text-2xl font-black ${overallAcc === null ? "text-slate-300" : overallAcc >= 70 ? "text-emerald-600" : overallAcc >= 50 ? "text-amber-600" : "text-rose-600"}`}>
                    {overallAcc !== null ? `${overallAcc}%` : "—"}
                  </p>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-0.5">Accuracy</p>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm text-center">
                  <p className="text-2xl font-black text-slate-900">{topics.length}</p>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-0.5">Topics</p>
                </div>
              </div>

              {topics.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-sm">
                  <ClipboardList size={36} className="mx-auto text-slate-200 mb-3" />
                  <p className="font-black text-slate-400 text-base">No results for {yg || "this year"} yet</p>
                  <p className="text-xs text-slate-400 font-medium mt-1">
                    Results are stamped with the student's year group when questions are answered.
                  </p>
                </div>
              ) : (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="px-5 py-3 border-b border-slate-100 bg-slate-50">
                    <p className="text-xs font-black text-slate-500 uppercase tracking-widest">
                      {yg} — Topic Breakdown
                    </p>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {topics.map(([topic, ts]) => {
                      const topicAcc = ts.att > 0 ? Math.round(ts.cor / ts.att * 100) : null;
                      const isExpanded = expandedTopics[`yv-${topic}`];
                      const subtopics = Object.entries(ts.subtopics).sort((a, b) => a[0].localeCompare(b[0]));
                      const isWeak = topicAcc !== null && topicAcc < 60;
                      return (
                        <div key={topic}>
                          <button
                            onClick={() => toggleTopic(`yv-${topic}`)}
                            className="w-full flex items-center gap-3 px-5 py-3.5 hover:bg-slate-50 transition-colors text-left"
                          >
                            <div className={`w-1.5 h-6 rounded-full shrink-0 ${
                              topicAcc === null ? "bg-slate-200"
                              : topicAcc >= 70 ? "bg-emerald-400"
                              : topicAcc >= 50 ? "bg-amber-400"
                              : "bg-rose-400"
                            }`} />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="font-black text-slate-900 text-sm">{topic}</p>
                                {isWeak && (
                                  <span className="text-[9px] font-black bg-rose-100 text-rose-600 px-1.5 py-0.5 rounded-full uppercase tracking-wider">
                                    Needs work
                                  </span>
                                )}
                              </div>
                              <p className="text-[10px] text-slate-400 font-medium mt-0.5">
                                {ts.att} question{ts.att !== 1 ? "s" : ""} · {subtopics.length} subtopic{subtopics.length !== 1 ? "s" : ""}
                              </p>
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              {topicAcc !== null && (
                                <div className="flex items-center gap-2">
                                  <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden hidden sm:block">
                                    <div
                                      className={`h-full rounded-full ${topicAcc >= 70 ? "bg-emerald-400" : topicAcc >= 50 ? "bg-amber-400" : "bg-rose-400"}`}
                                      style={{ width: `${topicAcc}%` }}
                                    />
                                  </div>
                                  <span className={`text-sm font-black ${topicAcc >= 70 ? "text-emerald-600" : topicAcc >= 50 ? "text-amber-600" : "text-rose-600"}`}>
                                    {topicAcc}%
                                  </span>
                                </div>
                              )}
                              <ChevronDown size={14} className={`text-slate-400 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                            </div>
                          </button>
                          {isExpanded && (
                            <div className="bg-slate-50 border-t border-slate-100 divide-y divide-slate-100">
                              {subtopics.map(([sub, ss]) => {
                                const subAcc = ss.att > 0 ? Math.round(ss.cor / ss.att * 100) : null;
                                return (
                                  <div key={sub} className="flex items-center gap-3 px-8 py-2.5">
                                    <div className={`w-1 h-4 rounded-full shrink-0 ${
                                      subAcc === null ? "bg-slate-200"
                                      : subAcc >= 70 ? "bg-emerald-300"
                                      : subAcc >= 50 ? "bg-amber-300"
                                      : "bg-rose-300"
                                    }`} />
                                    <p className="flex-1 text-xs font-bold text-slate-700 min-w-0 truncate">{sub}</p>
                                    <span className="text-[10px] text-slate-400 font-medium">{ss.att}q</span>
                                    {subAcc !== null ? (
                                      <span className={`text-xs font-black w-10 text-right ${subAcc >= 70 ? "text-emerald-600" : subAcc >= 50 ? "text-amber-600" : "text-rose-600"}`}>
                                        {subAcc}%
                                      </span>
                                    ) : (
                                      <span className="text-xs text-slate-300 font-bold w-10 text-right">—</span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* ══ ARCHIVE TAB ══ */}
        {tab === "archive" && (() => {
          const selectedYear = archiveTab || archiveYears[0];

          const ys = selectedYear ? yearStats[selectedYear] : null;
          const overallAcc = ys && ys.att > 0 ? Math.round(ys.cor / ys.att * 100) : null;
          const topics = ys ? Object.entries(ys.byTopic).sort((a, b) => a[0].localeCompare(b[0])) : [];

          const toggleTopic = (key) =>
            setExpandedTopics(prev => ({ ...prev, [key]: !prev[key] }));

          return (
            <div className="space-y-4">
              {/* Year selector */}
              {archiveYears.length > 1 && (
                <div className="flex gap-2 flex-wrap">
                  {archiveYears.map(y => (
                    <button
                      key={y}
                      onClick={() => { setArchiveTab(y); setExpandedTopics({}); }}
                      className={`px-4 py-2 rounded-xl text-xs font-black transition-all border ${
                        y === selectedYear
                          ? "bg-slate-800 text-white border-slate-800 shadow-sm"
                          : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      {y}
                    </button>
                  ))}
                </div>
              )}

              {/* Header stats for selected year */}
              <div className="grid grid-cols-3 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm text-center">
                  <p className="text-2xl font-black text-slate-900">{ys ? ys.att : 0}</p>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-0.5">Questions</p>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm text-center">
                  <p className={`text-2xl font-black ${overallAcc === null ? "text-slate-300" : overallAcc >= 70 ? "text-emerald-600" : overallAcc >= 50 ? "text-amber-600" : "text-rose-600"}`}>
                    {overallAcc !== null ? `${overallAcc}%` : "—"}
                  </p>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-0.5">Accuracy</p>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm text-center">
                  <p className="text-2xl font-black text-slate-900">{topics.length}</p>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-0.5">Topics</p>
                </div>
              </div>

              {/* Context banner */}
              <div className="flex items-center gap-2 px-4 py-2.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-700 font-bold">
                <BookOpen size={13} />
                Archived data from when this student was in <span className="font-black ml-1">{selectedYear}</span>. Read-only.
              </div>

              {topics.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-sm">
                  <BookOpen size={36} className="mx-auto text-slate-200 mb-3" />
                  <p className="font-black text-slate-400 text-base">No archived results for {selectedYear}</p>
                  <p className="text-xs text-slate-400 font-medium mt-1">
                    Results are only archived when the student's year group was set at the time of answering.
                  </p>
                </div>
              ) : (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="px-5 py-3 border-b border-slate-100 bg-slate-50">
                    <p className="text-xs font-black text-slate-500 uppercase tracking-widest">
                      {selectedYear} — Topic Breakdown
                    </p>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {topics.map(([topic, ts]) => {
                      const topicAcc = ts.att > 0 ? Math.round(ts.cor / ts.att * 100) : null;
                      const isExpanded = expandedTopics[`arc-${topic}`];
                      const subtopics = Object.entries(ts.subtopics).sort((a, b) => a[0].localeCompare(b[0]));
                      const isWeak = topicAcc !== null && topicAcc < 60;
                      return (
                        <div key={topic}>
                          <button
                            onClick={() => toggleTopic(`arc-${topic}`)}
                            className="w-full flex items-center gap-3 px-5 py-3.5 hover:bg-slate-50 transition-colors text-left"
                          >
                            <div className={`w-1.5 h-6 rounded-full shrink-0 ${
                              topicAcc === null ? "bg-slate-200"
                              : topicAcc >= 70 ? "bg-emerald-400"
                              : topicAcc >= 50 ? "bg-amber-400"
                              : "bg-rose-400"
                            }`} />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p className="font-black text-slate-900 text-sm">{topic}</p>
                                {isWeak && (
                                  <span className="text-[9px] font-black bg-rose-100 text-rose-600 px-1.5 py-0.5 rounded-full uppercase tracking-wider">
                                    Needed work
                                  </span>
                                )}
                              </div>
                              <p className="text-[10px] text-slate-400 font-medium mt-0.5">
                                {ts.att} question{ts.att !== 1 ? "s" : ""} · {subtopics.length} subtopic{subtopics.length !== 1 ? "s" : ""}
                              </p>
                            </div>
                            <div className="flex items-center gap-3 shrink-0">
                              {topicAcc !== null && (
                                <div className="flex items-center gap-2">
                                  <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden hidden sm:block">
                                    <div
                                      className={`h-full rounded-full ${topicAcc >= 70 ? "bg-emerald-400" : topicAcc >= 50 ? "bg-amber-400" : "bg-rose-400"}`}
                                      style={{ width: `${topicAcc}%` }}
                                    />
                                  </div>
                                  <span className={`text-sm font-black ${topicAcc >= 70 ? "text-emerald-600" : topicAcc >= 50 ? "text-amber-600" : "text-rose-600"}`}>
                                    {topicAcc}%
                                  </span>
                                </div>
                              )}
                              <ChevronDown size={14} className={`text-slate-400 transition-transform ${isExpanded ? "rotate-180" : ""}`} />
                            </div>
                          </button>
                          {isExpanded && (
                            <div className="bg-slate-50 border-t border-slate-100 divide-y divide-slate-100">
                              {subtopics.map(([sub, ss]) => {
                                const subAcc = ss.att > 0 ? Math.round(ss.cor / ss.att * 100) : null;
                                return (
                                  <div key={sub} className="flex items-center gap-3 px-8 py-2.5">
                                    <div className={`w-1 h-4 rounded-full shrink-0 ${
                                      subAcc === null ? "bg-slate-200"
                                      : subAcc >= 70 ? "bg-emerald-300"
                                      : subAcc >= 50 ? "bg-amber-300"
                                      : "bg-rose-300"
                                    }`} />
                                    <p className="flex-1 text-xs font-bold text-slate-700 min-w-0 truncate">{sub}</p>
                                    <span className="text-[10px] text-slate-400 font-medium">{ss.att}q</span>
                                    {subAcc !== null ? (
                                      <span className={`text-xs font-black w-10 text-right ${subAcc >= 70 ? "text-emerald-600" : subAcc >= 50 ? "text-amber-600" : "text-rose-600"}`}>
                                        {subAcc}%
                                      </span>
                                    ) : (
                                      <span className="text-xs text-slate-300 font-bold w-10 text-right">—</span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* ══ DETAILS TAB ══ */}
        {tab === "details" && (
          <div className="space-y-6">

            {/* ── School Result Evidence (formerly Results tab) ── */}
            <div className="space-y-3">
              <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-center gap-3">
                <Award size={16} className="text-blue-500 shrink-0" />
                <div className="flex-1">
                  <h3 className="font-black text-slate-900 text-sm">School Result Evidence</h3>
                  <p className="text-xs text-slate-500 font-medium">Approve only if uploaded evidence clearly matches the student and percentage.</p>
                </div>
                {schoolEvidence.filter(r => r.status === "pending").length > 0 && (
                  <span className="text-xs font-black bg-amber-100 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-full shrink-0">
                    {schoolEvidence.filter(r => r.status === "pending").length} pending
                  </span>
                )}
              </div>
              {schoolEvidence.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-slate-400 font-medium text-sm">
                  No school results submitted yet.
                </div>
              ) : (
                schoolEvidence.map(row => (
                  <div key={row.id} className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm">
                    <div className="flex flex-col md:flex-row md:items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="font-black text-slate-900 truncate">{row.title}</p>
                        <p className="text-xs text-slate-500 font-medium mt-0.5">
                          {[row.subject, `${Number(row.percentage).toFixed(Number(row.percentage) % 1 ? 1 : 0)}%`, `+${schoolEvidenceBonus(row.percentage)} MMR`].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                      <span className={`text-[10px] font-black uppercase tracking-wide px-2.5 py-1 rounded-full border w-fit ${
                        row.status === "approved" ? "answer-correct border-emerald-200 bg-emerald-50 text-emerald-700" :
                        row.status === "rejected" ? "bg-rose-50 border-rose-200 text-rose-700" :
                        "bg-amber-50 border-amber-200 text-amber-700"
                      }`}>{row.status}</span>
                      <button onClick={() => openEvidence(row)} className="px-3 py-2 rounded-xl border border-slate-200 text-slate-600 font-black text-xs hover:border-blue-200 hover:text-blue-700">View proof</button>
                      {row.status === "pending" && (
                        <>
                          <button onClick={() => reviewEvidence(row, "approved")} className="px-3 py-2 rounded-xl answer-correct border border-emerald-200 bg-emerald-50 text-emerald-700 font-black text-xs">Approve</button>
                          <button onClick={() => reviewEvidence(row, "rejected")} className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 font-black text-xs">Reject</button>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

            {/* Tutor Notes */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-black text-slate-900 text-xs uppercase tracking-widest flex items-center gap-2 text-slate-400">
                  <NotebookPen size={13} /> Tutor Notes
                </h3>
                {notesDirty && (
                  <button onClick={saveNotes} disabled={savingNotes}
                    className="flex items-center gap-1 px-3 py-1 bg-blue-600 text-white text-xs font-black rounded-lg hover:bg-blue-700 transition-all disabled:opacity-50">
                    <Save size={11} /> {savingNotes ? "Saving…" : "Save"}
                  </button>
                )}
              </div>
              <textarea
                value={notes}
                onChange={e => { setNotes(e.target.value); setNotesDirty(true); }}
                rows={8}
                placeholder="Add notes about this student…"
                className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 placeholder-slate-300 focus:outline-none focus:border-blue-400 transition-all resize-none"
              />
            </div>

            {/* Upcoming Exams */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-black text-slate-900 text-xs uppercase tracking-widest flex items-center gap-2 text-slate-400">
                  <Calendar size={13} /> Upcoming Exams
                </h3>
                <button
                  onClick={() => setExamForm(v => !v)}
                  className={`w-6 h-6 flex items-center justify-center rounded-lg transition-all ${examForm ? "bg-slate-200 text-slate-600" : "bg-blue-50 text-blue-600 hover:bg-blue-100"}`}
                >
                  <Plus size={13} />
                </button>
              </div>

              {examForm && (
                <div className="mb-3 space-y-2 p-3 bg-slate-50 rounded-xl border border-slate-200">
                  <input value={examName} onChange={e => setExamName(e.target.value)} placeholder="Exam name (e.g. Half-yearly)"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium focus:outline-none focus:border-blue-400 transition-all" />
                  <input value={examSubject} onChange={e => setExamSubject(e.target.value)} placeholder="Subject (optional)"
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium focus:outline-none focus:border-blue-400 transition-all" />
                  <input type="date" value={examDate} onChange={e => setExamDate(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-medium focus:outline-none focus:border-blue-400 transition-all" />
                  <button onClick={addExam} disabled={savingExam || !examName.trim() || !examDate}
                    className="w-full py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-black text-xs rounded-lg transition-all flex items-center justify-center gap-1.5">
                    {savingExam ? <><RefreshCw size={11} className="animate-spin" /> Saving…</> : <><Plus size={11} /> Add Exam</>}
                  </button>
                </div>
              )}

              {exams.length === 0 ? (
                <p className="text-xs text-slate-400 font-medium text-center py-3">No exams scheduled.</p>
              ) : (
                <div className="space-y-2">
                  {exams.map(exam => {
                    const days = Math.ceil((new Date(exam.exam_date + "T00:00:00") - new Date()) / 86400000);
                    const isPast = days < 0;
                    const urgent = !isPast && days <= 7;
                    return (
                      <div key={exam.id} className={`flex items-center gap-2 p-2.5 rounded-xl border ${isPast ? "bg-slate-50 border-slate-100 opacity-50" : urgent ? "bg-rose-50 border-rose-200" : "bg-amber-50 border-amber-200"}`}>
                        <div className="flex-1 min-w-0">
                          <p className={`text-xs font-black truncate ${isPast ? "text-slate-400" : urgent ? "text-rose-800" : "text-amber-900"}`}>{exam.exam_name}</p>
                          <p className={`text-[10px] font-medium ${isPast ? "text-slate-300" : urgent ? "text-rose-500" : "text-amber-600"}`}>
                            {exam.subject ? `${exam.subject} · ` : ""}{new Date(exam.exam_date + "T00:00:00").toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })}
                          </p>
                        </div>
                        <span className={`text-[10px] font-black px-2 py-1 rounded-lg shrink-0 ${isPast ? "bg-slate-100 text-slate-400" : days === 0 ? "bg-rose-600 text-white" : urgent ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700"}`}>
                          {isPast ? "Past" : days === 0 ? "Today!" : `${days}d`}
                        </span>
                        <button onClick={() => deleteExam(exam.id)} className="w-6 h-6 flex items-center justify-center text-slate-300 hover:text-rose-500 transition-colors shrink-0">
                          <X size={12} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Parent Contact */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
              <h3 className="font-black text-slate-900 text-xs uppercase tracking-widest flex items-center gap-2 text-slate-400 mb-3">
                <ExternalLink size={13} /> Parent Contact
              </h3>
              <div className="space-y-2">
                <input
                  type="text"
                  value={parentContact}
                  onChange={e => { setParentContact(e.target.value); setParentContactDirty(true); }}
                  placeholder="Phone, email, or other contact…"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:outline-none focus:border-blue-400 transition-all"
                />
                {parentContactDirty && (
                  <button
                    onClick={saveParentContact}
                    disabled={savingParent}
                    className="w-full px-3 py-2 bg-da-navy text-da-gold text-xs font-black rounded-xl transition-all disabled:opacity-50"
                  >
                    {savingParent ? "Saving…" : "Save"}
                  </button>
                )}
              </div>
            </div>

            </div>
          </div>
        )}

      </div>
    </div>
  );
}
