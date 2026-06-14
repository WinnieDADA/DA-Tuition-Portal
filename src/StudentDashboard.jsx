import { useCallback, useMemo, useState, useEffect, useRef } from "react";
import { InlineMath, BlockMath } from "react-katex";
import katex from "katex";
import { supabase } from "./supabaseClient";
import {
  BookOpen, Target, History, PlayCircle, Zap, User,
  Star, AlertTriangle, TrendingUp, CheckCircle, XCircle,
  LayoutDashboard, Trophy, ChevronRight, ChevronDown, Medal, LogOut,
  Flame, Flag, Calendar, Plus, Trash2, Users, Moon, Sun,
  BookMarked, RotateCcw, Sparkles, Clock, GraduationCap,
  Bookmark, BookmarkCheck, Trash, Upload, Palette, MessageSquare, X,
} from "lucide-react";
import StudentQuiz from "./StudentQuiz";
import FreePractice from "./FreePractice";
import NotificationBell from "./NotificationBell";
import QuestionOfTheDay from "./QuestionOfTheDay";
import FlashcardMode from "./FlashcardMode";
import ReviewMode from "./ReviewMode";
import AchievementBadges, { BADGES, getEligibleAchievements } from "./AchievementBadges";
import { useTheme } from "./ThemeContext";
import { useMotionProfile, MOTION_PROFILES } from "./MotionContext";
import { useGrantInventory } from "./lib/useGrantInventory.js";
import { useInventory } from "./lib/useInventory.js";
import { useStreakFreeze } from "./lib/useStreakFreeze.js";
import InventoryPanel from "./ui/InventoryPanel.jsx";
import Button from "./ui/Button";
import PageTransition, { ContentReveal } from "./ui/PageTransition";
import { SkeletonTable, SkeletonCard } from "./ui/Skeleton";
import { useToast } from "./ui/Toast";
import { evalFormula } from "./lib/evalFormula.js";
import { normalizeMath, renderInlineMathValue, renderMathText as sharedRenderMathText, renderQuestionTemplate as sharedRenderQuestionTemplate } from "./lib/mathRender.jsx";
import { PALETTE_LABELS, THEME_SETS, studentAvatarGradient } from "./lib/pastelTheme.js";
import {
  DIFF_ORDER,
  RANK_LEVELS,
  calculateBaseSkillMMR,
  calculateMmrBreakdown,
  getCurrentRank,
  getNextRank,
  isRankUnlocked,
  rankRequirementText,
  schoolEvidenceBonus,
} from "./lib/mmr.js";

function roundToSigFigs(n, sf = 3) {
  if (!isFinite(n) || n === 0) return n;
  const d = Math.ceil(Math.log10(Math.abs(n)));
  const p = sf - d;
  const m = Math.pow(10, p);
  return Math.round(n * m) / m;
}

function rankLevelForTitle(title) {
  return RANK_LEVELS.find(rank => rank.title === title)?.level ?? 0;
}

function cosmeticItemIsUnlocked(item, { ownedCosmetics, totalMMR, currentRank, earnedAchievementIds }) {
  if (ownedCosmetics?.has(item.id)) return true;

  switch (item.unlock_type) {
    case "default":
      return true;
    case "mmr": {
      const required = Number.parseInt(item.unlock_value, 10);
      return Number.isFinite(required) && totalMMR >= required;
    }
    case "rank": {
      const requiredLevel = rankLevelForTitle(item.unlock_value);
      const currentLevel = Number.isFinite(currentRank?.level)
        ? currentRank.level
        : rankLevelForTitle(currentRank?.title);
      return requiredLevel > 0 && currentLevel >= requiredLevel;
    }
    case "achievement":
      return (earnedAchievementIds || []).includes(item.unlock_value);
    default:
      return false;
  }
}

// ── Prerequisite dependency map ──────────────────────────────────────────────
// key = subtopic, value = array of prerequisite subtopics that should be solid first
const SKILL_PREREQS = {
  // Year 7–8 foundations
  "Decimals":                      ["Fractions"],
  "Percentages":                   ["Fractions", "Decimals"],
  "Ratios & Rates":                ["Fractions", "Percentages"],
  "Linear Equations":              ["Fractions", "Directed Numbers"],
  "Pythagoras":                    ["Area"],
  "Congruence":                    ["Angles"],
  // Year 9
  "Algebraic Techniques":          ["Linear Equations", "Directed Numbers"],
  "Linear Relationships":          ["Algebraic Techniques"],
  "Non-linear Relationships":      ["Algebraic Techniques", "Linear Relationships"],
  "Trigonometry":                  ["Pythagoras", "Ratios & Rates"],
  "Surface Area & Volume":         ["Area", "Volume"],
  // Year 10
  "Quadratic Equations":           ["Algebraic Techniques", "Non-linear Relationships"],
  "Logarithms":                    ["Quadratic Equations"],
  "Polynomials":                   ["Quadratic Equations", "Algebraic Techniques"],
  "Bivariate Data":                ["Percentages"],
  "Conditional Probability":       ["Percentages"],
  // Year 11
  "Graphing Techniques":           ["Linear Relationships", "Non-linear Relationships"],
  "Inverse Functions":             ["Graphing Techniques"],
  "Introduction to Differentiation": ["Graphing Techniques", "Algebraic Techniques"],
  "Rates of Change":               ["Introduction to Differentiation"],
  "Further Graphing":              ["Graphing Techniques"],
  "Inverse Trigonometric Functions": ["Trigonometry"],
  "Trigonometric Equations":       ["Inverse Trigonometric Functions"],
  // Year 12
  "Integration":                   ["Introduction to Differentiation"],
  "Applications of Calculus":      ["Integration", "Rates of Change"],
  "Differential Equations":        ["Integration"],
  "Volumes of Solids of Revolution": ["Integration"],
  "Projectile Motion":             ["Rates of Change", "Trigonometry"],
};

// ── Constants ─────────────────────────────────────────────────────────────────
// Nav items — quiz tab is removed; quiz only starts via live exam trigger
// Review is a sub-tab inside Practice; History is a sub-tab inside Progress.
const NAV_ITEMS = [
  { id: "home",       label: "Home",       icon: LayoutDashboard },
  { id: "practice",   label: "Practice",   icon: BookOpen,       studentOnly: true },
  { id: "progress",   label: "Progress",   icon: TrendingUp },
  { id: "schoolwork", label: "Schoolwork", icon: GraduationCap },
  { id: "ranks",      label: "Ranks",      icon: Trophy },
  { id: "customise",  label: "Customise",  icon: Palette,        studentOnly: true },
];

function paletteGradient(theme) {
  return `linear-gradient(135deg, ${theme.strongBlue}, ${theme.coral}, ${theme.accentStrong})`;
}

// ── Codename helpers ──────────────────────────────────────────────────────────
const CN_ADJ  = ["Azure","Bold","Calm","Dark","Epic","Fast","Gold","Iron","Jade","Keen","Lunar","Mystic","Nova","Onyx","Pure","Quick","Royal","Steel","Teal","Ultra","Vivid","Wild","Xenon","Young","Zinc"];
const CN_NOUN = ["Bear","Crane","Drake","Eagle","Fox","Ghost","Hawk","Iris","Jaguar","Kite","Lynx","Moth","Orca","Puma","Quail","Raven","Shark","Tiger","Umbra","Viper","Wolf","Xerus","Yak","Zeal","Apex"];

// ── Data helpers ──────────────────────────────────────────────────────────────
function calcMMR(results) {
  return calculateBaseSkillMMR(results);
}

function weeklyAccuracy(results) {
  if (!results.length) return [];
  const sorted = [...results].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const t0 = new Date(sorted[0].created_at).getTime();
  const buckets = {};
  sorted.forEach(r => {
    const w = Math.floor((new Date(r.created_at).getTime() - t0) / (7 * 864e5)) + 1;
    if (!buckets[w]) buckets[w] = { correct: 0, total: 0 };
    buckets[w].correct += r.score ?? 0;
    buckets[w].total   += r.total ?? 1;
  });
  return Object.entries(buckets)
    .sort(([a], [b]) => +a - +b)
    .map(([w, d]) => ({ label: `W${w}`, value: Math.round(d.correct / d.total * 100) }));
}

function weeklyMMR(results, qotdAttempts = []) {
  // Combine practice results and QOTD bonus events into one timeline
  const allEvents = [
    ...results.map(r => ({ ...r, _type: "result" })),
    ...qotdAttempts.filter(a => a.correct && a.mmr_bonus).map(a => ({ ...a, _type: "qotd" })),
  ].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

  if (!allEvents.length) return [];

  const t0 = new Date(allEvents[0].created_at).getTime();
  const buckets = {};
  allEvents.forEach(ev => {
    const w = Math.floor((new Date(ev.created_at).getTime() - t0) / (7 * 864e5)) + 1;
    if (!buckets[w]) buckets[w] = { results: [], qotdBonus: 0 };
    if (ev._type === "result") buckets[w].results.push(ev);
    else buckets[w].qotdBonus += ev.mmr_bonus || 0;
  });

  let sofarResults = [];
  let sofarQotd    = 0;
  const cum = [];
  Object.entries(buckets).sort(([a], [b]) => +a - +b).forEach(([w, { results: rows, qotdBonus }]) => {
    sofarResults = sofarResults.concat(rows);
    sofarQotd   += qotdBonus;
    cum.push({ label: `W${w}`, value: calcMMR(sofarResults) + sofarQotd });
  });
  return cum;
}

function subtopicStats(results) {
  const subs = {};
  results.forEach(r => {
    if (!r.subtopic) return;
    if (!subs[r.subtopic]) subs[r.subtopic] = { topic: r.topic || "—", subtopic: r.subtopic, correct: 0, total: 0 };
    subs[r.subtopic].correct += r.score ?? 0;
    subs[r.subtopic].total   += r.total ?? 1;
  });
  return Object.values(subs).map(s => ({ ...s, pct: Math.round(s.correct / s.total * 100) }));
}

function weakAreas(stats) {
  const byTopic = {};
  stats.forEach(s => {
    if (!byTopic[s.topic]) byTopic[s.topic] = [];
    byTopic[s.topic].push(s);
  });
  const weak = [];
  Object.entries(byTopic).forEach(([_topic, subs]) => {
    const topicAvg = subs.reduce((a, s) => a + s.pct, 0) / subs.length;
    subs.filter(s => s.total >= 1 && s.pct < 60).forEach(s => {
      weak.push({ ...s, topicAvg: Math.round(topicAvg), specificGap: topicAvg >= 70 });
    });
  });
  return weak.sort((a, b) => a.pct - b.pct);
}

function calcStreak(results) {
  if (!results.length) return 0;
  const dateStrs = new Set(
    results.map(r => new Date(r.created_at).toLocaleDateString("en-AU"))
  );
  const today = new Date();
  let d = new Date(today);
  // If nothing today, allow streak to count from yesterday (common in learning apps)
  if (!dateStrs.has(d.toLocaleDateString("en-AU"))) {
    d.setDate(d.getDate() - 1);
  }
  let streak = 0;
  while (dateStrs.has(d.toLocaleDateString("en-AU"))) {
    streak++;
    d.setDate(d.getDate() - 1);
    if (streak > 365) break;
  }
  return streak;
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

// ── Sub-components ────────────────────────────────────────────────────────────
const STAT_COLORS = {
  blue:   "bg-blue-50   border-blue-100   text-blue-600",
  purple: "bg-purple-50 border-purple-100 text-purple-600",
  green:  "bg-emerald-50 border-emerald-100 text-emerald-600",
  amber:  "bg-amber-50  border-amber-100  text-amber-600",
  rose:   "bg-rose-50   border-rose-100   text-rose-600",
  slate:  "bg-slate-100 border-slate-200  text-slate-500",
};

function StatCard({ label, value, color, icon }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex items-center gap-3">
      <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${STAT_COLORS[color] || STAT_COLORS.slate}`}>
        {icon}
      </div>
      <div className="min-w-0">
        <p className="font-bold text-slate-900 text-lg leading-tight">{value}</p>
        <p className="text-xs text-slate-500 leading-tight mt-0.5 truncate">{label}</p>
      </div>
    </div>
  );
}

function RankProgressionCard({ totalMMR, overallPct, strongWeeks = 0, currentRank }) {
  const metrics = { overallPct, strongWeeks };
  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2 min-w-0">
          <Trophy size={17} className="text-blue-600 shrink-0" />
          <h3 className="font-semibold text-slate-800 text-sm">Rank progression</h3>
        </div>
        <span className="text-xs text-slate-400 shrink-0">
          {overallPct === null ? "No quiz average yet" : `${overallPct}% avg · ${strongWeeks} strong week${strongWeeks === 1 ? "" : "s"}`}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
        {RANK_LEVELS.map(rank => {
          const unlocked = isRankUnlocked(rank, totalMMR, metrics);
          const current  = rank.level === currentRank.level;
          const blockedByAccuracy = totalMMR >= rank.minMMR && rank.minAccuracy && (overallPct ?? 0) < rank.minAccuracy;
          const blockedByWeeks = totalMMR >= rank.minMMR && rank.minStrongWeeks && strongWeeks < rank.minStrongWeeks && !blockedByAccuracy;

          return (
            <div
              key={rank.level}
              className={`rounded-xl border px-3 py-2.5 transition-all ${
                current
                  ? "bg-blue-50 border-blue-200 shadow-sm"
                  : unlocked
                  ? "bg-white border-slate-200"
                  : blockedByAccuracy || blockedByWeeks
                  ? "bg-amber-50 border-amber-200"
                  : "bg-slate-50 border-slate-200"
              }`}
            >
              <div className="flex items-center gap-2">
                <span className={`w-7 h-7 rounded-lg border flex items-center justify-center text-[11px] font-black shrink-0 ${
                  current
                    ? "bg-blue-100 border-blue-200 text-blue-700"
                    : unlocked
                    ? "bg-white border-slate-200 text-slate-500"
                    : "bg-white/70 border-slate-200 text-slate-400"
                }`}>
                  {rank.level}
                </span>
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 text-sm leading-tight truncate">{rank.title}</p>
                  <p className="text-[10px] text-slate-500 leading-tight">{rankRequirementText(rank)}</p>
                </div>
                {unlocked && <CheckCircle size={14} className="ml-auto text-blue-500 shrink-0" />}
              </div>
              {blockedByAccuracy && (
                <p className="mt-2 text-[10px] font-bold text-amber-700">
                  MMR met. Lift quiz average to unlock.
                </p>
              )}
              {blockedByWeeks && (
                <p className="mt-2 text-[10px] font-bold text-amber-700">
                  MMR met. Build more strong weeks to unlock.
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ChartCard({ title, subtitle, icon, children }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2">
        <span className="text-slate-400">{icon}</span>
        <h3 className="font-semibold text-slate-800 text-base">{title}</h3>
        <span className="ml-auto text-xs text-slate-400">{subtitle}</span>
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

function LineChart({ data, color = "#3b82f6", unit = "", maxY }) {
  if (!data || data.length < 1) {
    return (
      <div className="flex items-center justify-center h-32 text-xs text-slate-400 font-medium">
        Not enough data yet — keep practising!
      </div>
    );
  }
  if (data.length === 1) {
    return (
      <div className="flex flex-col items-center justify-center h-32 gap-1">
        <span className="text-4xl font-black" style={{ color }}>{data[0].value}{unit}</span>
        <span className="text-xs text-slate-400 font-medium">{data[0].label}</span>
        <span className="text-[10px] text-slate-300 font-medium">More data points will fill the chart over time</span>
      </div>
    );
  }
  const W = 440, H = 120, px = 36, py = 16;
  const cw = W - px * 2, ch = H - py * 2;
  const ys = data.map(d => d.value);
  const hi = maxY ?? Math.max(...ys, 1);
  const lo = Math.min(...ys, 0);
  const range = hi - lo || 1;
  const pts = data.map((d, i) => ({
    x: px + (i / (data.length - 1)) * cw,
    y: py + ch - ((d.value - lo) / range) * ch,
    label: d.label, value: d.value,
  }));
  const line = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const area = `${line} L ${pts[pts.length - 1].x.toFixed(1)} ${(py + ch).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(py + ch).toFixed(1)} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: H }}>
      <defs>
        <linearGradient id={`grad-${color.replace("#","")}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.18" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0, 0.25, 0.5, 0.75, 1].map(t => (
        <line key={t} x1={px} y1={(py + ch - t * ch).toFixed(1)} x2={px + cw} y2={(py + ch - t * ch).toFixed(1)}
          stroke="#e2e8f0" strokeWidth="1" />
      ))}
      <path d={area} fill={`url(#grad-${color.replace("#","")})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      {pts.map((p, i) => (
        <g key={i}>
          <circle cx={p.x} cy={p.y} r="4.5" fill={color} stroke="white" strokeWidth="2" />
          <text x={p.x} y={H - 2} textAnchor="middle" fontSize="9.5" fill="#94a3b8" fontWeight="600">{p.label}</text>
          <text x={p.x} y={p.y - 8} textAnchor="middle" fontSize="9" fill={color} fontWeight="700">{p.value}{unit}</text>
        </g>
      ))}
    </svg>
  );
}

function AttendanceStrip({ records }) {
  if (!records.length) {
    return <p className="text-xs text-slate-400 font-medium text-center py-6">No class records saved yet.</p>;
  }
  const sorted = [...records].sort((a, b) => new Date(a.date) - new Date(b.date)).slice(-10);
  return (
    <div className="flex flex-wrap gap-2">
      {sorted.map((r, i) => {
        let bg, icon, tip;
        if (!r.present) {
          bg = "bg-rose-100 border-rose-200 text-rose-600"; icon = "✗"; tip = "Absent";
        } else if (r.hw_status === "good") {
          bg = "bg-emerald-100 border-emerald-200 text-emerald-700"; icon = "✓"; tip = "Present · HW done well";
        } else if (r.hw_status === "attempted") {
          bg = "bg-amber-100 border-amber-200 text-amber-700"; icon = "~"; tip = "Present · HW attempted";
        } else if (r.hw_status === "not_done") {
          bg = "bg-orange-100 border-orange-200 text-orange-700"; icon = "✗"; tip = "Present · HW not done";
        } else {
          bg = "bg-blue-100 border-blue-200 text-blue-700"; icon = "✓"; tip = "Present";
        }
        const label = r.week_number
          ? `W${r.week_number}`
          : new Date(r.date + "T00:00:00").toLocaleDateString("en-AU", { day: "numeric", month: "short" });
        return (
          <div key={i} title={tip}
            className={`flex flex-col items-center gap-0.5 px-3 py-2 rounded-xl border text-xs font-black cursor-default select-none ${bg}`}>
            <span className="text-base leading-none">{icon}</span>
            <span className="text-[10px] font-bold opacity-70">{label}</span>
          </div>
        );
      })}
    </div>
  );
}

// ── Tab Views ─────────────────────────────────────────────────────────────────

function HomeView({ profile, displayTitle, totalMMR, currentRank, nextRank, rankPct, totalAttempted, overallPct, strongWeeks, results, weak, setActiveTab, viewOnly, studentId, streak = 0, freezeCount = 0, onQotdBonus, upcomingExams = [], pendingHwCount = 0, setPracticeInitialTopic = () => {} }) {
  const toast = useToast();
  const [msgOpen, setMsgOpen] = useState(false);
  const [msgText, setMsgText] = useState("");
  const [msgSending, setMsgSending] = useState(false);

  async function sendTutorMessage() {
    if (!msgText.trim() || !profile?.tutor_id) return;
    setMsgSending(true);
    try {
      const studentName = profile.full_name || profile.student_id || studentId || "Student";
      const subject = [profile.year_group, profile.level].filter(Boolean).join(" ").trim() || null;
      const { error } = await supabase.from("staff_notifications").insert({
        staff_id: profile.tutor_id,
        student_id: profile.student_id || studentId,
        title: `Message from ${studentName}`,
        message: msgText.trim(),
        type: "info",
        read: false,
        sender_name: studentName,
        session_time: profile.session_time || null,
        subject,
      });
      if (error) throw error;
      toast.success("Message sent to your tutor");
      setMsgText("");
      setMsgOpen(false);
    } catch (err) {
      toast.error("Failed to send message", { description: err.message });
    } finally {
      setMsgSending(false);
    }
  }

  return (
    <div className="p-5 md:p-8 w-full">

      {/* Welcome header */}
      <div className="flex items-center gap-4 mb-5">
        <div
          className="w-12 h-12 rounded-2xl flex items-center justify-center font-black text-lg shadow-lg shrink-0 select-none"
          style={{ background: studentAvatarGradient(profile?.full_name ? profile.full_name.charCodeAt(0) % 8 : 0) }}
        >
          {profile?.full_name ? (
            <span className="text-slate-700">{profile.full_name[0].toUpperCase()}</span>
          ) : (
            <User size={22} className="text-slate-700" />
          )}
        </div>
        <div>
          <h1 className="text-xl md:text-2xl font-black text-slate-900 tracking-tight leading-tight">
            {profile ? (viewOnly ? profile.full_name : `Hi, ${profile.full_name}!`) : "Loading…"}
          </h1>
          <p className="text-slate-500 font-medium text-sm">
            {profile ? `${profile.year_group} · ${profile.school}` : ""}
          </p>
          {displayTitle && (
            <p className="mt-1 inline-flex rounded-full bg-amber-50 px-2.5 py-1 text-xs font-black text-amber-700 ring-1 ring-amber-200">
              {displayTitle}
            </p>
          )}
        </div>
      </div>

      {/* Pending homework banner */}
      {!viewOnly && pendingHwCount > 0 && (
        <button
          onClick={() => setActiveTab("schoolwork")}
          className="w-full flex items-center justify-between mb-5 px-4 py-3 bg-blue-50 border border-blue-200 rounded-2xl hover:bg-blue-100 transition-colors text-left"
        >
          <div className="flex items-center gap-2">
            <BookMarked size={15} className="text-blue-600 shrink-0" />
            <span className="text-sm font-bold text-blue-800">
              {pendingHwCount} homework {pendingHwCount === 1 ? "task" : "tasks"} pending
            </span>
          </div>
          <ChevronRight size={15} className="text-blue-400 shrink-0" />
        </button>
      )}

      {/* Question of the Day — full width, shown before the grid */}
      {!viewOnly && studentId && (
        <div className="mb-5">
          <QuestionOfTheDay studentId={studentId} profile={profile} onBonusAwarded={onQotdBonus} />
        </div>
      )}

      {/* Desktop 2-column layout */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">

        {/* ── Left column (3/5) ── */}
        <div className="lg:col-span-3 space-y-5 order-2 lg:order-1">

          {/* MMR card */}
          <div className="pastel-hero-card bg-gradient-to-br from-da-navy to-da-navy-800 rounded-2xl p-6 text-white shadow-xl overflow-hidden">
            <p className="text-xs font-medium text-da-gold mb-1">DA Rating</p>
            <div className="text-5xl font-black tracking-tighter flex items-end gap-3 mb-1">
              {totalMMR} <MmrLabel className="text-xl font-medium text-white/50 pb-1" />
            </div>
            <div className="w-full bg-white/50 h-2 rounded-full overflow-hidden mt-4">
              <div className="h-full bg-da-gold rounded-full transition-all" style={{ width: `${rankPct}%` }} />
            </div>
            <div className="flex justify-between items-center mt-2">
              <span className="text-xs font-semibold text-da-gold/80">
                {currentRank.title} · Lvl {currentRank.level}
              </span>
              <span className="text-xs text-white/50">
                Next: {nextRank?.title || "Max"}
              </span>
            </div>
          </div>

          {/* Compact rank card — full rank grid is in Progress tab */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Trophy size={15} className="text-blue-600 shrink-0" />
                <h3 className="font-semibold text-slate-800 text-sm">Current rank</h3>
              </div>
              {!viewOnly && (
                <button
                  onClick={() => setActiveTab("progress")}
                  className="text-xs text-blue-600 hover:text-blue-700 font-bold flex items-center gap-0.5"
                >
                  All ranks <ChevronRight size={12} />
                </button>
              )}
            </div>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0">
                <span className="text-xs font-black text-blue-700">{currentRank.level}</span>
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-black text-slate-900 text-sm">{currentRank.title}</span>
                  <span className="text-xs text-slate-400">{nextRank ? `→ ${nextRank.title}` : "Max rank"}</span>
                </div>
                <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                  <div className="h-full bg-blue-500 rounded-full transition-all" style={{ width: `${rankPct}%` }} />
                </div>
                {nextRank && (
                  <p className="text-[10px] text-slate-400 font-medium mt-1">
                    {Math.max(0, nextRank.minMMR - totalMMR).toLocaleString()} MMR to go
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Free Practice button (student only; quiz is tutor-launched) */}
          {!viewOnly && (
            <button
              onClick={() => setActiveTab("practice")}
              className="w-full flex items-center justify-between p-5 bg-white border border-slate-200 hover:border-da-gold/50 hover:shadow-md rounded-2xl transition-all group"
            >
              <div className="flex items-center gap-4">
                <div className="w-11 h-11 bg-da-ivory text-da-navy rounded-xl flex items-center justify-center group-hover:bg-da-navy group-hover:text-da-gold transition-all">
                  <BookOpen size={20} />
                </div>
                <div className="text-left">
                  <p className="font-black text-slate-900">Free Practice</p>
                  <p className="text-xs text-slate-400 font-medium">Choose a topic and drill questions</p>
                </div>
              </div>
              <ChevronRight size={18} className="text-slate-300 group-hover:text-da-gold transition-colors" />
            </button>
          )}

          {/* First-time onboarding nudge */}
          {!viewOnly && totalAttempted === 0 && (
            <div className="bg-da-ivory border border-da-gold/30 rounded-2xl p-5">
              <p className="font-black text-da-navy text-sm mb-1">Welcome to DA Tuition! 👋</p>
              <p className="text-xs text-slate-500 font-medium mb-3">
                Start with a free practice session to build your rating and unlock your daily challenge.
              </p>
              <button
                onClick={() => setActiveTab("practice")}
                className="flex items-center gap-1.5 px-4 py-2 bg-da-navy text-da-gold text-xs font-black rounded-xl hover:opacity-90 transition-opacity"
              >
                Start practising <ChevronRight size={12} />
              </button>
            </div>
          )}

          {/* Upcoming exams countdown */}
          {upcomingExams.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
              <p className="text-xs font-black text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                <Calendar size={13} className="shrink-0" /> Upcoming Exams
              </p>
              <div className="space-y-2.5">
                {upcomingExams.map(exam => {
                  const days = Math.ceil((new Date(exam.exam_date + "T00:00:00+10:00") - new Date()) / 86400000);
                  const urgent = days <= 7;
                  return (
                    <div key={exam.id} className={`flex items-center gap-3 p-3 rounded-xl border ${urgent ? "bg-rose-50 border-rose-200" : "bg-amber-50 border-amber-200"}`}>
                      <div className={`w-12 h-12 rounded-xl flex flex-col items-center justify-center shrink-0 font-black leading-none ${
                        days === 0 ? "bg-rose-600 text-white" :
                        urgent     ? "bg-rose-100 text-rose-700" :
                                     "bg-amber-100 text-amber-700"
                      }`}>
                        <span className="text-xl">{days === 0 ? "!" : days}</span>
                        <span className="text-[9px] font-bold opacity-70">{days === 0 ? "today" : "days"}</span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className={`font-black text-sm truncate ${urgent ? "text-rose-900" : "text-amber-900"}`}>{exam.exam_name}</p>
                        {exam.subject && <p className={`text-xs font-medium ${urgent ? "text-rose-500" : "text-amber-600"}`}>{exam.subject}</p>}
                        <p className="text-[10px] text-slate-400 font-medium mt-0.5">
                          {new Date(exam.exam_date + "T00:00:00+10:00").toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" })}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Suggested focus */}
          {weak.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5">
              <div className="flex items-center gap-2 mb-2">
                <AlertTriangle size={14} className="text-amber-500 shrink-0" />
                <p className="font-black text-amber-900 text-xs uppercase tracking-wider">Suggested focus</p>
              </div>
              <p className="font-black text-slate-900 text-lg leading-tight mb-0.5">{weak[0].subtopic}</p>
              <p className="text-xs text-slate-500 font-medium mb-3">
                {weak[0].pct}% accuracy · {weak[0].correct}/{weak[0].total} correct
              </p>
              {!viewOnly && (
                <button
                  onClick={() => { setPracticeInitialTopic(weak[0].subtopic); setActiveTab("practice"); }}
                  className="mt-1 flex items-center gap-1.5 px-3 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-800 text-xs font-black rounded-lg transition-colors"
                >
                  Practice this <ChevronRight size={12} />
                </button>
              )}
            </div>
          )}

          {/* Message tutor */}
          {!viewOnly && (
            <button
              onClick={() => setMsgOpen(true)}
              disabled={!profile?.tutor_id}
              title={!profile?.tutor_id ? "No tutor assigned" : undefined}
              className="w-full flex items-center gap-3 p-4 bg-white border border-slate-200 hover:border-da-gold/50 rounded-2xl transition-all shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <div className="w-9 h-9 bg-da-ivory text-da-navy rounded-xl flex items-center justify-center shrink-0">
                <MessageSquare size={17} />
              </div>
              <div className="text-left">
                <p className="font-black text-slate-900 text-sm">Message my tutor</p>
                {!profile?.tutor_id && <p className="text-xs text-slate-400 font-medium">No tutor assigned</p>}
              </div>
            </button>
          )}

          {/* Message modal */}
          {msgOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
              <div className="w-full max-w-sm bg-white rounded-2xl shadow-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-slate-900 text-sm">Message my tutor</h3>
                  <button
                    onClick={() => { setMsgOpen(false); setMsgText(""); }}
                    className="text-slate-400 hover:text-slate-700 transition-colors"
                  >
                    <X size={16} />
                  </button>
                </div>
                <textarea
                  autoFocus
                  value={msgText}
                  onChange={e => setMsgText(e.target.value)}
                  placeholder="Write a message to your tutor…"
                  rows={4}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:border-da-gold/60 resize-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => { setMsgOpen(false); setMsgText(""); }}
                    className="px-4 py-2 rounded-xl text-sm font-medium text-slate-500 hover:bg-slate-50 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={sendTutorMessage}
                    disabled={msgSending || !msgText.trim()}
                    className="px-4 py-2 rounded-xl bg-da-navy text-da-gold text-sm font-black hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
                  >
                    {msgSending ? "Sending…" : "Send"}
                  </button>
                </div>
              </div>
            </div>
          )}

        </div>

        {/* ── Right column (2/5) ── */}
        <div className="lg:col-span-2 space-y-5 order-1 lg:order-2">

          {/* Stats */}
          <div className="grid grid-cols-2 lg:grid-cols-1 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-amber-50 border border-amber-100 text-amber-600">
                <Flame size={17} />
              </div>
              <div className="min-w-0">
                <p className="font-bold text-slate-900 text-lg leading-tight">{streak}</p>
                <p className="text-xs text-slate-500 leading-tight mt-0.5">Day streak</p>
                {freezeCount > 0 && (
                  <p className="mt-1 inline-flex rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-black text-blue-700 ring-1 ring-blue-100">
                    🧊 Freeze available x{freezeCount}
                  </p>
                )}
              </div>
            </div>
            <StatCard label="Questions done"   value={totalAttempted || "—"} color="blue" icon={<Target size={17} />} />
            <StatCard label="Overall accuracy" value={overallPct !== null ? `${overallPct}%` : "—"}
              color={overallPct === null ? "slate" : overallPct >= 70 ? "green" : overallPct >= 50 ? "amber" : "rose"}
              icon={<CheckCircle size={17} />} />
          </div>

          {/* Recent activity — grouped into sessions */}
          {results.length > 0 && (() => {
            // Group consecutive rows that are within 20 min of each other into one session
            const GAP_MS = 20 * 60 * 1000;
            const sorted = [...results].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
            const sessions = [];
            let current = null;
            sorted.forEach(r => {
              const t = new Date(r.created_at).getTime();
              if (!current || t - current.lastTime > GAP_MS) {
                current = { correct: 0, total: 0, date: new Date(r.created_at), topics: new Set(), lastTime: t };
                sessions.push(current);
              }
              current.correct  += r.score  || 0;
              current.total    += r.total   || 1;
              current.lastTime  = t;
              if (r.topic) current.topics.add(r.topic);
            });
            // Show last 5 sessions, newest first
            const recent = sessions.slice(-5).reverse();
            return (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                <h3 className="font-semibold text-slate-800 text-base mb-4">Recent Sessions</h3>
                <div className="space-y-2.5">
                  {recent.map((sess, i) => {
                    const pct = Math.round((sess.correct / sess.total) * 100);
                    const topicLabel = sess.topics.size > 0
                      ? [...sess.topics].join(", ")
                      : "Quiz";
                    return (
                      <div key={i} className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-xs border shrink-0 ${
                          pct >= 70 ? "bg-emerald-50 border-emerald-200 text-emerald-700" :
                          pct >= 50 ? "bg-amber-50 border-amber-200 text-amber-700" :
                                      "bg-rose-50 border-rose-200 text-rose-700"
                        }`}>{pct}%</div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-slate-800 truncate">{topicLabel}</p>
                          <p className="text-[10px] text-slate-400 uppercase font-black">
                            {sess.date.toLocaleDateString("en-AU")} · {sess.total} {sess.total === 1 ? "question" : "questions"}
                          </p>
                        </div>
                        <span className="text-sm font-black text-slate-500 shrink-0">{sess.correct}/{sess.total}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}

function ProgressView({ studentId, results, masteryList, classRecords, totalMMR, currentRank, nextRank, rankPct, qotdAttempts, streak, strongWeeks, onNewAchievement }) {
  const totalAttempted = results.reduce((a, r) => a + (r.total || 1), 0);
  const totalCorrect   = results.reduce((a, r) => a + (r.score || 0), 0);
  const overallPct     = totalAttempted > 0 ? Math.round(totalCorrect / totalAttempted * 100) : null;

  const diffBreakdown = {};
  results.forEach(r => {
    const d = r.difficulty || "Unknown";
    if (!diffBreakdown[d]) diffBreakdown[d] = { correct: 0, total: 0 };
    diffBreakdown[d].correct += r.score || 0;
    diffBreakdown[d].total   += r.total || 1;
  });

  const subStats    = subtopicStats(results);
  const weak        = weakAreas(subStats);
  const accOverTime = weeklyAccuracy(results);
  const mmrOverTime = weeklyMMR(results, qotdAttempts);

  return (
    <div className="p-6 md:p-10 max-w-5xl mx-auto space-y-8">
      <h2 className="text-2xl font-bold text-slate-900">Progress</h2>

      {/* Stats row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatCard label="Questions attempted" value={totalAttempted || "—"} color="blue"   icon={<Target size={17} />} />
        <StatCard label="Overall accuracy"    value={overallPct !== null ? `${overallPct}%` : "—"}
          color={overallPct === null ? "slate" : overallPct >= 70 ? "green" : overallPct >= 50 ? "amber" : "rose"}
          icon={<CheckCircle size={17} />} />
        <StatCard label="Current MMR"  value={totalMMR}          color="purple" icon={<Zap size={17} />} />
        <StatCard label="Rank"         value={currentRank.title} color="slate"  icon={<Star size={17} />} />
      </div>

      <RankProgressionCard
        totalMMR={totalMMR}
        overallPct={overallPct}
        strongWeeks={strongWeeks}
        currentRank={currentRank}
      />

      {/* Charts */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <ChartCard title="Accuracy over time" subtitle="Weekly % correct" icon={<TrendingUp size={15} />}>
          <LineChart data={accOverTime} color="#3b82f6" unit="%" maxY={100} />
        </ChartCard>
        <ChartCard title="MMR over time" subtitle="Cumulative rating" icon={<Zap size={15} />}>
          <LineChart data={mmrOverTime} color="#8b5cf6" />
        </ChartCard>
      </div>

      {/* Weak areas + Attendance */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2">
            <AlertTriangle size={16} className="text-amber-500" />
            <h3 className="font-semibold text-slate-800 text-base">Areas needing work</h3>
            {weak.length > 0 && (
              <span className="ml-auto text-xs font-black text-amber-600 bg-amber-50 border border-amber-100 px-2 py-0.5 rounded-full">
                {weak.length} flagged
              </span>
            )}
          </div>
          <div className="p-4 space-y-3">
            {weak.length === 0 ? (
              <p className="text-sm text-slate-400 font-medium text-center py-6">
                {results.length === 0 ? "No quiz data yet." : "No weak areas — great work! ✓"}
              </p>
            ) : (
              weak.map((s, i) => (
                <div key={i} className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="min-w-0">
                      <p className="font-black text-sm text-slate-900 truncate">{s.subtopic}</p>
                      {s.specificGap ? (
                        <p className="text-[11px] text-slate-400 font-medium mt-0.5">
                          Specific gap in <span className="text-blue-600 font-bold">{s.topic}</span> (topic avg {s.topicAvg}%)
                        </p>
                      ) : (
                        <p className="text-[11px] text-slate-400 font-medium mt-0.5">{s.topic}</p>
                      )}
                    </div>
                    <span className="text-sm font-black text-rose-600 shrink-0">{s.pct}%</span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${s.pct < 40 ? "bg-rose-500" : "bg-amber-400"}`}
                      style={{ width: `${s.pct}%` }} />
                  </div>
                  <p className="text-[10px] text-slate-400 font-medium mt-1.5">{s.correct}/{s.total} correct</p>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2">
            <History size={16} className="text-blue-500" />
            <h3 className="font-semibold text-slate-800 text-base">Attendance & homework</h3>
            <span className="ml-auto text-xs text-slate-400 font-medium">Last 10 sessions</span>
          </div>
          <div className="p-4">
            <AttendanceStrip records={classRecords} />
            {classRecords.length > 0 && (
              <div className="flex flex-wrap gap-3 mt-4 pt-3 border-t border-slate-100">
                {[
                  { bg: "bg-emerald-100 border-emerald-200 text-emerald-700", label: "Present · HW done well" },
                  { bg: "bg-amber-100 border-amber-200 text-amber-700",       label: "Present · HW attempted" },
                  { bg: "bg-orange-100 border-orange-200 text-orange-700",    label: "Present · HW not done" },
                  { bg: "bg-rose-100 border-rose-200 text-rose-600",          label: "Absent" },
                ].map(({ bg, label }) => (
                  <div key={label} className="flex items-center gap-1.5">
                    <div className={`w-3 h-3 rounded border ${bg}`} />
                    <span className="text-[10px] text-slate-400 font-medium">{label}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Accuracy by difficulty */}
      {Object.keys(diffBreakdown).length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
          <h3 className="font-black text-slate-900 text-base mb-4 flex items-center gap-2">
            <Target size={16} className="text-blue-500" /> Accuracy by difficulty
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {DIFF_ORDER.filter(d => diffBreakdown[d]).map(d => {
              const { correct, total } = diffBreakdown[d];
              const pct = Math.round(correct / total * 100);
              const color = pct >= 80 ? "emerald" : pct >= 60 ? "blue" : pct >= 40 ? "amber" : "rose";
              return (
                <div key={d} className={`p-4 rounded-xl bg-${color}-50 border border-${color}-100`}>
                  <p className={`text-xs font-black uppercase tracking-wider text-${color}-600 mb-1`}>{d}</p>
                  <p className={`text-2xl font-black text-${color}-700`}>{pct}%</p>
                  <p className={`text-xs font-medium text-${color}-500 mt-0.5`}>{correct}/{total} correct</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* All achievements */}
      <AchievementBadges
        studentId={studentId}
        results={results}
        mastery={masteryList}
        qotdAttempts={qotdAttempts}
        streak={streak}
        mmr={totalMMR}
        compact={false}
        onNewAchievement={onNewAchievement}
      />

      {/* Mastery tree + MMR card */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <h3 className="text-xl font-black text-slate-900 mb-6 flex items-center gap-3">
            <Target className="text-blue-500" size={22} /> Skill Mastery Tree
          </h3>
          {masteryList.length === 0 ? (
            <div className="text-center py-14 bg-slate-50 rounded-2xl border border-slate-100">
              <BookOpen size={40} className="mx-auto text-slate-200 mb-4" />
              <p className="text-slate-400 font-medium">No skills recorded yet. Complete a quiz!</p>
            </div>
          ) : (() => {
            // Build a quick lookup: subtopic → mastery level
            const masteryMap = {};
            masteryList.forEach(m => { masteryMap[m.subtopic] = m.mastery_level; });
            const isWeak = (sub) => !masteryMap[sub] || masteryMap[sub] === "Novice";

            return (
              <div className="grid gap-3">
                {masteryList.map(m => {
                  const prereqs    = SKILL_PREREQS[m.subtopic] || [];
                  const weakPrereqs = prereqs.filter(p => isWeak(p));
                  const isNovice   = m.mastery_level === "Novice";
                  const showAlert  = isNovice && weakPrereqs.length > 0;

                  return (
                    <div key={m.id}
                      className={`p-4 border rounded-2xl transition-all ${
                        showAlert
                          ? "border-amber-200 bg-amber-50/60 hover:bg-amber-50"
                          : "border-slate-100 bg-slate-50/50 hover:bg-white hover:shadow-md"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className={`p-2.5 rounded-full shrink-0 ${m.points > 400 ? "bg-amber-100 text-amber-600" : showAlert ? "bg-amber-100 text-amber-600" : "bg-blue-100 text-blue-600"}`}>
                            <Star size={16} fill={m.points > 400 ? "currentColor" : "none"} />
                          </div>
                          <div>
                            <p className="text-xs font-bold text-blue-500 uppercase tracking-widest">{m.topic}</p>
                            <p className="font-black text-slate-800 text-base">{m.subtopic}</p>
                          </div>
                        </div>
                        <span className={`text-xs font-black uppercase px-3 py-1 rounded-full border shrink-0 ${
                          m.mastery_level === "Master"     ? "bg-amber-100 border-amber-200 text-amber-700"   :
                          m.mastery_level === "Scholar"    ? "bg-purple-100 border-purple-200 text-purple-700" :
                          m.mastery_level === "Apprentice" ? "bg-blue-100 border-blue-200 text-blue-700"      :
                          "bg-slate-100 border-slate-200 text-slate-500"
                        }`}>
                          {m.mastery_level}
                        </span>
                      </div>

                      {/* Prerequisite alert */}
                      {showAlert && (
                        <div className="mt-3 flex items-start gap-2 bg-amber-100/70 border border-amber-200 rounded-xl px-3 py-2.5">
                          <AlertTriangle size={13} className="text-amber-600 shrink-0 mt-0.5" />
                          <div>
                            <p className="text-xs font-black text-amber-800">
                              Prerequisite{weakPrereqs.length > 1 ? "s" : ""} need attention first
                            </p>
                            <p className="text-[11px] text-amber-700 font-medium mt-0.5">
                              Revisit <span className="font-black">{weakPrereqs.join(", ")}</span> before pushing further into {m.subtopic}.
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>

        <div className="pastel-hero-card bg-gradient-to-br from-da-navy to-da-navy-800 rounded-2xl p-6 text-slate-900 shadow-xl overflow-hidden h-fit">
          <p className="text-xs font-medium text-da-gold/80 mb-1">DA Global Rating</p>
          <div className="text-5xl font-black tracking-tighter flex items-end gap-3 mb-1">
            {totalMMR} <MmrLabel className="text-xl font-medium text-slate-600 pb-1" />
          </div>
          <div className="w-full bg-white/50 h-2 rounded-full overflow-hidden mt-4">
            <div className="h-full bg-da-gold rounded-full transition-all" style={{ width: `${rankPct}%` }} />
          </div>
          <div className="flex justify-between items-center mt-2">
            <span className="text-xs font-semibold text-da-gold/80">
              {currentRank.title} · Lvl {currentRank.level}
            </span>
            <span className="text-xs text-slate-500">
              Next: {nextRank?.title || "Max"}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function LeaderboardView({ studentId }) {
  const [myCodename, setMyCodename] = useState(null);
  const [tab, setTab] = useState("global"); // "global" | "class" | "friends"
  const [globalBoard, setGlobalBoard] = useState([]);
  const [classBoard, setClassBoard] = useState([]);
  const [rivalCount, setRivalCount] = useState(0);
  const [rivals, setRivals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [boardError, setBoardError] = useState(null);
  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(false);
  const [msg, setMsg] = useState(null);

  useEffect(() => {
    supabase
      .from("profiles")
      .select("codename")
      .eq("student_id", studentId)
      .single()
      .then(({ data }) => { if (data?.codename) setMyCodename(data.codename); });

    async function loadBoards() {
      setLoading(true);
      await Promise.all([loadGlobal(), loadClass(), loadRivals()]);
      setLoading(false);
    }

    loadBoards();
  }, [studentId]); // eslint-disable-line

  async function loadGlobal() {
    setBoardError(null);
    const { data, error } = await supabase.rpc("get_leaderboard", { p_scope: "global" });
    if (error) {
      console.error("get_leaderboard global error:", error);
      setBoardError("Leaderboard is temporarily unavailable.");
    } else {
      setGlobalBoard(data || []);
    }
  }

  async function loadClass() {
    setBoardError(null);
    const { data, error } = await supabase.rpc("get_leaderboard", { p_scope: "class" });
    if (error) {
      console.error("get_leaderboard class error:", error);
      setBoardError("Leaderboard is temporarily unavailable.");
    } else {
      setClassBoard(data || []);
    }
  }

  async function loadRivals() {
    const { data: rivalRows } = await supabase
      .from("student_rivals")
      .select("rival_student_id")
      .eq("student_id", studentId);

    const rivalIds = (rivalRows || []).map(r => r.rival_student_id);
    setRivalCount(rivalIds.length);

    if (rivalIds.length === 0) { setRivals([]); return; }

    const { data: board } = await supabase.rpc("get_leaderboard", { p_scope: "class" });
    if (!board) return;

    const myEntry = board.find(e => e.is_me);
    const rivalCodenameRows = await Promise.all(
      rivalIds.map(rid =>
        supabase
          .from("profiles")
          .select("codename")
          .eq("student_id", rid)
          .maybeSingle()
      )
    );

    const resolvedRivals = rivalIds.map((rid, idx) => {
      const cn = rivalCodenameRows[idx]?.data?.codename;
      if (!cn) return null;
      const boardEntry = board.find(e => e.codename === cn);
      return boardEntry
        ? { ...boardEntry, mmr: Number(boardEntry.mmr), is_me: false, rivalStudentId: rid }
        : { codename: cn, mmr: 0, rank_title: "Novice", is_me: false, rivalStudentId: rid };
    }).filter(Boolean);

    const allRivals = myEntry
      ? [{ ...myEntry, is_me: true }, ...resolvedRivals]
      : resolvedRivals;

    allRivals.sort((a, b) => Number(b.mmr) - Number(a.mmr));
    setRivals(allRivals);
  }

  async function handleAdd() {
    const q = search.trim();
    if (!q) return;
    setSearching(true);
    setMsg(null);

    const { data: rivalStudentId, error } = await supabase
      .rpc("find_student_by_codename", { p_codename: q });

    if (error || rivalStudentId === undefined) {
      setMsg({ ok: false, text: "Search failed - try again." });
      setSearching(false);
      return;
    }
    if (!rivalStudentId) setMsg({ ok: false, text: `No player found with code "${q}".` });
    else if (rivalStudentId === studentId) setMsg({ ok: false, text: "That's your own code!" });
    else {
      const { data: existing } = await supabase
        .from("student_rivals")
        .select("rival_student_id")
        .eq("student_id", studentId)
        .eq("rival_student_id", rivalStudentId)
        .maybeSingle();

      if (existing) {
        setMsg({ ok: false, text: "Already on your friends list." });
      } else {
        const { error: insertErr } = await supabase.from("student_rivals").insert({
          student_id: studentId,
          rival_student_id: rivalStudentId,
        });
        if (insertErr) {
          setMsg({ ok: false, text: "Could not add friend - try again." });
        } else {
          setSearch("");
          setRivalCount(c => c + 1);
          setMsg({ ok: true, text: `${q} added to your friends!` });
          loadRivals();
        }
      }
    }
    setSearching(false);
  }

  async function removeFriend(rivalStudentId) {
    await supabase
      .from("student_rivals")
      .delete()
      .eq("student_id", studentId)
      .eq("rival_student_id", rivalStudentId);
    setRivalCount(c => Math.max(0, c - 1));
    setRivals(prev => prev.filter(e => e.rivalStudentId !== rivalStudentId));
  }

  const MEDALS = ["1", "2", "3"];
  const TIER_FLOORS = {
    Novice: 0,
    Apprentice: 200,
    Scholar: 600,
    Expert: 1500,
    Master: 3500,
    Grandmaster: 7000,
  };
  const TIER_ORDER = ["Novice", "Apprentice", "Scholar", "Expert", "Master", "Grandmaster"];
  const RANK_BADGE_CLASSES = {
    Novice: "bg-slate-100 text-slate-500",
    Apprentice: "bg-sky-50 text-sky-600",
    Scholar: "bg-violet-50 text-violet-600",
    Expert: "bg-emerald-50 text-emerald-600",
    Master: "bg-amber-50 text-amber-700",
    Grandmaster: "bg-rose-50 text-rose-600",
  };

  const myGlobalEntry = globalBoard.find(e => e.is_me);
  const myRankTitle = myGlobalEntry?.rank_title || "Novice";
  const globalTierBoard = globalBoard.filter(e => e.rank_title === myRankTitle);
  const myGlobalTierPos = globalTierBoard.findIndex(e => e.is_me);

  function starsForTier(entry) {
    const title = entry?.rank_title || "Novice";
    const mmr = Number(entry?.mmr || 0);
    const tierIndex = TIER_ORDER.indexOf(title);
    const floor = TIER_FLOORS[title] ?? 0;
    const nextTitle = TIER_ORDER[tierIndex + 1];
    const ceiling = nextTitle ? TIER_FLOORS[nextTitle] : 10000;
    const span = Math.max(1, ceiling - floor);
    return Math.max(0, Math.min(3, Math.floor(((mmr - floor) / span) * 3)));
  }

  function TierStars({ count }) {
    return (
      <span className="inline-flex items-center gap-0.5 align-middle">
        {[0, 1, 2].map(i => (
          <Star
            key={i}
            size={13}
            className={i < count ? "fill-da-gold text-da-gold" : "text-slate-300"}
          />
        ))}
      </span>
    );
  }

  function rankBadgeText(rankTitle) {
    return (rankTitle || "Novice").slice(0, 2).toUpperCase();
  }

  function BoardRow({ entry, i, showRemove, rankBadge }) {
    return (
      <div className={`flex items-center gap-3 p-4 rounded-2xl border transition-all ${
        entry.is_me ? "bg-da-ivory border-da-gold/30 shadow-sm" : "bg-white border-slate-200"
      }`}>
        <div className="w-10 h-10 rounded-xl flex items-center justify-center font-black shrink-0 bg-slate-50 text-slate-400 text-base">
          {i < 3 ? (
            <span className="flex items-center gap-0.5 text-amber-600">
              <Medal size={15} />
              {MEDALS[i]}
            </span>
          ) : `#${i + 1}`}
        </div>
        {rankBadge && (
          <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-black ${RANK_BADGE_CLASSES[entry.rank_title] || "bg-slate-100 text-slate-500"}`}>
            {rankBadgeText(entry.rank_title)}
          </span>
        )}
        <div className="flex-1 min-w-0">
          <p className={`font-black text-base truncate ${entry.is_me ? "text-da-navy" : "text-slate-900"}`}>
            {entry.codename}
            {entry.is_me && <span className="text-xs font-bold text-da-gold ml-2">(you)</span>}
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <div className="text-right">
            <p className={`font-black text-lg leading-tight ${entry.is_me ? "text-da-navy" : "text-slate-900"}`}>
              {Number(entry.mmr).toLocaleString()}
            </p>
            <p className="text-[10px] text-slate-400 font-bold uppercase">MMR</p>
          </div>
          {showRemove && !entry.is_me && (
            <button onClick={() => removeFriend(entry.rivalStudentId)}
              className="w-8 h-8 flex items-center justify-center rounded-xl bg-slate-100 hover:bg-rose-100 hover:text-rose-600 text-slate-400 transition-all text-sm font-black"
              title="Remove friend">x</button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="p-5 md:p-8 max-w-xl mx-auto">
      <div className="flex items-center gap-3 mb-5">
        <div className="w-10 h-10 bg-amber-50 text-amber-600 rounded-2xl flex items-center justify-center">
          <Trophy size={20} />
        </div>
        <h2 className="text-2xl font-black text-slate-900">Leaderboard</h2>
      </div>

      <div className="pastel-hero-card bg-gradient-to-br from-da-navy to-da-navy-800 text-slate-900 rounded-2xl p-5 mb-5">
        <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1">Your Codename</p>
        <p className="text-3xl font-black tracking-tight mb-1">{myCodename ?? "-"}</p>
        <p className="text-xs text-slate-400 font-medium">
          <span className="font-black text-slate-900">{myRankTitle}</span>
          <span className="ml-2"><TierStars count={starsForTier(myGlobalEntry)} /></span>
        </p>
        {myGlobalTierPos >= 0 && (
          <p className="text-xs text-slate-400 font-medium mt-1">
            Global rank: <span className="text-slate-900 font-black">#{myGlobalTierPos + 1}</span> of {globalTierBoard.length} in your tier
          </p>
        )}
      </div>

      <div className="flex gap-2 mb-5 bg-slate-100 p-1 rounded-2xl">
        <button onClick={() => setTab("global")}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl font-black text-sm transition-all ${tab === "global" ? "bg-white shadow-sm text-slate-900" : "text-slate-500 hover:text-slate-700"}`}>
          <Trophy size={14} /> Global
        </button>
        <button onClick={() => setTab("class")}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl font-black text-sm transition-all ${tab === "class" ? "bg-white shadow-sm text-slate-900" : "text-slate-500 hover:text-slate-700"}`}>
          <GraduationCap size={14} /> Class
        </button>
        <button onClick={() => setTab("friends")}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl font-black text-sm transition-all ${tab === "friends" ? "bg-white shadow-sm text-slate-900" : "text-slate-500 hover:text-slate-700"}`}>
          <Users size={14} /> Friends {rivalCount > 0 && <span className="bg-blue-100 text-blue-700 text-[10px] px-1.5 py-0.5 rounded-full">{rivalCount}</span>}
        </button>
      </div>

      {tab === "global" && (
        loading ? (
          <SkeletonTable rows={6} cols={3} />
        ) : boardError ? (
          <div className="text-center py-12 bg-amber-50 rounded-2xl border border-amber-200 px-6">
            <Trophy size={36} className="mx-auto text-amber-300 mb-3" />
            <p className="font-black text-amber-700 mb-1">Leaderboard unavailable</p>
            <p className="text-xs text-amber-600 mb-3">Ask your tutor to check the system setup.</p>
            <button onClick={loadGlobal} className="text-xs font-bold text-amber-700 hover:underline">Retry</button>
          </div>
        ) : globalTierBoard.length === 0 ? (
          <div className="text-center py-12 bg-slate-50 rounded-2xl border border-slate-200">
            <Trophy size={36} className="mx-auto text-slate-200 mb-3" />
            <p className="font-black text-slate-400">No global data yet</p>
          </div>
        ) : (
          <>
            <div className="mb-4 rounded-2xl border border-da-gold/30 bg-amber-50 px-4 py-3">
              <p className="flex items-center gap-1.5 text-sm font-black text-da-navy"><Star size={14} className="fill-da-gold text-da-gold" /> {myRankTitle} League</p>
              <p className="text-xs font-bold text-slate-500">{globalTierBoard.length} player{globalTierBoard.length === 1 ? "" : "s"} in this tier</p>
            </div>
            <div className="space-y-3">
              {globalTierBoard.map((entry, i) => <BoardRow key={entry.codename} entry={entry} i={i} showRemove={false} />)}
            </div>
          </>
        )
      )}

      {tab === "class" && (
        loading ? (
          <SkeletonTable rows={6} cols={3} />
        ) : boardError ? (
          <div className="text-center py-12 bg-amber-50 rounded-2xl border border-amber-200 px-6">
            <Trophy size={36} className="mx-auto text-amber-300 mb-3" />
            <p className="font-black text-amber-700 mb-1">Leaderboard unavailable</p>
            <p className="text-xs text-amber-600 mb-3">Ask your tutor to check the system setup.</p>
            <button onClick={loadClass} className="text-xs font-bold text-amber-700 hover:underline">Retry</button>
          </div>
        ) : classBoard.length === 0 ? (
          <div className="text-center py-12 bg-slate-50 rounded-2xl border border-slate-200">
            <Trophy size={36} className="mx-auto text-slate-200 mb-3" />
            <p className="font-black text-slate-400">No class data yet</p>
          </div>
        ) : (
          <div className="space-y-3">
            {classBoard.map((entry, i) => <BoardRow key={entry.codename} entry={entry} i={i} showRemove={false} rankBadge />)}
          </div>
        )
      )}

      {tab === "friends" && (
        <>
          <div className="bg-white border border-slate-200 rounded-2xl p-5 mb-4">
            <p className="font-black text-slate-900 text-sm mb-3">Add a friend by codename</p>
            <div className="flex gap-2">
              <input
                type="text" value={search}
                onChange={e => { setSearch(e.target.value); setMsg(null); }}
                onKeyDown={e => e.key === "Enter" && handleAdd()}
                placeholder="Enter their codename..."
                className="flex-1 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:outline-none focus:border-blue-500 transition-all"
              />
              <Button
                onClick={handleAdd}
                disabled={!search.trim()}
                loading={searching}
              >
                {searching ? "" : "Add Friend"}
              </Button>
            </div>
            {msg && <p className={`text-xs font-bold mt-2 ${msg.ok ? "text-emerald-600" : "text-rose-600"}`}>{msg.text}</p>}
          </div>

          {rivalCount === 0 ? (
            <div className="text-center py-12 bg-slate-50 rounded-2xl border border-slate-200">
              <Trophy size={36} className="mx-auto text-slate-200 mb-3" />
              <p className="font-black text-slate-400">No friends yet</p>
              <p className="text-sm text-slate-400 font-medium mt-1 max-w-xs mx-auto">
                Add a friend's codename to compete with them.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {rivals.map((entry, i) => <BoardRow key={entry.codename} entry={entry} i={i} showRemove={true} rankBadge />)}
            </div>
          )}
        </>
      )}

      <p className="text-[10px] text-slate-400 text-center mt-6 font-medium uppercase tracking-wide">
        Real names are never shown on this board
      </p>
    </div>
  );
}
// ── Goals View ────────────────────────────────────────────────────────────────
function GoalsView({ studentId, results }) {
  const [goals,     setGoals]     = useState([]);
  const [loading,   setLoading]   = useState(true);
  const [showAdd,   setShowAdd]   = useState(false);
  const [newSub,    setNewSub]    = useState("");
  const [newTarget, setNewTarget] = useState(80);
  const [saving,    setSaving]    = useState(false);

  // Build subtopic list from the student's own results + mastery
  const knownSubtopics = [...new Set(results.filter(r => r.subtopic).map(r => r.subtopic))].sort();

  // Current accuracy per subtopic
  const subStats = {};
  results.forEach(r => {
    if (!r.subtopic) return;
    if (!subStats[r.subtopic]) subStats[r.subtopic] = { correct: 0, total: 0 };
    subStats[r.subtopic].correct += r.score || 0;
    subStats[r.subtopic].total   += r.total  || 1;
  });

  useEffect(() => { fetchGoals(); }, []); // eslint-disable-line

  async function fetchGoals() {
    const { data } = await supabase
      .from("student_goals")
      .select("*")
      .eq("student_id", studentId)
      .order("created_at", { ascending: true });
    setGoals(data || []);
    setLoading(false);
  }

  async function addGoal() {
    if (!newSub) return;
    setSaving(true);
    const { data } = await supabase
      .from("student_goals")
      .insert({ student_id: studentId, subtopic: newSub, target_pct: newTarget })
      .select()
      .single();
    if (data) setGoals(prev => [...prev, data]);
    setShowAdd(false);
    setNewSub("");
    setNewTarget(80);
    setSaving(false);
  }

  async function deleteGoal(id) {
    await supabase.from("student_goals").delete().eq("id", id);
    setGoals(prev => prev.filter(g => g.id !== id));
  }

  if (loading) return <div className="p-6"><SkeletonTable rows={4} cols={2} /></div>;

  return (
    <div className="p-6 md:p-10 max-w-2xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-black text-slate-900 flex items-center gap-3">
          <Flag size={22} className="text-blue-500" /> My Goals
        </h2>
        <Button size="sm" icon={Plus} onClick={() => setShowAdd(v => !v)}>
          Add Goal
        </Button>
      </div>

      {showAdd && (
        <div className="bg-da-ivory border border-da-gold/30 rounded-2xl p-5 space-y-4">
          <p className="font-black text-da-navy text-sm">Set a new goal</p>
          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">Subtopic</label>
            {knownSubtopics.length > 0 ? (
              <select
                value={newSub}
                onChange={e => setNewSub(e.target.value)}
                className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl font-medium text-sm focus:outline-none focus:border-blue-500"
              >
                <option value="">Select a subtopic…</option>
                {knownSubtopics.map(s => <option key={s}>{s}</option>)}
              </select>
            ) : (
              <input
                value={newSub}
                onChange={e => setNewSub(e.target.value)}
                placeholder="e.g. Algebraic Techniques"
                className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl font-medium text-sm focus:outline-none focus:border-blue-500"
              />
            )}
          </div>
          <div>
            <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">
              Target accuracy: <span className="text-blue-700">{newTarget}%</span>
            </label>
            <input
              type="range" min={50} max={100} step={5}
              value={newTarget}
              onChange={e => setNewTarget(Number(e.target.value))}
              className="w-full accent-blue-600"
            />
            <div className="flex justify-between text-[10px] text-slate-400 font-medium mt-0.5">
              <span>50%</span><span>75%</span><span>100%</span>
            </div>
          </div>
          <div className="flex gap-2">
            <button onClick={addGoal} disabled={!newSub || saving}
              className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-sm transition-all disabled:opacity-50">
              {saving ? "Saving…" : "Save Goal"}
            </button>
            <button onClick={() => setShowAdd(false)}
              className="px-5 py-2 bg-white border border-slate-200 text-slate-600 rounded-xl font-bold text-sm hover:bg-slate-50 transition-all">
              Cancel
            </button>
          </div>
        </div>
      )}

      {goals.length === 0 && !showAdd ? (
        <div className="text-center py-16 bg-white rounded-2xl border border-dashed border-slate-200">
          <Flag size={36} className="mx-auto text-slate-200 mb-3" />
          <p className="font-black text-slate-400">No goals set yet</p>
          <p className="text-sm text-slate-400 font-medium mt-1 max-w-xs mx-auto">
            Add a goal to track your progress on a specific subtopic.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {goals.map(goal => {
            const stats = subStats[goal.subtopic] || { correct: 0, total: 0 };
            const currentPct = stats.total > 0 ? Math.round(stats.correct / stats.total * 100) : null;
            const met = currentPct !== null && currentPct >= goal.target_pct;
            const barWidth = currentPct !== null ? Math.min(100, Math.round((currentPct / goal.target_pct) * 100)) : 0;

            return (
              <div key={goal.id}
                className={`bg-white border rounded-2xl p-5 shadow-sm ${met ? "border-emerald-200 bg-emerald-50/30" : "border-slate-200"}`}
              >
                <div className="flex items-start justify-between gap-3 mb-4">
                  <div>
                    <div className="flex items-center gap-2 mb-0.5">
                      {met && <CheckCircle size={14} className="text-emerald-500 shrink-0" />}
                      <p className="font-black text-slate-900">{goal.subtopic}</p>
                    </div>
                    <p className="text-xs font-medium text-slate-400">
                      Target: <span className="font-black text-slate-600">{goal.target_pct}%</span>
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {currentPct !== null ? (
                      <span className={`text-2xl font-black ${met ? "text-emerald-600" : currentPct >= 60 ? "text-amber-600" : "text-rose-600"}`}>
                        {currentPct}%
                      </span>
                    ) : (
                      <span className="text-sm text-slate-300 font-bold">No data</span>
                    )}
                    <button onClick={() => deleteGoal(goal.id)}
                      className="w-8 h-8 flex items-center justify-center rounded-xl text-slate-300 hover:text-rose-500 hover:bg-rose-50 transition-all">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
                <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${met ? "bg-emerald-500" : "bg-blue-500"}`}
                    style={{ width: `${barWidth}%` }}
                  />
                </div>
                <div className="flex justify-between mt-1.5">
                  <span className="text-[10px] font-medium text-slate-400">
                    {stats.total > 0 ? `${stats.correct}/${stats.total} correct` : "No attempts yet"}
                  </span>
                  {met ? (
                    <span className="text-[10px] font-black text-emerald-600 uppercase tracking-wide">Goal met! 🎉</span>
                  ) : currentPct !== null ? (
                    <span className="text-[10px] font-medium text-slate-400">{goal.target_pct - currentPct}% to go</span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Exam History View ─────────────────────────────────────────────────────────
function ExamHistoryView({ results }) {
  const [expanded,   setExpanded]   = useState({});
  const [sessionQs,  setSessionQs]  = useState({}); // idx → { loading, questions }

  // Show only actual quiz/exam results — exclude free practice sessions
  const examResults = results.filter(r => !r.source || r.source === 'exam');

  async function loadSessionQuestions(idx, rows) {
    if (sessionQs[idx]) return; // already loaded
    setSessionQs(prev => ({ ...prev, [idx]: { loading: true, questions: [] } }));
    const ids = [...new Set(rows.map(r => r.question_id).filter(Boolean))];
    if (!ids.length) {
      setSessionQs(prev => ({ ...prev, [idx]: { loading: false, questions: [] } }));
      return;
    }
    const { data } = await supabase.from("questions").select("id, title, template, difficulty, subtopic").in("id", ids.map(String));
    const qMap = {};
    (data || []).forEach(q => { qMap[String(q.id)] = q; });
    // Preserve gen from the result row so we can render the actual question the student answered
    const enriched = rows.map(r => ({ ...r, question: qMap[String(r.question_id)] || null }));
    setSessionQs(prev => ({ ...prev, [idx]: { loading: false, questions: enriched } }));
  }

  const GAP_MS = 20 * 60 * 1000;
  const sorted = [...examResults].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

  const sessions = [];
  let current = null;
  sorted.forEach(r => {
    const t = new Date(r.created_at).getTime();
    if (!current || t - current.lastTime > GAP_MS) {
      current = { correct: 0, total: 0, date: new Date(r.created_at), topics: new Set(), rows: [], lastTime: t };
      sessions.push(current);
    }
    current.correct  += r.score  || 0;
    current.total    += r.total   || 1;
    current.lastTime  = t;
    if (r.topic) current.topics.add(r.topic);
    current.rows.push(r);
  });

  const sessionsDesc = [...sessions].reverse();

  if (sessions.length === 0) {
    return (
      <div className="p-10 md:p-16 text-center">
        <Calendar size={40} className="mx-auto text-slate-200 mb-4" />
        <p className="font-black text-slate-400 text-lg">No quiz history yet</p>
        <p className="text-sm text-slate-400 font-medium mt-1">Complete some quizzes to see your history here.</p>
      </div>
    );
  }

  return (
    <div className="p-6 md:p-10 max-w-3xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-black text-slate-900 flex items-center gap-3">
          <Calendar size={22} className="text-blue-500" /> Quiz History
        </h2>
        <span className="text-xs text-slate-400 font-medium bg-slate-100 px-3 py-1.5 rounded-full">
          {sessions.length} session{sessions.length !== 1 ? "s" : ""} total
        </span>
      </div>

      <div className="space-y-3">
        {sessionsDesc.map((sess, i) => {
          const pct       = Math.round((sess.correct / sess.total) * 100);
          const isOpen    = expanded[i];
          const subBreak  = {};
          sess.rows.forEach(r => {
            if (!r.subtopic) return;
            if (!subBreak[r.subtopic]) subBreak[r.subtopic] = { correct: 0, total: 0 };
            subBreak[r.subtopic].correct += r.score || 0;
            subBreak[r.subtopic].total   += r.total  || 1;
          });

          return (
            <div key={i} className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
              <button
                onClick={() => setExpanded(prev => ({ ...prev, [i]: !prev[i] }))}
                className="w-full flex items-center gap-4 p-4 hover:bg-slate-50 transition-colors text-left"
              >
                <div className={`w-12 h-12 rounded-xl flex items-center justify-center font-black text-sm border shrink-0 ${
                  pct >= 70 ? "bg-emerald-50 border-emerald-200 text-emerald-700" :
                  pct >= 50 ? "bg-amber-50 border-amber-200 text-amber-700" :
                              "bg-rose-50 border-rose-200 text-rose-700"
                }`}>
                  {pct}%
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-black text-slate-900 truncate">
                    {[...sess.topics].join(", ") || "Practice"}
                  </p>
                  <p className="text-[11px] font-medium text-slate-400 uppercase tracking-wide mt-0.5">
                    {sess.date.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}
                    {" · "}{sess.total} question{sess.total !== 1 ? "s" : ""}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-black text-slate-700">{sess.correct}/{sess.total}</span>
                  <ChevronRight size={16} className={`text-slate-400 transition-transform ${isOpen ? "rotate-90" : ""}`} />
                </div>
              </button>

              {isOpen && (
                <div className="border-t border-slate-100 bg-slate-50/50">
                  {/* Subtopic breakdown */}
                  <div className="p-4 space-y-2">
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2">Subtopic breakdown</p>
                    {Object.entries(subBreak).map(([sub, stats]) => {
                      const sPct = Math.round(stats.correct / stats.total * 100);
                      return (
                        <div key={sub}>
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-xs font-bold text-slate-700 truncate">{sub}</span>
                            <span className="text-xs font-black text-slate-500 ml-2 shrink-0">{stats.correct}/{stats.total}</span>
                          </div>
                          <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${sPct >= 70 ? "bg-emerald-500" : sPct >= 50 ? "bg-amber-400" : "bg-rose-500"}`}
                              style={{ width: `${sPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Questions section */}
                  <div className="border-t border-slate-100 p-4">
                    {!sessionQs[i] ? (
                      <button
                        onClick={() => loadSessionQuestions(i, sess.rows)}
                        className="w-full flex items-center justify-center gap-2 py-2 text-xs font-bold text-blue-600 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xl transition-all"
                      >
                        <History size={12} /> View Questions
                      </button>
                    ) : sessionQs[i].loading ? (
                      <p className="text-center text-xs text-slate-400 font-medium py-2">Loading questions…</p>
                    ) : sessionQs[i].questions.length === 0 ? (
                      <p className="text-center text-xs text-slate-400 font-medium py-2">No question data available for this session.</p>
                    ) : (
                      <div className="space-y-2">
                        <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2">Questions</p>
                        {sessionQs[i].questions.map((row, qi) => {
                          const correct = (row.score || 0) >= (row.total || 1);
                          const q = row.question;
                          return (
                            <div key={qi} className={`flex items-start gap-3 p-3 rounded-xl border text-xs ${
                              correct ? "answer-correct bg-emerald-50 border-emerald-100" : "bg-rose-50 border-rose-100"
                            }`}>
                              <div className={`mt-0.5 shrink-0 ${correct ? "text-emerald-500" : "text-rose-500"}`}>
                                {correct ? <CheckCircle size={13} /> : <AlertTriangle size={13} />}
                              </div>
                              <div className="min-w-0 flex-1">
                                {q ? (
                                  <>
                                    <p className="font-bold text-slate-800 mb-1 leading-snug">{sharedRenderMathText(q.title)}</p>
                                    {q.template && (
                                      <div className="text-xs text-slate-600 leading-relaxed mb-1 line-clamp-3">
                                        {sharedRenderQuestionTemplate(q.template, row.gen)}
                                      </div>
                                    )}
                                    <p className="text-[10px] text-slate-400 font-medium">{q.subtopic} · {q.difficulty}</p>
                                    {row.student_answer != null && row.student_answer !== '' && (
                                      <p className="text-[10px] text-slate-400 font-medium mt-0.5">
                                        Your answer: <span className={`font-bold ${correct ? "text-emerald-600" : "text-rose-600"}`}>
                                          {renderInlineMathValue(row.student_answer)}
                                        </span>
                                      </p>
                                    )}
                                  </>
                                ) : (
                                  <p className="font-medium text-slate-500">{row.subtopic} · {row.difficulty}</p>
                                )}
                              </div>
                              <span className={`font-black shrink-0 ${correct ? "text-emerald-600" : "text-rose-600"}`}>
                                {correct ? "✓" : "✗"}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── QOTD History View ─────────────────────────────────────────────────────────
function QotdHistoryView({ qotdAttempts, studentId: _studentId }) {
  const [questions,  setQuestions]  = useState({}); // id → question row
  const [expanded,   setExpanded]   = useState({});

  useEffect(() => {
    async function loadQs() {
      const ids = [...new Set(qotdAttempts.map(a => a.question_id).filter(Boolean))];
      if (!ids.length) return;
      const { data } = await supabase
        .from("questions")
        .select("id, title, template, subtopic, difficulty")
        .in("id", ids.map(String));
      const map = {};
      (data || []).forEach(q => { map[String(q.id)] = q; });
      setQuestions(map);
    }
    loadQs();
  }, [qotdAttempts]);

  if (qotdAttempts.length === 0) {
    return (
      <div className="p-10 md:p-16 text-center">
        <Sparkles size={40} className="mx-auto text-slate-200 mb-4" />
        <p className="font-black text-slate-400 text-lg">No daily challenges yet</p>
        <p className="text-sm text-slate-400 font-medium mt-1">Complete your first daily challenge to see history here.</p>
      </div>
    );
  }

  const sorted = [...qotdAttempts].sort((a, b) => {
    const da = a.question_date ? new Date(a.question_date + "T12:00:00") : new Date(a.created_at);
    const db = b.question_date ? new Date(b.question_date + "T12:00:00") : new Date(b.created_at);
    return db - da;
  });

  const correct = sorted.filter(a => a.correct).length;

  return (
    <div className="max-w-2xl mx-auto px-4 py-6">
      {/* Summary strip */}
      <div className="flex items-center gap-4 mb-5 p-4 bg-slate-50 border border-slate-200 rounded-2xl">
        <Sparkles size={18} className="text-violet-500 shrink-0" />
        <div className="flex-1">
          <p className="text-sm font-black text-slate-800">{correct} / {sorted.length} daily challenges correct</p>
          <p className="text-xs text-slate-400 font-medium">
            {sorted.length > 0 ? `${Math.round((correct / sorted.length) * 100)}% success rate` : ""}
          </p>
        </div>
        <div className="flex gap-3 text-xs font-black">
          <span className="text-emerald-600">{correct} ✓</span>
          <span className="text-rose-500">{sorted.length - correct} ✗</span>
        </div>
      </div>

      {/* Attempt list */}
      <div className="space-y-2">
        {sorted.map((attempt, i) => {
          const q       = attempt.question_id ? questions[String(attempt.question_id)] : null;
          const dateObj = attempt.question_date
            ? new Date(attempt.question_date + "T12:00:00")
            : new Date(attempt.created_at);
          const dateStr = dateObj.toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
          const isOpen  = !!expanded[i];

          return (
            <div
              key={i}
              className={`border rounded-2xl overflow-hidden transition-all ${
                attempt.correct ? "border-emerald-200" : "border-rose-200"
              }`}
            >
              {/* Row header */}
              <button
                className="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-slate-50 transition-colors"
                onClick={() => setExpanded(prev => ({ ...prev, [i]: !isOpen }))}
              >
                {attempt.correct
                  ? <CheckCircle size={17} className="text-emerald-500 shrink-0" />
                  : <XCircle     size={17} className="text-rose-500 shrink-0" />
                }
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-0.5">{dateStr}</p>
                  <p className="font-bold text-slate-800 text-sm leading-snug">
                    {q ? sharedRenderMathText(q.title) : attempt.question_id ? "Loading…" : "Question unavailable"}
                  </p>
                  {q && <p className="text-[10px] text-slate-400 font-medium mt-0.5">{q.subtopic} · {q.difficulty}</p>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {attempt.correct && attempt.mmr_bonus > 0 && (
                    <span className="answer-correct text-[10px] font-black text-emerald-600 bg-emerald-100 px-2 py-0.5 rounded-full">
                      +{attempt.mmr_bonus} MMR
                    </span>
                  )}
                  <span className={`text-[10px] font-black px-2.5 py-1 rounded-xl ${
                    attempt.correct ? "answer-correct bg-emerald-50 text-emerald-700 border border-emerald-200"
                                    : "bg-rose-50 text-rose-700 border border-rose-200"
                  }`}>
                    {attempt.correct ? "Correct" : "Incorrect"}
                  </span>
                  {isOpen
                    ? <ChevronDown  size={15} className="text-slate-400" />
                    : <ChevronRight size={15} className="text-slate-400" />
                  }
                </div>
              </button>

              {/* Expanded question body */}
              {isOpen && (
                <div className="border-t border-slate-100 px-5 py-4 bg-white">
                  {q ? (
                    <>
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2">Question</p>
                      <div className="text-sm text-slate-700 leading-relaxed">
                        {sharedRenderQuestionTemplate(q.template, attempt.gen)}
                      </div>
                    </>
                  ) : (
                    <p className="text-sm text-slate-400 font-medium italic">Question content not available.</p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Flagged Questions View ────────────────────────────────────────────────────
function FlaggedQuestionsView({ studentId }) {
  const [flags,      setFlags]      = useState([]);
  const [questions,  setQuestions]  = useState({}); // id → question row
  const [loading,    setLoading]    = useState(true);
  const [deleting,   setDeleting]   = useState(null);
  const [revealed,   setRevealed]   = useState(new Set()); // flag ids where answer is shown

  useEffect(() => {
    async function load() {
      setLoading(true);
      const { data: flagData } = await supabase
        .from("flagged_questions")
        .select("*")
        .eq("student_id", studentId)
        .order("created_at", { ascending: false });
      const rows = flagData || [];
      setFlags(rows);

      const ids = [...new Set(rows.map(r => r.question_id).filter(Boolean))];
      if (ids.length) {
        // Fetch full question data including logic + dists so we can render MC options
        const { data: qData } = await supabase
          .from("questions")
          .select("id, title, template, subtopic, topic, difficulty, q_type, logic, dists, sig_figs")
          .in("id", ids.map(String));
        const map = {};
        (qData || []).forEach(q => { map[String(q.id)] = q; });
        setQuestions(map);
      }
      setLoading(false);
    }
    load();
  }, [studentId]);

  async function removeFlag(flag) {
    setDeleting(flag.id);
    await supabase.from("flagged_questions").delete().eq("id", flag.id);
    setFlags(prev => prev.filter(f => f.id !== flag.id));
    setDeleting(null);
  }

  /** Compute MC options from stored gen values — same logic as FreePractice */
  function computeOptions(q, gen) {
    if (!q || q.q_type === 'Short answer' || !gen) return null;
    try {
      const sf      = q.sig_figs || 3;
      const correct = roundToSigFigs(evalFormula(q.logic || '0', gen), sf);
      const dists   = (q.dists || []).map(d => roundToSigFigs(evalFormula(d.formula, gen), sf));
      // Deduplicate and return with correct answer flagged
      const seen = new Set();
      const opts = [];
      [correct, ...dists].forEach(val => {
        const key = String(val);
        if (!seen.has(key)) { seen.add(key); opts.push({ val, isCorrect: val === correct }); }
      });
      // Sort deterministically (by value) so order is stable on re-render
      opts.sort((a, b) => String(a.val).localeCompare(String(b.val), undefined, { numeric: true }));
      return opts;
    } catch {
      return null;
    }
  }

  /** Render an option value safely in KaTeX — calls katex.renderToString directly
   *  (bypasses react-katex to avoid Vite/Oxc bundler stripping KaTeX's function table) */
  function renderOpt(val) {
    const s = normalizeMath(String(val));

    // Helper: render a single LaTeX string via katex directly, with fallback
    function kRender(latex, display = false) {
      try {
        const html = katex.renderToString(latex, { displayMode: display, throwOnError: true });
        return display
          ? <div key={latex} dangerouslySetInnerHTML={{ __html: html }} />
          : <span key={latex} dangerouslySetInnerHTML={{ __html: html }} />;
      } catch {
        return <span className="font-mono text-xs text-slate-500">{latex}</span>;
      }
    }

    // Handle $...$  /  $$...$$  delimited strings
    if (s.includes("$")) {
      const parts = s.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g);
      return parts.map((p, i) => {
        if (p.startsWith("$$") && p.endsWith("$$")) return kRender(p.slice(2, -2), true);
        if (p.startsWith("$") && p.endsWith("$"))   return kRender(p.slice(1, -1), false);
        return <span key={i}>{p}</span>;
      });
    }

    // Plain LaTeX string (no $ delimiters) — render directly
    return kRender(s, false);
  }

  if (loading) {
    return (
      <div className="p-6">
        <SkeletonTable rows={5} cols={3} />
      </div>
    );
  }

  if (flags.length === 0) {
    return (
      <div className="p-10 md:p-16 text-center">
        <Bookmark size={40} className="mx-auto text-slate-200 mb-4" />
        <p className="font-black text-slate-400 text-lg">No flagged questions yet</p>
        <p className="text-sm text-slate-400 font-medium mt-1 max-w-xs mx-auto">
          Tap the <span className="font-bold text-amber-600">Flag</span> button on any question during Free Practice to save it here.
        </p>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-2xl mx-auto space-y-3">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
          <BookmarkCheck size={18} className="text-amber-500" /> Flagged Questions
        </h2>
        <span className="text-xs text-slate-400 font-medium bg-slate-100 px-3 py-1.5 rounded-full">
          {flags.length} saved
        </span>
      </div>
      <p className="text-xs text-slate-400 font-medium mb-4">
        Questions you've bookmarked to revisit or discuss with your tutor.
      </p>
      {flags.map(flag => {
        const q       = questions[String(flag.question_id)];
        const gen     = flag.gen || {};
        const opts    = computeOptions(q, gen);
        const isReveal = revealed.has(flag.id);
        const isMC    = q && q.q_type !== 'Short answer';

        return (
          <div key={flag.id} className="bg-white border border-amber-100 rounded-2xl overflow-hidden shadow-sm">
            {/* Card header */}
            <div className="flex items-center justify-between gap-3 px-4 py-2 bg-amber-50 border-b border-amber-100">
              <div className="flex items-center gap-2">
                <Bookmark size={12} className="text-amber-500 fill-amber-400" />
                {q
                  ? <span className="text-[10px] font-bold text-slate-500">
                      {q.subtopic} · {q.difficulty}
                      {isMC ? " · Multiple choice" : " · Short answer"}
                    </span>
                  : <span className="text-[10px] font-bold text-slate-400">Free Practice</span>
                }
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-slate-400 font-medium">
                  {new Date(flag.created_at).toLocaleDateString("en-AU")}
                </span>
                <button
                  onClick={() => removeFlag(flag)}
                  disabled={deleting === flag.id}
                  className="w-6 h-6 flex items-center justify-center text-slate-300 hover:text-rose-500 transition-colors rounded-lg hover:bg-rose-50"
                  title="Remove flag"
                >
                  {deleting === flag.id
                    ? <div className="w-3 h-3 border border-slate-300 border-t-transparent rounded-full animate-spin" />
                    : <Trash size={12} />
                  }
                </button>
              </div>
            </div>

            {/* Question body */}
            <div className="px-4 py-3 space-y-3">
              {q ? (
                <>
                  <p className="text-xs font-black text-slate-700">{sharedRenderMathText(q.title)}</p>
                  <div className="text-sm text-slate-600 leading-relaxed">
                    {sharedRenderQuestionTemplate(q.template, gen)}
                  </div>

                  {/* MC options */}
                  {isMC && opts && (
                    <div className="space-y-1.5 pt-1">
                      {opts.map((opt, oi) => (
                        <div
                          key={oi}
                          className={`flex items-center gap-3 px-3 py-2 rounded-xl border text-sm transition-all ${
                            isReveal && opt.isCorrect
                              ? "answer-correct bg-emerald-50 border-emerald-300 text-emerald-800"
                              : "bg-slate-50 border-slate-200 text-slate-700"
                          }`}
                        >
                          <span className="text-[10px] font-black text-slate-400 w-4 shrink-0">
                            {String.fromCharCode(65 + oi)}
                          </span>
                          <span className="font-medium">{renderOpt(opt.val)}</span>
                          {isReveal && opt.isCorrect && (
                            <span className="ml-auto text-[10px] font-black text-emerald-600 flex items-center gap-1">
                              <CheckCircle size={10} /> Correct
                            </span>
                          )}
                        </div>
                      ))}
                      <button
                        onClick={() => setRevealed(prev => {
                          const s = new Set(prev);
                          isReveal ? s.delete(flag.id) : s.add(flag.id);
                          return s;
                        })}
                        className="text-[11px] font-bold text-slate-400 hover:text-amber-600 transition-colors mt-1"
                      >
                        {isReveal ? "Hide answer" : "Reveal answer"}
                      </button>
                    </div>
                  )}

                  {/* Short-answer reveal */}
                  {!isMC && q && q.logic && (
                    <div className="pt-1">
                      {isReveal && (() => {
                        let answerDisplay;
                        try {
                          const raw = evalFormula(q.logic, gen);
                          const ans = roundToSigFigs(raw, q.sig_figs || 3);
                          answerDisplay = renderOpt(ans);
                        } catch {
                          answerDisplay = <span className="font-mono text-xs">—</span>;
                        }
                        return (
                          <div className="answer-correct flex items-center gap-3 px-3 py-2.5 rounded-xl border bg-emerald-50 border-emerald-300 text-emerald-800 text-sm mb-2">
                            <CheckCircle size={13} className="shrink-0 text-emerald-500" />
                            <span className="text-[10px] font-black text-emerald-600 uppercase tracking-wider w-14 shrink-0">Answer</span>
                            <span className="font-bold">{answerDisplay}</span>
                          </div>
                        );
                      })()}
                      <button
                        onClick={() => setRevealed(prev => {
                          const s = new Set(prev);
                          isReveal ? s.delete(flag.id) : s.add(flag.id);
                          return s;
                        })}
                        className="text-[11px] font-bold text-slate-400 hover:text-amber-600 transition-colors"
                      >
                        {isReveal ? "Hide answer" : "Reveal answer"}
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <p className="text-sm text-slate-400 font-medium italic">
                  Question details unavailable
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── Practice + Spaced Review combined view ────────────────────────────────────
function PracticeView({ studentId, results, initialTopic = null }) {
  const [sub, setSub] = useState("practice"); // "practice" | "review" | "flagged"
  const [practiceKey, setPracticeKey] = useState(0);
  return (
    <div className="flex flex-col h-full">
      {/* Sub-tab bar */}
      <div className="flex gap-1 px-4 pt-4 pb-0 bg-slate-50 border-b border-slate-200 shrink-0">
        {[
          { id: "practice", label: "Free Practice", icon: BookOpen },
          { id: "review",   label: "Spaced Review",  icon: RotateCcw },
          { id: "flagged",  label: "Flagged",         icon: Bookmark  },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setSub(id)}
            className={`flex items-center gap-1.5 px-4 py-2.5 rounded-t-xl text-sm font-bold border-b-2 transition-all ${
              sub === id
                ? id === "flagged"
                  ? "border-amber-500 text-amber-700 bg-white"
                  : "border-blue-600 text-blue-700 bg-white"
                : "border-transparent text-slate-500 hover:text-slate-700"
            }`}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto">
        {sub === "practice"
          ? <FreePractice key={practiceKey} studentId={studentId} onBack={() => setPracticeKey(k => k + 1)} initialTopic={initialTopic} />
          : sub === "review"
          ? <ReviewMode studentId={studentId} results={results} />
          : <FlaggedQuestionsView studentId={studentId} />
        }
      </div>
    </div>
  );
}

// ── Progress + History combined view ─────────────────────────────────────────
function ProgressAndHistoryView({ studentId, results, masteryList, classRecords, totalMMR, currentRank, nextRank, rankPct, qotdAttempts, streak, strongWeeks, onNewAchievement }) {
  const [sub, setSub] = useState("overview"); // "overview" | "history" | "qotd"
  return (
    <div className="flex flex-col h-full">
      {/* Sub-tab bar */}
      <div className="flex gap-1 px-4 pt-4 pb-0 bg-slate-50 border-b border-slate-200 shrink-0">
        {[
          { id: "overview", label: "Overview",        icon: TrendingUp },
          { id: "history",  label: "Quiz History",    icon: Calendar   },
          { id: "qotd",     label: "Daily Challenge", icon: Sparkles   },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setSub(id)}
            className={`flex items-center gap-1.5 px-4 py-2.5 rounded-t-xl text-sm font-bold border-b-2 transition-all ${
              sub === id
                ? "border-blue-600 text-blue-700 bg-white"
                : "border-transparent text-slate-500 hover:text-slate-700"
            }`}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto">
        {sub === "overview" ? (
          <ProgressView
            studentId={studentId}
            results={results}
            masteryList={masteryList}
            classRecords={classRecords}
            totalMMR={totalMMR}
            currentRank={currentRank}
            nextRank={nextRank}
            rankPct={rankPct}
            qotdAttempts={qotdAttempts}
            streak={streak}
            strongWeeks={strongWeeks}
            onNewAchievement={onNewAchievement}
          />
        ) : sub === "history" ? (
          <ExamHistoryView results={results} />
        ) : (
          <QotdHistoryView qotdAttempts={qotdAttempts} studentId={studentId} />
        )}
      </div>
    </div>
  );
}

// ── Mobile top-bar settings menu (dark mode + logout) ────────────────────────
function MobileSettingsMenu({ onLogout }) {
  const { dark, toggle } = useTheme();
  const { profile, cycleProfile } = useMotionProfile();
  const [open, setOpen]  = useState(false);
  const ref = useRef(null);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    function h(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false); }
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(o => !o)}
        className="w-9 h-9 flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 transition-all"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
          <circle cx="12" cy="5"  r="1.5" fill="currentColor" stroke="none"/>
          <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/>
          <circle cx="12" cy="19" r="1.5" fill="currentColor" stroke="none"/>
        </svg>
      </button>
      {open && (
        <div className="absolute right-0 top-11 w-48 bg-white border border-slate-200 rounded-2xl shadow-xl z-50 overflow-hidden">
          <button
            onClick={() => { toggle(); setOpen(false); }}
            className="w-full flex items-center gap-3 px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            {dark ? <Sun size={15} /> : <Moon size={15} />}
            {dark ? "Light mode" : "Dark mode"}
          </button>
          <button
            onClick={cycleProfile}
            className="w-full flex items-center gap-3 px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50 transition-colors border-t border-slate-100"
          >
            <Sparkles size={15} />
            Motion: {profile.shortLabel}
          </button>
          {onLogout && (
            <button
              onClick={() => { onLogout(); setOpen(false); }}
              className="w-full flex items-center gap-3 px-4 py-3 text-sm font-bold text-rose-600 hover:bg-rose-50 transition-colors border-t border-slate-100"
            >
              <LogOut size={15} /> Sign out
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ── Dark mode toggle button (sidebar icon) ────────────────────────────────────

// ── Homework View ─────────────────────────────────────────────────────────────
const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function HomeworkView({ homework, hwCompletions, onToggle, tutorMap, profile }) {
  if (homework.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center py-20 px-6">
        <BookMarked size={48} className="text-slate-200 mb-4" />
        <p className="font-black text-slate-400 text-lg">No homework set</p>
        <p className="text-sm text-slate-400 font-medium mt-1">Your tutor hasn't assigned any homework yet.</p>
      </div>
    );
  }

  const now = Date.now();
  const pending   = homework.filter(h => !hwCompletions.has(h.id));
  // Show completed items for up to 7 days after they were ticked off
  const completed = homework.filter(h => {
    const completedAt = hwCompletions.get(h.id);
    if (!completedAt) return false;
    return now - new Date(completedAt).getTime() < ONE_WEEK_MS;
  });

  return (
    <div className="p-4 md:p-6 max-w-2xl mx-auto space-y-6 pb-24 md:pb-6">
      <div>
        <h2 className="font-black text-slate-900 text-xl">Homework</h2>
        <p className="text-sm text-slate-500 font-medium mt-0.5">
          {pending.length} pending · {completed.length} completed
        </p>
      </div>

      {pending.length > 0 && (
        <section className="space-y-3">
          {pending.map(h => (
            <HwCard key={h.id} h={h} done={false} onToggle={onToggle} tutorMap={tutorMap} profile={profile} />
          ))}
        </section>
      )}

      {completed.length > 0 && (
        <section>
          <p className="text-[11px] font-black text-slate-400 uppercase tracking-widest mb-2">Completed</p>
          <div className="space-y-2">
            {completed.map(h => (
              <HwCard key={h.id} h={h} done={true} onToggle={onToggle} tutorMap={tutorMap} profile={profile} />
            ))}
          </div>
        </section>
      )}

      {pending.length === 0 && completed.length === 0 && (
        <div className="text-center py-12 text-slate-400 font-medium text-sm">
          All caught up — no active homework right now.
        </div>
      )}
    </div>
  );
}

function HwCard({ h, done, onToggle, tutorMap, profile }) {
  const bookletName = h.booklets?.name || null;
  const isOverdue   = !done && h.due_date && new Date(h.due_date) < new Date();
  const tutorName   = h.tutor_id ? (tutorMap?.[h.tutor_id] || null) : null;
  // Subject: use DB field if present, fall back to student's own year+level
  const subject = h.subject || [profile?.year_group, profile?.level].filter(Boolean).join(' ').trim() || null;

  return (
    <button
      onClick={() => onToggle?.(h.id)}
      className={`w-full text-left rounded-2xl border p-4 transition-all active:scale-[0.99] ${
        done
          ? "bg-slate-50 border-slate-200 opacity-60 hover:opacity-80"
          : isOverdue
          ? "bg-rose-50 border-rose-200 hover:border-rose-300 shadow-sm"
          : "bg-white border-slate-200 hover:border-blue-200 hover:shadow-md shadow-sm"
      }`}
    >
      <div className="flex items-start gap-3">
        {/* Checkbox */}
        <div className={`mt-0.5 w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-all ${
          done ? "bg-emerald-500 border-emerald-500" : "border-slate-300"
        }`}>
          {done && <CheckCircle size={12} className="text-white fill-white" />}
        </div>

        <div className="flex-1 min-w-0">
          {/* Title */}
          <p className={`font-black text-sm ${done ? "line-through text-slate-400" : "text-slate-900"}`}>
            {h.title}
          </p>

          {/* Notes */}
          {h.notes && (
            <p className="text-xs text-slate-500 font-medium mt-1">{h.notes}</p>
          )}

          {/* Meta row */}
          <div className="flex flex-wrap items-center gap-2 mt-2">
            {/* Booklet */}
            {bookletName && (
              <span className="text-[10px] font-bold bg-blue-50 text-blue-600 px-2 py-0.5 rounded-full flex items-center gap-1">
                <BookOpen size={9} /> {bookletName}
              </span>
            )}

            {/* Subject */}
            {subject && (
              <span className="text-[10px] font-bold bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded-full">
                {subject}
              </span>
            )}

            {/* Scope */}
            {h.scope === "class" ? (
              <span className="text-[10px] font-bold bg-violet-50 text-violet-600 px-2 py-0.5 rounded-full">Class-wide</span>
            ) : (
              <span className="text-[10px] font-bold bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full">Individual</span>
            )}

            {/* Session time */}
            {h.session_time && (
              <span className="text-[10px] font-bold bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full flex items-center gap-1">
                <Clock size={9} /> {h.session_time}
              </span>
            )}

            {/* Tutor */}
            {tutorName && (
              <span className="text-[10px] font-bold bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full flex items-center gap-1">
                <GraduationCap size={9} /> {tutorName}
              </span>
            )}

            {/* Due date */}
            {h.due_date && (
              <span className={`text-[10px] font-bold flex items-center gap-1 ${isOverdue ? "text-rose-600" : "text-slate-400"}`}>
                {isOverdue ? "⚠ Overdue · " : "Due "}
                {new Date(h.due_date).toLocaleDateString("en-AU")}
              </span>
            )}
          </div>
        </div>
      </div>
    </button>
  );
}

// ── Schoolwork combined view (Homework + Results + Goals) ────────────────────
function SchoolworkView({ studentId, evidenceRows, onSubmitted, homework, hwCompletions, onToggle, tutorMap, profile, results }) {
  const [sub, setSub] = useState("homework");
  const pendingHwCount = homework.filter(h => !hwCompletions.has(h.id)).length;

  return (
    <div className="flex flex-col h-full">
      <div className="flex gap-1 px-4 pt-4 pb-0 bg-slate-50 border-b border-slate-200 shrink-0">
        {[
          { id: "homework", label: "Homework", icon: BookMarked, badge: pendingHwCount },
          { id: "results",  label: "Results",  icon: Medal },
          { id: "goals",    label: "Goals",    icon: Flag  },
        ].map(({ id, label, icon: Icon, badge = 0 }) => (
          <button
            key={id}
            onClick={() => setSub(id)}
            className={`relative flex items-center gap-1.5 px-4 py-2.5 rounded-t-xl text-sm font-bold border-b-2 transition-all ${
              sub === id
                ? "border-blue-600 text-blue-700 bg-white"
                : "border-transparent text-slate-500 hover:text-slate-700"
            }`}
          >
            <Icon size={14} /> {label}
            {badge > 0 && (
              <span className="ml-1 min-w-[18px] h-[18px] bg-rose-500 text-white text-[10px] font-black rounded-full flex items-center justify-center px-1 leading-none">
                {badge > 9 ? "9+" : badge}
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto">
        {sub === "homework" ? (
          <HomeworkView homework={homework} hwCompletions={hwCompletions} onToggle={onToggle} tutorMap={tutorMap} profile={profile} />
        ) : sub === "results" ? (
          <SchoolResultsView studentId={studentId} evidenceRows={evidenceRows} onSubmitted={onSubmitted} />
        ) : (
          <GoalsView studentId={studentId} results={results} />
        )}
      </div>
    </div>
  );
}

// ── Main shell ────────────────────────────────────────────────────────────────
function SchoolResultsView({ studentId, evidenceRows, onSubmitted }) {
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [percentage, setPercentage] = useState("");
  const [file, setFile] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submitEvidence(e) {
    e.preventDefault();
    setError("");
    const pct = Number(percentage);
    if (!title.trim() || !Number.isFinite(pct) || pct < 0 || pct > 100 || !file) {
      setError("Add a title, percentage from 0-100, and an image/PDF of the result.");
      return;
    }

    setSaving(true);
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `${studentId}/${Date.now()}-${safeName}`;
    const { error: uploadError } = await supabase.storage
      .from("exam-evidence")
      .upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });

    if (uploadError) {
      setSaving(false);
      setError(uploadError.message);
      return;
    }

    const { data, error: insertError } = await supabase
      .from("school_result_evidence")
      .insert({
        student_id: studentId,
        title: title.trim(),
        subject: subject.trim() || null,
        percentage: pct,
        file_path: path,
      })
      .select()
      .single();

    setSaving(false);
    if (insertError) {
      await supabase.storage.from("exam-evidence").remove([path]);
      setError(insertError.message);
      return;
    }

    setTitle("");
    setSubject("");
    setPercentage("");
    setFile(null);
    onSubmitted?.(data);
  }

  return (
    <div className="p-6 md:p-10 max-w-4xl mx-auto space-y-6">
      <div>
        <h2 className="text-2xl font-black text-slate-900 flex items-center gap-2">
          <Medal size={22} className="text-blue-500" /> School Results
        </h2>
        <p className="text-sm text-slate-500 font-medium mt-1">
          Upload school exam or assignment evidence. MMR is added only after review, using fixed percentage bands.
        </p>
      </div>

      <form onSubmit={submitEvidence} className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="space-y-1 md:col-span-2">
            <span className="text-[11px] font-black text-slate-400 uppercase tracking-widest">Result name</span>
            <input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Term 2 Calculus test" className="w-full px-4 py-3 rounded-xl border border-slate-200 font-bold text-slate-900" />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-black text-slate-400 uppercase tracking-widest">Percentage</span>
            <input type="number" min="0" max="100" step="0.1" value={percentage} onChange={e => setPercentage(e.target.value)} placeholder="%" className="w-full px-4 py-3 rounded-xl border border-slate-200 font-bold text-slate-900" />
          </label>
          <label className="space-y-1">
            <span className="text-[11px] font-black text-slate-400 uppercase tracking-widest">Subject</span>
            <input value={subject} onChange={e => setSubject(e.target.value)} placeholder="Optional" className="w-full px-4 py-3 rounded-xl border border-slate-200 font-bold text-slate-900" />
          </label>
          <label className="space-y-1 md:col-span-2">
            <span className="text-[11px] font-black text-slate-400 uppercase tracking-widest">Evidence file</span>
            <input type="file" accept="image/*,.pdf" onChange={e => setFile(e.target.files?.[0] || null)} className="w-full px-4 py-3 rounded-xl border border-slate-200 font-bold text-slate-700 bg-white" />
          </label>
        </div>

        {percentage !== "" && Number.isFinite(Number(percentage)) && (
          <p className="text-xs font-bold text-blue-700 bg-blue-50 border border-blue-100 rounded-xl px-3 py-2">
            If approved, this result is worth +{schoolEvidenceBonus(Number(percentage))} MMR.
          </p>
        )}
        {error && <p className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-100 rounded-xl px-3 py-2">{error}</p>}

        <button disabled={saving} className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-slate-900 text-white font-black text-sm disabled:opacity-50">
          <Upload size={15} /> {saving ? "Submitting..." : "Submit for review"}
        </button>
      </form>

      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
        <h3 className="font-black text-slate-900 text-sm uppercase tracking-wide mb-3">Submitted results</h3>
        {evidenceRows.length === 0 ? (
          <p className="text-sm text-slate-400 font-medium py-6 text-center">No school results submitted yet.</p>
        ) : (
          <div className="space-y-2">
            {evidenceRows.map(row => (
              <div key={row.id} className="flex items-center gap-3 rounded-xl border border-slate-200 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-black text-slate-900 truncate">{row.title}</p>
                  <p className="text-xs text-slate-500 font-medium">
                    {[row.subject, `${Number(row.percentage).toFixed(Number(row.percentage) % 1 ? 1 : 0)}%`, `+${schoolEvidenceBonus(row.percentage)} MMR if approved`].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <span className={`text-[10px] font-black uppercase tracking-wide px-2.5 py-1 rounded-full border ${
                  row.status === "approved" ? "answer-correct border-emerald-200 bg-emerald-50 text-emerald-700" :
                  row.status === "rejected" ? "bg-rose-50 border-rose-200 text-rose-700" :
                  "bg-amber-50 border-amber-200 text-amber-700"
                }`}>
                  {row.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const COSMETIC_UNLOCK_DESCRIPTIONS = {
  palette: "New colour palette available in Customise",
  avatar_frame: "New avatar frame available in Customise",
  title: "New display title available in Customise",
  icon: "New icon available in Customise",
};

const COSMETIC_CATEGORY_LABELS = {
  palette: "Colour palette",
  avatar_frame: "Avatar frame",
  title: "Display title",
  icon: "Icon",
};

function UnlockCelebration({ items, onView, onDismiss }) {
  useEffect(() => {
    if (!items.length) return undefined;
    const timer = setTimeout(onDismiss, 6000);
    return () => clearTimeout(timer);
  }, [items, onDismiss]);

  if (!items.length) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-5">
      <div className="w-full max-w-md rounded-2xl border border-da-gold/40 bg-white p-6 text-center shadow-2xl">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-da-gold/15 text-3xl">
          🎉
        </div>
        <p className="text-xs font-black uppercase tracking-widest text-da-gold">New unlock</p>
        <h2 className="mt-1 text-2xl font-black text-da-navy">
          {items.length === 1 ? items[0].display_name : `${items.length} new cosmetics`}
        </h2>
        <div className="mt-4 space-y-2 text-left">
          {items.map(item => (
            <div key={item.id} className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <p className="text-sm font-black text-slate-900">{item.display_name}</p>
              <p className="text-xs font-bold text-slate-400">{COSMETIC_CATEGORY_LABELS[item.category] || "Cosmetic item"}</p>
            </div>
          ))}
        </div>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={onView}
            className="flex-1 rounded-xl bg-da-navy px-4 py-3 text-sm font-black text-white transition-colors hover:bg-da-navy-800"
          >
            View in Customise
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="flex-1 rounded-xl border border-slate-200 px-4 py-3 text-sm font-black text-slate-600 transition-colors hover:bg-slate-50"
          >
            Later
          </button>
        </div>
      </div>
    </div>
  );
}

export default function StudentDashboard({ studentId = "demo_student", viewOnly = false, onLogout = null }) {
  const toast = useToast();
  const {
    dark,
    toggle: toggleTheme,
    setEquippedPaletteId,
    activePaletteId,
    paletteMode,
    setPaletteMode,
    setRandomPaletteIds,
  } = useTheme();
  const { profileId: motionProfileId, setProfileId: setMotionProfileId } = useMotionProfile();
  const [activeTab,     setActiveTab]     = useState(viewOnly ? "progress" : "home");
  const [practiceInitialTopic, setPracticeInitialTopic] = useState(null);
  const [inventoryGrantCount, setInventoryGrantCount] = useState(0);
  const [results,       setResults]       = useState([]);
  const [masteryList,   setMasteryList]   = useState([]);
  const [classRecords,  setClassRecords]  = useState([]);
  const [qotdAttempts,  setQotdAttempts]  = useState([]);
  const [homework,      setHomework]      = useState([]);
  const [hwCompletions, setHwCompletions] = useState(new Map()); // Map<assignmentId, completedAt ISO>
  const [schoolEvidence, setSchoolEvidence] = useState([]);
  const [tutorMap,      setTutorMap]      = useState({});         // tutorId → full_name
  const [upcomingExams, setUpcomingExams] = useState([]);
  const [loading,       setLoading]       = useState(true);
  const [profile,          setProfile]          = useState(null);
  const [persistedAchievementIds, setPersistedAchievementIds] = useState([]);
  const [unlockCelebration, setUnlockCelebration] = useState([]);
  const announcedUnlockIdsRef = useRef(new Set());
  const lastGrantErrorRef = useRef("");
  const [isLiveExamActive, setIsLiveExamActive] = useState(false);
  const [inExam,           setInExam]           = useState(false); // true when student is inside a tutor-triggered exam
  const [examDone,         setExamDone]         = useState(false); // true after student submits; prevents overlay loop
  const [examConfig,       setExamConfig]       = useState({ durationSeconds: 600, paperId: null, paperName: null, topicsOverride: null, sharedQuestionIds: null, yearGroup: null, difficultyDistribution: null });

  useEffect(() => { fetchData(); }, [studentId]);

  async function fetchData() {
    setLoading(true);
    try {
    const [{ data: pData }, { data: mData }, { data: rData }, { data: crData }, { data: qData }, { data: evData }] = await Promise.all([
      supabase.from("profiles").select("*").eq("student_id", studentId).single(),
      supabase.from("topic_mastery").select("*").eq("student_id", studentId).order("points", { ascending: false }),
      supabase.from("student_results").select("*").eq("student_id", studentId).order("created_at", { ascending: true }),
      supabase.from("class_records").select("*").eq("student_id", studentId).order("date", { ascending: true }),
      supabase.from("qotd_attempts").select("correct, created_at, mmr_bonus, question_id, question_date, gen").eq("student_id", studentId),
      supabase.from("school_result_evidence").select("*").eq("student_id", studentId).order("created_at", { ascending: false }),
    ]);
    if (pData)  setProfile(pData);
    if (mData)  setMasteryList(mData);
    if (rData)  setResults(rData);
    if (crData) setClassRecords(crData);
    if (qData)  setQotdAttempts(qData);
    setSchoolEvidence(evData || []);

    // Fetch homework after profile is known (need session_time for class-wide)
    const sessionTime = pData?.session_time || null;
    const [{ data: hwIndividual }, { data: hwClass }, { data: hwcData }] = await Promise.all([
      supabase.from("homework_assignments")
        .select("*, booklets(name)")
        .eq("student_id", studentId)
        .order("created_at", { ascending: false }),
      sessionTime
        ? supabase.from("homework_assignments")
            .select("*, booklets(name)")
            .eq("scope", "class")
            .eq("session_time", sessionTime)
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [] }),
      supabase.from("homework_completions").select("assignment_id, created_at").eq("student_id", studentId),
    ]);
    const hwMap = new Map();
    for (const h of [...(hwIndividual || []), ...(hwClass || [])]) hwMap.set(h.id, h);
    const hw = [...hwMap.values()].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    setHomework(hw);
    // Build Map<assignmentId, completedAt>
    const completionMap = new Map((hwcData || []).map(x => [x.assignment_id, x.created_at]));
    setHwCompletions(completionMap);

    // Resolve tutor names from staff_roles
    const tutorIds = [...new Set(hw.map(h => h.tutor_id).filter(Boolean))];
    if (tutorIds.length > 0) {
      const { data: tutorData } = await supabase
        .from("staff_roles")
        .select("id, full_name")
        .in("id", tutorIds);
      const tMap = {};
      (tutorData || []).forEach(t => { tMap[t.id] = t.full_name; });
      setTutorMap(tMap);
    }

    // Fetch upcoming exams for this student
    const today = new Date().toISOString().slice(0, 10);
    const { data: exData } = await supabase
      .from("student_exams")
      .select("*")
      .eq("student_id", studentId)
      .gte("exam_date", today)
      .order("exam_date")
      .limit(5);
    setUpcomingExams(exData || []);
    } catch (err) {
      console.error("fetchData failed:", err);
    } finally {
      setLoading(false);
    }
  }

  // Live exam polling
  useEffect(() => {
    if (!profile?.session_time) return;
    const check = async () => {
      // Scope to this student's tutor so two tutors with the same session label
      // don't trigger each other's exams for the wrong class.
      let q = supabase
        .from("live_exams")
        .select("is_active, duration_minutes, paper_id, shared_question_ids")
        .eq("session_time", profile.session_time);
      if (profile.tutor_id) {
        q = q.eq("tutor_id", profile.tutor_id);
      } else {
        q = q.is("tutor_id", null);
      }
      const { data } = await q.maybeSingle();
      const active = !!(data?.is_active);
      setIsLiveExamActive(active);
      if (active && data) {
        // Fetch this student's personal overrides and year group
        const { data: pData } = await supabase
          .from("profiles")
          .select("exam_time_override, exam_topics_override, year_group")
          .eq("student_id", studentId)
          .single();
        const personalMins   = pData?.exam_time_override;
        const topicsOverride = pData?.exam_topics_override || null;
        const yearGroup      = pData?.year_group || null;

        // If no topic override, use shared question IDs for this student's year
        const sharedByYear    = data.shared_question_ids || {};
        const sharedQuestionIds =
          yearGroup && (!topicsOverride || topicsOverride.length === 0)
            ? (sharedByYear[yearGroup] || null)
            : null;

        setExamConfig({
          durationSeconds:      ((personalMins ?? data.duration_minutes) ?? 10) * 60,
          paperId:              data.paper_id || null,
          topicsOverride,
          sharedQuestionIds,
          yearGroup,
          difficultyDistribution: null,
        });
      }
      // When tutor ends the exam, clear examDone so a new exam can start fresh
      if (!active) setExamDone(false);
    };
    check();
    const id = setInterval(check, 5000);
    return () => clearInterval(id);
  }, [profile?.session_time, profile?.tutor_id, studentId]);

  // When QOTD awards a bonus, add it to qotdAttempts immediately so MMR updates right away
  function handleQotdBonus(bonus) {
    setQotdAttempts(prev => [...prev, { correct: true, created_at: new Date().toISOString(), mmr_bonus: bonus }]);
  }

  // Derived stats (used by HomeView + ProgressView)
  const mmrBreakdown = useMemo(
    () => calculateMmrBreakdown({ results, qotdAttempts, schoolEvidence }),
    [results, qotdAttempts, schoolEvidence],
  );
  const totalMMR = mmrBreakdown.total;
  const { totalAttempted, totalCorrect, overallPct } = useMemo(() => {
    const attempted = results.reduce((a, r) => a + (r.total ?? 1), 0);
    const correct   = results.reduce((a, r) => a + (r.score ?? 0), 0);
    return {
      totalAttempted: attempted,
      totalCorrect:   correct,
      overallPct: mmrBreakdown.overallPct ?? (attempted > 0 ? Math.round(correct / attempted * 100) : null),
    };
  }, [results, mmrBreakdown.overallPct]);
  const currentRank = useMemo(() => getCurrentRank(totalMMR, mmrBreakdown), [totalMMR, mmrBreakdown]);
  const nextRank    = useMemo(() => getNextRank(totalMMR, mmrBreakdown),    [totalMMR, mmrBreakdown]);
  const rankPct     = useMemo(() => nextRank
    ? Math.max(0, Math.min(100, ((totalMMR - currentRank.minMMR) / (nextRank.minMMR - currentRank.minMMR)) * 100))
    : 100, [totalMMR, currentRank, nextRank]);

  const weak   = useMemo(() => weakAreas(subtopicStats(results)), [results]);
  const streak = useMemo(() => calcStreak(results), [results]);
  const eligibleAchievementIds = useMemo(() => {
    return getEligibleAchievements({
      results,
      mastery: masteryList,
      qotdAttempts,
      streak,
      mmr: totalMMR,
    }).map(b => b.id);
  }, [results, masteryList, qotdAttempts, streak, totalMMR]);
  const earnedAchievementIds = useMemo(
    () => Array.from(new Set([...persistedAchievementIds, ...eligibleAchievementIds])),
    [persistedAchievementIds, eligibleAchievementIds],
  );
  const eligibleAchievementKey = eligibleAchievementIds.join("|");
  const { newlyGranted, grantVersion, error: grantInventoryError } = useGrantInventory(studentId, totalMMR, currentRank, earnedAchievementIds);
  const {
    catalogue: cosmeticCatalogue,
    equipped: equippedCosmetics,
    owned: ownedCosmetics,
    refresh: refreshInventory,
  } = useInventory(studentId);
  const { freezeCount } = useStreakFreeze(studentId);
  const equippedTitle = (cosmeticCatalogue.title || []).find(item => item.id === equippedCosmetics?.title_id);
  const ownedPaletteIds = useMemo(() => {
    const ids = (cosmeticCatalogue.palette || [])
      .filter(item => cosmeticItemIsUnlocked(item, {
        ownedCosmetics,
        totalMMR,
        currentRank,
        earnedAchievementIds,
      }))
      .map(item => item.id);
    return ids.length > 0 ? ids : ["palette_0"];
  }, [cosmeticCatalogue.palette, currentRank, earnedAchievementIds, ownedCosmetics, totalMMR]);
  const activePaletteLabel = PALETTE_LABELS[Number.parseInt((activePaletteId || "palette_0").replace("palette_", ""), 10)] || "Default";
  const handleNewAchievement = useCallback((badge) => {
    const label = badge.label || badge.title || "Achievement";
    const description = badge.description || badge.desc;
    toast.success(`Achievement unlocked: ${label}`, { description });
  }, [toast]);

  useEffect(() => {
    if (!studentId) {
      setPersistedAchievementIds([]);
      return;
    }
    let cancelled = false;

    async function loadPersistedAchievementIds() {
      const { data, error } = await supabase
        .from("student_achievements")
        .select("achievement_id")
        .eq("student_id", studentId);

      if (!cancelled && !error) {
        setPersistedAchievementIds((data || []).map(row => row.achievement_id));
      }
    }

    loadPersistedAchievementIds();
    return () => { cancelled = true; };
  }, [studentId, eligibleAchievementKey]);

  useEffect(() => {
    lastGrantErrorRef.current = "";
    if (!studentId) {
      announcedUnlockIdsRef.current = new Set();
      return;
    }
    try {
      announcedUnlockIdsRef.current = new Set(
        JSON.parse(localStorage.getItem(`cosmetic_unlocks_announced:${studentId}`) || "[]"),
      );
    } catch {
      announcedUnlockIdsRef.current = new Set();
    }
  }, [studentId]);

  useEffect(() => {
    if (newlyGranted.length === 0) return undefined;

    const storageKey = `cosmetic_unlocks_announced:${studentId}`;
    if (announcedUnlockIdsRef.current.size === 0) {
      try {
        announcedUnlockIdsRef.current = new Set(JSON.parse(localStorage.getItem(storageKey) || "[]"));
      } catch {
        announcedUnlockIdsRef.current = new Set();
      }
    }

    const unannouncedItems = newlyGranted.filter(item => {
      if (announcedUnlockIdsRef.current.has(item.id)) return false;
      announcedUnlockIdsRef.current.add(item.id);
      return true;
    });

    try {
      localStorage.setItem(storageKey, JSON.stringify([...announcedUnlockIdsRef.current]));
    } catch {}

    if (unannouncedItems.length === 0) return undefined;

    refreshInventory();
    setInventoryGrantCount(c => c + 1);

    const celebratoryItems = unannouncedItems.filter(item => item.unlock_type !== "default");
    if (celebratoryItems.length === 0) return undefined;

    setUnlockCelebration(celebratoryItems);
    const timers = celebratoryItems.map((item, index) => {
      return setTimeout(() => {
        toast.success(`🎉 Unlocked: ${item.display_name}`, {
          description: COSMETIC_UNLOCK_DESCRIPTIONS[item.category] || "New cosmetic item available in Customise",
        });
      }, index * 300);
    });

    return () => timers.forEach(timer => clearTimeout(timer));
  }, [newlyGranted, refreshInventory, studentId, toast]);

  useEffect(() => {
    if (grantVersion > 0) refreshInventory();
  }, [grantVersion, refreshInventory]);

  useEffect(() => {
    if (!grantInventoryError) {
      lastGrantErrorRef.current = "";
      return;
    }
    const message = grantInventoryError.message || "Refresh and try again.";
    if (lastGrantErrorRef.current === message) return;
    lastGrantErrorRef.current = message;
    console.warn("Could not grant cosmetic inventory:", message);
    toast.error("Could not unlock cosmetics", {
      description: message,
    });
  }, [grantInventoryError, toast]);

  const handleViewUnlocks = useCallback(() => {
    setUnlockCelebration([]);
    setActiveTab("customise");
  }, []);

  const dismissUnlockCelebration = useCallback(() => {
    setUnlockCelebration([]);
  }, []);

  useEffect(() => {
    setEquippedPaletteId(equippedCosmetics?.palette_id || "palette_0");
  }, [equippedCosmetics?.palette_id, setEquippedPaletteId]);

  useEffect(() => {
    setRandomPaletteIds(ownedPaletteIds);
  }, [ownedPaletteIds, setRandomPaletteIds]);

  // Visible nav items
  const visibleNav = NAV_ITEMS.filter(item => !viewOnly || !item.studentOnly);

  // Pending homework count for badge
  const pendingHwCount = homework.filter(h => !hwCompletions.has(h.id)).length;

  if (loading) {
    return (
      <ContentReveal className="flex flex-col gap-4 p-6 max-w-2xl mx-auto w-full">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <SkeletonCard /><SkeletonCard /><SkeletonCard /><SkeletonCard />
        </div>
        <SkeletonTable rows={5} cols={3} />
      </ContentReveal>
    );
  }

  // ── Exam mode: student entered a tutor-triggered live exam ──────────────────
  if (inExam) {
    return (
      <div className="flex w-full h-full overflow-hidden bg-slate-50">
        <main className="flex-1 overflow-y-auto">
          <StudentQuiz
            onComplete={() => { setInExam(false); setExamDone(true); fetchData(); }}
            studentId={studentId}
            durationSeconds={examConfig.durationSeconds}
            paperId={examConfig.paperId}
            topicsOverride={examConfig.topicsOverride}
            sharedQuestionIds={examConfig.sharedQuestionIds}
            yearGroup={examConfig.yearGroup}
            difficultyDistribution={examConfig.difficultyDistribution}
          />
        </main>
      </div>
    );
  }

  // ── Live exam overlay (tutor just started it, student hasn't done it yet) ──
  if (isLiveExamActive && !examDone) {
    return (
      <div className="fixed inset-0 z-50 bg-red-600 flex flex-col items-center justify-center p-10">
        <AlertTriangle size={120} className="text-white mb-8 animate-pulse" />
        <h1 className="text-5xl md:text-7xl font-black text-white tracking-tight mb-6 text-center uppercase">
          Live Exam Active
        </h1>
        <p className="text-xl md:text-2xl text-red-100 font-medium mb-12 text-center max-w-2xl">
          Your instructor has initiated a mandatory live exam.
        </p>
        <button
          onClick={() => setInExam(true)}
          className="bg-white text-red-600 px-12 py-6 rounded-full font-black text-2xl flex items-center gap-4 shadow-2xl hover:scale-105 transition-all"
        >
          <PlayCircle size={32} /> BEGIN EXAM NOW
        </button>
      </div>
    );
  }

  async function toggleHwCompletion(assignmentId) {
    if (hwCompletions.has(assignmentId)) {
      // Un-mark as done
      await supabase.from("homework_completions")
        .delete()
        .eq("student_id", studentId)
        .eq("assignment_id", assignmentId);
      setHwCompletions(prev => { const m = new Map(prev); m.delete(assignmentId); return m; });
    } else {
      // Mark as done
      const now = new Date().toISOString();
      await supabase.from("homework_completions")
        .insert({ student_id: studentId, assignment_id: assignmentId });
      setHwCompletions(prev => new Map([...prev, [assignmentId, now]]));
    }
  }

  function tabPanelClass(tabId) {
    return activeTab === tabId ? "" : "hidden";
  }

  function renderTabs() {
    return (
      <>
        <div className={tabPanelClass("home")}>
          <HomeView
            profile={profile}
            displayTitle={equippedTitle?.display_name}
            totalMMR={totalMMR}
            currentRank={currentRank}
            nextRank={nextRank}
            rankPct={rankPct}
            totalAttempted={totalAttempted}
            overallPct={overallPct}
            strongWeeks={mmrBreakdown.strongWeeks}
            results={results}
            weak={weak}
            setActiveTab={setActiveTab}
            viewOnly={viewOnly}
            streak={streak}
            studentId={studentId}
            masteryList={masteryList}
            qotdAttempts={qotdAttempts}
            onQotdBonus={handleQotdBonus}
            upcomingExams={upcomingExams}
            freezeCount={freezeCount}
            pendingHwCount={pendingHwCount}
            setPracticeInitialTopic={setPracticeInitialTopic}
          />
        </div>

        <div className={tabPanelClass("practice")}>
          <PracticeView
            studentId={studentId}
            results={results}
            initialTopic={practiceInitialTopic}
          />
        </div>

        <div className={tabPanelClass("flashcards")}>
          <FlashcardMode
            studentId={studentId}
            profile={profile}
            isTutor={viewOnly}
          />
        </div>

        <div className={tabPanelClass("progress")}>
          <ProgressAndHistoryView
            studentId={studentId}
            results={results}
            masteryList={masteryList}
            classRecords={classRecords}
            totalMMR={totalMMR}
            currentRank={currentRank}
            nextRank={nextRank}
            rankPct={rankPct}
            qotdAttempts={qotdAttempts}
            streak={streak}
            strongWeeks={mmrBreakdown.strongWeeks}
            onNewAchievement={handleNewAchievement}
          />
        </div>

        {studentId && (
          <div className={tabPanelClass("ranks")}>
            <LeaderboardView studentId={studentId} />
          </div>
        )}

        {studentId && (
          <div className={tabPanelClass("schoolwork")}>
            <SchoolworkView
              studentId={studentId}
              evidenceRows={schoolEvidence}
              onSubmitted={row => setSchoolEvidence(prev => [row, ...prev])}
              homework={homework}
              hwCompletions={hwCompletions}
              onToggle={toggleHwCompletion}
              tutorMap={tutorMap}
              profile={profile}
              results={results}
            />
          </div>
        )}

        {studentId && (
          <div className={tabPanelClass("customise")}>
            <div className="p-4 max-w-lg mx-auto w-full space-y-4">

            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="mb-4 flex items-center justify-between gap-3">
                <h3 className="text-sm font-black text-slate-900">Achievements</h3>
                <span className="text-xs font-bold text-slate-400">({earnedAchievementIds.length} earned)</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {BADGES.map(badge => {
                  const earned = earnedAchievementIds.includes(badge.id);
                  return (
                    <div
                      key={badge.id}
                      title={badge.desc || badge.description}
                      className={`flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl border p-2 text-center transition-all ${
                        earned
                          ? "border-da-gold bg-amber-50 text-da-navy opacity-100 ring-2 ring-da-gold/30"
                          : "border-slate-200 bg-slate-50 text-slate-400 opacity-40 grayscale"
                      }`}
                    >
                      <span className="text-2xl leading-none">{badge.icon}</span>
                      <span className="text-[11px] font-black leading-tight">{badge.label || badge.title}</span>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* ── Appearance ── */}
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-black text-slate-900 mb-1">Appearance</h3>
              <p className="mt-1 text-xs font-medium text-slate-400 mb-4">Choose how the dashboard looks.</p>
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-bold text-slate-700">{dark ? "Dark mode" : "Light mode"}</p>
                  <p className="text-xs text-slate-400">{dark ? "Switch to light mode" : "Switch to dark mode"}</p>
                </div>
                <button
                  onClick={toggleTheme}
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                    dark ? "bg-[rgba(255,255,255,0.82)] ring-2 ring-white/30" : "bg-slate-200"
                  }`}
                >
                  <span className={`inline-block h-5 w-5 transform rounded-full shadow-sm transition-transform ${
                    dark ? "translate-x-6 bg-da-navy" : "translate-x-1 bg-white"
                  }`} />
                </button>
              </div>
              <div className="mt-5 border-t border-slate-100 pt-5">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-slate-700">Palette mode</p>
                    <p className="text-xs text-slate-400">
                      {paletteMode === "random"
                        ? `Cycling ${ownedPaletteIds.length} unlocked palette${ownedPaletteIds.length === 1 ? "" : "s"}`
                        : `Using ${activePaletteLabel}`}
                    </p>
                  </div>
                  <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-1">
                    <button
                      type="button"
                      onClick={() => setPaletteMode("manual")}
                      className={`rounded-lg px-3 py-1.5 text-xs font-black transition-all ${
                        paletteMode === "manual" ? "bg-white text-da-navy shadow-sm" : "text-slate-400 hover:text-slate-600"
                      }`}
                    >
                      Fixed
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRandomPaletteIds(ownedPaletteIds);
                        setPaletteMode("random");
                      }}
                      className={`rounded-lg px-3 py-1.5 text-xs font-black transition-all ${
                        paletteMode === "random" ? "bg-white text-da-navy shadow-sm" : "text-slate-400 hover:text-slate-600"
                      }`}
                    >
                      Random
                    </button>
                  </div>
                </div>
                <div className="flex gap-1.5">
                  {ownedPaletteIds.map(id => {
                    const index = Number.parseInt(id.replace("palette_", ""), 10);
                    const theme = THEME_SETS[index] || THEME_SETS[0];
                    return (
                      <span
                        key={id}
                        title={PALETTE_LABELS[index] || "Palette"}
                        className={`h-7 flex-1 rounded-lg border transition-all ${
                          activePaletteId === id ? "border-da-gold ring-2 ring-da-gold/30" : "border-white"
                        }`}
                        style={{ background: paletteGradient(theme) }}
                      />
                    );
                  })}
                </div>
              </div>
            </section>

            {/* ── Motion ── */}
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="text-sm font-black text-slate-900 mb-1">Motion & Transitions</h3>
              <p className="mt-1 text-xs font-medium text-slate-400 mb-4">Control how pages and content animate.</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {["minimal", "smooth", "expressive", "off"].map(id => {
                  const p = MOTION_PROFILES[id];
                  const active = motionProfileId === id;
                  return (
                    <button
                      key={id}
                      onClick={() => setMotionProfileId(id)}
                      className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all ${
                        active
                          ? "border-da-gold bg-amber-50 text-da-navy ring-2 ring-da-gold/30"
                          : "border-slate-200 bg-white text-slate-700 hover:border-da-gold/60"
                      }`}
                    >
                      <span className="text-xs font-black">{p.label}</span>
                      <span className="text-[11px] font-medium text-slate-400 leading-tight">{p.description}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* ── Cosmetics ── */}
            <InventoryPanel
              studentId={studentId}
              mmr={totalMMR}
              currentRank={currentRank}
              earnedAchievementIds={earnedAchievementIds}
              equippedPaletteId={activePaletteId}
              refreshToken={inventoryGrantCount}
              onEquipChange={(category, itemId) => {
                if (category === "palette") {
                  setPaletteMode("manual");
                  setEquippedPaletteId(itemId || "palette_0");
                }
                refreshInventory();
              }}
            />

            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col w-full h-full overflow-hidden bg-slate-50">

      {/* ── Mobile top bar ── */}
      <header className="md:hidden flex items-center justify-between px-4 py-3 bg-da-navy da-sidebar border-b border-white/10 sticky top-0 z-20 shrink-0">
        <div className="flex items-center gap-2">
          <img src="/da-monogram.png" alt="DA" className="w-7 h-7 object-contain" />
          <span className="font-cinzel font-semibold text-white text-sm tracking-wide">DA Tuition</span>
        </div>
        <span className="font-black text-white/70 text-sm">
          {NAV_ITEMS.find(n => n.id === activeTab)?.label ?? "Dashboard"}
        </span>
        <div className="flex items-center gap-1">
          <NotificationBell studentId={studentId} placement="down" />
          <MobileSettingsMenu onLogout={onLogout} />
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">

      {/* ── Desktop sidebar ── */}
      <aside className="hidden md:flex flex-col shrink-0 bg-da-navy da-sidebar py-6 items-center gap-1 w-24">
        {/* Brand mark — DA monogram */}
        <div className="mb-4">
          <img src="/da-monogram.png" alt="DA" className="w-10 h-10 object-contain" />
        </div>

        {visibleNav.map(item => {
          const Icon    = item.icon;
          const active  = activeTab === item.id;
          const badge   = item.id === "schoolwork" && pendingHwCount > 0 ? pendingHwCount : 0;
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              title={item.label}
              className={`relative w-20 h-16 px-1.5 flex flex-col items-center justify-center gap-1 rounded-2xl transition-all overflow-visible ${
                active
                  ? "bg-da-gold text-da-navy shadow-md"
                  : "text-white/50 hover:bg-white/10 hover:text-white"
              }`}
            >
              <Icon size={20} />
              <span className="text-[9px] font-black uppercase tracking-normal leading-tight w-full text-center block">{item.label}</span>
              {badge > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] bg-rose-500 text-white text-[10px] font-black rounded-full flex items-center justify-center px-1 shadow-sm">
                  {badge > 9 ? "9+" : badge}
                </span>
              )}
            </button>
          );
        })}

        {/* Bottom sidebar controls */}
        <div className="mt-auto flex flex-col items-center gap-1">
          {/* Notification bell */}
          <NotificationBell studentId={studentId} placement="sidebar" />

          {/* Logout */}
          {onLogout && (
            <button
              onClick={onLogout}
              title="Sign out"
              className="w-20 h-16 px-1.5 flex flex-col items-center justify-center gap-1 rounded-2xl text-slate-400 hover:bg-rose-50 hover:text-rose-500 transition-all"
            >
              <LogOut size={20} />
              <span className="text-[9px] font-black uppercase tracking-wider leading-none">Sign out</span>
            </button>
          )}
        </div>
      </aside>


      {/* ── Main content ── */}
      <main className="flex-1 overflow-y-auto pb-24 md:pb-0">
        <PageTransition motionKey={activeTab} className="min-h-full">
          {renderTabs()}
        </PageTransition>
      </main>

      </div>{/* end flex-1 wrapper */}

      {/* ── Mobile bottom tab bar ── */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-da-navy da-sidebar border-t border-white/10 flex z-30 safe-area-inset-bottom">
        {visibleNav.map(item => {
          const Icon   = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`flex-1 flex flex-col items-center justify-center gap-1 py-3 transition-colors ${
                active ? "text-da-gold" : "text-white/40"
              }`}
            >
              <Icon size={20} />
              <span className="text-[10px] font-bold leading-none">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <UnlockCelebration
        items={unlockCelebration}
        onView={handleViewUnlocks}
        onDismiss={dismissUnlockCelebration}
      />
    </div>
  );
}
