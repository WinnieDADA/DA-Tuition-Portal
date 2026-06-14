import { useState, useEffect, useRef, Component } from "react";
import { Skeleton } from "./ui/Skeleton";
import { useAutoAnimate } from "@formkit/auto-animate/react";
import QueryState from "./QueryState";
import Button       from "./ui/Button";
import Modal        from "./ui/Modal";
import Field        from "./ui/Field";
import { useToast }   from "./ui/Toast";
import { useConfirm } from "./ui/Confirm";
import Breadcrumb from "./ui/Breadcrumb";
import { supabase } from "./supabaseClient";
import {
  Users, ChevronRight, ChevronDown, User, LineChart, FileSpreadsheet,
  CheckCircle, XCircle, Trash2, Activity, AlertTriangle, Clock, Target,
  AlertCircle, ClipboardList, KeyRound, X, NotebookPen, Save, FileDown, Bell,
  Search, UserCog, BookOpen, Pencil, GraduationCap, ArrowLeft, MoveRight, TrendingDown,
  Radio, PlayCircle, StopCircle, BarChart2, FileText, Check, Minus, Settings,
} from "lucide-react";
import { getTopics, getSubtopics, getSubtopicsForLevel } from "./syllabusData";
import ClassRecord from "./ClassRecord";
import CoverClassTab from "./CoverClassTab";
import InterventionsTab from "./InterventionsTab";
import { loadThresholds } from "./lib/interventionThresholds";
import { studentAvatarGradient } from "./lib/pastelTheme.js";

// ── Exam constants ────────────────────────────────────────────────────────────

const EXAM_DURATION_OPTIONS = [5, 10, 15, 20, 30, 45, 60];

const EXAM_DIFFICULTIES = ["Working towards", "Basic", "Consolidating", "Mastered"];

const EXAM_DIFF_COLOURS = {
  "Working towards": "bg-rose-100 text-rose-700",
  "Basic":           "bg-amber-100 text-amber-700",
  "Consolidating":   "bg-blue-100 text-blue-700",
  "Mastered":        "bg-emerald-100 text-emerald-700",
};

const EXAM_BUILTIN_PRESETS = [
  { id: "__mixed",      name: "Mixed",            total_questions: 10, distribution: { "Working towards": 1, "Basic": 3, "Consolidating": 4, "Mastered": 2 } },
  { id: "__basics",     name: "Building Basics",  total_questions: 10, distribution: { "Working towards": 3, "Basic": 5, "Consolidating": 2, "Mastered": 0 } },
  { id: "__consolidate",name: "Consolidating",    total_questions: 10, distribution: { "Working towards": 0, "Basic": 2, "Consolidating": 5, "Mastered": 3 } },
  { id: "__mastery",    name: "Mastery Challenge", total_questions: 10, distribution: { "Working towards": 0, "Basic": 0, "Consolidating": 4, "Mastered": 6 } },
];

function ExamDurationPicker({ value, onChange }) {
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      {EXAM_DURATION_OPTIONS.map(min => (
        <button
          key={min}
          type="button"
          onClick={() => onChange(min)}
          className={`px-3 py-1.5 rounded-xl font-black text-xs transition-all ${
            value === min ? "bg-blue-600 text-white shadow-sm" : "bg-slate-100 text-slate-500 hover:bg-slate-200"
          }`}
        >
          {min} min
        </button>
      ))}
    </div>
  );
}

function ExamPresetManagerModal({ tutorId, onClose, onSaved }) {
  const [presets,      setPresets]      = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [saving,       setSaving]       = useState(false);
  const [name,         setName]         = useState("");
  const [distribution, setDistribution] = useState(Object.fromEntries(EXAM_DIFFICULTIES.map(d => [d, 0])));

  useEffect(() => {
    function handleKey(e) { if (e.key === "Escape") onClose(); }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose]);

  useEffect(() => {
    supabase.from("exam_difficulty_presets").select("*").eq("tutor_id", tutorId).order("created_at")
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
    const { data, error } = await supabase.from("exam_difficulty_presets")
      .insert({ tutor_id: tutorId, name: name.trim(), total_questions: total, distribution })
      .select().single();
    if (!error && data) {
      setPresets(prev => [...prev, data]);
      setName(""); setDistribution(Object.fromEntries(EXAM_DIFFICULTIES.map(d => [d, 0])));
      onSaved(data);
    }
    setSaving(false);
  }

  const confirm = useConfirm();

  async function deletePreset(id) {
    const preset = presets.find(p => p.id === id);
    const ok = await confirm(`Delete the "${preset?.name ?? "this"}" preset?`, {
      title: "Delete exam preset",
      description: "This preset will be permanently removed. Any exams currently using it will not be affected, but it will no longer appear in the preset list.",
      confirmLabel: "Delete preset",
      variant: "danger",
    });
    if (!ok) return;
    await supabase.from("exam_difficulty_presets").delete().eq("id", id);
    setPresets(prev => prev.filter(p => p.id !== id));
    onSaved(null);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
      <div className="relative w-full sm:max-w-lg bg-white rounded-t-[32px] sm:rounded-[32px] shadow-2xl flex flex-col max-h-[90vh]" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-slate-100 shrink-0">
          <div>
            <h3 className="font-black text-slate-900 text-lg">Difficulty Presets</h3>
            <p className="text-xs text-slate-400 font-medium mt-0.5">Save your own distributions for quick re-use</p>
          </div>
          <button onClick={onClose} className="w-9 h-9 flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 transition-all"><X size={18} /></button>
        </div>
        <div className="overflow-y-auto flex-1 px-6 py-4 space-y-5">
          <div className="bg-slate-50 rounded-2xl p-4 space-y-3">
            <p className="text-xs font-black uppercase tracking-widest text-slate-500">New Preset</p>
            <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="Preset name…"
              className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-bold text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 transition-all" />
            <div className="grid grid-cols-2 gap-2">
              {EXAM_DIFFICULTIES.map(diff => (
                <div key={diff} className="flex items-center gap-2 bg-white rounded-xl border border-slate-200 px-3 py-2">
                  <span className={`text-xs font-black px-2 py-0.5 rounded-lg ${EXAM_DIFF_COLOURS[diff]}`}>{diff === "Working towards" ? "Working ↑" : diff}</span>
                  <input type="number" min="0" max="20" value={distribution[diff]} onChange={e => setCount(diff, e.target.value)}
                    className="w-12 text-center font-black text-sm text-slate-900 border-0 focus:outline-none bg-transparent" />
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-400 font-medium">Total: <strong className="text-slate-700">{total} questions</strong></span>
              <button onClick={save} disabled={saving || !name.trim() || total === 0}
                className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white font-black text-xs rounded-xl hover:bg-blue-700 disabled:opacity-40 transition-all">
                <Save size={13} /> {saving ? "Saving…" : "Save preset"}
              </button>
            </div>
          </div>
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-slate-400 mb-2">Built-in</p>
            <div className="space-y-2">
              {EXAM_BUILTIN_PRESETS.map(p => (
                <div key={p.id} className="flex items-center gap-3 bg-slate-50 rounded-xl px-4 py-2.5 border border-slate-100">
                  <span className="font-black text-xs text-slate-700 flex-1">{p.name}</span>
                  <span className="text-xs text-slate-400 font-medium">{p.total_questions}Q</span>
                  <div className="flex gap-1">
                    {EXAM_DIFFICULTIES.map(d => p.distribution[d] > 0 && (
                      <span key={d} className={`text-xs font-black px-1.5 py-0.5 rounded-md ${EXAM_DIFF_COLOURS[d]}`}>{p.distribution[d]}</span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-slate-400 mb-2">Your Presets</p>
            {loading ? <p className="text-xs text-slate-400 font-medium">Loading…</p>
              : presets.length === 0 ? <p className="text-xs text-slate-400 font-medium">No custom presets saved yet.</p>
              : (
                <div className="space-y-2">
                  {presets.map(p => (
                    <div key={p.id} className="flex items-center gap-3 bg-white rounded-xl border border-slate-200 px-4 py-2.5">
                      <span className="font-black text-xs text-slate-700 flex-1">{p.name}</span>
                      <span className="text-xs text-slate-400 font-medium">{p.total_questions}Q</span>
                      <div className="flex gap-1">
                        {EXAM_DIFFICULTIES.map(d => (p.distribution[d] || 0) > 0 && (
                          <span key={d} className={`text-xs font-black px-1.5 py-0.5 rounded-md ${EXAM_DIFF_COLOURS[d]}`}>{p.distribution[d]}</span>
                        ))}
                      </div>
                      <button onClick={() => deletePreset(p.id)} className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-300 hover:text-rose-500 hover:bg-rose-50 transition-all">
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

function ExamTopicPickerModal({ student, year, level, selected, onSave, onClose }) {
  const topics = getTopics(year, level);
  const [draft, setDraft] = useState(selected || []);
  const [expanded, setExpanded] = useState(() => new Set(topics));

  useEffect(() => {
    function handleKey(e) { if (e.key === "Escape") onClose(); }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose]);

  function toggleSub(sub) { setDraft(prev => prev.includes(sub) ? prev.filter(s => s !== sub) : [...prev, sub]); }
  function toggleTopic(topic) {
    const subs = getSubtopics(year, level, topic);
    const allSel = subs.every(s => draft.includes(s));
    setDraft(prev => allSel ? prev.filter(s => !subs.includes(s)) : [...new Set([...prev, ...subs])]);
  }
  function toggleExpand(topic) {
    setExpanded(prev => { const next = new Set(prev); next.has(topic) ? next.delete(topic) : next.add(topic); return next; });
  }
  const allSubs = topics.flatMap(t => getSubtopics(year, level, t));

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
      <div className="relative w-full sm:max-w-lg bg-white rounded-t-[32px] sm:rounded-[32px] shadow-2xl flex flex-col max-h-[90vh]" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-slate-100 shrink-0">
          <div>
            <h3 className="font-black text-slate-900 text-lg leading-tight">{student.full_name}</h3>
            <p className="text-xs text-slate-400 font-medium mt-0.5">
              {draft.length === 0 ? "All topics — no restriction" : `${draft.length} subtopic${draft.length !== 1 ? "s" : ""} selected`}
            </p>
          </div>
          <button onClick={onClose} className="w-9 h-9 flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 transition-all"><X size={18} /></button>
        </div>
        <div className="flex items-center gap-3 px-6 py-2.5 border-b border-slate-100 shrink-0">
          <button onClick={() => setDraft([...allSubs])} className="text-xs font-black text-blue-600 hover:text-blue-700 transition-colors">Select All</button>
          <span className="text-slate-200">·</span>
          <button onClick={() => setDraft([])} className="text-xs font-black text-slate-400 hover:text-slate-600 transition-colors">Clear All</button>
        </div>
        <div className="overflow-y-auto flex-1 px-4 py-3 space-y-2">
          {topics.length === 0 ? (
            <p className="text-sm text-slate-400 font-medium text-center py-8">No syllabus data for {year} {level}.</p>
          ) : topics.map(topic => {
            const subs = getSubtopics(year, level, topic);
            const selCount = subs.filter(s => draft.includes(s)).length;
            const allSel = subs.length > 0 && selCount === subs.length;
            const someSel = selCount > 0 && !allSel;
            const isOpen = expanded.has(topic);
            return (
              <div key={topic} className="bg-slate-50 rounded-2xl overflow-hidden">
                <div className="flex items-center gap-3 px-4 py-3">
                  <button onClick={() => toggleTopic(topic)} className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-all ${allSel ? "bg-blue-600 border-blue-600" : someSel ? "bg-blue-100 border-blue-400" : "border-slate-300 hover:border-blue-400"}`}>
                    {allSel && <Check size={11} className="text-white" strokeWidth={3} />}
                    {someSel && <Minus size={11} className="text-blue-600" strokeWidth={3} />}
                  </button>
                  <button onClick={() => toggleExpand(topic)} className="flex-1 flex items-center gap-2 text-left min-w-0">
                    <span className="font-black text-sm text-slate-800 truncate">{topic}</span>
                    <span className="text-xs font-bold text-slate-400 shrink-0 ml-1">{selCount > 0 ? `${selCount}/${subs.length}` : subs.length}</span>
                    <ChevronDown size={13} className={`ml-auto text-slate-400 transition-transform shrink-0 ${isOpen ? "rotate-180" : ""}`} />
                  </button>
                </div>
                {isOpen && subs.length > 0 && (
                  <div className="px-4 pb-3 space-y-2 border-t border-slate-200/60 pt-2">
                    {subs.map(sub => {
                      const isSel = draft.includes(sub);
                      return (
                        <label key={sub} className="flex items-start gap-3 cursor-pointer group">
                          <div onClick={() => toggleSub(sub)} className={`mt-0.5 w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 transition-all cursor-pointer ${isSel ? "bg-blue-600 border-blue-600" : "border-slate-300 group-hover:border-blue-400"}`}>
                            {isSel && <Check size={9} className="text-white" strokeWidth={3} />}
                          </div>
                          <span className={`text-xs font-semibold leading-snug ${isSel ? "text-slate-800" : "text-slate-500"}`}>{sub}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="px-6 py-4 border-t border-slate-100 shrink-0">
          <button onClick={() => { onSave(draft); onClose(); }} className="w-full py-3 bg-blue-600 text-white font-black rounded-2xl hover:bg-blue-700 active:scale-[0.98] transition-all text-sm">Done</button>
        </div>
      </div>
    </div>
  );
}

// ── Error Boundary ────────────────────────────────────────────────────────────
// Catches render-time crashes in child components and shows a diagnostic message
// instead of letting the error propagate and blank the whole page.
class TabErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    console.error("[TabErrorBoundary]", error, info);
  }
  render() {
    if (this.state.error) {
      return (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-6 m-4">
          <p className="font-black text-red-700 mb-1">Something went wrong loading this tab</p>
          <p className="text-sm text-red-600 font-mono break-all mb-4">
            {this.state.error?.message || String(this.state.error)}
          </p>
          <button
            className="text-xs font-bold text-red-700 hover:underline"
            onClick={() => this.setState({ error: null })}
          >
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// ── Credential helpers ────────────────────────────────────────────────────────

// Deterministic ID from name: first4 + last4 + 4-digit hash suffix
// Same name always produces the same ID so re-imports don't break existing accounts
function generateStudentId(fullName) {
  const clean = fullName.trim().toLowerCase().replace(/[^a-z0-9 ]/g, "");
  const parts = clean.split(/\s+/);
  const first = (parts[0] || "stu").slice(0, 4);
  const last  = (parts.length > 1 ? parts[parts.length - 1] : "").slice(0, 4);
  // 6 crypto-random characters (~30 bits). Stops attackers from guessing a
  // student's ID from their name alone, and prevents twin/same-name students
  // silently overwriting each other on bulk upsert.
  // Uses an unambiguous alphabet (no 0/o/1/l) so IDs read cleanly off a card.
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  const buf = new Uint8Array(6);
  crypto.getRandomValues(buf);
  const suffix = Array.from(buf).map(b => chars[b % chars.length]).join("");
  return `${first}${last}${suffix}`;
}

// Cryptographically random 10-char password (no ambiguous chars like 0/O, 1/l)
function generatePassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789abcdefghjkmnpqrstuvwxyz";
  const arr = new Uint8Array(10);
  crypto.getRandomValues(arr);
  return Array.from(arr).map(b => chars[b % chars.length]).join("");
}

// Password hashing now lives server-side in the set_student_password
// Postgres RPC (bcrypt). The client never sees or computes a hash.

// ── Session-time normaliser ───────────────────────────────────────────────────
// Maps free-text like "monday 5 to 7" → canonical block "Mon 5-7".
const _DAY_ALIASES = {
  monday: 'Mon', mon: 'Mon',
  tuesday: 'Tue', tue: 'Tue', tues: 'Tue',
  wednesday: 'Wed', wed: 'Wed',
  thursday: 'Thu', thu: 'Thu', thur: 'Thu', thurs: 'Thu',
  friday: 'Fri', fri: 'Fri',
  saturday: 'Sat', sat: 'Sat',
  sunday: 'Sun', sun: 'Sun',
};
// Canonical timetable blocks (s = 24h start, l = display label)
const _BLOCKS = {
  Mon: [{s:17,l:'5-7'},{s:19,l:'7-9'}],
  Tue: [{s:17,l:'5-7'},{s:19,l:'7-9'}],
  Wed: [{s:17,l:'5-7'},{s:19,l:'7-9'}],
  Thu: [{s:17,l:'5-7'},{s:19,l:'7-9'}],
  Fri: [{s:17,l:'5-7'},{s:19,l:'7-9'}],
  Sat: [{s:9,l:'9-11'},{s:11,l:'11-1'},{s:14,l:'2-4'},{s:16,l:'4-6'}],
  Sun: [{s:10,l:'10-12'},{s:13,l:'1-3'},{s:15,l:'3-5'},{s:17,l:'5-7'}],
};
function normalizeSessionTime(raw) {
  if (!raw) return raw;
  const str = raw.trim().toLowerCase();
  // 1. Identify day (longest match first to avoid "tue" inside "tuesday")
  const sortedAliases = Object.keys(_DAY_ALIASES).sort((a, b) => b.length - a.length);
  let day = null;
  for (const alias of sortedAliases) {
    if (str.includes(alias)) { day = _DAY_ALIASES[alias]; break; }
  }
  if (!day) return raw;
  // 2. Pull out the first number as the start hour
  const nums = [...str.matchAll(/\d+/g)].map(m => parseInt(m[0], 10));
  if (!nums.length) return raw;
  const h = nums[0];
  // Try both AM and PM interpretations
  const candidates = new Set([h, h < 12 ? h + 12 : h, h >= 13 ? h - 12 : h].filter(x => x >= 0 && x <= 23));
  // 3. Snap to nearest valid block (max 2h tolerance)
  const blocks = _BLOCKS[day];
  let best = null, bestDist = Infinity;
  for (const blk of blocks) {
    for (const c of candidates) {
      const d = Math.abs(c - blk.s);
      if (d < bestDist) { bestDist = d; best = blk; }
    }
  }
  if (!best || bestDist > 2) return raw; // no close match — leave as-is
  return `${day} ${best.l}`;
}

// ── Year + Level combined parser ──────────────────────────────────────────────
// Spec: year is 7-12 (10 may have optional M suffix); level is STD/2U/3U/4U
const _UNIT_MAP = {
  '2u':'Advanced','2unit':'Advanced','adv':'Advanced','advanced':'Advanced',
  '3u':'Extension 1','3unit':'Extension 1','ext1':'Extension 1','extension1':'Extension 1',
  '4u':'Extension 2','4unit':'Extension 2','ext2':'Extension 2','extension2':'Extension 2',
  'std':'Standard','standard':'Standard','standard1':'Standard 1','std1':'Standard 1','standard2':'Standard 2','std2':'Standard 2',
};

// Canonicalise year-group input.
//
// Maps free-text input like "Y10", "year10", "yr 10", "Year-12", "10",
// "12 ext1" → strict "Year 7" .. "Year 12". Returns null for empty,
// "unknown", or anything we can't parse as 7-12 (so unusual entries
// like "Pre-K" don't pollute the data).
//
// Year-level descriptors (Standard / Advanced / Ext 1 / Ext 2) are NOT
// part of the year_group field — they live on a separate `level` column
// and only apply to years 11 and 12. See parseYearAndLevel.
export function normalizeYearGroup(raw) {
  if (raw == null) return null;
  const str = String(raw).trim();
  if (!str || /^unknown$/i.test(str)) return null;

  // Match (optional "year/yr/y" prefix)(optional separator)(year number 7-12)
  // Any trailing "M" / "m" suffix (e.g. "10M") is intentionally ignored — we
  // collapse "Year 10M" into "Year 10". We also accept a plain word boundary
  // so "Year 10", "10", "Y10" etc. all work.
  const m = str.match(/^(?:year|yr|y)?[\s\-_/]*(1[012]|[789])(?:[Mm]\b|\b)/i);
  if (!m) return null;
  return `Year ${m[1]}`;
}

// Level descriptors that apply to senior years (11 / 12) only.
function isSeniorYearGroup(yg) {
  return yg === "Year 11" || yg === "Year 12";
}

function parseYearAndLevel(raw) {
  if (!raw) return { yearGroup: null, level: null };
  const str = raw.trim();
  if (!str || /^unknown$/i.test(str)) return { yearGroup: null, level: null };

  // Match year: 7, 8, 9, 10, 11, or 12 — anywhere in the string.
  // Also captures whatever follows so we can hunt for a level descriptor.
  const yearRe = /(?:^|[\s,/]|(?<=year|yr|y))(1[012]|[789])(?=\s|$|[^0-9a-z])/i;
  const ym = str.match(yearRe);

  if (!ym) {
    return { yearGroup: normalizeYearGroup(str), level: null };
  }

  const yearGroup = `Year ${ym[1]}`;

  // Pull a level descriptor from anything that comes after the year token —
  // but only assign it when the year is 11 or 12. Junior years (7–10)
  // never carry a level in our data model.
  let level = null;
  if (isSeniorYearGroup(yearGroup)) {
    const matchEnd = ym.index + ym[0].length;
    const rest = str.slice(matchEnd).trim().toLowerCase().replace(/[\s\-_]+/g, '');
    level = _UNIT_MAP[rest] || null;
    if (yearGroup === "Year 11" && (level === "Standard 1" || level === "Standard 2")) {
      level = "Standard";
    }
  }

  return { yearGroup, level };
}

// ── Year-group helpers ────────────────────────────────────────────────────────
function extractYearNum(yg) {
  const m = String(yg || '').match(/\d+/);
  return m ? parseInt(m[0], 10) : null;
}
function advanceYearGroup(yg) {
  const n = extractYearNum(yg);
  if (n === null) return yg;
  const next = n + 1;
  const s = String(yg);
  if (/^year\s*/i.test(s)) return `Year ${next}`;
  if (/^yr\s*/i.test(s))   return `Yr ${next}`;
  return String(next);
}
// Returns true if the student is in Y11 or Y12 (needs a "level" field)
function needsLevel(yg) {
  const n = extractYearNum(yg);
  return n === 11 || n === 12;
}
function seniorLevelOptions(yg) {
  const n = extractYearNum(yg);
  if (n === 12) return ["Standard 1", "Standard 2", "Advanced", "Extension 1", "Extension 2"];
  if (n === 11) return ["Standard", "Advanced", "Extension 1"];
  return [];
}

// ── Chronological sorting ─────────────────────────────────────────────────────
const DAYS_ORDER = { "Mon": 1, "Tue": 2, "Wed": 3, "Thu": 4, "Fri": 5, "Sat": 6, "Sun": 7 };

function getSessionSortWeight(sessionStr) {
  let weight = 0;
  
  // 1. Assign massive weight to the day of the week
  const dayMatch = Object.keys(DAYS_ORDER).find(day => sessionStr.includes(day));
  if (dayMatch) {
    weight += DAYS_ORDER[dayMatch] * 1000;
  }
  
  // 2. Extract the VERY FIRST number it finds in the string
  const timeMatch = sessionStr.match(/\d+/);
  if (timeMatch) {
    let hour = parseInt(timeMatch[0], 10);
    // 3. Shift afternoon times (1 PM to 7 PM) to 24-hour time
    if (hour >= 1 && hour <= 7) {
      hour += 12;
    }
    weight += hour;
  }
  
  // Failsafe
  return isNaN(weight) ? 0 : weight;
}

/**
 * Derive a human-readable subject label from a list of student profiles.
 * Returns the most common "Year X [Level]" string found in the session, e.g. "Year 11 Ext 1".
 */
function deriveSubjectFromStudents(students) {
  const labels = students
    .map(s => [s.year_group, s.level].filter(Boolean).join(' ').trim())
    .filter(Boolean);
  if (!labels.length) return null;
  const freq = {};
  labels.forEach(l => { freq[l] = (freq[l] || 0) + 1; });
  return Object.entries(freq).sort(([, a], [, b]) => b - a)[0][0];
}

function WalkinSearch({ query, results, adding, onChange, onAdd }) {
  return (
    <div className="space-y-2">
      <input
        className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-da-gold/50"
        placeholder="Search student name…"
        value={query}
        onChange={e => onChange(e.target.value)}
        autoFocus
      />
      {results.length === 0 && query.length >= 2 && (
        <p className="text-xs text-slate-400 text-center py-3">No unassigned students found</p>
      )}
      <ul className="divide-y divide-slate-100 max-h-56 overflow-y-auto rounded-lg border border-slate-100">
        {results.map(s => (
          <li key={s.student_id}>
            <button
              disabled={adding}
              onClick={() => onAdd(s)}
              className="w-full text-left px-3 py-2.5 hover:bg-slate-50 disabled:opacity-50 transition-colors"
            >
              <p className="text-sm font-medium text-slate-800">{s.full_name}</p>
              <p className="text-xs text-slate-400">{s.year_group}{s.school ? ` · ${s.school}` : ""}</p>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function SessionManager({ onImpersonate, onViewProfile, role: _role = "admin", tutorId = null, currentUserId = null, currentUserName = "", onCoverMode, coverSessions = null, highlightSession = null, onClearHighlight }) {
  const role = _role;
  const [profiles, setProfiles] = useState([]);
  const [pendingRequests, setPendingRequests] = useState([]);
  const [classRecordOpen, setClassRecordOpen] = useState({});
  const [bulkText, setBulkText] = useState("");
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState(null);
  const [importSuccess, setImportSuccess] = useState(null);
  const [newCredentials, setNewCredentials] = useState([]); // shown after import
  const [resetModal, setResetModal]   = useState(null); // { name, id, password }
  const [notesModal, setNotesModal]   = useState(null); // { studentId, name, notes }
  const [editModal,  setEditModal]    = useState(null); // { student_id, full_name, year_group, school, session_time, level }
  const [editSaving, setEditSaving]   = useState(false);
  const [yearAdvanceModal, setYearAdvanceModal] = useState(null); // 'jan' | 'oct'
  const [yearAdvancing, setYearAdvancing] = useState(false);
  const [advanceDatesModal, setAdvanceDatesModal] = useState(false);
  const [yearAdvanceOpen, setYearAdvanceOpen] = useState(false);
  const [advanceDates, setAdvanceDates] = useState(() => {
    try {
      const stored = localStorage.getItem("advanceDates");
      return stored ? JSON.parse(stored) : { janMonth: "January", octMonth: "October" };
    } catch { return { janMonth: "January", octMonth: "October" }; }
  });

  // --- WALK-IN STATE ---
  const [walkinModal,   setWalkinModal]   = useState(false);
  const [walkinQuery,   setWalkinQuery]   = useState("");
  const [walkinResults, setWalkinResults] = useState([]);
  const [walkinAdding,  setWalkinAdding]  = useState(false);

  // --- MANUAL ADD STUDENT STATE ---
  const [addModal,        setAddModal]        = useState(false);
  const [addName,         setAddName]         = useState("");
  const [addYear,         setAddYear]         = useState("");
  const [crossTutorMatch, setCrossTutorMatch] = useState(null); // existing student — enroll offer
  const [duplicateWarning,setDuplicateWarning]= useState(null); // { profile + counts } — "same person?" prompt
  const [addSchool,  setAddSchool]    = useState("");
  const [addSession, setAddSession]   = useState("");
  const [addGuest,   setAddGuest]     = useState(false);
  const [addSaving,  setAddSaving]    = useState(false);
  const [addResult,  setAddResult]    = useState(null); // { name, id, password } | null
  const [notesSaving, setNotesSaving] = useState(false);

  // --- CLASS HOMEWORK STATE ---
  const [hwSession,  setHwSession]  = useState(null); // session_time | null
  const [hwTitle,    setHwTitle]    = useState("");
  const [hwNotes,    setHwNotes]    = useState("");
  const [hwDue,      setHwDue]      = useState("");
  const [hwBooklet,  setHwBooklet]  = useState("");
  const [hwSending,  setHwSending]  = useState(false);
  const [hwSent,     setHwSent]     = useState(false);
  const [allBooklets,setAllBooklets]= useState([]);

  // --- CLASS NOTIFICATION STATE ---
  const [classNotifSession, setClassNotifSession] = useState(null);
  const [classNotifTitle, setClassNotifTitle]     = useState("");
  const [classNotifMsg, setClassNotifMsg]         = useState("");
  const [classNotifType, setClassNotifType]       = useState("info");
  const [classNotifSending, setClassNotifSending] = useState(false);
  const [classNotifSent, setClassNotifSent]       = useState(false);

  // --- MULTI-SELECT STATE ---
  const [selectMode, setSelectMode]       = useState(false);
  const [selectedIds, setSelectedIds]     = useState(new Set());

  // --- BULK MOVE STATE ---
  const [bulkMoveModal, setBulkMoveModal] = useState(null); // { count } | null
  const [bulkMoveTarget, setBulkMoveTarget] = useState("");
  const [bulkMoveSaving, setBulkMoveSaving] = useState(false);

  // --- SEARCH STATE ---
  const [searchQuery, setSearchQuery]     = useState(() => sessionStorage.getItem("da_sessions_search") ?? "");

  // --- SESSION MODE STATE ---
  const [sessionSettings, setSessionSettings] = useState({}); // { session_time: { session_type } }
  const [sessionSettingsEnabled, setSessionSettingsEnabled] = useState(true);

  // --- INTERVENTION STATE ---
  const [openInterventionCount, setOpenInterventionCount] = useState(0);

  // --- SUB-TAB STATE ---
  const [sessionTab, setSessionTab]       = useState("my_classes"); // "my_classes" | "cover" | "interventions"

  // --- DRILL-DOWN STATE ---
  const [selectedSession, setSelectedSession] = useState(() => sessionStorage.getItem("da_sessions_selected") ?? null); // null = list, string = detail
  const [detailTab, setDetailTab] = useState("students"); // "students" | "exam"

  // --- EXAM STATE ---
  const [examConfig, setExamConfig]                     = useState({});  // session_time → { duration, paperId, presetId }
  const [activeExams, setActiveExams]                   = useState({});  // session_time → DB row
  const [examPapers, setExamPapers]                     = useState([]);
  const [examSavedPresets, setExamSavedPresets]         = useState([]);
  const [examPresetModal, setExamPresetModal]           = useState(false);
  const [examStudentOverrides, setExamStudentOverrides] = useState({});  // session_time → { studentId: mins }
  const [examShowOverrides, setExamShowOverrides]       = useState({});  // session_time → bool
  const [examTopicOverrides, setExamTopicOverrides]     = useState({});  // session_time → { studentId: string[] }
  const [examTopicPickerOpen, setExamTopicPickerOpen]   = useState(null);
  const [examWarnDismissed, setExamWarnDismissed]       = useState(() => sessionStorage.getItem("examWarnDismissed") === "1");

  // --- ANALYTICS STATE ---
  const [studentStats,          setStudentStats]          = useState({}); // { [student_id]: { acc7, trend, attempts7 } }
  const [strugglingStudentCount,setStrugglingStudentCount] = useState(0); // students <60% accuracy (7d, ≥3 attempts)
  const [strugglingSubtopics,   setStrugglingSubtopics]   = useState({});
  const [weeklyAccuracy,        setWeeklyAccuracy]        = useState(null); // { pct, total } | null

  // --- LOAD STATE (for top-level dashboard fetch only — not for mutations) ---
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);

  // --- UX HOOKS ---
  const toast   = useToast();
  const confirm = useConfirm();

  // Persist student list filters across navigation
  useEffect(() => { sessionStorage.setItem("da_sessions_search",   searchQuery     ?? "");   }, [searchQuery]);
  useEffect(() => { if (selectedSession) sessionStorage.setItem("da_sessions_selected", selectedSession); else sessionStorage.removeItem("da_sessions_selected"); }, [selectedSession]);

  useEffect(() => {
    fetchDashboardData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tutorId]);

  // Fetch exam papers, live exams, and saved presets once per tutor
  useEffect(() => {
    async function fetchExamData() {
      const [{ data: papers }, { data: exams }, { data: presets }] = await Promise.all([
        supabase.from("exam_papers").select("*").order("created_at", { ascending: false }),
        tutorId
          ? supabase.from("live_exams").select("*").eq("tutor_id", tutorId)
          : supabase.from("live_exams").select("*").is("tutor_id", null),
        tutorId
          ? supabase.from("exam_difficulty_presets").select("*").eq("tutor_id", tutorId).order("created_at")
          : Promise.resolve({ data: [] }),
      ]);
      if (papers) setExamPapers(papers);
      if (exams) {
        const map = {};
        exams.forEach(ex => { map[ex.session_time] = ex; });
        setActiveExams(map);
      }
      if (presets) setExamSavedPresets(presets);
    }
    fetchExamData();
  }, [tutorId]); // eslint-disable-line react-hooks/exhaustive-deps

  function getExamConfig(sessionTime) {
    return examConfig[sessionTime] || { duration: 10, paperId: null, presetId: null };
  }

  function patchExamConfig(sessionTime, patch) {
    setExamConfig(prev => ({ ...prev, [sessionTime]: { ...getExamConfig(sessionTime), ...patch } }));
  }

  function resolveExamPreset(presetId) {
    if (!presetId) return null;
    return EXAM_BUILTIN_PRESETS.find(p => p.id === presetId) || examSavedPresets.find(p => p.id === presetId) || null;
  }

  async function toggleExam(sessionTime, currentlyActive) {
    const newStatus = !currentlyActive;
    const cfg       = getExamConfig(sessionTime);
    const overrides = examStudentOverrides[sessionTime] || {};
    const students  = (groupedProfiles[sessionTime] || []);

    setActiveExams(prev => ({ ...prev, [sessionTime]: { ...prev[sessionTime], is_active: newStatus } }));

    try {
      if (!newStatus) {
        let stopQ = supabase.from("live_exams").update({ is_active: false }).eq("session_time", sessionTime);
        if (tutorId) stopQ = stopQ.eq("tutor_id", tutorId); else stopQ = stopQ.is("tutor_id", null);
        const { error: stopErr } = await stopQ;
        if (stopErr) throw stopErr;
        if (students.length > 0) {
          await supabase.from("profiles").update({ exam_time_override: null, exam_topics_override: null })
            .in("student_id", students.map(s => s.student_id));
        }
      } else {
        const rowData = {
          session_time:     sessionTime,
          is_active:        true,
          started_at:       new Date().toISOString(),
          duration_minutes: cfg.duration,
          paper_id:         cfg.paperId || null,
          tutor_id:         tutorId || null,
        };
        let updateQ = supabase.from("live_exams").update(rowData).eq("session_time", sessionTime);
        if (tutorId) updateQ = updateQ.eq("tutor_id", tutorId); else updateQ = updateQ.is("tutor_id", null);
        const { data: updated, error: updateErr } = await updateQ.select("session_time");
        if (updateErr) throw updateErr;
        if (!updated || updated.length === 0) {
          const { error: insertErr } = await supabase.from("live_exams").insert(rowData);
          if (insertErr) throw insertErr;
        }
        const overrideEntries = Object.entries(overrides).filter(([, mins]) => mins != null && mins > 0);
        for (const [studentId, mins] of overrideEntries) {
          await supabase.from("profiles").update({ exam_time_override: Number(mins) }).eq("student_id", studentId);
        }
        const topicOvs = examTopicOverrides[sessionTime] || {};
        for (const [sid, topics] of Object.entries(topicOvs)) {
          if (topics && topics.length > 0) {
            await supabase.from("profiles").update({ exam_topics_override: topics }).eq("student_id", sid);
          }
        }
      }
    } catch (err) {
      console.error("Failed to toggle exam:", err);
      setActiveExams(prev => ({ ...prev, [sessionTime]: { ...prev[sessionTime], is_active: currentlyActive } }));
      toast.error(newStatus ? "Could not start exam" : "Could not end exam", { description: err?.message || "Check your connection and try again." });
    }
  }

  // When a session is highlighted from the calendar, navigate into its detail view
  const highlightRef = useRef(null);
  useEffect(() => {
    if (!highlightSession) return;
    setSelectedSession(highlightSession);
    setSessionTab("my_classes");
    const t = setTimeout(() => {
      if (highlightRef.current) {
        highlightRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      onClearHighlight?.();
    }, 150);
    return () => clearTimeout(t);
  }, [highlightSession]); // eslint-disable-line react-hooks/exhaustive-deps

  async function fetchDashboardData() {
    // Only show the full-screen spinner on the first load — subsequent
    // refreshes after mutations should leave the existing data visible.
    if (profiles.length === 0) setLoading(true);
    setError(null);
    try {
      // 1. Fetch Profiles via enrollment junction table (multi-tutor support)
      const { data: bookletData } = await supabase.from("booklets").select("id, name").order("name");
      if (bookletData) setAllBooklets(bookletData);

      let profilesData = [];
      if (tutorId) {
        // Try junction table first; fall back to profiles.tutor_id if empty/inaccessible
        const { data: enrollments } = await supabase
          .from("tutor_student_enrollments")
          .select("student_id, session_time")
          .eq("tutor_id", tutorId);

        if (enrollments && enrollments.length > 0) {
          // Build a map of student_id → [session_time, ...] so a student
          // enrolled in multiple sessions (e.g. twice a week) appears in
          // each session group in the UI.
          const enrollMap = {};
          enrollments.forEach(e => {
            if (!enrollMap[e.student_id]) enrollMap[e.student_id] = [];
            enrollMap[e.student_id].push(e.session_time);
          });
          const studentIds = Object.keys(enrollMap);
          const { data, error } = await supabase
            .from("profiles").select("*").in("student_id", studentIds).order("full_name");
          if (error) throw error;
          // Expand: emit one profile entry per (student × session)
          profilesData = [];
          for (const p of (data || [])) {
            const sessions = enrollMap[p.student_id] || [p.session_time];
            for (const st of sessions) {
              profilesData.push({ ...p, session_time: st });
            }
          }
        } else {
          // Junction table empty or inaccessible — fall back to profiles.tutor_id
          const { data, error } = await supabase
            .from("profiles").select("*").eq("tutor_id", tutorId).is("archived_at", null).order("full_name");
          if (error) throw error;
          profilesData = data || [];
        }
      } else {
        // Admin without impersonation — load their own students first (admins often
        // also tutor). Only fall back to all-students if they have none of their own.
        let handledAdmin = false;

        if (currentUserId) {
          const { data: ownEnrollments } = await supabase
            .from("tutor_student_enrollments")
            .select("student_id, session_time")
            .eq("tutor_id", currentUserId);

          if (ownEnrollments && ownEnrollments.length > 0) {
            const enrollMap = {};
            ownEnrollments.forEach(e => {
              if (!enrollMap[e.student_id]) enrollMap[e.student_id] = [];
              enrollMap[e.student_id].push(e.session_time);
            });
            const studentIds = Object.keys(enrollMap);
            const { data, error: pErr } = await supabase
              .from("profiles").select("*").in("student_id", studentIds).order("full_name");
            if (pErr) throw pErr;
            profilesData = [];
            for (const p of (data || [])) {
              const sessions = enrollMap[p.student_id] || [p.session_time];
              for (const st of sessions) profilesData.push({ ...p, session_time: st });
            }
            handledAdmin = true;
          } else {
            // Junction table empty — try legacy profiles.tutor_id
            const { data: legacy } = await supabase
              .from("profiles").select("*").eq("tutor_id", currentUserId).is("archived_at", null).order("full_name");
            if (legacy && legacy.length > 0) {
              profilesData = legacy;
              handledAdmin = true;
            }
          }
        }

        if (!handledAdmin) {
          // Pure admin with no personal students — show ALL for management.
          const [{ data: allProfiles, error: pErr2 }, { data: allEnrollments }] = await Promise.all([
            supabase.from("profiles").select("*").is("archived_at", null).order("full_name"),
            supabase.from("tutor_student_enrollments").select("student_id, session_time"),
          ]);
          if (pErr2) throw pErr2;
          const enrollMap2 = {};
          (allEnrollments || []).forEach(e => {
            if (!enrollMap2[e.student_id]) enrollMap2[e.student_id] = [];
            enrollMap2[e.student_id].push(e.session_time);
          });
          profilesData = [];
          for (const p of (allProfiles || [])) {
            const sessions = enrollMap2[p.student_id];
            if (sessions && sessions.length > 0) {
              sessions.forEach(st => profilesData.push({ ...p, session_time: st }));
            } else {
              profilesData.push(p);
            }
          }
        }
      }
      setProfiles(profilesData);

      if (tutorId) {
        const { data: requestData, error: requestError } = await supabase
          .from("enrollment_requests")
          .select("*")
          .eq("tutor_id", tutorId)
          .eq("status", "pending");
        if (requestError) {
          console.warn("Enrollment requests are not enabled yet:", requestError.message);
          setPendingRequests([]);
        } else {
          setPendingRequests(requestData || []);
        }
      } else {
        setPendingRequests([]);
      }

      const sessionOwnerId = tutorId || currentUserId || null;
      const sessionNames = [...new Set(profilesData.map(p => p.session_time).filter(Boolean))];
      if (sessionOwnerId && sessionNames.length > 0) {
        const { data: settingsData, error: settingsError } = await supabase
          .from("tutor_session_settings")
          .select("session_time, session_type, course_year, course_level")
          .eq("tutor_id", sessionOwnerId)
          .in("session_time", sessionNames);
        if (settingsError) {
          setSessionSettingsEnabled(false);
          setSessionSettings({});
        } else {
          const map = {};
          (settingsData || []).forEach(row => { map[row.session_time] = row; });
          setSessionSettings(map);
          setSessionSettingsEnabled(true);
        }
      } else {
        setSessionSettings({});
      }

      // 2. Fetch recent Student Results for analytics — scoped to this tutor's students only
      // so that the "Struggling (7d)" and "7-Day Accuracy" metrics never bleed across tutors.
      const ownStudentIds = [...new Set(profilesData.map(p => p.student_id))];
      let resultsData = [];
      if (ownStudentIds.length > 0) {
        const { data: rd, error: resultsError } = await supabase
          .from('student_results')
          .select('*')
          .in('student_id', ownStudentIds);
        if (resultsError) throw resultsError;
        resultsData = rd || [];
      }

      if (profilesData && resultsData) {

        // --- Weekly accuracy ---
        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
        const weekRows = resultsData.filter(r => new Date(r.created_at) > sevenDaysAgo);
        if (weekRows.length > 0) {
          const wScore = weekRows.reduce((s, r) => s + (r.score || 0), 0);
          const wTotal = weekRows.reduce((s, r) => s + (r.total  || 1), 0);
          setWeeklyAccuracy({ pct: Math.round(wScore / wTotal * 100), total: wTotal });
        } else {
          setWeeklyAccuracy({ pct: null, total: 0 });
        }

        // --- CALC 1c: Per-student 7-day accuracy + week-over-week trend ---
        const now = Date.now();
        const MS7  = 7  * 24 * 60 * 60 * 1000;
        const MS14 = 14 * 24 * 60 * 60 * 1000;
        const thisWeekMap = {}; // student_id → { score, total }
        const prevWeekMap = {}; // student_id → { score, total }
        resultsData.forEach(r => {
          const age = now - new Date(r.created_at).getTime();
          const bucket = age <= MS7 ? thisWeekMap : age <= MS14 ? prevWeekMap : null;
          if (!bucket) return;
          if (!bucket[r.student_id]) bucket[r.student_id] = { score: 0, total: 0 };
          bucket[r.student_id].score += (r.score || 0);
          bucket[r.student_id].total += (r.total || 1);
        });
        const stats = {};
        profilesData.forEach(p => {
          const sid = p.student_id;
          const tw  = thisWeekMap[sid];
          const pw  = prevWeekMap[sid];
          const acc7    = tw && tw.total >= 1 ? Math.round(tw.score / tw.total * 100) : null;
          const accPrev = pw && pw.total >= 1 ? Math.round(pw.score / pw.total * 100) : null;
          stats[sid] = {
            acc7,
            trend:    (acc7 !== null && accPrev !== null) ? acc7 - accPrev : null,
            attempts7: tw?.total ?? 0,
          };
        });
        setStudentStats(stats);

        // --- CALC 1b: Struggling Students (<60% accuracy in last 7 days, ≥3 attempts) ---
        const oneWeekAgo = new Date(Date.now() - MS7);
        const perStudentWeek = {};
        resultsData.forEach(r => {
          if (new Date(r.created_at) > oneWeekAgo) {
            if (!perStudentWeek[r.student_id]) perStudentWeek[r.student_id] = { score: 0, total: 0 };
            perStudentWeek[r.student_id].score += (r.score || 0);
            perStudentWeek[r.student_id].total += (r.total || 1);
          }
        });
        const strugglingCount = Object.values(perStudentWeek)
          .filter(s => s.total >= 3 && s.score / s.total < 0.60)
          .length;
        setStrugglingStudentCount(strugglingCount);

        // --- CALC 2: Struggling Subtopics per Session (< 60% accuracy) ---
        const subtopicStats = {}; // session -> subtopic -> { score, total }
        
        resultsData.forEach(r => {
          const student = profilesData.find(p => p.student_id === r.student_id);
          if (!student || !student.session_time) return;
          
          const session = student.session_time;
          if (!subtopicStats[session]) subtopicStats[session] = {};
          if (!subtopicStats[session][r.subtopic]) {
            subtopicStats[session][r.subtopic] = { score: 0, total: 0 };
          }

          subtopicStats[session][r.subtopic].score += r.score;
          subtopicStats[session][r.subtopic].total += r.total;
        });

        const struggling = {};
        Object.keys(subtopicStats).forEach(session => {
          struggling[session] = [];
          Object.keys(subtopicStats[session]).forEach(sub => {
            const stat = subtopicStats[session][sub];
            // Flag if they've attempted it enough times but score is low
            if (stat.total >= 5 && (stat.score / stat.total) < 0.6) {
              struggling[session].push(sub);
            }
          });
        });
        setStrugglingSubtopics(struggling);
      }

      // Auto-detect at-risk students and open interventions where needed
      if (tutorId && profilesData.length > 0) {
        autoCreateInterventions(profilesData, resultsData).catch(console.error);
      }
    } catch (err) {
      console.error("Error fetching dashboard data:", err);
      setError(err);
    } finally {
      setLoading(false);
    }
  }

  function toggleClassRecord(sessionName) {
    setClassRecordOpen(prev => ({ ...prev, [sessionName]: !prev[sessionName] }));
  }

  function getSessionType(sessionName) {
    return sessionSettings[sessionName]?.session_type || "private";
  }

  async function setSessionType(sessionName, sessionType) {
    const sessionOwnerId = tutorId || currentUserId || null;
    if (!sessionOwnerId || !sessionName) return;
    if (!sessionSettingsEnabled) {
      toast.error("Session types are not enabled yet", {
        description: "Run supabase/migrations/202605280004_session_types_and_class_coverage.sql first.",
      });
      return;
    }

    setSessionSettings(prev => ({
      ...prev,
      [sessionName]: {
        ...(prev[sessionName] || {}),
        session_time: sessionName,
        session_type: sessionType,
      },
    }));

    const { error } = await supabase.from("tutor_session_settings").upsert(
      {
        tutor_id: sessionOwnerId,
        session_time: sessionName,
        session_type: sessionType,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "tutor_id,session_time" }
    );

    if (error) {
      setSessionSettingsEnabled(false);
      toast.error("Couldn't save session type", {
        description: "Run the session types migration, then try again.",
      });
    }
  }

  async function removeStudent(studentId, studentName, sourceSession, e) {
    e.stopPropagation();

    // ── Fetch real row counts so the tutor knows exactly what will be lost ──
    const [
      { count: resultCount  },
      { count: recordCount  },
      { count: masteryCount },
      { count: notifCount   },
      { count: hwCount      },
    ] = await Promise.all([
      supabase.from("student_results")    .select("*", { count: "exact", head: true }).eq("student_id", studentId),
      supabase.from("class_records")      .select("*", { count: "exact", head: true }).eq("student_id", studentId),
      supabase.from("topic_mastery")      .select("*", { count: "exact", head: true }).eq("student_id", studentId),
      supabase.from("notifications")      .select("*", { count: "exact", head: true }).eq("student_id", studentId),
      supabase.from("homework_completions").select("*", { count: "exact", head: true }).eq("student_id", studentId),
    ]);

    const _dataLines = [
      resultCount  > 0 ? `${resultCount} quiz result${resultCount  !== 1 ? "s" : ""}` : null,
      recordCount  > 0 ? `${recordCount} class record${recordCount !== 1 ? "s" : ""}` : null,
      masteryCount > 0 ? `${masteryCount} mastery entr${masteryCount !== 1 ? "ies" : "y"}` : null,
      notifCount   > 0 ? `${notifCount} notification${notifCount   !== 1 ? "s" : ""}` : null,
      hwCount      > 0 ? `${hwCount} homework completion${hwCount   !== 1 ? "s" : ""}` : null,
    ].filter(Boolean);

    const isTutor = !!tutorId;
    const needsApproval = role === "teacher";
    const ok = await confirm(
      isTutor ? `Remove ${studentName} from your class?` : `Archive ${studentName}?`,
      {
        title: isTutor ? "Remove from class" : "Archive student",
        description: isTutor
          ? "Removes them from your class list. Their account and all progress is preserved — they can still log in and remain in any other classes they belong to."
          : "Removes them from the active roster. Their account and all data (quiz results, mastery, class records) are preserved and will be restored if they are re-enrolled.",
        confirmLabel: isTutor ? "Remove" : "Archive",
        variant: "danger",
      }
    );
    if (!ok) return;

    try {
      if (isTutor) {
        // Just unenroll from this tutor — student account and data stays intact
        const { error } = needsApproval
          ? await supabase.rpc("submit_enrollment_request", {
              p_student_id: studentId,
              p_action: "remove",
              p_target_session: null,
              p_reason: "",
              p_source_session: sourceSession || null,
            })
          : await supabase
              .from("tutor_student_enrollments")
              .delete()
              .eq("student_id", studentId)
              .eq("tutor_id", tutorId)
              .eq("session_time", sourceSession);
        if (error) throw error;
      } else {
        // Admin: soft-delete — mark archived and remove all enrollments.
        // Quiz results, mastery, class records etc. are fully preserved.
        const [{ error: archiveErr }, { error: enrollErr }] = await Promise.all([
          supabase
            .from("profiles")
            .update({ archived_at: new Date().toISOString(), tutor_id: null })
            .eq("student_id", studentId),
          supabase
            .from("tutor_student_enrollments")
            .delete()
            .eq("student_id", studentId),
        ]);
        if (archiveErr) throw archiveErr;
        if (enrollErr) throw enrollErr;
      }
      await fetchDashboardData();
      if (needsApproval) {
        toast.info("Removal request submitted - waiting for admin approval");
      } else if (isTutor) {
        toast.success(`${studentName} removed from the class`);
      } else {
        toast.success(`${studentName} archived - their data is preserved`);
      }
    } catch (err) {
      console.error("Error removing student:", err);
      toast.error("Failed to remove student", { description: err.message });
    }
  }

  function openNotesModal(student, e) {
    e.stopPropagation();
    setNotesModal({ studentId: student.student_id, name: student.full_name, notes: student.notes || "" });
  }

  async function saveNotes() {
    if (!notesModal) return;
    setNotesSaving(true);
    await supabase
      .from("profiles")
      .update({ notes: notesModal.notes })
      .eq("student_id", notesModal.studentId);
    // Update local state so the profile reflects new notes without full refetch
    setProfiles(prev => prev.map(p =>
      p.student_id === notesModal.studentId ? { ...p, notes: notesModal.notes } : p
    ));
    setNotesSaving(false);
    setNotesModal(null);
  }

  // ── Edit student details ──────────────────────────────────────────────────
  function openEditModal(student, e) {
    e.stopPropagation();
    setEditModal({
      student_id:   student.student_id,
      full_name:    student.full_name,
      year_group:   student.year_group  || "",
      school:       student.school      || "",
      session_time: student.session_time || "",
      source_session: student.session_time || "",
      level:        student.level       || "",
    });
  }

  async function saveEditModal() {
    if (!editModal) return;
    setEditSaving(true);
    // Parse combined year+level if the tutor typed something like "11 2U"
    const { yearGroup: parsedYG, level: autoLevel } = parseYearAndLevel(editModal.year_group.trim());
    const sessionTime = normalizeSessionTime(editModal.session_time.trim()) || null;
    const profileUpdate = {
      year_group: parsedYG || null,
      school:     editModal.school.trim() || null,
      // Explicit level dropdown wins; fall back to auto-parsed level
      level:      (editModal.level.trim() || autoLevel) || null,
    };
    await supabase.from("profiles").update(profileUpdate).eq("student_id", editModal.student_id);
    // session_time is per-enrollment — update junction table for tutors, profiles for admin
    if (tutorId) {
      const { error } = role === "teacher"
        ? await supabase.rpc("submit_enrollment_request", {
            p_student_id: editModal.student_id,
            p_action: "move",
            p_target_session: sessionTime,
            p_reason: "",
            p_source_session: editModal.source_session || null,
          })
        : await supabase
            .from("tutor_student_enrollments")
            .update({ session_time: sessionTime })
            .eq("student_id", editModal.student_id)
            .eq("tutor_id", tutorId)
            .eq("session_time", editModal.source_session || null);
      if (error) {
        setEditSaving(false);
        toast.error("Failed to move student", { description: error.message });
        return;
      }
    } else {
      await supabase.from("profiles").update({ session_time: sessionTime }).eq("student_id", editModal.student_id);
    }
    const update = { ...profileUpdate, session_time: sessionTime };
    setProfiles(prev => prev.map(p =>
      p.student_id === editModal.student_id && p.session_time === editModal.source_session ? { ...p, ...update } : p
    ));
    setEditSaving(false);
    setEditModal(null);
  }

  function saveAdvanceDates(next) {
    setAdvanceDates(next);
    localStorage.setItem("advanceDates", JSON.stringify(next));
    setAdvanceDatesModal(false);
  }

  // ── Year-group advance ────────────────────────────────────────────────────
  async function runYearAdvance(mode) {
    // mode === 'jan': advance Y7-Y10 and Y12 (Y11 stays until Oct)
    // mode === 'oct': advance Y11 → Y12 only
    setYearAdvancing(true);
    const toUpdate = profiles.filter(p => {
      const n = extractYearNum(p.year_group);
      if (n === null) return false;
      if (mode === 'oct') return n === 11;
      // Jan: advance 7-10 (not 11 which waits for Oct, not 12 which just graduated)
      return n >= 7 && n <= 10;
    });
    await Promise.all(toUpdate.map(p =>
      supabase.from("profiles")
        .update({ year_group: advanceYearGroup(p.year_group) })
        .eq("student_id", p.student_id)
    ));
    setYearAdvancing(false);
    setYearAdvanceModal(null);
    await fetchDashboardData();
  }

  // ── Manual Add Student ────────────────────────────────────────────────────
  async function handleAddStudent() {
    if (!addName.trim()) return;
    setAddSaving(true);

    // Fetch all profiles whose name matches (case-insensitive).
    const { data: globalMatches } = await supabase
      .from("profiles")
      .select("student_id, full_name, year_group, school, session_time, tutor_id, has_password")
      .ilike("full_name", addName.trim());

    // ── Field-level similarity check ──────────────────────────────────────
    // A match is only considered "potentially the same person" when every
    // field the tutor filled in agrees with the stored value.  If school or
    // year differ the records are different students — don't prompt at all.
    const normSchool = addSchool.trim().toLowerCase();
    const normYear   = (normalizeYearGroup(addYear) || "").toLowerCase();

    function isExactMatch(p) {
      const dbSchool = (p.school     || "").trim().toLowerCase();
      const dbYear   = (p.year_group || "").trim().toLowerCase();
      // If both sides have a school and they differ → different person
      if (normSchool && dbSchool && normSchool !== dbSchool) return false;
      // If both sides have a year and they differ → different person
      if (normYear && dbYear && normYear !== dbYear) return false;
      return true;
    }

    const exactMatches = (globalMatches || []).filter(isExactMatch);

    // ── Already in THIS tutor's roster? ───────────────────────────────────
    const alreadyEnrolled = exactMatches.find(
      p => profiles.some(localP => localP.student_id === p.student_id)
    );
    if (alreadyEnrolled) {
      const requestedSession = normalizeSessionTime(addSession.trim()) || null;
      const inThisSession = profiles.some(
        p => p.student_id === alreadyEnrolled.student_id && p.session_time === requestedSession
      );
      if (inThisSession) {
        setAddSaving(false);
        toast.info(`${alreadyEnrolled.full_name} is already in this session`);
        return;
      }
      // In a different session under this tutor — offer cross-session enroll
      const [{ count: resultCount }, { count: masteryCount }] = await Promise.all([
        supabase.from("student_results").select("*", { count: "exact", head: true }).eq("student_id", alreadyEnrolled.student_id),
        supabase.from("topic_mastery")  .select("*", { count: "exact", head: true }).eq("student_id", alreadyEnrolled.student_id),
      ]);
      setAddSaving(false);
      setCrossTutorMatch({ ...alreadyEnrolled, resultCount: resultCount || 0, masteryCount: masteryCount || 0, sameTutor: true });
      return;
    }

    // ── Exact match exists outside this class — ask "same person?" ─────────
    // Only trigger when ALL typed fields agree. Different school or year
    // means it's a legitimately different student → skip straight to create.
    const crossExact = exactMatches.find(
      p => !profiles.some(localP => localP.student_id === p.student_id)
    );
    if (crossExact) {
      const [{ count: resultCount }, { count: masteryCount }] = await Promise.all([
        supabase.from("student_results").select("*", { count: "exact", head: true }).eq("student_id", crossExact.student_id),
        supabase.from("topic_mastery")  .select("*", { count: "exact", head: true }).eq("student_id", crossExact.student_id),
      ]);
      setAddSaving(false);
      setDuplicateWarning({ ...crossExact, resultCount: resultCount || 0, masteryCount: masteryCount || 0 });
      return;
    }

    // ── No match at all → create a brand-new account ──────────────────────
    await doCreateNew();
  }

  // ── Create a brand-new student account (bypasses duplicate checks) ────────
  async function doCreateNew() {
    const student_id = generateStudentId(addName.trim());
    const pwd        = generatePassword();
    const sessionTime = normalizeSessionTime(addSession.trim()) || null;

    // Step 1 — create the profile row + enrollment
    const { error } = await supabase.rpc("bulk_import_students", {
      p_students: [{
        student_id,
        full_name:    addName.trim(),
        year_group:   normalizeYearGroup(addYear) || null,
        level:        null,
        school:       addSchool.trim()            || null,
        session_time: sessionTime,
        tutor_id:     tutorId                     || null,
        password:     null, // Auth is now handled by the edge function below
      }],
    });
    if (error) {
      setAddSaving(false);
      toast.error("Failed to add student", { description: error.message });
      return;
    }

    // Step 2 — create the Supabase Auth user so the student can actually log in
    const { data: authData, error: authError } = await supabase.functions.invoke(
      "set-student-password",
      { body: { student_id, password: pwd } },
    );
    setAddSaving(false);
    if (authError || authData?.error) {
      toast.error("Profile created but login setup failed", {
        description: authError?.message || authData?.error ||
          "Open Supabase → Auth → Users and manually create the account.",
      });
      // Still show the credential card — tutor can manually set up auth later
    }

    setDuplicateWarning(null);
    setAddResult({ name: addName.trim(), id: student_id, password: pwd });
    setAddName(""); setAddYear(""); setAddSchool(""); setAddSession("");
    await fetchDashboardData();
  }

  // ── Enroll an existing student from another class into this roster ──────────
  // Unlike the old "transfer" this does NOT remove them from their other tutor —
  // it just adds a new row to the junction table so they appear in both classes.
  async function doTransferStudent() {
    if (!crossTutorMatch) return;
    setAddSaving(true);
    const sessionTime = normalizeSessionTime(addSession.trim()) || crossTutorMatch.session_time || null;
    // Insert into junction table — student keeps their existing enrollments.
    // Conflict key includes session_time so the same student can be enrolled
    // in multiple sessions under the same tutor (e.g. twice a week).
    const { data: request, error } = role === "teacher"
      ? await supabase.rpc("submit_enrollment_request", {
          p_student_id: crossTutorMatch.student_id,
          p_action: "readd",
          p_target_session: sessionTime,
          p_reason: "",
          p_source_session: null,
        })
      : await supabase
          .from("tutor_student_enrollments")
          .upsert(
            { tutor_id: tutorId, student_id: crossTutorMatch.student_id, session_time: sessionTime },
            { onConflict: "tutor_id,student_id,session_time" }
          );
    // Keep profiles.tutor_id in sync for cross-tutor transfers only.
    // For same-tutor cross-session adds the profile row is already correct.
    // Always clear archived_at so a previously-archived student becomes active again.
    if (!error && request?.status !== "pending") {
      await supabase
        .from("profiles")
        .update({ archived_at: null })
        .eq("student_id", crossTutorMatch.student_id);
    }
    setAddSaving(false);
    if (error) {
      toast.error("Failed to add student", { description: error.message });
      return;
    }
    const name = crossTutorMatch.full_name;
    setCrossTutorMatch(null);
    closeAddModal();
    await fetchDashboardData();
    if (request?.status === "pending") {
      toast.info("This student was previously in your class. Re-enrollment requires admin approval.");
    } else {
      toast.success(`${name} added to your class - all their progress is intact`);
    }
  }

  function closeAddModal() {
    setAddModal(false);
    setAddResult(null);
    setCrossTutorMatch(null);
    setDuplicateWarning(null);
    setAddName(""); setAddYear(""); setAddSchool(""); setAddSession(""); setAddGuest(false);
  }

  async function promoteGuest(studentId) {
    await supabase.from("profiles").update({ is_guest: false }).eq("student_id", studentId);
    setProfiles(prev => prev.map(p => p.student_id === studentId ? { ...p, is_guest: false } : p));
  }

  // ── Class Homework ────────────────────────────────────────────────────────
  async function sendClassHomework(sessionTime) {
    if (!hwTitle.trim() || hwSending) return;
    setHwSending(true);
    const { data: { user } } = await supabase.auth.getUser();
    const students = groupedProfiles[sessionTime] || [];
    const subject  = deriveSubjectFromStudents(students);
    const { error } = await supabase.from("homework_assignments").insert({
      tutor_id:     user?.id,
      scope:        "class",
      session_time: sessionTime,
      booklet_id:   hwBooklet || null,
      title:        hwTitle.trim(),
      notes:        hwNotes.trim() || null,
      due_date:     hwDue || null,
      subject:      subject || null,
    });
    setHwSending(false);

    if (error) {
      console.error("sendClassHomework failed:", error);
      toast.error("Couldn't assign homework", { description: error.message });
      return;
    }

    setHwSent(true);
    toast.success(`Homework sent to ${sessionTime}`);
    setTimeout(() => {
      setHwSent(false);
      setHwSession(null);
      setHwTitle(""); setHwNotes(""); setHwDue(""); setHwBooklet("");
    }, 2000);
  }

  function openHwForm(session) {
    setHwSession(prev => prev === session ? null : session);
    setHwTitle(""); setHwNotes(""); setHwDue(""); setHwBooklet(""); setHwSent(false);
    // close notif if open
    setClassNotifSession(null);
  }

  // ── Class Notification ────────────────────────────────────────────────────
  async function sendClassNotification(students) {
    if (!classNotifTitle.trim() || classNotifSending) return;
    setClassNotifSending(true);
    const sessionTime = students[0]?.session_time || null;
    const subject     = deriveSubjectFromStudents(students);
    const rows = students.map(s => ({
      student_id:   s.student_id,
      title:        classNotifTitle.trim(),
      message:      classNotifMsg.trim() || null,
      type:         classNotifType,
      read:         false,
      sender_name:  currentUserName || null,
      session_time: sessionTime,
      subject:      subject || null,
    }));
    const { error } = await supabase.from("notifications").insert(rows);
    setClassNotifSending(false);

    if (error) {
      console.error("sendClassNotification failed:", error);
      toast.error("Couldn't send notification", { description: error.message });
      return;
    }

    setClassNotifSent(true);
    toast.success(`Notification sent to ${students.length} student${students.length === 1 ? "" : "s"}`);
    setTimeout(() => {
      setClassNotifSent(false);
      setClassNotifSession(null);
      setClassNotifTitle("");
      setClassNotifMsg("");
      setClassNotifType("info");
    }, 2000);
  }

  function openClassNotif(session) {
    setClassNotifSession(prev => prev === session ? null : session);
    setClassNotifTitle("");
    setClassNotifMsg("");
    setClassNotifType("info");
    setClassNotifSent(false);
  }

  // ── Academic Intervention Auto-Detection ─────────────────────────────────
  // Runs after fetchDashboardData for tutors. Identifies at-risk students and
  // auto-opens an intervention if one isn't already open for that trigger type.
  async function autoCreateInterventions(profilesData, resultsData) {
    if (!tutorId) return; // tutors only — admins view all via InterventionsTab
    const now = Date.now();

    // Read thresholds from localStorage (falls back to defaults if not configured)
    const thresholds   = loadThresholds();
    const MS_WINDOW    = thresholds.dayWindow    * 24 * 60 * 60 * 1000;
    const MS_INACTIVE  = thresholds.inactiveDays * 24 * 60 * 60 * 1000;
    const accuracyFrac = thresholds.accuracyPct  / 100;
    const minAttempts  = thresholds.minAttempts;

    const atRisk = [];
    const sourceLabel = source => source || "quiz";
    const makeGoal = text => ({ id: crypto.randomUUID(), text, done: false });

    const uniqueIds = [...new Set(profilesData.map(p => p.student_id))];
    uniqueIds.forEach(sid => {
      const sAll   = resultsData.filter(r => r.student_id === sid);
      const recent = sAll.filter(r => now - new Date(r.created_at).getTime() <= MS_WINDOW);

      // Trigger 1 — low quiz accuracy (below threshold %, ≥ minAttempts quiz attempts in window)
      const recentQuiz = recent;
      const att = recentQuiz.reduce((a, r) => a + (r.total  || 1), 0);
      const cor = recentQuiz.reduce((a, r) => a + (r.score || 0), 0);
      if (att >= minAttempts && cor / att < accuracyFrac) {
        const bySource = {};
        const bySubtopic = {};
        recentQuiz.forEach(r => {
          const source = sourceLabel(r.source);
          bySource[source] = (bySource[source] || 0) + (r.total || 1);
          const subtopic = r.subtopic || "Unknown subtopic";
          if (!bySubtopic[subtopic]) bySubtopic[subtopic] = { score: 0, total: 0 };
          bySubtopic[subtopic].score += (r.score || 0);
          bySubtopic[subtopic].total += (r.total || 1);
        });
        const weakestSubtopics = Object.entries(bySubtopic)
          .filter(([, stat]) => stat.total >= 2)
          .map(([subtopic, stat]) => ({
            subtopic,
            score: Number(stat.score.toFixed(1)),
            total: stat.total,
            accuracy: Math.round(stat.score / stat.total * 100),
          }))
          .sort((a, b) => a.accuracy - b.accuracy || b.total - a.total)
          .slice(0, 3);
        const accuracy = Math.round(cor / att * 100);
        atRisk.push({
          student_id: sid,
          type: "low_accuracy",
          data: {
            accuracy,
            attempts: att,
            score: Number(cor.toFixed(1)),
            thresholdPct: thresholds.accuracyPct,
            dayWindow: thresholds.dayWindow,
            minAttempts,
            sourceBreakdown: bySource,
            weakestSubtopics,
          },
          goals: [
            makeGoal(`Lift recent quiz accuracy to ${Math.max(thresholds.accuracyPct + 10, 65)}% by the review date`),
            makeGoal(weakestSubtopics[0]?.subtopic ? `Rebuild confidence on ${weakestSubtopics[0].subtopic}` : "Identify and revise the weakest subtopic"),
          ],
        });
      }

      // Trigger 2 — inactive (no activity in inactiveDays, but has historical results)
      const recentForInactive = sAll.filter(r => now - new Date(r.created_at).getTime() <= MS_INACTIVE);
      if (sAll.length > 0 && recentForInactive.length === 0) {
        const latest = [...sAll].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0];
        const daysInactive = Math.floor((now - new Date(latest.created_at).getTime()) / 86_400_000);
        atRisk.push({
          student_id: sid,
          type: "inactive",
          data: {
            daysInactive,
            inactiveDays: thresholds.inactiveDays,
            lastActivityAt: latest.created_at,
            lastSubtopic: latest.subtopic || null,
          },
          goals: [
            makeGoal("Complete one short practice session before the review date"),
            makeGoal("Confirm the student has a clear study plan for the next week"),
          ],
        });
      }
    });

    if (atRisk.length === 0) {
      // Still refresh count (might have changed if resolved externally)
      const { count } = await supabase
        .from("interventions")
        .select("*", { count: "exact", head: true })
        .eq("tutor_id", tutorId)
        .neq("status", "resolved");
      setOpenInterventionCount(count || 0);
      return;
    }

    // Check existing open interventions so we don't create duplicates
    const atRiskIds = [...new Set(atRisk.map(x => x.student_id))];
    const { data: existing } = await supabase
      .from("interventions")
      .select("student_id, trigger_type")
      .in("student_id", atRiskIds)
      .eq("tutor_id", tutorId)
      .neq("status", "resolved");

    const existingSet = new Set((existing || []).map(x => `${x.student_id}:${x.trigger_type}`));
    const toCreate = atRisk.filter(x => !existingSet.has(`${x.student_id}:${x.type}`));

    if (toCreate.length > 0) {
      const reviewDate = new Date(now + MS_WINDOW).toISOString().slice(0, 10);
      await supabase.from("interventions").insert(
        toCreate.map(x => ({
          student_id:   x.student_id,
          tutor_id:     tutorId,
          trigger_type: x.type,
          trigger_data: x.data,
          status:       "open",
          goals:        x.goals || [],
          review_date:  reviewDate,
          created_by:   currentUserId || tutorId,
        }))
      );
    }

    // Refresh badge count
    const { count } = await supabase
      .from("interventions")
      .select("*", { count: "exact", head: true })
      .eq("tutor_id", tutorId)
      .neq("status", "resolved");
    setOpenInterventionCount(count || 0);
  }

  // ── PDF Progress Report ───────────────────────────────────────────────────
  async function generateReport(student, e) {
    e.stopPropagation();
    const [{ data: results }, { data: mastery }] = await Promise.all([
      supabase.from("student_results").select("*").eq("student_id", student.student_id).order("created_at"),
      supabase.from("topic_mastery").select("*").eq("student_id", student.student_id).order("points", { ascending: false }),
    ]);

    const r = results || [], m = mastery || [];

    // Split by source
    const quizR  = r.filter(x => !x.source || x.source === 'exam');
    const sumAtt = arr => arr.reduce((a, x) => a + (x.total || 1), 0);
    const sumCor = arr => arr.reduce((a, x) => a + (x.score || 0), 0);
    const pct    = (cor, att) => att > 0 ? Math.round(cor / att * 100) : null;

    const quizAtt  = sumAtt(quizR), quizCor  = sumCor(quizR);
    const quizPct  = pct(quizCor, quizAtt);

    // Per-subtopic trend: split quiz attempts chronologically, compare early vs recent accuracy
    // Requires ≥6 attempts for a meaningful trend; fewer shows score only with no arrow
    const subTrend = {};
    const quizSubtopics = [...new Set(quizR.map(x => x.subtopic).filter(Boolean))];
    quizSubtopics.forEach(sub => {
      const attempts = quizR.filter(x => x.subtopic === sub).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
      if (attempts.length < 6) return;
      const half = Math.floor(attempts.length / 2);
      const earlySlice  = attempts.slice(0, half);
      const recentSlice = attempts.slice(half);
      const earlyPct  = Math.round(earlySlice.reduce((a, x) => a + (x.score || 0), 0) / earlySlice.reduce((a, x) => a + (x.total || 1), 0) * 100);
      const recentPct = Math.round(recentSlice.reduce((a, x) => a + (x.score || 0), 0) / recentSlice.reduce((a, x) => a + (x.total || 1), 0) * 100);
      subTrend[sub] = { earlyPct, recentPct, delta: recentPct - earlyPct };
    });

    // Per-subtopic quiz vs practice scores for the mastery table
    const subQuiz = {};
    quizR.forEach(x => {
      if (!x.subtopic) return;
      if (!subQuiz[x.subtopic]) subQuiz[x.subtopic] = { correct: 0, total: 0 };
      subQuiz[x.subtopic].correct += x.score || 0;
      subQuiz[x.subtopic].total   += x.total  || 1;
    });
    // Weak areas — quiz only (pct < 60, at least 3 attempts)
    const weak = Object.entries(subQuiz)
      .map(([sub, s]) => ({ subtopic: sub, topic: (quizR.find(x => x.subtopic === sub) || {}).topic, ...s }))
      .filter(s => s.total >= 3 && (s.correct / s.total) < 0.60)
      .sort((a, b) => (a.correct / a.total) - (b.correct / b.total)).slice(0, 5);

    const today = new Date().toLocaleDateString("en-AU", { day: "numeric", month: "long", year: "numeric" });
    const pctColour = p => p === null ? "#94a3b8" : p >= 70 ? "#59549a" : p >= 50 ? "#f59e0b" : "#ef4444";
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<title>Progress Report — ${student.full_name}</title>
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800;900&display=swap" rel="stylesheet"/>
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background:#fff; color:#0f172a; padding:40px; max-width:800px; margin:0 auto; }
  @media print {
    body { padding: 20px; }
    .no-print { display: none !important; }
    @page { margin: 1cm; }
  }
  h1 { font-size:26px; font-weight:900; color:#0f172a; }
  h2 { font-size:13px; font-weight:800; color:#64748b; text-transform:uppercase; letter-spacing:.08em; margin-bottom:12px; }
  .header { display:flex; align-items:flex-start; justify-content:space-between; margin-bottom:32px; padding-bottom:22px; border-bottom:2px solid #f1f5f9; }
  .logo { font-size:13px; font-weight:900; color:#2563eb; letter-spacing:.05em; text-transform:uppercase; }
  .meta { font-size:13px; color:#64748b; margin-top:6px; }
  .summary-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:12px; margin-bottom:28px; }
  .stat { background:#f8fafc; border:1px solid #e2e8f0; border-radius:12px; padding:16px; }
  .stat .val { font-size:26px; font-weight:900; }
  .stat .lbl { font-size:10px; font-weight:700; color:#94a3b8; text-transform:uppercase; letter-spacing:.06em; margin-top:3px; }
  table { width:100%; border-collapse:collapse; border-radius:12px; overflow:hidden; border:1px solid #e2e8f0; margin-bottom:28px; }
  th { background:#f8fafc; text-align:left; padding:10px 14px; font-size:11px; font-weight:800; color:#94a3b8; text-transform:uppercase; letter-spacing:.06em; }
  td { padding:10px 14px; font-size:13px; border-top:1px solid #f1f5f9; }
  .score-good { font-weight:900; color:#59549a; }
  .score-mid  { font-weight:900; color:#f59e0b; }
  .score-low  { font-weight:900; color:#ef4444; }
  .score-none { font-weight:700; color:#94a3b8; }
  .trend-up   { font-weight:800; color:#59549a; font-size:12px; }
  .trend-down { font-weight:800; color:#f97316; font-size:12px; }
  .trend-flat { font-weight:700; color:#94a3b8; font-size:12px; }
  .weak-row { background:#fff7ed; }
  .weak-sub { font-weight:800; color:#0f172a; }
  .weak-pct { font-weight:900; color:#ef4444; }
  .footer { margin-top:36px; padding-top:16px; border-top:1px solid #f1f5f9; font-size:11px; color:#cbd5e1; text-align:center; }
  .print-btn { display:inline-flex; align-items:center; gap:8px; background:#2563eb; color:#fff; border:none; border-radius:10px; padding:10px 20px; font-size:14px; font-weight:800; cursor:pointer; margin-bottom:28px; }
  .print-btn:hover { background:#1d4ed8; }
  .section { margin-bottom:28px; }
  .empty { color:#94a3b8; font-size:13px; font-style:italic; padding:12px 0; }
  .hint { font-size:11px; color:#94a3b8; margin-bottom:10px; }
</style>
</head>
<body>
<button class="print-btn no-print" onclick="window.print()">🖨 Print / Save as PDF</button>

<div class="header">
  <div>
    <div class="logo">DA Tuition Centre</div>
    <h1>${student.full_name}</h1>
    <div class="meta">${student.year_group || ""}${student.school ? " · " + student.school : ""} · Report generated ${today}</div>
  </div>
  <div style="text-align:right;font-size:12px;color:#94a3b8;padding-top:4px">Progress Report</div>
</div>

<div class="summary-grid">
  <div class="stat">
    <div class="val" style="color:${pctColour(quizPct)}">${quizPct !== null ? quizPct + "%" : "—"}</div>
    <div class="lbl">Quiz accuracy</div>
  </div>
  <div class="stat">
    <div class="val" style="color:#0f172a">${Object.keys(subQuiz).length}</div>
    <div class="lbl">Topics assessed</div>
  </div>
  <div class="stat">
    <div class="val" style="color:${weak.length > 0 ? "#f59e0b" : "#59549a"}">${weak.length}</div>
    <div class="lbl">Areas needing focus</div>
  </div>
</div>

<div class="section">
  <h2>Topic Performance</h2>
  <p class="hint">Quiz scores only. Progress column shows improvement from first attempts to recent attempts (shown where 6+ quiz questions have been answered on a topic).</p>
  ${m.length === 0 ? '<p class="empty">No quiz data recorded yet.</p>' : `
  <table>
    <thead><tr><th>Topic</th><th>Subtopic</th><th style="text-align:right">Score</th><th style="text-align:right">Progress</th></tr></thead>
    <tbody>
      ${m.filter(x => subQuiz[x.subtopic]).map(x => {
        const qz = subQuiz[x.subtopic];
        const scorePct = qz && qz.total > 0 ? Math.round(qz.correct / qz.total * 100) : null;
        const scoreClass = scorePct === null ? "score-none" : scorePct >= 70 ? "score-good" : scorePct >= 50 ? "score-mid" : "score-low";
        const scoreStr = scorePct !== null ? scorePct + "%" : "—";
        const tr = subTrend[x.subtopic];
        let trendHtml = '<span class="trend-flat">—</span>';
        if (tr) {
          if (tr.delta >= 8)       trendHtml = '<span class="trend-up">↑ Improving (' + (tr.delta > 0 ? '+' : '') + tr.delta + '%)</span>';
          else if (tr.delta <= -8) trendHtml = '<span class="trend-down">↓ Dropped (' + tr.delta + '%)</span>';
          else                     trendHtml = '<span class="trend-flat">→ Steady (' + (tr.delta > 0 ? '+' : '') + tr.delta + '%)</span>';
        }
        return '<tr><td style="color:#64748b;font-size:12px">' + (x.topic || "—") + '</td><td style="font-weight:700">' + x.subtopic + '</td><td style="text-align:right" class="' + scoreClass + '">' + scoreStr + '</td><td style="text-align:right">' + trendHtml + '</td></tr>';
      }).join("")}
    </tbody>
  </table>`}
</div>

<div class="section">
  <h2>Topics to Focus On</h2>
  <p class="hint">Topics where quiz accuracy is below 60% with at least 3 attempts. These are the areas most worth reviewing at home or in the next session.</p>
  ${weak.length === 0 ? '<p class="empty">No weak areas identified — keep it up!</p>' : `
  <table>
    <thead><tr><th>Topic</th><th>Subtopic</th><th style="text-align:right">Accuracy</th><th style="text-align:right">Attempts</th></tr></thead>
    <tbody>
      ${weak.map(s => `<tr class="weak-row">
        <td style="color:#64748b;font-size:12px">${s.topic || "—"}</td>
        <td class="weak-sub">${s.subtopic || "—"}</td>
        <td class="weak-pct" style="text-align:right">${Math.round(s.correct / s.total * 100)}%</td>
        <td style="text-align:right;color:#64748b">${s.total}</td>
      </tr>`).join("")}
    </tbody>
  </table>`}
</div>

${student.notes ? `<div class="section">
  <h2>Tutor Notes</h2>
  <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;font-size:13px;line-height:1.6;color:#334155">${student.notes.replace(/\n/g, "<br/>")}</div>
</div>` : ""}

<div class="footer">DA Tuition Centre · Confidential — for internal use only · ${today}</div>
</body></html>`;

    const w = window.open("", "_blank");
    w.document.write(html);
    w.document.close();
  }

  // Stage 1 — just open the modal showing current login details
  function openPasswordModal(student, e) {
    e.stopPropagation();
    setResetModal({
      name:        student.full_name,
      id:          student.student_id,
      hasPassword: !!student.has_password,
      stage:       "view",   // "view" | "generating" | "done"
      password:    null,
    });
  }

  // Stage 2 — actually generate + save a new password
  async function doGeneratePassword() {
    setResetModal(prev => ({ ...prev, stage: "generating" }));
    const pwd = generatePassword();

    // Call the edge function — it creates/updates the Supabase Auth user AND
    // updates profiles.has_password.  Replaces the old (nonexistent) RPC.
    const { data, error } = await supabase.functions.invoke("set-student-password", {
      body: { student_id: resetModal.id, password: pwd },
    });
    if (error || data?.error) {
      console.error("set-student-password error:", error || data?.error);
      toast.error("Password reset failed", {
        description: error?.message || data?.error || "Unknown error from edge function.",
      });
      setResetModal(prev => ({ ...prev, stage: "view" }));
      return;
    }
    // Keep local cache in sync
    setProfiles(prev =>
      prev.map(p => p.student_id === resetModal.id ? { ...p, has_password: true } : p)
    );
    setResetModal(prev => ({ ...prev, stage: "done", password: pwd }));
  }

  function toggleSelectSession(students) {
    setSelectedIds(prev => {
      const next = new Set(prev);
      const allSelected = students.every(s => next.has(s.student_id));
      if (allSelected) {
        students.forEach(s => next.delete(s.student_id));
      } else {
        students.forEach(s => next.add(s.student_id));
      }
      return next;
    });
  }

  function toggleSelectStudent(studentId) {
    setSelectedIds(prev => {
      const next = new Set(prev);
      next.has(studentId) ? next.delete(studentId) : next.add(studentId);
      return next;
    });
  }

  async function handleBulkDelete() {
    const count = selectedIds.size;
    const ids   = Array.from(selectedIds);

    // ── Fetch real row counts across all selected students ──────────────────
    const [
      { count: resultCount },
      { count: recordCount },
      { count: masteryCount },
    ] = await Promise.all([
      supabase.from("student_results").select("*", { count: "exact", head: true }).in("student_id", ids),
      supabase.from("class_records")  .select("*", { count: "exact", head: true }).in("student_id", ids),
      supabase.from("topic_mastery")  .select("*", { count: "exact", head: true }).in("student_id", ids),
    ]);

    const _dataLines = [
      resultCount  > 0 ? `${resultCount} quiz result${resultCount  !== 1 ? "s" : ""}` : null,
      recordCount  > 0 ? `${recordCount} class record${recordCount !== 1 ? "s" : ""}` : null,
      masteryCount > 0 ? `${masteryCount} mastery entr${masteryCount !== 1 ? "ies" : "y"}` : null,
    ].filter(Boolean);

    const isTutor = !!tutorId;
    const description = isTutor
      ? `Removes ${count} student${count > 1 ? "s" : ""} from your class. Their accounts and all progress data are preserved.`
      : `Archives ${count} student${count > 1 ? "s" : ""} and removes them from the active roster. All their data (quiz results, mastery, class records) is preserved and restored if they are re-enrolled.`;

    const ok = await confirm(
      isTutor ? `Remove ${count} student${count > 1 ? "s" : ""} from class?` : `Archive ${count} student${count > 1 ? "s" : ""}?`,
      {
        title: isTutor ? "Remove from class" : "Bulk archive",
        description,
        confirmLabel: isTutor ? `Remove ${count}` : `Archive ${count}`,
        variant: "danger",
      }
    );
    if (!ok) return;

    let bulkErr;
    if (isTutor && role === "teacher") {
      const results = await Promise.all(ids.map(studentId =>
        supabase.rpc("submit_enrollment_request", {
          p_student_id: studentId,
          p_action: "remove",
          p_target_session: null,
          p_reason: "",
          p_source_session: selectedSession || null,
        })
      ));
      bulkErr = results.find(result => result.error)?.error;
    } else if (isTutor) {
      ({ error: bulkErr } = await supabase
        .from("tutor_student_enrollments")
        .delete()
        .in("student_id", ids)
        .eq("tutor_id", tutorId)
        .eq("session_time", selectedSession));
    } else {
      // Admin: soft-delete — mark archived and remove all enrollments.
      // Quiz results, mastery, class records etc. are fully preserved.
      const [{ error: archiveErr }, { error: enrollErr }] = await Promise.all([
        supabase
          .from("profiles")
          .update({ archived_at: new Date().toISOString(), tutor_id: null })
          .in("student_id", ids),
        supabase
          .from("tutor_student_enrollments")
          .delete()
          .in("student_id", ids),
      ]);
      bulkErr = archiveErr || enrollErr;
    }

    if (bulkErr) {
      console.error(bulkErr);
      toast.error("Bulk archive failed", { description: bulkErr.message });
      return;
    }

    setSelectedIds(new Set());
    setSelectMode(false);
    await fetchDashboardData();
    if (isTutor && role === "teacher") {
      toast.info(`${count} removal request${count > 1 ? "s" : ""} submitted`);
    } else if (isTutor) {
      toast.success(`Removed ${count} student${count > 1 ? "s" : ""} from the class`);
    } else {
      toast.success(`Archived ${count} student${count > 1 ? "s" : ""} - their data is preserved`);
    }
  }

  function openBulkMoveModal() {
    setBulkMoveTarget("");
    setBulkMoveModal({ count: selectedIds.size });
  }

  async function handleBulkMove() {
    const targetSession = normalizeSessionTime(bulkMoveTarget.trim());
    if (!targetSession) {
      toast.error("Pick a session to move to");
      return;
    }
    const count = selectedIds.size;
    const ids   = Array.from(selectedIds);

    setBulkMoveSaving(true);
    let moveErr;
    if (tutorId && role === "teacher") {
      const results = await Promise.all(ids.map(studentId =>
        supabase.rpc("submit_enrollment_request", {
          p_student_id: studentId,
          p_action: "move",
          p_target_session: targetSession,
          p_reason: "",
          p_source_session: selectedSession || null,
        })
      ));
      moveErr = results.find(result => result.error)?.error;
    } else if (tutorId) {
      ({ error: moveErr } = await supabase
        .from("tutor_student_enrollments")
        .update({ session_time: targetSession })
        .in("student_id", ids)
        .eq("tutor_id", tutorId)
        .eq("session_time", selectedSession));
    } else {
      ({ error: moveErr } = await supabase
        .from("profiles")
        .update({ session_time: targetSession })
        .in("student_id", ids));
    }
    setBulkMoveSaving(false);
    const error = moveErr;

    if (error) {
      toast.error("Bulk move failed", { description: error.message });
      return;
    }

    setBulkMoveModal(null);
    setSelectedIds(new Set());
    setSelectMode(false);
    await fetchDashboardData();
    toast.success(`Moved ${count} student${count > 1 ? "s" : ""} to ${targetSession}`);
  }

  function parseTSV(text) {
    const rows = [];
    let currentRow = [];
    let currentCell = "";
    let insideQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (char === '"') {
        if (insideQuotes && text[i + 1] === '"') {
          currentCell += '"';
          i++;
        } else {
          insideQuotes = !insideQuotes;
        }
      } else if (char === '\t' && !insideQuotes) {
        currentRow.push(currentCell);
        currentCell = "";
      } else if (char === '\n' && !insideQuotes) {
        currentRow.push(currentCell);
        rows.push(currentRow);
        currentRow = [];
        currentCell = "";
      } else {
        if (char !== '\r') currentCell += char;
      }
    }
    if (currentCell !== "" || currentRow.length > 0) {
      currentRow.push(currentCell);
      rows.push(currentRow);
    }
    return rows;
  }

  async function handleBulkImport() {
    try {
      setIsImporting(true);
      setImportError(null);
      setImportSuccess(null);
      setNewCredentials([]);

      if (!bulkText.trim()) throw new Error("Please paste data from Google Sheets first.");

      const rawRows = parseTSV(bulkText);
      // Parse rows first — DON'T assign student_ids yet, we need to check
      // for existing students by name/school/year before deciding whether to
      // reuse an existing id or mint a new (random) one.
      const parsedProfiles = [];
      let lastKnownSession = "Unknown Session";

      for (let i = 0; i < rawRows.length; i++) {
        const row = rawRows[i];
        if (row.length < 2) continue;

        const startIndex = (/^\d+$/.test(row[0].trim())) ? 1 : 0;
        const nameSchoolCell = row[startIndex]?.trim() || "";
        if (!nameSchoolCell || nameSchoolCell.toLowerCase().includes("week")) continue;

        let fullName = nameSchoolCell;
        let schoolName = "";

        if (nameSchoolCell.includes("\n")) {
          const parts = nameSchoolCell.split("\n");
          fullName = parts[0].trim();
          schoolName = parts[1].replace(/[()]/g, "").trim();
        }

        const sessionCell = row[startIndex + 2]?.trim();
        if (sessionCell) lastKnownSession = normalizeSessionTime(sessionCell.split("\n")[0].trim());

        const rawYear    = row[startIndex + 3]?.trim() || "";
        const { yearGroup, level: parsedLevel } = parseYearAndLevel(rawYear);

        parsedProfiles.push({
          full_name:    fullName,
          year_group:   yearGroup || null,
          level:        parsedLevel || null,
          school:       schoolName,
          session_time: lastKnownSession,
          tutor_id:     tutorId || null,
        });
      }

      if (parsedProfiles.length === 0)
        throw new Error("No valid student data found. Make sure you copied the block starting from the Name column.");

      // ── Match the paste against ALL profiles globally ────────────────────
      // Random IDs mean we can't match by ID anymore, so we match by
      // (full_name + school + year_group) across the entire database.
      // This lets us detect cross-tutor matches and transfer the student
      // (preserving their progress) rather than creating a duplicate account.
      const matchKey = (p) =>
        `${(p.full_name || "").trim().toLowerCase()}|` +
        `${(p.school    || "").trim().toLowerCase()}|` +
        `${(p.year_group|| "").trim().toLowerCase()}`;

      // Query ALL profiles — no tutor filter — so we catch cross-tutor matches.
      const { data: existingRoster, error: rosterErr } = await supabase
        .from("profiles")
        .select("student_id, full_name, school, year_group, has_password, tutor_id");
      if (rosterErr) throw rosterErr;

      const existingByKey = new Map();
      (existingRoster || []).forEach(p => existingByKey.set(matchKey(p), p));

      const hasPasswordMap = {};
      let transferCount = 0;
      for (const p of parsedProfiles) {
        const match = existingByKey.get(matchKey(p));
        if (match) {
          p.student_id = match.student_id;
          hasPasswordMap[p.student_id] = !!match.has_password;
          // Track cross-tutor transfers so we can report them in the summary
          if (match.tutor_id !== (tutorId || null)) transferCount++;
        } else {
          p.student_id = generateStudentId(p.full_name);
          hasPasswordMap[p.student_id] = false;
        }
      }

      // ── Build the payload for the atomic RPC ────────────────────────────
      // Include 'password' only for new students — re-imports get null so
      // the server keeps their existing password_hash untouched.
      // Passwords are generated client-side so we can show them to the tutor.
      const freshCreds = [];
      const payload = parsedProfiles.map(p => {
        const obj = {
          student_id:   p.student_id,
          full_name:    p.full_name,
          year_group:   p.year_group   || null,
          level:        p.level        || null,
          school:       p.school       || null,
          session_time: p.session_time || null,
          tutor_id:     p.tutor_id     || null,
          // Note: archived_at is NOT sent to the RPC — the RPC may not know
          // this column. We clear it in a separate UPDATE after the RPC succeeds.
        };
        if (!hasPasswordMap[p.student_id]) {
          // New student — generate a password and include it in the payload
          const pwd = generatePassword();
          obj.password = pwd;
          freshCreds.push({ name: p.full_name, id: p.student_id, password: pwd });
        }
        return obj;
      });

      // ── Single atomic RPC — upserts all profiles, sets passwords, AND
      // writes tutor_student_enrollments rows. If anything fails mid-array
      // the whole transaction rolls back, so we never end up with profiles
      // that have no password or a tutor whose enrollment didn't stick.
      const { data: importResult, error } = await supabase.rpc("bulk_import_students", {
        p_students: payload,
      });
      if (error) throw error;

      // Un-archive any students that were previously soft-deleted — do this
      // after the RPC so we don't risk sending unknown columns to the function.
      const allIds = parsedProfiles.map(p => p.student_id).filter(Boolean);
      if (allIds.length > 0) {
        await supabase
          .from("profiles")
          .update({ archived_at: null })
          .in("student_id", allIds);
        // (Errors here are non-fatal — student still imported, just stays archived)
      }

      setNewCredentials(freshCreds);
      const transferNote = transferCount > 0 ? ` ${transferCount} transferred from another tutor (progress kept).` : "";
      const newNote = freshCreds.length > 0 ? ` ${freshCreds.length} new — save their credentials below!` : "";
      const pendingCount = Number(importResult?.pending_readds || 0);
      const pendingNote = pendingCount > 0
        ? ` ${pendingCount} previously removed enrollment${pendingCount > 1 ? "s are" : " is"} waiting for admin approval.`
        : "";
      setImportSuccess(`Successfully synced ${parsedProfiles.length} students.${transferNote}${newNote}${pendingNote}`);
      setBulkText("");
      await fetchDashboardData();

    } catch (err) {
      console.error("Bulk Import Error:", err);
      setImportError(err.message || "Failed to import. Check your formatting.");
    } finally {
      setIsImporting(false);
    }
  }

  const filteredProfiles = searchQuery.trim()
    ? (() => {
        const q = searchQuery.trim().toLowerCase();
        return profiles.filter(p =>
          p.full_name?.toLowerCase().includes(q) ||
          p.session_time?.toLowerCase().includes(q) ||
          p.school?.toLowerCase().includes(q) ||
          p.year_group?.toLowerCase().includes(q)
        );
      })()
    : profiles;

  const groupedProfilesAll = filteredProfiles.reduce((acc, profile) => {
    if (!acc[profile.session_time]) acc[profile.session_time] = [];
    acc[profile.session_time].push(profile);
    return acc;
  }, {});

  // In cover mode: only show the specific sessions being covered
  const groupedProfiles = coverSessions
    ? Object.fromEntries(
        Object.entries(groupedProfilesAll).filter(([session]) => coverSessions.includes(session))
      )
    : groupedProfilesAll;

  // Existing session names for datalist suggestions
  const existingSessions = [...new Set(profiles.map(p => p.session_time).filter(Boolean))];

  // Auto-animate refs — smooth add/remove on session & student lists
  const [sessionListRef] = useAutoAnimate();
  const [studentListRef] = useAutoAnimate();

  // Full-screen placeholder only when we genuinely have nothing to show.
  // Once profiles have loaded once, subsequent refresh errors keep the
  // existing data visible and surface error UI inline elsewhere.
  if (error && profiles.length === 0) {
    return <QueryState loading={false} error={error} onRetry={fetchDashboardData} minHeight="60vh" />;
  }

  if (loading && profiles.length === 0) {
    return (
      <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-4">
        <Skeleton className="h-8 w-48 rounded-lg" />
        <div className="flex gap-2">
          <Skeleton className="h-10 flex-1 rounded-xl" />
          <Skeleton className="h-10 w-28 rounded-xl" />
        </div>
        {[0, 1, 2, 3].map(i => (
          <div key={i} className="flex items-center gap-4 px-5 py-4 bg-white border border-slate-200 rounded-2xl">
            <Skeleton className="w-3 h-3 rounded-full shrink-0" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-5 w-32 rounded" />
              <Skeleton className="h-3.5 w-24 rounded" />
            </div>
            <Skeleton className="h-8 w-16 rounded-xl" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <>
    {/* ── Add Student Modal ──────────────────────────────────────────────── */}
    {addModal && (
      <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-8">
          {duplicateWarning ? (
            /* ── "Same person?" confirmation ────────────────────────────── */
            <div>
              <div className="w-14 h-14 bg-blue-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <AlertTriangle size={24} className="text-blue-600" />
              </div>
              <h2 className="text-xl font-black text-slate-900 mb-1 text-center">Student already exists</h2>
              <p className="text-sm text-slate-500 text-center mb-5">
                A student named <span className="font-black text-slate-800">{duplicateWarning.full_name}</span> with
                matching details is already in the system. Is this the same person?
              </p>
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 mb-5 space-y-1.5 text-sm">
                {duplicateWarning.year_group && <p><span className="font-bold text-slate-500">Year:</span> {duplicateWarning.year_group}</p>}
                {duplicateWarning.school     && <p><span className="font-bold text-slate-500">School:</span> {duplicateWarning.school}</p>}
                {duplicateWarning.resultCount > 0 && <p><span className="font-bold text-slate-500">Quiz results:</span> {duplicateWarning.resultCount}</p>}
                {duplicateWarning.masteryCount > 0 && <p><span className="font-bold text-slate-500">Mastery entries:</span> {duplicateWarning.masteryCount}</p>}
              </div>
              <div className="flex flex-col gap-2">
                <button
                  onClick={() => {
                    // Yes → move to the enroll-existing flow (keeps progress)
                    setCrossTutorMatch(duplicateWarning);
                    setDuplicateWarning(null);
                  }}
                  className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white font-black rounded-2xl transition-all"
                >
                  Yes — add this existing student to my class
                </button>
                <button
                  onClick={async () => {
                    setDuplicateWarning(null);
                    setAddSaving(true);
                    await doCreateNew();
                  }}
                  disabled={addSaving}
                  className="w-full py-3 border border-slate-200 rounded-2xl font-bold text-slate-600 hover:bg-slate-50 transition-all text-sm disabled:opacity-50"
                >
                  {addSaving ? "Creating…" : "No — create a separate new account"}
                </button>
                <button
                  onClick={closeAddModal}
                  className="w-full py-2 text-slate-400 hover:text-slate-600 text-sm font-medium transition-all"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : crossTutorMatch ? (
            /* ── Cross-tutor / cross-session confirmation ───────────────── */
            <div>
              <div className="w-14 h-14 bg-amber-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <AlertTriangle size={24} className="text-amber-600" />
              </div>
              {crossTutorMatch.sameTutor ? (
                <>
                  <h2 className="text-xl font-black text-slate-900 mb-1 text-center">Already in your class</h2>
                  <p className="text-sm text-slate-500 text-center mb-5">
                    <span className="font-black text-slate-800">{crossTutorMatch.full_name}</span> is already enrolled
                    with you in another session. Add them to this session too?
                  </p>
                </>
              ) : (
                <>
                  <h2 className="text-xl font-black text-slate-900 mb-1 text-center">Student found in another class</h2>
                  <p className="text-sm text-slate-500 text-center mb-5">
                    <span className="font-black text-slate-800">{crossTutorMatch.full_name}</span> is already enrolled
                    with another tutor. You can add them to your class too.
                  </p>
                </>
              )}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 mb-5 space-y-1.5 text-sm">
                {crossTutorMatch.year_group && <p><span className="font-bold text-slate-500">Year:</span> {crossTutorMatch.year_group}</p>}
                {crossTutorMatch.school     && <p><span className="font-bold text-slate-500">School:</span> {crossTutorMatch.school}</p>}
                {crossTutorMatch.resultCount > 0 && <p><span className="font-bold text-slate-500">Quiz results:</span> {crossTutorMatch.resultCount}</p>}
                {crossTutorMatch.masteryCount > 0 && <p><span className="font-bold text-slate-500">Mastery entries:</span> {crossTutorMatch.masteryCount}</p>}
              </div>
              <p className="text-xs text-slate-400 text-center mb-5">
                {crossTutorMatch.sameTutor
                  ? "They will appear in both sessions. All progress and login details are shared."
                  : <>Adding them <span className="font-bold text-slate-600">does not remove them from their other class</span> — they simply appear in both. Their login stays the same and all their progress is preserved.</>
                }
              </p>
              <div className="flex flex-col gap-2">
                <button
                  onClick={doTransferStudent}
                  disabled={addSaving}
                  className="w-full py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-black rounded-2xl transition-all"
                >
                  {addSaving ? "Adding…" : crossTutorMatch.sameTutor ? "Add to this session too" : "Add to your class — keep progress"}
                </button>
                {!crossTutorMatch.sameTutor && (
                  <button
                    onClick={() => { setCrossTutorMatch(null); }}
                    className="w-full py-3 border border-slate-200 rounded-2xl font-bold text-slate-600 hover:bg-slate-50 transition-all text-sm"
                  >
                    Create a separate new account instead
                  </button>
                )}
                <button
                  onClick={closeAddModal}
                  className="w-full py-2 text-slate-400 hover:text-slate-600 text-sm font-medium transition-all"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : addResult ? (
            /* Credentials reveal */
            <div className="text-center">
              <div className="w-16 h-16 bg-emerald-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <CheckCircle size={28} className="text-emerald-600" />
              </div>
              <h2 className="text-xl font-black text-slate-900 mb-1">Student Added!</h2>
              <p className="text-slate-500 text-sm mb-6">Save these credentials — the password won't be shown again.</p>
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 text-left space-y-3 mb-6">
                <div>
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-0.5">Name</p>
                  <p className="font-black text-slate-900">{addResult.name}</p>
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-0.5">Student ID</p>
                  <p className="font-mono font-bold text-slate-700">{addResult.id}</p>
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-0.5">Password</p>
                  <p className="font-mono font-bold text-blue-700 text-lg tracking-widest">{addResult.password}</p>
                </div>
              </div>
              <div className="flex gap-3">
                <button
                  onClick={() => setAddResult(null)}
                  className="flex-1 py-3 border border-slate-200 rounded-2xl font-bold text-slate-600 hover:bg-slate-50 transition-all"
                >
                  Add Another
                </button>
                <button
                  onClick={closeAddModal}
                  className="flex-1 py-3 bg-slate-900 text-white font-black rounded-2xl hover:bg-slate-800 transition-all"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            /* Add form */
            <>
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-xl font-black text-slate-900">Add Student</h2>
                <button onClick={closeAddModal} className="p-2 rounded-xl hover:bg-slate-100 text-slate-400">
                  <X size={18} />
                </button>
              </div>
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Full Name *</label>
                  <input
                    type="text"
                    value={addName}
                    onChange={e => setAddName(e.target.value)}
                    placeholder="e.g. Jane Smith"
                    className="w-full px-4 py-3 rounded-2xl border border-slate-200 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-300"
                    autoFocus
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Year Group</label>
                    <input
                      type="text"
                      value={addYear}
                      onChange={e => setAddYear(e.target.value)}
                      placeholder="e.g. Year 10"
                      className="w-full px-4 py-3 rounded-2xl border border-slate-200 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-300"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">School</label>
                    <input
                      type="text"
                      value={addSchool}
                      onChange={e => setAddSchool(e.target.value)}
                      placeholder="e.g. Westfield High"
                      className="w-full px-4 py-3 rounded-2xl border border-slate-200 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-300"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">Session Time</label>
                  <input
                    type="text"
                    list="session-suggestions"
                    value={addSession}
                    onChange={e => setAddSession(e.target.value)}
                    placeholder="e.g. Mon 4pm or pick existing"
                    className="w-full px-4 py-3 rounded-2xl border border-slate-200 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-300"
                  />
                  <datalist id="session-suggestions">
                    {existingSessions.map(s => <option key={s} value={s} />)}
                  </datalist>
                  {existingSessions.length > 0 && (
                    <p className="text-xs text-slate-400 mt-1.5">Existing sessions appear as suggestions.</p>
                  )}
                </div>
                {/* Guest toggle */}
                <button
                  type="button"
                  onClick={() => setAddGuest(g => !g)}
                  className={`w-full flex items-center justify-between px-4 py-3 rounded-2xl border-2 transition-all ${
                    addGuest
                      ? "border-amber-400 bg-amber-50 text-amber-800"
                      : "border-slate-200 bg-white text-slate-500"
                  }`}
                >
                  <div className="text-left">
                    <p className="font-black text-sm">Guest / temporary student</p>
                    <p className="text-xs font-medium opacity-70 mt-0.5">
                      Shows a Guest badge — you can promote them to permanent later
                    </p>
                  </div>
                  <div className={`w-10 h-6 rounded-full transition-all flex items-center px-0.5 shrink-0 ${addGuest ? "bg-amber-400" : "bg-slate-200"}`}>
                    <div className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${addGuest ? "translate-x-4" : ""}`} />
                  </div>
                </button>
              </div>
              <div className="flex gap-3 mt-6">
                <button
                  onClick={closeAddModal}
                  className="flex-1 py-3 border border-slate-200 rounded-2xl font-bold text-slate-600 hover:bg-slate-50 transition-all"
                >
                  Cancel
                </button>
                <button
                  onClick={handleAddStudent}
                  disabled={!addName.trim() || addSaving}
                  className="flex-1 py-3 bg-blue-600 text-white font-black rounded-2xl hover:bg-blue-700 disabled:opacity-50 transition-all"
                >
                  {addSaving ? "Adding…" : "Add Student"}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    )}
    {/* ── Walk-in Modal ──────────────────────────────────────────────────── */}
    {walkinModal && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
        <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
            <h2 className="text-base font-bold text-slate-800">Add Walk-in</h2>
            <button onClick={() => setWalkinModal(false)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400">
              <X size={18} />
            </button>
          </div>
          <div className="p-4 space-y-3">
            <p className="text-xs text-slate-500">
              Search for an unassigned enrolled student to add to today's session. Admin will review at end of day.
            </p>
            <WalkinSearch
              query={walkinQuery}
              results={walkinResults}
              adding={walkinAdding}
              onChange={async (q) => {
                setWalkinQuery(q);
                if (q.trim().length < 2) { setWalkinResults([]); return; }
                const { data } = await supabase.rpc("search_unassigned_students", { p_query: q.trim() });
                setWalkinResults(data ?? []);
              }}
              onAdd={async (student) => {
                setWalkinAdding(true);
                const { error } = await supabase.rpc("add_session_enrollment", { p_student_id: student.student_id });
                setWalkinAdding(false);
                if (error) {
                  toast.error("Could not add walk-in", { description: error.message });
                  return;
                }
                toast.success(`${student.full_name} added as walk-in — pending admin review`);
                setWalkinModal(false);
              }}
            />
          </div>
        </div>
      </div>
    )}

    <div className="bg-slate-50 min-h-screen py-10 px-4">
      <div className="max-w-6xl mx-auto">

        {/* --- DASHBOARD HEADER --- */}
        <div className="flex items-center gap-4 mb-8 px-2">
          <div className="w-14 h-14 bg-da-navy text-da-gold rounded-[20px] flex items-center justify-center shadow-md">
            <Activity size={28} />
          </div>
          <div>
            <h2 className="font-cinzel font-semibold text-da-navy text-2xl md:text-3xl tracking-wide">Sessions &amp; Students</h2>
            <p className="text-slate-500 font-medium mt-0.5">Manage classes, attendance and student records</p>
          </div>
        </div>

        {/* --- ANALYTICS BIRD'S-EYE GRID --- */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-10">
          {/* Active Students Card */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col">
            <div className="flex items-center gap-3 mb-3">
              <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl">
                <Users size={20} />
              </div>
              <h3 className="text-slate-500 font-medium tracking-tight text-sm">Total Roster</h3>
            </div>
            <div className="text-4xl font-black text-slate-900 mb-2">{profiles.length}</div>
            <p className="text-xs font-bold text-emerald-600 mt-auto bg-emerald-50 border border-emerald-100 w-fit px-2.5 py-1 rounded-lg">
              {Object.keys(groupedProfiles).length} Active Sessions
            </p>
          </div>

          {/* Struggling Students Card */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col">
            <div className="flex items-center gap-3 mb-3">
              <div className={`p-2.5 rounded-xl ${
                strugglingStudentCount === 0 ? "bg-emerald-50 text-emerald-600"
                : strugglingStudentCount <= 2  ? "bg-amber-50 text-amber-600"
                : "bg-rose-50 text-rose-600"
              }`}>
                <TrendingDown size={20} />
              </div>
              <h3 className="text-slate-500 font-medium tracking-tight text-sm">Struggling (7d)</h3>
            </div>
            <div className={`text-4xl font-black mb-2 ${
              strugglingStudentCount === 0 ? "text-emerald-600"
              : strugglingStudentCount <= 2  ? "text-amber-500"
              : "text-rose-600"
            }`}>{strugglingStudentCount}</div>
            <p className={`text-xs font-bold mt-auto w-fit px-2.5 py-1 rounded-lg border ${
              strugglingStudentCount === 0
                ? "bg-emerald-50 text-emerald-600 border-emerald-100"
                : strugglingStudentCount <= 2
                ? "bg-amber-50 text-amber-600 border-amber-100"
                : "bg-rose-50 text-rose-600 border-rose-100"
            }`}>
              {strugglingStudentCount === 0 ? "All students on track" : "Students below 60%"}
            </p>
          </div>

          {/* 7-Day Accuracy Card */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 flex flex-col">
            <div className="flex items-center gap-3 mb-3">
              <div className={`p-2.5 rounded-xl ${
                weeklyAccuracy?.pct == null ? "bg-slate-50 text-slate-400"
                : weeklyAccuracy.pct >= 70 ? "bg-emerald-50 text-emerald-600"
                : weeklyAccuracy.pct >= 50 ? "bg-amber-50 text-amber-600"
                : "bg-rose-50 text-rose-600"
              }`}>
                <Target size={20} />
              </div>
              <h3 className="text-slate-500 font-medium tracking-tight text-sm">7-Day Accuracy</h3>
            </div>
            <div className={`text-4xl font-black mb-2 ${
              weeklyAccuracy?.pct == null ? "text-slate-300"
              : weeklyAccuracy.pct >= 70 ? "text-emerald-600"
              : weeklyAccuracy.pct >= 50 ? "text-amber-500"
              : "text-rose-600"
            }`}>
              {weeklyAccuracy?.pct != null ? `${weeklyAccuracy.pct}%` : "—"}
            </div>
            <p className={`text-xs font-bold mt-auto w-fit px-2.5 py-1 rounded-lg border ${
              weeklyAccuracy?.pct == null ? "bg-slate-50 text-slate-400 border-slate-200"
              : weeklyAccuracy.pct >= 70 ? "bg-emerald-50 text-emerald-600 border-emerald-100"
              : weeklyAccuracy.pct >= 50 ? "bg-amber-50 text-amber-600 border-amber-100"
              : "bg-rose-50 text-rose-600 border-rose-100"
            }`}>
              {weeklyAccuracy?.total ? `${weeklyAccuracy.total} questions` : "No activity"}
            </p>
          </div>
        </div>

        {/* --- SESSIONS & STUDENTS LIST --- */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 md:p-8">
          {/* Sub-tab switcher — scrollable on narrow screens */}
          <div className="flex items-center gap-2 mb-6 border-b border-slate-100 pb-4 overflow-x-auto scrollbar-none -mx-4 px-4 md:mx-0 md:px-0">
            <button
              onClick={() => setSessionTab("my_classes")}
              className={`shrink-0 whitespace-nowrap px-4 py-2.5 rounded-2xl font-black text-sm transition-all ${
                sessionTab === "my_classes"
                  ? "bg-slate-900 text-white shadow-sm"
                  : "text-slate-500 hover:bg-slate-100"
              }`}
            >
              My Classes
            </button>
            {currentUserId && (
              <button
                onClick={() => setSessionTab("cover")}
                className={`shrink-0 whitespace-nowrap px-4 py-2.5 rounded-2xl font-black text-sm transition-all flex items-center gap-2 ${
                  sessionTab === "cover"
                    ? "bg-slate-900 text-white shadow-sm"
                    : "text-slate-500 hover:bg-slate-100"
                }`}
              >
                <UserCog size={15} /> Cover a Class
              </button>
            )}
            <button
              onClick={() => setSessionTab("interventions")}
              className={`shrink-0 whitespace-nowrap px-4 py-2.5 rounded-2xl font-black text-sm transition-all flex items-center gap-2 ${
                sessionTab === "interventions"
                  ? "bg-slate-900 text-white shadow-sm"
                  : "text-slate-500 hover:bg-slate-100"
              }`}
            >
              <AlertTriangle size={15} />
              Interventions
              {openInterventionCount > 0 && (
                <span className={`text-xs font-black px-1.5 py-0.5 rounded-full ${
                  sessionTab === "interventions" ? "bg-white/20 text-white" : "bg-red-100 text-red-600"
                }`}>
                  {openInterventionCount}
                </span>
              )}
            </button>
          </div>

          {/* Cover class tab content */}
          {sessionTab === "cover" && currentUserId && (
            <CoverClassTab
              currentUserId={currentUserId}
              currentUserName={currentUserName}
              onCoverMode={onCoverMode}
            />
          )}

          {/* Interventions tab content */}
          {sessionTab === "interventions" && (
            <TabErrorBoundary>
              <InterventionsTab
                tutorId={tutorId}
                profiles={profiles || []}
                role={role}
                currentUserId={currentUserId}
                currentUserName={currentUserName}
                onOpenCountChange={setOpenInterventionCount}
              />
            </TabErrorBoundary>
          )}

          {/* My Classes content */}
          {sessionTab === "my_classes" && (
          <>
          {selectedSession === null ? (
            /* ── LIST VIEW ────────────────────────────────────────────────── */
            <>
            {/* Toolbar */}
            <div className="flex items-center gap-2 mb-6 flex-wrap">
              <h3 className="text-xl font-black text-slate-900 tracking-tight mr-1 shrink-0">Class Sessions</h3>

              {/* Inline search */}
              <div className="relative flex-1 min-w-[180px]">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search sessions or students…"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-300 focus:bg-white transition-all"
                />
                {searchQuery && (
                  <button onClick={() => setSearchQuery("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded hover:bg-slate-200 text-slate-400">
                    <X size={13} />
                  </button>
                )}
              </div>

              {/* Walk-in (unassigned student, today only) */}
              {role === "teacher" && (
                <div className="shrink-0">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => { setWalkinQuery(""); setWalkinResults([]); setWalkinModal(true); }}
                  >
                    <span className="hidden sm:inline">Walk-in</span>
                    <span className="sm:hidden">Walk-in</span>
                  </Button>
                </div>
              )}

              {/* Add student */}
              <div className="shrink-0">
                <Button
                  size="sm"
                  icon={Users}
                  onClick={() => { setAddSession(""); setAddModal(true); }}
                >
                  <span className="hidden sm:inline">Add Student</span>
                  <span className="sm:hidden">Add</span>
                </Button>
              </div>

              {/* Year-advance dropdown */}
              <div className="relative shrink-0">
                <button
                  onClick={() => setYearAdvanceOpen(o => !o)}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl font-bold text-sm border bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50 transition-all whitespace-nowrap"
                >
                  <GraduationCap size={14} />
                  <span className="hidden sm:inline">Year Advance</span>
                </button>
                {yearAdvanceOpen && (
                <div className="absolute right-0 mt-1 w-64 bg-white border border-slate-200 rounded-2xl shadow-lg z-20">
                  <button onClick={() => { setYearAdvanceModal('jan'); setYearAdvanceOpen(false); }} className="w-full text-left px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50 rounded-t-2xl flex items-center gap-2">
                    <GraduationCap size={14} className="text-emerald-600 shrink-0" /> {advanceDates.janMonth} advance — Year 7–10
                  </button>
                  <button onClick={() => { setYearAdvanceModal('oct'); setYearAdvanceOpen(false); }} className="w-full text-left px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50 border-t border-slate-100 flex items-center gap-2">
                    <BookOpen size={14} className="text-emerald-600 shrink-0" /> {advanceDates.octMonth} advance — Year 11 → 12
                  </button>
                  <button onClick={() => { setAdvanceDatesModal(true); setYearAdvanceOpen(false); }} className="w-full text-left px-4 py-3 text-xs font-bold text-slate-400 hover:bg-slate-50 rounded-b-2xl border-t border-slate-100 flex items-center gap-2">
                    <Settings size={13} className="shrink-0" /> Edit advance dates…
                  </button>
                </div>
                )}
              </div>
            </div>

            {/* Cover mode notice */}
            {coverSessions && coverSessions.length > 0 && (
              <div className="mb-4 px-4 py-3 bg-violet-50 border border-violet-200 rounded-2xl flex items-center gap-3">
                <span className="text-violet-600 font-black text-sm">Cover mode</span>
                <span className="text-violet-500 text-xs font-medium">Showing only your assigned sessions:</span>
                <div className="flex flex-wrap gap-1.5 ml-auto">
                  {coverSessions.map(s => (
                    <span key={s} className="text-[11px] font-bold px-2.5 py-1 bg-violet-100 text-violet-700 rounded-full border border-violet-200">{s}</span>
                  ))}
                </div>
              </div>
            )}

            {/* Session cards */}
            <div ref={sessionListRef} className="space-y-2">
              {Object.keys(groupedProfiles).length === 0 ? (
                <div className="text-center py-20 bg-slate-50 border-2 border-dashed border-slate-200 rounded-3xl">
                  <div className="flex justify-center mb-4 text-slate-300"><Users size={40} /></div>
                  {searchQuery.trim() ? (
                    <>
                      <p className="text-slate-500 font-bold text-lg">No students found matching &ldquo;{searchQuery.trim()}&rdquo;</p>
                      <p className="text-sm text-slate-400 mt-1">Try a different name, session, school, or year group.</p>
                      <button
                        onClick={() => setSearchQuery("")}
                        className="mt-4 px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 text-sm font-bold transition-colors"
                      >
                        Clear search
                      </button>
                    </>
                  ) : profiles.length === 0 ? (
                    <>
                      <p className="text-slate-500 font-bold text-lg">No students yet</p>
                      <p className="text-sm text-slate-400 mt-1 max-w-xs mx-auto">Add your first student to start tracking attendance, homework, and progress.</p>
                      <button
                        onClick={() => { setAddSession(""); setAddModal(true); }}
                        className="mt-4 px-4 py-2 rounded-xl bg-da-gold text-da-navy text-sm font-bold transition-colors hover:opacity-90"
                      >
                        Add a student
                      </button>
                    </>
                  ) : (
                    <>
                      <p className="text-slate-500 font-bold text-lg">No sessions visible</p>
                      <p className="text-sm text-slate-400 mt-1">Cover mode is active — no students match the covered sessions.</p>
                    </>
                  )}
                </div>
              ) : (
                Object.keys(groupedProfiles)
                  .sort((a, b) => getSessionSortWeight(a) - getSessionSortWeight(b))
                  .map(session => {
                    const students = groupedProfiles[session];
                    const sessionFlags = strugglingSubtopics[session] || [];
                    const sessionType = getSessionType(session);
                    return (
                      <button
                        key={session}
                        onClick={() => { setSelectedSession(session); setSelectMode(false); setSelectedIds(new Set()); setDetailTab("students"); }}
                        className="w-full flex items-center gap-4 px-5 py-4 bg-white border border-slate-200 rounded-2xl hover:border-blue-300 hover:shadow-md transition-all text-left group"
                      >
                        <span className="w-3 h-3 rounded-full bg-blue-500 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="font-black text-slate-900 text-base leading-tight">{session}</div>
                          {sessionFlags.length > 0 && (
                            <div className="flex items-center gap-1.5 text-rose-600 text-xs font-bold mt-0.5">
                              <AlertTriangle size={12} />
                              Struggling: {sessionFlags.slice(0, 2).join(", ")}{sessionFlags.length > 2 ? "…" : ""}
                            </div>
                          )}
                        </div>
                        <span className="text-xs font-black text-slate-500 bg-slate-100 px-3 py-1.5 rounded-xl shrink-0">
                          {students.length} student{students.length !== 1 ? "s" : ""}
                        </span>
                        <span className={`text-xs font-black uppercase tracking-wide px-2.5 py-1 rounded-xl border shrink-0 ${
                          sessionType === "class"
                            ? "bg-violet-50 text-violet-700 border-violet-200"
                            : "bg-blue-50 text-blue-700 border-blue-200"
                        }`}>
                          {sessionType === "class" ? "Class" : "Private"}
                        </span>
                        <ChevronRight size={18} className="text-slate-300 group-hover:text-blue-400 transition-colors shrink-0" />
                      </button>
                    );
                  })
              )}
            </div>
            </>
          ) : (
            /* ── DETAIL VIEW ──────────────────────────────────────────────── */
            (() => {
              const session = selectedSession;
              const students = groupedProfiles[session] || [];
              const sessionFlags = strugglingSubtopics[session] || [];
              const sessionType = getSessionType(session);
              return (
                <div ref={session === highlightSession ? highlightRef : null}>
                  <Breadcrumb items={[
                    { label: "Sessions & Students", onClick: () => { setSelectedSession(null); setSelectMode(false); setSelectedIds(new Set()); setDetailTab("students"); } },
                    { label: session },
                  ]} />
                  {/* Header */}
                  <div className="flex items-center gap-3 mb-6 flex-wrap">
                    <button
                      onClick={() => { setSelectedSession(null); setSelectMode(false); setSelectedIds(new Set()); setDetailTab("students"); }}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl font-bold text-sm border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 transition-all shrink-0"
                    >
                      <ArrowLeft size={15} /> Back
                    </button>
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <span className="w-3 h-3 rounded-full bg-blue-500 shrink-0" />
                      <h3 className="text-xl font-black text-slate-900 tracking-tight truncate">{session}</h3>
                      <span className="text-xs font-black text-slate-400 bg-slate-100 px-2.5 py-1 rounded-lg shrink-0">
                        {students.length} student{students.length !== 1 ? "s" : ""}
                      </span>
                      <span className={`text-xs font-black uppercase tracking-wide px-2.5 py-1 rounded-lg border shrink-0 ${
                        sessionType === "class"
                          ? "bg-violet-50 text-violet-700 border-violet-200"
                          : "bg-blue-50 text-blue-700 border-blue-200"
                      }`}>
                        {sessionType === "class" ? "Class" : "Private"}
                      </span>
                    </div>
                    {/* Add student pre-filled to this session */}
                    <div className="shrink-0">
                      <Button
                        size="sm"
                        icon={Users}
                        onClick={() => { setAddSession(session); setAddModal(true); }}
                      >
                        Add Student
                      </Button>
                    </div>
                    {/* Select mode */}
                    <button
                      onClick={() => { setSelectMode(s => !s); setSelectedIds(new Set()); }}
                      className={`flex items-center gap-1.5 px-4 py-2 rounded-xl font-bold text-sm border transition-all whitespace-nowrap shrink-0 ${
                        selectMode ? "bg-slate-900 text-white border-slate-900" : "bg-slate-100 text-slate-600 border-slate-200 hover:border-slate-400 hover:bg-slate-200"
                      }`}
                    >
                      {selectMode ? <><X size={14} /> Cancel</> : <><CheckCircle size={14} /> Select</>}
                    </button>
                  </div>

                  <div className="mb-4 bg-white border border-slate-200 rounded-2xl p-2.5 flex items-center gap-3">
                    <GraduationCap size={15} className={`shrink-0 ${sessionType === "class" ? "text-violet-600" : "text-blue-600"}`} />
                    <span className="text-xs font-bold text-slate-600 flex-1">
                      {sessionType === "class" ? "Class session" : "Private session"}
                    </span>
                    <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-1 shrink-0">
                      {[
                        { value: "private", label: "Private" },
                        { value: "class", label: "Class" },
                      ].map(option => (
                        <button
                          key={option.value}
                          onClick={() => setSessionType(session, option.value)}
                          disabled={!sessionSettingsEnabled || sessionType === option.value}
                          className={`px-4 py-2 rounded-lg text-xs font-black transition-all ${
                            sessionType === option.value
                              ? option.value === "class"
                                ? "bg-violet-100 text-violet-800 shadow-sm"
                                : "bg-blue-100 text-blue-800 shadow-sm"
                              : "text-slate-500 hover:text-slate-800"
                          } disabled:cursor-default`}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Struggling alert */}
                  {sessionFlags.length > 0 && (
                    <div className="flex items-center gap-2 text-rose-600 text-sm font-bold mb-4 bg-rose-50 border border-rose-100 px-4 py-2.5 rounded-xl">
                      <AlertTriangle size={15} />
                      Struggling with: {sessionFlags.join(", ")}
                    </div>
                  )}

                  {/* Bulk action bar (select mode) */}
                  {selectMode && selectedIds.size > 0 && (
                    <div className="flex items-center gap-3 mb-4 p-3 bg-slate-50 border border-slate-200 rounded-2xl">
                      <span className="text-sm font-bold text-slate-700">{selectedIds.size} selected</span>
                      <div className="ml-auto flex items-center gap-2">
                        <Button variant="secondary" size="sm" icon={MoveRight} onClick={openBulkMoveModal}>
                          Move to session…
                        </Button>
                        <Button variant="danger" size="sm" icon={Trash2} onClick={handleBulkDelete}>
                          Delete selected
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Detail tab switcher */}
                  <div className="flex items-center gap-1 mb-4 border-b border-slate-100 pb-3">
                    <button
                      onClick={() => setDetailTab("students")}
                      className={`flex items-center gap-1.5 px-4 py-2 rounded-xl font-bold text-sm transition-all ${
                        detailTab === "students" ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-100"
                      }`}
                    >
                      <Users size={14} /> Students
                    </button>
                    <button
                      onClick={() => setDetailTab("exam")}
                      className={`flex items-center gap-1.5 px-4 py-2 rounded-xl font-bold text-sm transition-all ${
                        detailTab === "exam"
                          ? (activeExams[session]?.is_active ? "bg-red-600 text-white animate-pulse" : "bg-slate-900 text-white")
                          : "text-slate-500 hover:bg-slate-100"
                      }`}
                    >
                      <Radio size={14} /> Start Exam
                      {activeExams[session]?.is_active && (
                        <span className="ml-1 text-[9px] font-black uppercase tracking-wide bg-white/20 px-1.5 py-0.5 rounded-full">Live</span>
                      )}
                    </button>
                  </div>

                  {/* ── Students tab ─────────────────────────────────────────── */}
                  {detailTab === "students" && (<>
                  {/* Class action bar */}
                  <div className="flex items-center gap-3 flex-wrap mb-3">
                    {selectMode && (
                      <button
                        onClick={() => toggleSelectSession(students)}
                        className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-sm border transition-all ${
                          students.every(s => selectedIds.has(s.student_id))
                            ? "bg-blue-600 border-blue-600 text-white"
                            : "bg-white border-slate-300 text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        <CheckCircle size={15} /> Select all
                      </button>
                    )}
                    <button
                      onClick={() => toggleClassRecord(session)}
                      className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm transition-all border shadow-sm ${
                        classRecordOpen[session]
                          ? "bg-blue-600 text-white border-blue-600"
                          : "bg-white text-blue-600 border-blue-200 hover:bg-blue-50"
                      }`}
                    >
                      <ClipboardList size={16} />
                      {classRecordOpen[session] ? "Hide class record" : "Class record"}
                    </button>

                    <button
                      onClick={() => openClassNotif(session)}
                      className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm transition-all border shadow-sm ${
                        classNotifSession === session
                          ? "bg-amber-500 text-white border-amber-500"
                          : "bg-white text-amber-600 border-amber-200 hover:bg-amber-50"
                      }`}
                    >
                      <Bell size={16} />
                      Notify class
                    </button>

                    <button
                      onClick={() => openHwForm(session)}
                      className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm transition-all border shadow-sm ${
                        hwSession === session
                          ? "bg-blue-600 text-white border-blue-600"
                          : "bg-white text-blue-600 border-blue-200 hover:bg-blue-50"
                      }`}
                    >
                      <BookOpen size={16} />
                      Assign HW
                    </button>
                  </div>

                  {/* Class homework assign form */}
                  {hwSession === session && (
                    <div className="mb-3 p-4 bg-blue-50 border border-blue-200 rounded-2xl">
                      {hwSent ? (
                        <div className="flex items-center gap-2 text-emerald-700 font-bold text-sm py-1">
                          <CheckCircle size={16} /> Homework assigned to {session}!
                        </div>
                      ) : (
                        <>
                          <p className="text-xs font-bold text-blue-700 mb-3 uppercase tracking-wider">
                            Assign homework to all students in {session}
                          </p>
                          <div className="space-y-2">
                            <input
                              type="text"
                              placeholder="Title (e.g. Fractions worksheet)"
                              value={hwTitle}
                              onChange={e => setHwTitle(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-blue-200 bg-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-300"
                            />
                            <textarea
                              rows={2}
                              placeholder="Notes (e.g. Pages 5–10, Exercise B)"
                              value={hwNotes}
                              onChange={e => setHwNotes(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-blue-200 bg-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-300 resize-none"
                            />
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="date"
                                value={hwDue}
                                onChange={e => setHwDue(e.target.value)}
                                className="px-3 py-2 rounded-xl border border-blue-200 bg-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-300"
                              />
                              <select
                                value={hwBooklet}
                                onChange={e => setHwBooklet(e.target.value)}
                                className="px-3 py-2 rounded-xl border border-blue-200 bg-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-300"
                              >
                                <option value="">No booklet</option>
                                {allBooklets.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                              </select>
                            </div>
                            <div className="flex gap-2">
                              <button
                                onClick={() => sendClassHomework(session)}
                                disabled={!hwTitle.trim() || hwSending}
                                className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold text-sm rounded-xl transition-all"
                              >
                                <BookOpen size={14} />
                                {hwSending ? "Saving…" : "Assign"}
                              </button>
                              <button
                                onClick={() => setHwSession(null)}
                                className="px-4 py-2 bg-white border border-slate-200 text-slate-500 font-bold text-sm rounded-xl hover:bg-slate-50 transition-all"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {/* Class notification compose form */}
                  {classNotifSession === session && (
                    <div className="mb-3 p-4 bg-amber-50 border border-amber-200 rounded-2xl">
                      {classNotifSent ? (
                        <div className="flex items-center gap-2 text-emerald-700 font-bold text-sm py-1">
                          <CheckCircle size={16} /> Notification sent to {students.length} students!
                        </div>
                      ) : (
                        <>
                          <p className="text-xs font-bold text-amber-700 mb-3 uppercase tracking-wider">
                            Notify all {students.length} students in this session
                          </p>
                          <div className="space-y-2">
                            <input
                              type="text"
                              placeholder="Title (e.g. Test next week!)"
                              value={classNotifTitle}
                              onChange={e => setClassNotifTitle(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-amber-200 bg-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-amber-300"
                            />
                            <textarea
                              rows={2}
                              placeholder="Optional message…"
                              value={classNotifMsg}
                              onChange={e => setClassNotifMsg(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-amber-200 bg-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-amber-300 resize-none"
                            />
                            <div className="flex items-center gap-2 flex-wrap">
                              <select
                                value={classNotifType}
                                onChange={e => setClassNotifType(e.target.value)}
                                className="px-3 py-2 rounded-xl border border-amber-200 bg-white text-sm font-medium focus:outline-none focus:ring-2 focus:ring-amber-300"
                              >
                                <option value="info">ℹ️ Info</option>
                                <option value="warning">⚠️ Warning</option>
                                <option value="success">✅ Success</option>
                              </select>
                              <button
                                onClick={() => sendClassNotification(students)}
                                disabled={!classNotifTitle.trim() || classNotifSending}
                                className="flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white font-bold text-sm rounded-xl transition-all"
                              >
                                <Bell size={14} />
                                {classNotifSending ? "Sending…" : `Send to ${students.length}`}
                              </button>
                              <button
                                onClick={() => setClassNotifSession(null)}
                                className="px-4 py-2 bg-white border border-slate-200 text-slate-500 font-bold text-sm rounded-xl hover:bg-slate-50 transition-all"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {classRecordOpen[session] && (
                    <div className="mb-4">
                      <ClassRecord
                        sessionTime={session}
                        students={students}
                        tutorId={tutorId || currentUserId}
                        sessionType={sessionType}
                        canManageGlobalTermDates={_role === "admin"}
                      />
                    </div>
                  )}

                  {/* Student cards */}
                  <div ref={studentListRef} className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                    {students.length === 0 ? (
                      <div className="text-center py-12">
                        <div className="flex justify-center mb-3 text-slate-300"><Users size={32} /></div>
                        <p className="text-slate-500 font-bold">No students in this session yet</p>
                        <p className="text-xs text-slate-400 mt-1">Add a student to start recording attendance and homework.</p>
                        <button
                          onClick={() => { setAddSession(selectedSession); setAddModal(true); }}
                          className="mt-3 px-4 py-2 rounded-xl bg-da-gold text-da-navy text-xs font-bold transition-colors hover:opacity-90"
                        >
                          Add a student
                        </button>
                      </div>
                    ) : (
                      students.map((student, idx) => {
                        const acc7 = studentStats[student.student_id]?.acc7 ?? null;
                        const rowAlert = acc7 !== null && acc7 < 55; // struggling — rose tint
                        return (
                          <div
                            key={student.student_id}
                            onClick={() => selectMode ? toggleSelectStudent(student.student_id) : (student.is_test_account ? onImpersonate(student.student_id) : onViewProfile(student))}
                            className={`flex flex-col md:flex-row md:items-center justify-between p-4 transition-colors cursor-pointer
                              ${idx !== students.length - 1 ? 'border-b border-slate-100' : ''}
                              ${selectMode && selectedIds.has(student.student_id) ? 'bg-blue-50' : rowAlert ? 'bg-rose-50/30 hover:bg-rose-50/60' : 'hover:bg-slate-50'}
                            `}
                          >
                            <div className="flex items-center gap-4 mb-4 md:mb-0">
                              {/* Checkbox (select mode) or avatar */}
                              {selectMode ? (
                                <div className={`w-12 h-12 rounded-[18px] flex items-center justify-center border-2 transition-all ${
                                  selectedIds.has(student.student_id)
                                    ? 'bg-blue-600 border-blue-600 text-white'
                                    : 'bg-white border-slate-300 text-transparent'
                                }`}>
                                  <CheckCircle size={22} />
                                </div>
                              ) : (
                                <div
                                  className={`student-avatar-gradient w-12 h-12 rounded-[18px] flex items-center justify-center shadow-sm transition-colors ${rowAlert ? 'text-rose-600' : 'text-slate-700 group-hover:text-slate-900'}`}
                                  style={{ background: studentAvatarGradient(idx) }}
                                >
                                  <User size={24} />
                                </div>
                              )}
                              <div>
                                <div className="font-black text-lg text-slate-900 leading-tight mb-1">
                                  {student.full_name}
                                </div>
                                <div className="flex items-center gap-1.5 flex-wrap mb-1">
                                  {pendingRequests
                                    .filter(request =>
                                      request.student_id === student.student_id &&
                                      (request.source_session == null || request.source_session === student.session_time)
                                    )
                                    .map(request => (
                                      <span
                                        key={request.id}
                                        className="text-xs uppercase tracking-wider font-black bg-amber-100 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-lg"
                                      >
                                        Pending {request.action === "remove" ? "removal" : request.action}
                                      </span>
                                    ))}
                                  {student.is_guest && (
                                    <span className="flex items-center gap-1 text-xs uppercase tracking-wider font-black text-amber-700 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-lg">
                                      👤 Guest
                                    </span>
                                  )}
                                  {(() => {
                                    const st = studentStats[student.student_id];
                                    const acc7  = st?.acc7  ?? null;
                                    const trend = st?.trend ?? null;
                                    if (acc7 === null) return (
                                      <span className="flex items-center gap-1 text-xs uppercase tracking-wider font-black text-slate-400 bg-slate-100 px-2 py-0.5 rounded-lg">
                                        No data yet
                                      </span>
                                    );
                                    const colors = acc7 >= 75
                                      ? "text-emerald-700 bg-emerald-50 border border-emerald-200"
                                      : acc7 >= 55
                                      ? "text-amber-700 bg-amber-50 border border-amber-200"
                                      : "text-rose-700 bg-rose-50 border border-rose-200";
                                    const trendEl = trend === null ? null
                                      : trend > 0  ? <span className="text-emerald-600 font-black">↑ +{trend}%</span>
                                      : trend < 0  ? <span className="text-rose-500 font-black">↓ {trend}%</span>
                                      : <span className="text-slate-400">→</span>;
                                    return (
                                      <span className={`flex items-center gap-1.5 text-xs uppercase tracking-wider font-black px-2 py-0.5 rounded-lg ${colors}`}>
                                        {acc7}% (7d){trendEl && <>{" · "}{trendEl}</>}
                                      </span>
                                    );
                                  })()}
                                  {!student.has_password && (
                                    <span className="flex items-center gap-1 text-xs uppercase tracking-wider font-black text-amber-600 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-lg">
                                      <KeyRound size={9} /> No password
                                    </span>
                                  )}
                                </div>
                                <div className="text-sm font-medium text-slate-500">
                                  {student.year_group}{student.level ? ` · ${student.level}` : ""} • {student.school || "No School Listed"}
                                </div>
                                {needsLevel(student.year_group) && !student.level && (
                                  <span className="inline-flex items-center gap-1 text-xs uppercase tracking-wider font-black text-orange-700 bg-orange-50 border border-orange-200 px-2 py-0.5 rounded-lg mt-1">
                                    <GraduationCap size={9} /> Level needed
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Action buttons — stop-propagation so row click doesn't fire */}
                            {!selectMode && (
                              <div className="flex gap-2 ml-16 md:ml-0 flex-wrap" onClick={e => e.stopPropagation()}>
                                <button
                                  onClick={() => student.is_test_account ? onImpersonate(student.student_id) : onViewProfile(student)}
                                  className="px-5 py-3 bg-white border border-blue-200 text-blue-700 text-sm font-black rounded-2xl hover:bg-blue-600 hover:text-white hover:border-blue-600 shadow-sm flex items-center gap-2 transition-all"
                                >
                                  <LineChart size={18} /> {student.is_test_account ? "Dashboard" : "Profile"}
                                </button>

                                <button
                                  onClick={(e) => generateReport(student, e)}
                                  className="px-4 py-3 bg-white border border-emerald-200 text-emerald-600 rounded-2xl hover:bg-emerald-600 hover:text-white hover:border-emerald-600 transition-all shadow-sm flex items-center justify-center"
                                  title="Generate PDF progress report"
                                >
                                  <FileDown size={18} />
                                </button>

                                <button
                                  onClick={(e) => openPasswordModal(student, e)}
                                  className="px-4 py-3 bg-white border border-amber-200 text-amber-600 rounded-2xl hover:bg-amber-500 hover:text-white hover:border-amber-500 transition-all shadow-sm flex items-center justify-center"
                                  title={student.has_password ? "View / reset password" : "Set password"}
                                >
                                  <KeyRound size={18} />
                                </button>

                                <button
                                  onClick={(e) => openNotesModal(student, e)}
                                  className={`px-4 py-3 bg-white border rounded-2xl transition-all shadow-sm flex items-center justify-center ${
                                    student.notes
                                      ? "border-violet-200 text-violet-600 hover:bg-violet-500 hover:text-white hover:border-violet-500"
                                      : "border-slate-200 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                                  }`}
                                  title="Tutor notes"
                                >
                                  <NotebookPen size={18} />
                                </button>

                                <button
                                  onClick={(e) => openEditModal(student, e)}
                                  className={`px-4 py-3 bg-white border rounded-2xl transition-all shadow-sm flex items-center justify-center ${
                                    needsLevel(student.year_group) && !student.level
                                      ? "border-orange-300 text-orange-600 hover:bg-orange-500 hover:text-white hover:border-orange-500"
                                      : "border-slate-200 text-slate-400 hover:bg-slate-700 hover:text-white hover:border-slate-700"
                                  }`}
                                  title="Edit student details"
                                >
                                  <Pencil size={18} />
                                </button>

                                {student.is_guest && (
                                  <button
                                    onClick={(e) => { e.stopPropagation(); promoteGuest(student.student_id); }}
                                    className="px-4 py-3 bg-white border border-emerald-200 text-emerald-700 rounded-2xl hover:bg-emerald-600 hover:text-white hover:border-emerald-600 transition-all shadow-sm flex items-center gap-1.5 text-xs font-black"
                                    title="Make permanent student"
                                  >
                                    ✓ Promote
                                  </button>
                                )}
                                <div className="w-px h-8 bg-slate-200 self-center mx-1 shrink-0" />
                                <button
                                  onClick={(e) => removeStudent(student.student_id, student.full_name, student.session_time, e)}
                                  className="px-4 py-3 bg-white border border-rose-200 text-rose-600 rounded-2xl hover:bg-rose-600 hover:text-white transition-all shadow-sm flex items-center justify-center"
                                  title={student.is_guest ? "Dismiss guest" : "Remove Student"}
                                >
                                  <Trash2 size={18} />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                  </>)} {/* end students tab */}

                  {/* ── Exam tab ─────────────────────────────────────────────── */}
                  {detailTab === "exam" && (() => {
                    const examRow = activeExams[session] || {};
                    const isLive  = !!examRow.is_active;
                    const cfg     = getExamConfig(session);
                    return (
                      <div className="space-y-4">
                        {!examWarnDismissed && (
                          <div className="bg-red-50 border border-red-100 rounded-2xl p-4 flex items-start gap-3">
                            <AlertTriangle size={16} className="text-red-500 shrink-0 mt-0.5" />
                            <p className="text-sm text-red-700 font-medium flex-1">
                              Starting an exam locks every student in this session into exam mode instantly.
                              The timer won't begin until each student individually presses <strong>Begin Exam</strong>.
                            </p>
                            <button
                              onClick={() => { setExamWarnDismissed(true); sessionStorage.setItem("examWarnDismissed", "1"); }}
                              className="shrink-0 text-red-400 hover:text-red-600 transition-colors"
                              title="Dismiss"
                            ><X size={14} /></button>
                          </div>
                        )}

                        {/* Config panel (only when not live) */}
                        {!isLive && (
                          <div className="space-y-4 p-4 bg-slate-50 rounded-2xl border border-slate-200">
                            {/* Duration */}
                            <div>
                              <p className="text-xs font-black uppercase tracking-widest text-slate-400 mb-2 flex items-center gap-1.5">
                                <Clock size={11} /> Duration
                              </p>
                              <ExamDurationPicker value={cfg.duration} onChange={d => patchExamConfig(session, { duration: d })} />
                            </div>

                            {/* Paper */}
                            <div>
                              <p className="text-xs font-black uppercase tracking-widest text-slate-400 mb-2 flex items-center gap-1.5">
                                <FileText size={11} /> Exam Paper
                              </p>
                              <div className="relative">
                                <select
                                  value={cfg.paperId || ""}
                                  onChange={e => patchExamConfig(session, { paperId: e.target.value || null })}
                                  className="w-full appearance-none pl-3 pr-8 py-2 bg-white border border-slate-200 rounded-xl font-bold text-sm text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer"
                                >
                                  <option value="">Random questions</option>
                                  {examPapers.map(p => (
                                    <option key={p.id} value={p.id}>{p.name} ({p.question_ids.length} Qs)</option>
                                  ))}
                                </select>
                                <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                              </div>
                            </div>

                            {/* Difficulty preset */}
                            <div>
                              <div className="flex items-center justify-between mb-2">
                                <p className="text-xs font-black uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
                                  <BarChart2 size={11} /> Difficulty Preset
                                </p>
                                {tutorId && (
                                  <button
                                    onClick={() => setExamPresetModal(true)}
                                    className="text-xs font-bold text-blue-500 hover:text-blue-700 flex items-center gap-1 transition-colors"
                                  >
                                    <Pencil size={9} /> Manage
                                  </button>
                                )}
                              </div>
                              <div className="relative">
                                <select
                                  value={cfg.presetId || ""}
                                  onChange={e => patchExamConfig(session, { presetId: e.target.value || null })}
                                  className="w-full appearance-none pl-3 pr-8 py-2 bg-white border border-slate-200 rounded-xl font-bold text-sm text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer"
                                >
                                  <option value="">Random mix</option>
                                  <optgroup label="Built-in">
                                    {EXAM_BUILTIN_PRESETS.map(p => (
                                      <option key={p.id} value={p.id}>{p.name} ({p.total_questions}Q)</option>
                                    ))}
                                  </optgroup>
                                  {examSavedPresets.length > 0 && (
                                    <optgroup label="Your presets">
                                      {examSavedPresets.map(p => (
                                        <option key={p.id} value={p.id}>{p.name} ({p.total_questions}Q)</option>
                                      ))}
                                    </optgroup>
                                  )}
                                </select>
                                <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                              </div>
                              {cfg.presetId && (() => {
                                const p = resolveExamPreset(cfg.presetId);
                                if (!p) return null;
                                return (
                                  <div className="flex flex-wrap gap-1 mt-1.5">
                                    {EXAM_DIFFICULTIES.map(d => (p.distribution[d] || 0) > 0 && (
                                      <span key={d} className={`text-xs font-black px-2 py-0.5 rounded-lg ${EXAM_DIFF_COLOURS[d]}`}>
                                        {p.distribution[d]}× {d === "Working towards" ? "Working ↑" : d}
                                      </span>
                                    ))}
                                  </div>
                                );
                              })()}
                            </div>

                            {/* Per-student overrides */}
                            {students.length > 0 && (
                              <div>
                                <button
                                  onClick={() => setExamShowOverrides(prev => ({ ...prev, [session]: !prev[session] }))}
                                  className="text-xs font-black uppercase tracking-widest text-slate-400 mb-2 flex items-center gap-1.5 hover:text-slate-600 transition-colors"
                                >
                                  <Users size={11} /> Student Overrides
                                  <ChevronDown size={10} className={examShowOverrides[session] ? "" : "-rotate-90"} />
                                </button>
                                {examShowOverrides[session] && (
                                  <div className="space-y-2 pt-1">
                                    <p className="text-xs text-slate-400 font-medium mb-2">
                                      Set a custom time (leave blank for global {cfg.duration} min) and optionally restrict topics per student.
                                    </p>
                                    {students.slice().sort((a, b) => a.full_name.localeCompare(b.full_name)).map(student => {
                                      const override       = (examStudentOverrides[session] || {})[student.student_id];
                                      const selectedTopics = (examTopicOverrides[session] || {})[student.student_id] || [];
                                      const yearSubs       = getSubtopicsForLevel(student.year_group, student.level);
                                      return (
                                        <div key={student.student_id} className="bg-white rounded-xl border border-slate-100">
                                          <div className="flex items-center justify-between gap-3 px-3 py-2">
                                            <div className="min-w-0">
                                              <span className="text-xs font-bold text-slate-700 truncate block">{student.full_name}</span>
                                              {student.year_group && <span className="text-xs text-slate-400">{student.year_group}</span>}
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                              <input
                                                type="number" min="1" max="180"
                                                placeholder={String(cfg.duration)}
                                                value={override || ""}
                                                onChange={e => setExamStudentOverrides(prev => ({
                                                  ...prev,
                                                  [session]: { ...(prev[session] || {}), [student.student_id]: e.target.value ? parseInt(e.target.value, 10) : null }
                                                }))}
                                                className="w-16 px-2 py-1 text-xs font-bold border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-blue-400 text-center"
                                              />
                                              <span className="text-xs text-slate-400 font-bold">min</span>
                                            </div>
                                          </div>
                                          {yearSubs.length > 0 && (
                                            <div className="px-3 pb-2 border-t border-slate-50 pt-1.5">
                                              <button
                                                onClick={() => setExamTopicPickerOpen({ sessionTime: session, studentId: student.student_id, student })}
                                                className="text-xs font-bold flex items-center gap-1 hover:opacity-80 transition-opacity"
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
                                    })}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Live summary */}
                        {isLive && (
                          <div className="p-4 bg-red-600 rounded-2xl text-red-100 text-sm font-medium space-y-1">
                            <p className="font-black text-white">Exam in progress</p>
                            <p>⏱ {examRow.duration_minutes || cfg.duration} min · {examRow.paper_id ? examPapers.find(p => p.id === examRow.paper_id)?.name || "Custom paper" : "Random questions"}</p>
                            <p className="text-xs text-red-200">Timer starts when each student presses Begin.</p>
                          </div>
                        )}

                        <Button
                          size="lg"
                          block
                          variant={isLive ? "danger" : "primary"}
                          icon={isLive ? StopCircle : PlayCircle}
                          onClick={() => toggleExam(session, isLive)}
                        >
                          {isLive ? "End Exam" : "Start Live Exam"}
                        </Button>
                      </div>
                    );
                  })()}

                  {/* Modals for exam tab */}
                  {examPresetModal && tutorId && (
                    <ExamPresetManagerModal
                      tutorId={tutorId}
                      onClose={() => setExamPresetModal(false)}
                      onSaved={preset => {
                        if (preset) setExamSavedPresets(prev => [...prev.filter(p => p.id !== preset.id), preset]);
                        else supabase.from("exam_difficulty_presets").select("*").eq("tutor_id", tutorId).order("created_at")
                          .then(({ data }) => { if (data) setExamSavedPresets(data); });
                      }}
                    />
                  )}
                  {examTopicPickerOpen && (
                    <ExamTopicPickerModal
                      student={examTopicPickerOpen.student}
                      year={examTopicPickerOpen.student.year_group}
                      level={examTopicPickerOpen.student.level}
                      selected={(examTopicOverrides[examTopicPickerOpen.sessionTime] || {})[examTopicPickerOpen.studentId] || []}
                      onSave={topics => setExamTopicOverrides(prev => ({
                        ...prev,
                        [examTopicPickerOpen.sessionTime]: { ...(prev[examTopicPickerOpen.sessionTime] || {}), [examTopicPickerOpen.studentId]: topics }
                      }))}
                      onClose={() => setExamTopicPickerOpen(null)}
                    />
                  )}
                </div>
              );
            })()
          )}
          </>
          )} {/* end My Classes tab */}
        </div>

        {/* --- ROSTER IMPORT TOOL --- */}
        <div className="bg-white rounded-[32px] border border-slate-200 shadow-sm p-10 mt-8">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center">
              <FileSpreadsheet size={24} />
            </div>
            <div>
              <h4 className="text-xl font-black text-slate-900 tracking-tight">Smart Roster Sync</h4>
              <p className="text-slate-500 font-medium">Paste direct from Google Sheets</p>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 mb-6 text-sm text-slate-600">
            <strong className="text-slate-900 uppercase text-xs tracking-wider block mb-2">Expected Format:</strong>
            <span className="font-mono bg-white px-3 py-2 border border-slate-200 rounded-xl shadow-sm block">Name/School | Checkbox | Session | Year Level</span>
          </div>

          <div className="flex flex-col md:flex-row gap-4 items-stretch">
            <textarea
              value={bulkText}
              onChange={e => setBulkText(e.target.value)}
              placeholder="Paste raw Google Sheets data here..."
              className="flex-1 p-5 font-mono text-sm bg-slate-50 text-slate-900 placeholder-slate-400 border border-slate-200 rounded-2xl focus:outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 min-h-[120px] transition-all"
            />
            <div className="min-w-[180px] flex">
              <Button
                size="lg"
                block
                onClick={handleBulkImport}
                disabled={!bulkText}
                loading={isImporting}
              >
                {isImporting ? "Syncing…" : "Sync Roster"}
              </Button>
            </div>
          </div>

          {importError && (
            <div className="mt-6 p-5 bg-rose-50 border border-rose-200 rounded-2xl flex items-start gap-4">
              <XCircle size={24} className="text-rose-600 shrink-0" />
              <div>
                <strong className="text-rose-900 font-black text-lg block mb-1">Sync Failed</strong>
                <span className="text-rose-700 font-medium">{importError}</span>
              </div>
            </div>
          )}
          {importSuccess && (
            <div className="mt-6 p-5 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-center gap-4">
              <CheckCircle size={24} className="text-emerald-600 shrink-0" />
              <strong className="text-emerald-900 font-black text-lg">{importSuccess}</strong>
            </div>
          )}

          {newCredentials.length > 0 && (
            <div className="mt-6 bg-amber-50 border border-amber-200 rounded-2xl overflow-hidden">
              <div className="flex items-center justify-between px-5 py-4 border-b border-amber-200 bg-amber-100">
                <div>
                  <p className="font-black text-amber-900 text-base">🔐 New student credentials</p>
                  <p className="text-xs text-amber-700 font-medium mt-0.5">
                    Save or share these now — passwords cannot be retrieved later.
                  </p>
                </div>
                <button
                  onClick={() => {
                    const text = newCredentials.map(c => `${c.name}\t${c.id}\t${c.password}`).join("\n");
                    navigator.clipboard.writeText("Name\tStudent ID\tPassword\n" + text);
                  }}
                  className="px-4 py-2 bg-amber-600 text-white text-xs font-black rounded-xl hover:bg-amber-700 transition-all shrink-0"
                >
                  Copy all
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-amber-200">
                      <th className="text-left px-5 py-2.5 text-xs font-black uppercase tracking-wider text-amber-700">Name</th>
                      <th className="text-left px-5 py-2.5 text-xs font-black uppercase tracking-wider text-amber-700">Student ID</th>
                      <th className="text-left px-5 py-2.5 text-xs font-black uppercase tracking-wider text-amber-700">Password</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-amber-100">
                    {newCredentials.map((c, i) => (
                      <tr key={i} className="hover:bg-amber-100/50 transition-colors">
                        <td className="px-5 py-3 font-bold text-slate-800">{c.name}</td>
                        <td className="px-5 py-3 font-mono text-sm text-slate-700">{c.id}</td>
                        <td className="px-5 py-3 font-mono text-sm font-bold text-slate-800">{c.password}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>{/* end Roster Import */}
      </div>{/* end main content */}
    </div>{/* end bg-slate-50 wrapper */}

      {/* ── Bulk Session Move Modal ──────────────────────────────────────── */}
      <Modal
        open={!!bulkMoveModal}
        onClose={() => !bulkMoveSaving && setBulkMoveModal(null)}
        title="Move to session"
        size="md"
      >
        <p className="text-sm text-slate-500 font-medium mb-5">
          Move <span className="font-bold text-slate-900">{bulkMoveModal?.count}</span>{" "}
          student{bulkMoveModal?.count === 1 ? "" : "s"} to a different session.
          Existing class records and results stay attached to each student.
        </p>

        <Field
          label="Target session"
          list="bulk-move-sessions"
          value={bulkMoveTarget}
          onChange={e => setBulkMoveTarget(e.target.value)}
          placeholder="e.g. Mon 5-7"
          hint="Type freely or pick an existing session from the dropdown."
          autoFocus
        />
        <datalist id="bulk-move-sessions">
          {existingSessions.map(s => <option key={s} value={s} />)}
        </datalist>

        <Modal.Footer>
          <Button
            variant="secondary"
            disabled={bulkMoveSaving}
            onClick={() => setBulkMoveModal(null)}
          >
            Cancel
          </Button>
          <Button
            icon={MoveRight}
            loading={bulkMoveSaving}
            disabled={!bulkMoveTarget.trim() || bulkMoveSaving}
            onClick={handleBulkMove}
          >
            {bulkMoveSaving ? "Moving…" : "Move students"}
          </Button>
        </Modal.Footer>
      </Modal>

      {/* ── Reset Password Modal ─────────────────────────────────────────── */}
      {resetModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm p-8">
            <h2 className="text-xl font-black text-slate-900 mb-1">{resetModal.name}</h2>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-6">Student Login</p>
            {resetModal.stage === "view" && (
              <>
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 mb-4 space-y-3">
                  <div>
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-0.5">Student ID</p>
                    <p className="font-mono font-bold text-slate-700">{resetModal.id}</p>
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-0.5">Password</p>
                    <p className="text-sm text-slate-500 italic">
                      {resetModal.hasPassword
                        ? "Stored securely — existing password cannot be retrieved."
                        : "No password set yet."}
                    </p>
                  </div>
                </div>
                <p className="text-xs text-slate-400 mb-4 text-center">
                  Click <span className="font-bold text-blue-600">New Password</span> to generate a fresh password that will be shown to you in full.
                </p>
                <div className="flex gap-3">
                  <button onClick={() => setResetModal(null)} className="flex-1 py-3 border border-slate-200 rounded-2xl font-bold text-slate-600 hover:bg-slate-50 transition-all">Cancel</button>
                  <button onClick={doGeneratePassword} className="flex-1 py-3 bg-blue-600 text-white font-black rounded-2xl hover:bg-blue-700 transition-all">New Password</button>
                </div>
              </>
            )}
            {resetModal.stage === "generating" && (
              <div className="text-center py-8 text-slate-400 font-medium">Generating…</div>
            )}
            {resetModal.stage === "done" && (
              <>
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 mb-6">
                  <p className="text-xs font-bold text-emerald-600 uppercase tracking-wider mb-1">New Password</p>
                  <p className="font-mono font-black text-emerald-800 text-2xl tracking-widest">{resetModal.password}</p>
                </div>
                <button onClick={() => setResetModal(null)} className="w-full py-3 bg-slate-900 text-white font-black rounded-2xl hover:bg-slate-800 transition-all">Done</button>
              </>
            )}
          </div>
        </div>
      )}

      {/* ── Tutor Notes Modal ────────────────────────────────────────────── */}
      {notesModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-8">
            <h2 className="text-xl font-black text-slate-900 mb-1">Notes — {notesModal.name}</h2>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-6">Private tutor notes</p>
            <textarea
              value={notesModal.notes}
              onChange={e => setNotesModal(prev => ({ ...prev, notes: e.target.value }))}
              placeholder="Add notes about this student…"
              rows={5}
              className="w-full p-4 rounded-2xl border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-300 focus:bg-white transition-all resize-none mb-6"
            />
            <div className="flex gap-3">
              <button onClick={() => setNotesModal(null)} className="flex-1 py-3 border border-slate-200 rounded-2xl font-bold text-slate-600 hover:bg-slate-50 transition-all">Cancel</button>
              <button onClick={saveNotes} disabled={notesSaving} className="flex-1 py-3 bg-blue-600 text-white font-black rounded-2xl hover:bg-blue-700 disabled:opacity-50 transition-all">
                {notesSaving ? "Saving…" : "Save Notes"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Edit Student Modal ───────────────────────────────────────────── */}
      {editModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-8">
            <h2 className="text-xl font-black text-slate-900 mb-6">Edit Student</h2>
            <div className="space-y-4 mb-6">
              {[
                { label: "Full Name",    key: "full_name",    placeholder: "e.g. Jane Smith" },
                { label: "Year / Level", key: "year_group",   placeholder: "e.g. Year 11, 11 2U" },
                { label: "School",       key: "school",       placeholder: "e.g. North Sydney Girls" },
                { label: "Session Time", key: "session_time", placeholder: "e.g. Fri 5-7" },
              ].map(({ label, key, placeholder }) => (
                <div key={key}>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">{label}</label>
                  <input
                    value={editModal[key] || ""}
                    onChange={e => setEditModal(prev => ({ ...prev, [key]: e.target.value }))}
                    placeholder={placeholder}
                    className="w-full px-4 py-3 rounded-2xl border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-300 focus:bg-white transition-all"
                  />
                </div>
              ))}
              {needsLevel(editModal.year_group) && (
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Level</label>
                  <select
                    value={editModal.level || ""}
                    onChange={e => setEditModal(prev => ({ ...prev, level: e.target.value }))}
                    className="w-full px-4 py-3 rounded-2xl border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-300 focus:bg-white transition-all"
                  >
                    <option value="">Select level…</option>
                    {seniorLevelOptions(editModal.year_group).map(level => (
                      <option key={level} value={level}>{level}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <div className="flex gap-3">
              <button onClick={() => setEditModal(null)} className="flex-1 py-3 border border-slate-200 rounded-2xl font-bold text-slate-600 hover:bg-slate-50 transition-all">Cancel</button>
              <button onClick={saveEditModal} disabled={editSaving} className="flex-1 py-3 bg-blue-600 text-white font-black rounded-2xl hover:bg-blue-700 disabled:opacity-50 transition-all">
                {editSaving ? "Saving…" : "Save Changes"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Year Advance Confirmation Modal ──────────────────────────────── */}
      {yearAdvanceModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-8">
            <h2 className="text-xl font-black text-slate-900 mb-2">
              {yearAdvanceModal === 'jan' ? `${advanceDates.janMonth} Year Advance` : `${advanceDates.octMonth} Year Advance`}
            </h2>
            <p className="text-sm text-slate-500 font-medium mb-6">
              {yearAdvanceModal === 'jan'
                ? "This will advance Year 7–10 students up one year level."
                : "This will advance Year 11 students to Year 12."}
            </p>
            {(() => {
              const affected = profiles.filter(p => {
                const n = extractYearNum(p.year_group);
                if (n === null) return false;
                return yearAdvanceModal === 'oct' ? n === 11 : (n >= 7 && n <= 10);
              });
              return affected.length > 0 ? (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 mb-6 max-h-48 overflow-y-auto">
                  <p className="text-xs font-black text-slate-400 uppercase tracking-wider mb-3">
                    {affected.length} student{affected.length !== 1 ? "s" : ""} affected
                  </p>
                  {affected.map(p => (
                    <div key={p.student_id} className="flex items-center justify-between py-1.5 text-sm">
                      <span className="font-bold text-slate-700">{p.full_name}</span>
                      <span className="text-slate-400 font-mono text-xs">{p.year_group} → {advanceYearGroup(p.year_group)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 mb-6 text-center text-slate-400 font-medium text-sm">
                  No students to advance.
                </div>
              );
            })()}
            <div className="flex gap-3">
              <button onClick={() => setYearAdvanceModal(null)} className="flex-1 py-3 border border-slate-200 rounded-2xl font-bold text-slate-600 hover:bg-slate-50 transition-all">Cancel</button>
              <button onClick={() => runYearAdvance(yearAdvanceModal)} disabled={yearAdvancing} className="flex-1 py-3 bg-emerald-600 text-white font-black rounded-2xl hover:bg-emerald-700 disabled:opacity-50 transition-all">
                {yearAdvancing ? "Advancing…" : "Confirm Advance"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Advance Dates Settings Modal ─────────────────────────────────── */}
      {advanceDatesModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm p-8">
            <h2 className="text-xl font-black text-slate-900 mb-2">Edit Advance Dates</h2>
            <p className="text-sm text-slate-500 font-medium mb-6">Set the month when each year advance runs.</p>
            {[
              { label: "Year 7–10 advance month", key: "janMonth" },
              { label: "Year 11 → 12 advance month", key: "octMonth" },
            ].map(({ label, key }) => (
              <div key={key} className="mb-4">
                <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">{label}</label>
                <select
                  value={advanceDates[key]}
                  onChange={e => setAdvanceDates(prev => ({ ...prev, [key]: e.target.value }))}
                  className="w-full px-4 py-3 rounded-2xl border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-300 focus:bg-white transition-all"
                >
                  {["January","February","March","April","May","June","July","August","September","October","November","December"].map(m => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
            ))}
            <div className="flex gap-3 mt-6">
              <button onClick={() => setAdvanceDatesModal(false)} className="flex-1 py-3 border border-slate-200 rounded-2xl font-bold text-slate-600 hover:bg-slate-50 transition-all">Cancel</button>
              <button onClick={() => saveAdvanceDates(advanceDates)} className="flex-1 py-3 bg-blue-600 text-white font-black rounded-2xl hover:bg-blue-700 transition-all">Save</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
