import { ArrowLeft, Zap, Star, CheckCircle, TrendingUp, FileText, Edit3 } from "lucide-react";
import InventoryPanel from "./ui/InventoryPanel";

const MASTERY_TOPICS = [
  { label: "Algebraic Techniques", scores: [0, 0, 0, 1, 3] },
  { label: "Linear Relationships",  scores: [0, 0, 1, 3, 3] },
  { label: "Non-linear Functions",  scores: [0, 1, 2, 2, 0] },
  { label: "Surds & Indices",       scores: [0, 0, 2, 3, 0] },
  { label: "Geometry & Proofs",     scores: [1, 2, 1, 0, 0] },
  { label: "Statistics & Data",     scores: [0, 1, 1, 0, 0] },
  { label: "Probability",           scores: [0, 0, 2, 3, 0] },
];

const COLUMNS = ["Not yet", "Basic", "Learning", "Consolidating", "Mastered"];

const CELL_STYLES = [
  "bg-slate-100 border border-slate-200",
  "bg-blue-100 border border-blue-200",
  "bg-blue-300 border border-blue-400",
  "bg-blue-600 border border-blue-700",
];
const DOT_STYLES = ["bg-slate-300", "bg-blue-600", "bg-white", "bg-white", "bg-white"];

const LOG = [
  { type: "quiz",    iconBg: "bg-blue-50",    iconColor: "text-blue-600",   title: "End-of-class quiz — Algebraic Techniques", time: "Today, 4:15 pm", desc: "9 of 10 correct · a=7, b=3, c=12 · 4m 22s · Fastest in class", badge: "92%", badgeStyle: "bg-emerald-50 text-emerald-700" },
  { type: "streak",  iconBg: "bg-purple-50",  iconColor: "text-purple-600", title: "Streak milestone — 14 days",                time: "Today, 8:02 am", desc: "14th consecutive revision session. 'Fortnight Flame' badge awarded.", badge: "+150 XP", badgeStyle: "bg-purple-50 text-purple-700" },
  { type: "note",    iconBg: "bg-amber-50",   iconColor: "text-amber-600",  title: "Tutor note — Sarah R.",                    time: "Wed 2 Apr",      desc: "Strong on algebraic manipulation but hesitates on geometry proofs. Recommend 2 extra proof-style questions next session.", badge: null, badgeStyle: "" },
  { type: "quiz",    iconBg: "bg-blue-50",    iconColor: "text-blue-600",   title: "Revision quiz — Geometry & Proofs",        time: "Tue 1 Apr",      desc: "6 of 10 correct · Consolidating difficulty · Struggled Q4, Q7, Q9 · Auto-flagged", badge: "58%", badgeStyle: "bg-amber-50 text-amber-700" },
  { type: "upload",  iconBg: "bg-emerald-50", iconColor: "text-emerald-600",title: "School mark uploaded — Half-yearly Maths", time: "Mon 31 Mar",     desc: "84/100 · Rank 3rd in class · +200 XP awarded · Matches portal mastery trend", badge: "84%", badgeStyle: "bg-emerald-50 text-emerald-700" },
  { type: "quiz",    iconBg: "bg-blue-50",    iconColor: "text-blue-600",   title: "End-of-class quiz — Probability",          time: "Fri 28 Mar",     desc: "7 of 10 correct · n=15, p=0.4 · Solid on tree diagrams, missed conditional probability", badge: "76%", badgeStyle: "bg-blue-50 text-blue-700" },
];

const TOPIC_BARS = [
  { label: "Algebraic Tech.", pct: 91, color: "bg-blue-600" },
  { label: "Linear Rel.",     pct: 87, color: "bg-blue-600" },
  { label: "Probability",     pct: 76, color: "bg-blue-500" },
  { label: "Surds & Indices", pct: 69, color: "bg-blue-400" },
  { label: "Non-linear",      pct: 61, color: "bg-amber-500" },
  { label: "Statistics",      pct: 54, color: "bg-amber-500" },
  { label: "Geometry",        pct: 41, color: "bg-orange-500" },
];

const BADGES = [
  { label: "Fortnight Flame",  bg: "bg-amber-50",  iconColor: "text-amber-500" },
  { label: "Quiz Master",      bg: "bg-blue-50",   iconColor: "text-blue-600" },
  { label: "Top Scorer",       bg: "bg-emerald-50",iconColor: "text-emerald-600" },
  { label: "Rising Scholar",   bg: "bg-purple-50", iconColor: "text-purple-600" },
];

function Card({ title, action, children }) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 overflow-hidden mb-4 last:mb-0">
      <div className="flex items-center justify-between gap-2 mb-4">
        <h3 className="text-sm font-medium text-slate-800">{title}</h3>
        {action && <button className="text-xs font-medium text-blue-600 hover:text-blue-800 whitespace-nowrap flex-shrink-0">{action}</button>}
      </div>
      {children}
    </div>
  );
}

export default function StudentProfile({ studentId = null, mmr = 3240, currentRank = { title: "Scholar", level: 3 }, earnedAchievementIds = [] }) {
  const xpPct = Math.round((3240 / 4000) * 100);

  return (
    <div className="bg-slate-50 min-h-screen w-full p-6">
      {/* Topbar */}
      <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
        <button className="flex items-center gap-1.5 text-sm text-slate-400 hover:text-slate-600">
          <ArrowLeft size={14} /> Back to all students
        </button>
        <div className="flex gap-2">
          <button className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium border border-slate-200 bg-white text-slate-700 rounded-lg hover:bg-slate-50">
            <Edit3 size={14} /> Add note
          </button>
          <button className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700">
            <Zap size={14} /> Generate quiz
          </button>
        </div>
      </div>

      {/* Hero */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 mb-5 overflow-hidden">
        <div className="flex items-start gap-4 flex-wrap">
          <div className="w-14 h-14 rounded-full bg-blue-600 flex items-center justify-center text-white text-xl font-medium flex-shrink-0">ET</div>
          <div className="flex-1 min-w-0">
            <h2 className="text-xl font-medium text-slate-800">Ethan Tran</h2>
            <p className="text-sm text-slate-400 mt-0.5">ethan.tran@student.nsw.edu.au · Joined Feb 2024</p>
            <div className="flex gap-1.5 flex-wrap mt-2">
              <span className="text-xs font-medium bg-blue-50 text-blue-800 px-2.5 py-1 rounded-full">Year 9</span>
              <span className="text-xs font-medium bg-emerald-50 text-emerald-800 px-2.5 py-1 rounded-full">Maths Advanced</span>
              <span className="text-xs font-medium bg-emerald-50 text-emerald-800 px-2.5 py-1 rounded-full">Science</span>
              <span className="text-xs font-medium bg-amber-50 text-amber-800 px-2.5 py-1 rounded-full">HSC Trial — 18 Apr</span>
            </div>
          </div>
          <div className="text-right flex-shrink-0">
            <div className="text-xs font-medium text-slate-400 uppercase tracking-wide">Level</div>
            <div className="text-4xl font-medium text-blue-600 leading-none mt-1">7</div>
            <div className="text-xs text-slate-400 mt-1">Rising Scholar</div>
          </div>
        </div>

        {/* XP bar */}
        <div className="mt-4 pt-4 border-t border-slate-100">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-slate-400">XP progress to Level 8</span>
            <span className="text-xs font-medium text-blue-600">3,240 / 4,000 XP</span>
          </div>
          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
            <div className="h-full bg-blue-600 rounded-full" style={{ width: `${xpPct}%` }} />
          </div>
        </div>

        {/* Stat chips */}
        <div className="grid grid-cols-4 gap-3 mt-4">
          {[
            { icon: <Star size={15} className="text-amber-500" />, value: "Level 7", label: "Current rank" },
            { icon: <Zap size={15} className="text-orange-500" />, value: "14 days", label: "Revision streak" },
            { icon: <CheckCircle size={15} className="text-blue-600" />, value: "72 quizzes", label: "Total completed" },
            { icon: <TrendingUp size={15} className="text-emerald-600" />, value: "+11%", label: "Avg this month" },
          ].map((c) => (
            <div key={c.label} className="bg-slate-50 border border-slate-100 rounded-lg p-3 overflow-hidden">
              <div className="mb-1.5">{c.icon}</div>
              <div className="text-base font-medium text-slate-800">{c.value}</div>
              <div className="text-xs text-slate-400 mt-0.5">{c.label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Body grid */}
      <div className="grid grid-cols-[1fr_280px] gap-4 items-start">
        {/* Left */}
        <div>
          {/* Matrix */}
          <Card title="Topic mastery matrix — NSW Syllabus" action="Full syllabus">
            <p className="text-xs font-medium text-slate-300 uppercase tracking-wide mb-3">Year 9 Mathematics Advanced</p>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse" style={{ minWidth: 480 }}>
                <thead>
                  <tr>
                    <th className="text-left pb-2 pr-3 text-xs font-medium text-slate-400 min-w-[140px]">Topic</th>
                    {COLUMNS.map((c) => (
                      <th key={c} className="text-center pb-2 px-1 text-xs font-medium text-slate-400 whitespace-nowrap">{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {MASTERY_TOPICS.map((row) => (
                    <tr key={row.label}>
                      <td className="text-xs font-medium text-slate-600 py-1 pr-3 whitespace-nowrap">{row.label}</td>
                      {row.scores.map((score, ci) => (
                        <td key={ci} className="py-1 px-1">
                          <div className={`w-full h-7 rounded-md flex items-center justify-center min-w-[44px] ${CELL_STYLES[score] || CELL_STYLES[0]}`}>
                            <div className={`w-1.5 h-1.5 rounded-full ${DOT_STYLES[score] || DOT_STYLES[0]}`} />
                          </div>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex gap-4 flex-wrap mt-3">
              {[
                { label: "Not yet", style: "bg-slate-100 border border-slate-200" },
                { label: "Basic",   style: "bg-blue-100 border border-blue-200" },
                { label: "Learning",style: "bg-blue-300 border border-blue-400" },
                { label: "Mastered",style: "bg-blue-600" },
              ].map((l) => (
                <div key={l.label} className="flex items-center gap-1.5 text-xs text-slate-400">
                  <div className={`w-3 h-3 rounded-sm ${l.style}`} />
                  {l.label}
                </div>
              ))}
            </div>
          </Card>

          {/* Log */}
          <Card title="Interaction log" action="Export">
            <div className="divide-y divide-slate-50">
              {LOG.map((e, i) => (
                <div key={i} className="flex gap-3 py-3 first:pt-0 last:pb-0 items-start">
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 ${e.iconBg}`}>
                    {e.type === "quiz"   && <CheckCircle size={14} className={e.iconColor} />}
                    {e.type === "streak" && <Zap         size={14} className={e.iconColor} />}
                    {e.type === "note"   && <Edit3       size={14} className={e.iconColor} />}
                    {e.type === "upload" && <FileText    size={14} className={e.iconColor} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2 flex-wrap">
                      <span className="text-sm font-medium text-slate-800">{e.title}</span>
                      <span className="text-xs text-slate-300 whitespace-nowrap flex-shrink-0">{e.time}</span>
                    </div>
                    <div className="flex items-start justify-between gap-2 mt-1 flex-wrap">
                      <p className="text-xs text-slate-500 leading-relaxed flex-1 min-w-0">{e.desc}</p>
                      {e.badge && <span className={`text-xs font-medium px-2 py-0.5 rounded-full flex-shrink-0 ${e.badgeStyle}`}>{e.badge}</span>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>

        {/* Right */}
        <div>
          {studentId && (
            <div className="mb-4">
              <InventoryPanel
                studentId={studentId}
                mmr={mmr}
                currentRank={currentRank}
                earnedAchievementIds={earnedAchievementIds}
              />
            </div>
          )}

          {/* Topic bars */}
          <Card title="Topic performance" action="All">
            {TOPIC_BARS.map((b) => (
              <div key={b.label} className="flex items-center gap-2 mb-2.5 last:mb-0">
                <div className="text-xs text-slate-500 w-24 flex-shrink-0 truncate">{b.label}</div>
                <div className="flex-1 min-w-0 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div className={`h-full rounded-full ${b.color}`} style={{ width: `${b.pct}%` }} />
                </div>
                <div className="text-xs font-medium text-slate-700 w-8 text-right flex-shrink-0">{b.pct}%</div>
              </div>
            ))}
          </Card>

          {/* Badges */}
          <Card title="Badges earned" action="7 of 24">
            <div className="grid grid-cols-4 gap-3">
              {BADGES.map((b) => (
                <div key={b.label} className="flex flex-col items-center gap-1.5">
                  <div className={`w-10 h-10 rounded-xl ${b.bg} flex items-center justify-center`}>
                    <Star size={18} className={b.iconColor} />
                  </div>
                  <div className="text-[10px] text-slate-400 text-center leading-tight">{b.label}</div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
