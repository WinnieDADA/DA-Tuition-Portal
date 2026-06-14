import { useState, useEffect } from "react";
import { supabase } from "./supabaseClient";
import {
  User, TrendingUp, CheckCircle, Target, Flame,
  BookOpen, LogOut, RefreshCw, AlertTriangle, XCircle,
} from "lucide-react";
import { InlineMath } from "react-katex";

/** Normalise double-escaped backslashes stored in the DB (\\frac → \frac for KaTeX). */
// ── Helpers ───────────────────────────────────────────────────────────────────
function calcStreak(results) {
  if (!results.length) return 0;
  const dateStrs = new Set(results.map(r => new Date(r.created_at).toLocaleDateString("en-AU")));
  let d = new Date();
  if (!dateStrs.has(d.toLocaleDateString("en-AU"))) d.setDate(d.getDate() - 1);
  let streak = 0;
  while (dateStrs.has(d.toLocaleDateString("en-AU"))) {
    streak++; d.setDate(d.getDate() - 1); if (streak > 365) break;
  }
  return streak;
}

function weeklyAccuracy(results) {
  if (results.length < 2) return [];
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
    .map(([w, d]) => ({ label: `Wk ${w}`, pct: Math.round(d.c / d.t * 100) }))
    .slice(-8);
}

// ── Stat card ─────────────────────────────────────────────────────────────────
function Stat({ label, value, sub, color = "blue" }) {
  const colors = {
    blue:   "bg-blue-50   border-blue-100   text-blue-600",
    green:  "bg-emerald-50 border-emerald-100 text-emerald-600",
    amber:  "bg-amber-50  border-amber-100  text-amber-600",
    rose:   "bg-rose-50   border-rose-100   text-rose-600",
    slate:  "bg-slate-100 border-slate-200  text-slate-500",
  };
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
      <p className={`text-2xl font-black ${colors[color]?.split(" ")[2] || "text-slate-900"}`}>{value}</p>
      <p className="text-sm font-bold text-slate-700 mt-0.5">{label}</p>
      {sub && <p className="text-xs text-slate-400 font-medium mt-0.5">{sub}</p>}
    </div>
  );
}

// ── Mini bar chart for weekly accuracy ───────────────────────────────────────
function WeeklyChart({ data }) {
  if (!data || data.length < 2) {
    return (
      <div className="flex items-center justify-center h-24 text-sm text-slate-400 font-medium">
        Not enough data yet — more practice needed!
      </div>
    );
  }
  const max = 100;
  return (
    <div className="flex items-end gap-2 h-24">
      {data.map((d, i) => {
        const h = Math.round((d.pct / max) * 88);
        const color = d.pct >= 70 ? "bg-emerald-400" : d.pct >= 50 ? "bg-amber-400" : "bg-rose-400";
        return (
          <div key={i} className="flex-1 flex flex-col items-center gap-1">
            <span className="text-[10px] font-bold text-slate-500">{d.pct}%</span>
            <div className="w-full flex items-end justify-center" style={{ height: 64 }}>
              <div className={`w-full rounded-t-lg ${color}`} style={{ height: h || 3 }} />
            </div>
            <span className="text-[9px] text-slate-400 font-medium">{d.label}</span>
          </div>
        );
      })}
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
export default function ParentDashboard({ studentId, onLogout }) {
  const [profile,      setProfile]      = useState(null);
  const [results,      setResults]      = useState([]);
  const [classRecords, setClassRecords] = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [refreshing,   setRefreshing]   = useState(false);

  useEffect(() => { load(); }, [studentId]); // eslint-disable-line

  async function load(isRefresh = false) {
    if (isRefresh) setRefreshing(true); else setLoading(true);
    const [{ data: p }, { data: r }, { data: cr }] = await Promise.all([
      supabase.from("profiles").select("*").eq("student_id", studentId).single(),
      supabase.from("student_results").select("*").eq("student_id", studentId).order("created_at"),
      supabase.from("class_records").select("*").eq("student_id", studentId).order("date", { ascending: false }),
    ]);
    setProfile(p);
    setResults(r || []);
    setClassRecords(cr || []);
    if (isRefresh) setRefreshing(false); else setLoading(false);
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen text-slate-400 font-medium">
        Loading…
      </div>
    );
  }

  // ── Derived stats ─────────────────────────────────────────────────────────
  const totalQ       = results.reduce((a, r) => a + (r.total || 1), 0);
  const totalCorrect = results.reduce((a, r) => a + (r.score || 0), 0);
  const accuracy     = totalQ > 0 ? Math.round(totalCorrect / totalQ * 100) : null;
  const streak       = calcStreak(results);
  const weeklyData   = weeklyAccuracy(results);

  const presentCount   = classRecords.filter(r => r.present).length;
  const attendanceRate = classRecords.length > 0 ? Math.round(presentCount / classRecords.length * 100) : null;
  const lastSession    = classRecords[0]; // most recent, sorted desc

  // Homework rate (last 10 sessions)
  const recentCR = classRecords.slice(0, 10);
  const hwRecords = recentCR.filter(r => r.hw_status);
  const hwRate = hwRecords.length > 0
    ? Math.round(hwRecords.filter(r => r.hw_status === "good" || r.hw_status === "attempted").length / hwRecords.length * 100)
    : null;

  // Subtopics (top 6 by attempt count, min 3 attempts)
  const subStats = {};
  results.forEach(r => {
    if (!r.subtopic) return;
    if (!subStats[r.subtopic]) subStats[r.subtopic] = { topic: r.topic || "", c: 0, t: 0 };
    subStats[r.subtopic].c += r.score || 0;
    subStats[r.subtopic].t += r.total || 1;
  });
  const topicList = Object.entries(subStats)
    .map(([sub, s]) => ({ sub, topic: s.topic, pct: Math.round(s.c / s.t * 100), total: s.t }))
    .filter(t => t.total >= 3)
    .sort((a, b) => b.total - a.total)
    .slice(0, 8);

  const weakTopics = topicList.filter(t => t.pct < 60);

  // Last 8 attendance entries (oldest → newest for display)
  const attendanceStrip = [...classRecords].slice(0, 8).reverse();

  return (
    <div className="min-h-screen bg-slate-50">

      {/* Header */}
      <div className="bg-white border-b border-slate-200 px-5 py-4 sticky top-0 z-10 shadow-sm">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-blue-600 rounded-xl flex items-center justify-center text-white text-base font-black shrink-0">📐</div>
            <div>
              <p className="font-black text-slate-900 text-base leading-tight">
                {profile?.full_name ?? "Student"}
              </p>
              <p className="text-xs text-slate-400 font-medium">
                {[profile?.year_group, profile?.school, profile?.session_time].filter(Boolean).join(" · ")}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => load(true)}
              disabled={refreshing}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-all disabled:opacity-50"
            >
              <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} /> Refresh
            </button>
            <button
              onClick={onLogout}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all"
            >
              <LogOut size={13} /> Sign out
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-3xl mx-auto p-5 space-y-5 pb-12">

        {/* Key stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat
            label="Questions done"
            value={totalQ > 0 ? totalQ.toLocaleString() : "—"}
            color="blue"
          />
          <Stat
            label="Overall accuracy"
            value={accuracy !== null ? `${accuracy}%` : "—"}
            color={accuracy === null ? "slate" : accuracy >= 70 ? "green" : accuracy >= 50 ? "amber" : "rose"}
            sub={accuracy !== null ? (accuracy >= 70 ? "On track" : accuracy >= 50 ? "Needs focus" : "Needs support") : undefined}
          />
          <Stat
            label="Attendance"
            value={attendanceRate !== null ? `${attendanceRate}%` : "—"}
            color={attendanceRate === null ? "slate" : attendanceRate >= 85 ? "green" : attendanceRate >= 70 ? "amber" : "rose"}
            sub={classRecords.length > 0 ? `${classRecords.length} session${classRecords.length !== 1 ? "s" : ""} recorded` : undefined}
          />
          <Stat
            label="Homework"
            value={hwRate !== null ? `${hwRate}%` : "—"}
            color={hwRate === null ? "slate" : hwRate >= 80 ? "green" : hwRate >= 60 ? "amber" : "rose"}
            sub={hwRate !== null ? "completion rate" : "No records yet"}
          />
        </div>

        {/* Streak */}
        {streak >= 2 && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl px-5 py-4 flex items-center gap-3">
            <Flame size={20} className="text-amber-500 shrink-0" />
            <div>
              <p className="font-black text-amber-900 text-sm">{streak}-day study streak! 🔥</p>
              <p className="text-xs text-amber-700 font-medium mt-0.5">
                {profile?.full_name?.split(" ")[0]} has practised online {streak} days in a row.
              </p>
            </div>
          </div>
        )}

        {/* Weak areas alert */}
        {weakTopics.length > 0 && (
          <div className="bg-rose-50 border border-rose-200 rounded-2xl px-5 py-4">
            <div className="flex items-center gap-2 mb-2">
              <AlertTriangle size={15} className="text-rose-500 shrink-0" />
              <p className="font-black text-rose-900 text-sm">Topics needing extra attention</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {weakTopics.map(t => (
                <span key={t.sub} className="text-xs font-bold px-2.5 py-1 rounded-full bg-rose-100 border border-rose-200 text-rose-700">
                  {t.sub} — {t.pct}%
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Weekly accuracy chart */}
        {weeklyData.length >= 2 && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
            <div className="flex items-center gap-2 mb-4">
              <TrendingUp size={15} className="text-blue-500" />
              <h2 className="font-black text-slate-900 text-sm">Weekly accuracy</h2>
              <span className="ml-auto text-xs text-slate-400 font-medium">% correct per week</span>
            </div>
            <WeeklyChart data={weeklyData} />
          </div>
        )}

        {/* Topics practised */}
        {topicList.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
            <div className="flex items-center gap-2 mb-4">
              <BookOpen size={15} className="text-purple-500" />
              <h2 className="font-black text-slate-900 text-sm">Topics practised</h2>
              <span className="ml-auto text-xs text-slate-400 font-medium">{topicList.length} subtopics</span>
            </div>
            <div className="space-y-3">
              {topicList.map(t => (
                <div key={t.sub}>
                  <div className="flex items-center justify-between mb-1">
                    <div className="min-w-0 flex-1">
                      <span className="text-sm font-bold text-slate-800 truncate block">{t.sub}</span>
                      {t.topic && <span className="text-[10px] text-slate-400 font-medium">{t.topic}</span>}
                    </div>
                    <span className={`text-sm font-black ml-3 shrink-0 ${
                      t.pct >= 70 ? "text-emerald-600" : t.pct >= 50 ? "text-amber-600" : "text-rose-600"
                    }`}>{t.pct}%</span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${t.pct >= 70 ? "bg-emerald-400" : t.pct >= 50 ? "bg-amber-400" : "bg-rose-400"}`}
                      style={{ width: `${t.pct}%` }}
                    />
                  </div>
                  <p className="text-[10px] text-slate-400 font-medium mt-0.5">{t.total} questions attempted</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Attendance record */}
        {attendanceStrip.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
            <div className="flex items-center gap-2 mb-4">
              <CheckCircle size={15} className="text-emerald-500" />
              <h2 className="font-black text-slate-900 text-sm">Recent attendance</h2>
              {lastSession && (
                <span className="ml-auto text-xs text-slate-400 font-medium">
                  Last session: {new Date(lastSession.date + "T00:00:00").toLocaleDateString("en-AU", { day: "numeric", month: "short" })}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {attendanceStrip.map((r, i) => {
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
                    className={`flex flex-col items-center gap-0.5 px-3 py-2 rounded-xl border text-xs font-black select-none ${bg}`}>
                    <span className="text-base leading-none">{icon}</span>
                    <span className="text-[10px] font-bold opacity-70">{label}</span>
                  </div>
                );
              })}
            </div>
            {/* Legend */}
            <div className="flex flex-wrap gap-3 mt-4 pt-3 border-t border-slate-100">
              {[
                { bg: "bg-emerald-100 border-emerald-200", label: "Present · HW done" },
                { bg: "bg-amber-100 border-amber-200",     label: "Present · HW attempted" },
                { bg: "bg-orange-100 border-orange-200",   label: "Present · HW not done" },
                { bg: "bg-rose-100 border-rose-200",       label: "Absent" },
              ].map(({ bg, label }) => (
                <div key={label} className="flex items-center gap-1.5">
                  <div className={`w-3 h-3 rounded border ${bg}`} />
                  <span className="text-[10px] text-slate-400 font-medium">{label}</span>
                </div>
              ))}
            </div>
          </div>
        )}


        {/* Tutor notes (read-only) */}
        {profile?.notes && (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
            <div className="flex items-center gap-2 mb-3">
              <Target size={15} className="text-blue-500" />
              <h2 className="font-black text-slate-900 text-sm">Notes from tutor</h2>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">{profile.notes}</p>
          </div>
        )}

        {/* Empty state */}
        {totalQ === 0 && classRecords.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <User size={40} className="text-slate-200 mb-4" />
            <p className="font-black text-slate-500 text-base">No activity yet</p>
            <p className="text-sm text-slate-400 mt-1 max-w-xs">
              Once {profile?.full_name?.split(" ")[0] ?? "your child"} starts practising and attending sessions, their progress will appear here.
            </p>
          </div>
        )}

        <p className="text-center text-[11px] text-slate-300 font-medium">
          Data refreshes when you reload · All times in Australian Eastern time
        </p>
      </div>
    </div>
  );
}
