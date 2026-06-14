import { useState, useEffect, useCallback } from "react";
import { supabase } from "./supabaseClient";
import { Users, TrendingUp, AlertTriangle, Activity } from "lucide-react";
import {
  ResponsiveContainer, LineChart, Line,
  BarChart, Bar, Cell, LabelList,
  XAxis, YAxis, CartesianGrid, Tooltip,
  PieChart, Pie, Legend,
} from "recharts";
import QueryState from "./QueryState";
import { tokens } from "./ui/theme";

// ─── palette ──────────────────────────────────────────────────────────────────
const C = {
  blue:    "#3b82f6",
  emerald: "#10b981",
  amber:   "#f59e0b",
  red:     "#ef4444",
  violet:  "#8b5cf6",
  slate:   "#94a3b8",
  teal:    "#14b8a6",
  orange:  "#f97316",
  pink:    "#ec4899",
  navy:    "#26324A",
};
const DONUT_PALETTE = [C.blue, C.violet, C.emerald, C.amber, C.red, C.teal, C.orange, C.pink];

// ─── helpers ──────────────────────────────────────────────────────────────────
function pct(c, t) { return t > 0 ? Math.round(c / t * 100) : null; }

function money(value) {
  return `$${Math.round(Number(value) || 0).toLocaleString("en-AU")}`;
}

function monthBounds(offsetMonths = 0) {
  const d = new Date();
  const s = new Date(d.getFullYear(), d.getMonth() + offsetMonths, 1);
  const e = new Date(d.getFullYear(), d.getMonth() + offsetMonths + 1, 0, 23, 59, 59);
  return {
    start: s, end: e,
    startISO: s.toISOString().slice(0, 10),
    endISO:   e.toISOString().slice(0, 10),
  };
}

function parseHours(sessionTime) {
  if (!sessionTime) return 2;
  const m = sessionTime.match(/(\d+(?::\d+)?)\s*-\s*(\d+(?::\d+)?)/);
  if (!m) return 2;
  const toH = s => { const [h, mm = "0"] = s.split(":"); return +h + +mm / 60; };
  return Math.max(0, toH(m[2]) - toH(m[1])) || 2;
}

function yearRank(yearGroup) {
  const match = String(yearGroup || "").match(/\d+/);
  return match ? Number(match[0]) : 999;
}

function getEnrolmentWeeks(profiles) {
  const now = new Date();
  const dow = now.getDay();
  const monday = new Date(now);
  monday.setDate(monday.getDate() - (dow === 0 ? 6 : dow - 1));
  monday.setHours(0, 0, 0, 0);

  return Array.from({ length: 12 }, (_, i) => {
    const ws = new Date(monday);
    ws.setDate(ws.getDate() - (11 - i) * 7);
    const we = new Date(ws);
    we.setDate(we.getDate() + 6);
    we.setHours(23, 59, 59, 999);

    const count = profiles.filter(p => {
      const created  = new Date(p.created_at);
      const archived = p.archived_at ? new Date(p.archived_at) : null;
      return created <= we && (!archived || archived > ws);
    }).length;

    return {
      label: ws.toLocaleDateString("en-AU", { day: "numeric", month: "short" }),
      count,
    };
  });
}

// ─── shared UI ────────────────────────────────────────────────────────────────
function MiniBar({ value, max, color = "bg-blue-500" }) {
  const w = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
      <div className={`h-full ${color} rounded-full transition-all`} style={{ width: `${w}%` }} />
    </div>
  );
}

function SectionCard({ title, description, children, action }) {
  return (
    <div className={tokens.card}>
      <div className="px-6 py-4 border-b border-slate-100 flex items-start justify-between gap-4">
        <div>
          <h2 className="font-black text-slate-900 text-base">{title}</h2>
          {description && <p className="text-xs text-slate-400 mt-0.5">{description}</p>}
        </div>
        {action}
      </div>
      <div className="p-6">{children}</div>
    </div>
  );
}

function ChartTip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-sm px-3 py-2 text-xs">
      <p className="font-bold text-slate-500 mb-1">{label}</p>
      {payload.map(p => (
        <p key={p.dataKey} style={{ color: p.color }} className="font-black">
          {p.value} {p.name}
        </p>
      ))}
    </div>
  );
}

function PieTip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const item = payload[0]?.payload;
  if (!item) return null;
  return (
    <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 rounded-xl shadow-sm px-3 py-2 text-xs">
      <p className="font-black text-slate-900 dark:text-slate-100">{item.name}</p>
      <p className="font-semibold text-slate-500 dark:text-slate-300">
        {item.value} students{item.percent !== null ? ` (${item.percent}%)` : ""}
      </p>
    </div>
  );
}

// ─── component ────────────────────────────────────────────────────────────────
export default function AdminAnalytics({ onNavigate, onNavigateToClass, onViewStudent }) {
  // ── existing state ──────────────────────────────────────────────────────────
  const [tutorStats,     setTutorStats]     = useState({});
  const [platformTopics, setPlatformTopics] = useState([]);
  const [totals,         setTotals]         = useState({ students: 0, questions: 0, accuracy: null });
  const [loading,        setLoading]        = useState(true);
  const [error,          setError]          = useState(null);

  // ── chart 1 ─────────────────────────────────────────────────────────────────
  const [enrolmentWeeks, setEnrolmentWeeks] = useState([]);

  // ── chart 2 ─────────────────────────────────────────────────────────────────
  const [classAtt, setClassAtt] = useState([]);

  // ── chart 3 ─────────────────────────────────────────────────────────────────
  const [studentAtt,  setStudentAtt]  = useState([]);
  const [attSort,     setAttSort]     = useState({ col: "consecutive", dir: "desc" });

  // ── chart 4 ─────────────────────────────────────────────────────────────────
  const [revenue, setRevenue] = useState({ thisMonth: 0, lastMonth: 0, byTutor: [] });

  // ── chart 5 ─────────────────────────────────────────────────────────────────
  const [coverRange, setCoverRange] = useState("month");
  const [coverData,  setCoverData]  = useState({ absent: [], covering: [] });

  // ── chart 6 ─────────────────────────────────────────────────────────────────
  const [breakdown, setBreakdown] = useState({ yearGroup: [], level: [] });
  const [topicBreakdown, setTopicBreakdown] = useState([]);

  // ── existing fetch ──────────────────────────────────────────────────────────
  const fetchAll = useCallback(async (opts = {}) => {
    const silent = opts?.silent === true;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const [
        { data: staffData,   error: sErr },
        { data: profileData, error: pErr },
        { data: resultsData, error: rErr },
      ] = await Promise.all([
        supabase.from("staff_roles").select("id, full_name, email").eq("role", "teacher"),
        supabase.from("profiles").select("student_id, tutor_id, year_group, level").is("archived_at", null),
        supabase.from("student_results").select("student_id, subtopic, topic, score, total, created_at").gte("created_at", `${new Date().getFullYear()}-01-01`),
      ]);
      if (sErr) throw sErr; if (pErr) throw pErr; if (rErr) throw rErr;

      const staff    = staffData   || [];
      const profiles = profileData || [];
      const results  = resultsData || [];
      const profileByStudent = {};
      profiles.forEach(p => { profileByStudent[p.student_id] = p; });

      const studentTutor = {};
      profiles.forEach(p => { if (p.tutor_id) studentTutor[p.student_id] = p.tutor_id; });

      const stats = {};
      staff.forEach(t => { stats[t.id] = { id: t.id, name: t.full_name || t.email || t.id.slice(0, 8), studentCount: 0, totalQ: 0, correct: 0 }; });
      stats["__unassigned"] = { id: "__unassigned", name: "Unassigned", studentCount: 0, totalQ: 0, correct: 0 };

      profiles.forEach(p => {
        const key = p.tutor_id || "__unassigned";
        if (stats[key]) stats[key].studentCount++;
        else stats[key] = { id: key, name: "Unassigned", studentCount: 1, totalQ: 0, correct: 0 };
      });
      results.forEach(r => {
        const tid = studentTutor[r.student_id] || "__unassigned";
        if (!stats[tid]) stats[tid] = { id: tid, name: "Unassigned", studentCount: 0, totalQ: 0, correct: 0 };
        stats[tid].totalQ  += r.total || 1;
        stats[tid].correct += r.score || 0;
      });

      const subStats = {};
      results.forEach(r => {
        if (!r.subtopic) return;
        if (!subStats[r.subtopic]) subStats[r.subtopic] = { subtopic: r.subtopic, topic: r.topic || "—", correct: 0, total: 0 };
        subStats[r.subtopic].correct += r.score || 0;
        subStats[r.subtopic].total   += r.total || 1;
      });
      const topicList = Object.values(subStats)
        .filter(s => s.total >= 5)
        .map(s => ({ ...s, accuracy: pct(s.correct, s.total) }))
        .sort((a, b) => a.accuracy - b.accuracy);

      const countBy = key => {
        const counts = {};
        profiles.forEach(p => {
          const value = p[key] || "Unknown";
          counts[value] = (counts[value] ?? 0) + 1;
        });
        return Object.entries(counts)
          .map(([name, value]) => ({ name, value }))
          .sort((a, b) => b.value - a.value);
      };

      const yearLevelGroups = {};
      profiles.forEach(p => {
        const yearGroup = p.year_group || "Unknown year";
        const level = p.level || "Unknown level";
        const key = `${yearGroup}|||${level}`;
        if (!yearLevelGroups[key]) {
          yearLevelGroups[key] = { key, yearGroup, level, studentIds: new Set(), topics: {} };
        }
        yearLevelGroups[key].studentIds.add(p.student_id);
      });

      results.forEach(r => {
        const profile = profileByStudent[r.student_id];
        if (!profile) return;
        const yearGroup = profile.year_group || "Unknown year";
        const level = profile.level || "Unknown level";
        const key = `${yearGroup}|||${level}`;
        const topic = r.topic || r.subtopic || "Unknown topic";
        if (!yearLevelGroups[key]) {
          yearLevelGroups[key] = { key, yearGroup, level, studentIds: new Set([r.student_id]), topics: {} };
        }
        if (!yearLevelGroups[key].topics[topic]) {
          yearLevelGroups[key].topics[topic] = { topic, correct: 0, total: 0 };
        }
        yearLevelGroups[key].topics[topic].correct += r.score || 0;
        yearLevelGroups[key].topics[topic].total += r.total || 1;
      });

      const topicRows = Object.values(yearLevelGroups)
        .map(group => {
          const topics = Object.values(group.topics)
            .filter(t => t.total >= 5)
            .map(t => ({ ...t, accuracy: pct(t.correct, t.total) }))
            .sort((a, b) => a.accuracy - b.accuracy);
          return {
            key: group.key,
            yearGroup: group.yearGroup,
            level: group.level,
            students: group.studentIds.size,
            weakest: topics.slice(0, 3),
            strongest: topics.slice(-3).reverse(),
          };
        })
        .sort((a, b) => yearRank(a.yearGroup) - yearRank(b.yearGroup) || a.level.localeCompare(b.level));

      const totalQ = results.reduce((a, r) => a + (r.total || 1), 0);
      const totalC = results.reduce((a, r) => a + (r.score  || 0), 0);
      setTutorStats(stats);
      setPlatformTopics(topicList);
      setBreakdown({ yearGroup: countBy("year_group"), level: countBy("level") });
      setTopicBreakdown(topicRows);
      setTotals({ students: profiles.length, questions: totalQ, accuracy: pct(totalC, totalQ) });
    } catch (err) {
      console.error("AdminAnalytics load failed:", err);
      setError(err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  useEffect(() => {
    const refreshProfiles = () => {
      fetchAll({ silent: true });
      supabase.from("profiles").select("student_id, created_at, archived_at")
        .then(({ data }) => { if (data) setEnrolmentWeeks(getEnrolmentWeeks(data)); });
    };

    const channel = supabase
      .channel("admin-analytics-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, refreshProfiles)
      .on("postgres_changes", { event: "*", schema: "public", table: "student_results" }, () => fetchAll({ silent: true }))
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchAll]);

  // ── chart 1: enrolment over time ────────────────────────────────────────────
  useEffect(() => {
    supabase.from("profiles").select("student_id, created_at, archived_at")
      .then(({ data }) => { if (data) setEnrolmentWeeks(getEnrolmentWeeks(data)); });
  }, []);

  // ── chart 3: attendance rate by student ─────────────────────────────────────
  useEffect(() => {
    async function load() {
      const mb = monthBounds(0);
      const [{ data: recs }, { data: profiles }] = await Promise.all([
        supabase.from("class_records").select("student_id, present, date").gte("date", `${new Date().getFullYear()}-01-01`).order("date", { ascending: false }),
        supabase.from("profiles").select("student_id, full_name, year_group, session_time").is("archived_at", null),
      ]);
      if (!recs || !profiles) return;

      const byStudent = {};
      recs.forEach(r => {
        if (!byStudent[r.student_id]) byStudent[r.student_id] = [];
        byStudent[r.student_id].push(r);
      });

      const rows = profiles.map(p => {
        const all   = byStudent[p.student_id] || [];
        const month = all.filter(r => r.date >= mb.startISO && r.date <= mb.endISO);
        let consecutive = 0;
        for (const r of all) { if (r.present === false) consecutive++; else break; }
        return {
          ...p,
          rateAll:     pct(all.filter(r => r.present === true).length,   all.length)   ?? 0,
          rateMonth:   pct(month.filter(r => r.present === true).length, month.length) ?? null,
          consecutive,
          totalRecs:   all.length,
        };
      }).filter(s => s.totalRecs > 0);

      setStudentAtt(rows);
    }
    load();
  }, []);

  // ── chart 6: subject and level breakdown ─────────────────────────────────────
  useEffect(() => {
    supabase.from("profiles").select("year_group, level").is("archived_at", null)
      .then(({ data }) => {
        if (!data) return;
        const countBy = key => {
          const m = {};
          data.forEach(p => { const v = p[key] || "Unknown"; m[v] = (m[v] ?? 0) + 1; });
          return Object.entries(m).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
        };
        setBreakdown({ yearGroup: countBy("year_group"), level: countBy("level") });
      });
  }, []);

  // ── chart 5: cover patterns ──────────────────────────────────────────────────
  useEffect(() => {
    async function load() {
      let fromDate = null;
      if (coverRange === "month")  fromDate = monthBounds(0).startISO;
      if (coverRange === "3month") fromDate = monthBounds(-2).startISO;

      let jobsQ = supabase.from("cover_jobs").select("id, absent_tutor_id, cover_date");
      if (fromDate) jobsQ = jobsQ.gte("cover_date", fromDate);

      const [{ data: jobs }, { data: tutors }] = await Promise.all([
        jobsQ,
        supabase.from("staff_roles").select("id, full_name, email").eq("role", "teacher"),
      ]);
      if (!jobs || !tutors) return;

      const tutorMap = {};
      tutors.forEach(t => { tutorMap[t.id] = t.full_name || t.email || t.id.slice(0, 8); });

      const absentCount = {};
      jobs.forEach(j => {
        const n = tutorMap[j.absent_tutor_id] ?? "Unknown";
        absentCount[n] = (absentCount[n] ?? 0) + 1;
      });

      const jobIds = jobs.map(j => j.id);
      let coveringCount = {};
      if (jobIds.length > 0) {
        const { data: cands } = await supabase
          .from("cover_job_candidates")
          .select("tutor_id")
          .in("job_id", jobIds)
          .eq("status", "approved");
        (cands || []).forEach(c => {
          const n = tutorMap[c.tutor_id] ?? "Unknown";
          coveringCount[n] = (coveringCount[n] ?? 0) + 1;
        });
      }

      const rank = obj => Object.entries(obj)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8);

      setCoverData({ absent: rank(absentCount), covering: rank(coveringCount) });
    }
    load();
  }, [coverRange]);

  // ── chart 4: revenue this month vs last month ────────────────────────────────
  useEffect(() => {
    async function load() {
      const mb0 = monthBounds(0);
      const mb1 = monthBounds(-1);
      const [{ data: recs }, { data: stuProfiles }, { data: tutors }, { data: rates }] = await Promise.all([
        supabase.from("class_records").select("student_id, tutor_id, present, date, session_time")
          .gte("date", mb1.startISO).lte("date", mb0.endISO),
        supabase.from("profiles").select("student_id, year_group"),
        supabase.from("staff_roles").select("id, full_name, email").eq("role", "teacher"),
        supabase.from("tuition_rates").select("year_group, rate_per_hour"),
      ]);
      if (!recs) return;

      const rateMap = {};
      (rates || []).forEach(r => { rateMap[r.year_group] = Number(r.rate_per_hour); });
      const ygMap = {};
      (stuProfiles || []).forEach(p => { ygMap[p.student_id] = p.year_group; });
      const tutorMap = {};
      (tutors || []).forEach(t => { tutorMap[t.id] = t.full_name || t.email || t.id.slice(0, 8); });

      const present = recs.filter(r => r.present === true);
      const pay = r => parseHours(r.session_time) * (rateMap[ygMap[r.student_id]] ?? 0);

      const thisMonth = present.filter(r => r.date >= mb0.startISO && r.date <= mb0.endISO);
      const lastMonth = present.filter(r => r.date >= mb1.startISO && r.date <= mb1.endISO);

      const byTutor = {};
      thisMonth.forEach(r => {
        const name = tutorMap[r.tutor_id] ?? "Unknown";
        byTutor[name] = (byTutor[name] ?? 0) + pay(r);
      });

      setRevenue({
        thisMonth: thisMonth.reduce((s, r) => s + pay(r), 0),
        lastMonth: lastMonth.reduce((s, r) => s + pay(r), 0),
        byTutor:   Object.entries(byTutor).map(([name, total]) => ({ name, total: Math.round(total) }))
                     .sort((a, b) => b.total - a.total),
      });
    }
    load();
  }, []);

  // ── chart 2: attendance rate by class ────────────────────────────────────────
  useEffect(() => {
    supabase.from("class_records").select("session_time, student_id, present, date")
      .gte("date", `${new Date().getFullYear()}-01-01`)
      .then(({ data: recs }) => {
        if (!recs) return;
        const mb = monthBounds(0);
        const grouped = {};
        recs.forEach(r => {
          if (!r.session_time) return;
          if (!grouped[r.session_time]) grouped[r.session_time] = { all: [], month: [] };
          grouped[r.session_time].all.push(r);
          if (r.date >= mb.startISO && r.date <= mb.endISO)
            grouped[r.session_time].month.push(r);
        });
        const rows = Object.entries(grouped).map(([st, { all, month }]) => {
          const students   = [...new Set(all.map(r => r.student_id))];
          const classSize  = students.length;
          const rate       = pct(all.filter(r => r.present === true).length, all.length) ?? 0;
          let flag = null;
          if (classSize >= 8 && rate < 70) {
            flag = "red";
          } else if (classSize >= 3 && classSize < 8) {
            const absences = {};
            month.forEach(r => { if (!r.present) absences[r.student_id] = (absences[r.student_id] || 0) + 1; });
            if (Object.values(absences).some(n => n >= 2)) flag = "amber";
          }
          return { sessionTime: st, classSize, rate, flag };
        }).sort((a, b) => a.rate - b.rate);
        setClassAtt(rows);
      });
  }, []);

  // ── render ───────────────────────────────────────────────────────────────────
  if (loading || error) return <QueryState loading={loading} error={error} onRetry={fetchAll} minHeight="50vh" />;

  const statList    = Object.values(tutorStats).filter(s => s.id !== "__unassigned" || s.studentCount > 0);
  const maxStudents = Math.max(...statList.map(s => s.studentCount), 1);
  const maxQ        = Math.max(...statList.map(s => s.totalQ), 1);
  const struggling  = platformTopics.filter(t => t.accuracy !== null && t.accuracy < 60).slice(0, 8);
  const strong      = platformTopics.filter(t => t.accuracy !== null && t.accuracy >= 80).slice(-5).reverse();
  const renderTopicList = (items, tone) => (
    items.length === 0 ? (
      <p className="text-xs font-semibold text-slate-400 py-2">No topic data yet.</p>
    ) : items.map(item => (
      <div key={item.topic} className="flex items-start justify-between gap-3 py-2">
        <div className="min-w-0">
          <p className="text-sm font-bold text-slate-800 truncate">{item.topic}</p>
          <p className="text-xs text-slate-400">{item.total} attempts</p>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-1 text-xs font-black ${
          tone === "strong"
            ? "bg-emerald-50 text-emerald-700"
            : "bg-rose-50 text-rose-700"
        }`}>
          {item.accuracy}%
        </span>
      </div>
    ))
  );

  return (
    <div className="p-6 md:p-10 max-w-6xl mx-auto space-y-8">

      {/* header */}
      <div>
        <h1 className="font-cinzel font-semibold text-da-navy text-2xl md:text-3xl tracking-wide mb-1">
          Centre Analytics
        </h1>
        <p className="text-slate-500 text-sm">
          Enrolment, attendance, revenue, and operational health across the centre.
        </p>
      </div>

      {/* top-level stat cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          { label: "Total students",     value: totals.students,                                          icon: <Users size={20} />,     color: "text-blue-600 bg-blue-50"     },
          { label: "Questions answered",  value: totals.questions.toLocaleString(),                       icon: <Activity size={20} />,   color: "text-violet-600 bg-violet-50" },
          { label: "Overall accuracy",   value: totals.accuracy !== null ? `${totals.accuracy}%` : "—", icon: <TrendingUp size={20} />, color: "text-emerald-600 bg-emerald-50" },
        ].map(s => (
          <div key={s.label} className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex items-center gap-4 min-w-0">
            <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${s.color}`}>{s.icon}</div>
            <div className="min-w-0">
              <p className="text-2xl font-black text-slate-900">{s.value}</p>
              <p className="text-xs text-slate-400 font-medium leading-tight">{s.label}</p>
            </div>
          </div>
        ))}
      </div>

      {/* per-tutor + topic health */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100">
            <h2 className="font-black text-slate-900 text-base">Per-Tutor Overview</h2>
          </div>
          <div className="divide-y divide-slate-100">
            {statList.filter(s => s.id !== "__unassigned").length === 0 ? (
              <p className="text-slate-400 text-sm px-5 py-8 text-center">No active tutors yet.</p>
            ) : statList.filter(s => s.id !== "__unassigned").map(s => (
              <div key={s.id} className="px-5 py-4">
                <div className="flex items-center justify-between mb-2">
                  <p className="font-black text-slate-900 text-sm">{s.name}</p>
                  <div className="flex gap-3 text-xs font-bold text-slate-400">
                    <span>{s.studentCount} students</span>
                    <span>{pct(s.correct, s.totalQ) !== null ? `${pct(s.correct, s.totalQ)}%` : "—"}</span>
                  </div>
                </div>
                <MiniBar value={s.studentCount} max={maxStudents} color="bg-blue-400" />
                <div className="mt-1"><MiniBar value={s.totalQ} max={maxQ} color="bg-violet-300" /></div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center gap-2">
              <AlertTriangle size={15} className="text-rose-500" />
              <h2 className="font-black text-slate-900 text-sm">Platform-wide weak spots</h2>
              <span className="ml-auto text-xs text-slate-400">≥5 attempts, &lt;60%</span>
            </div>
            {struggling.length === 0
              ? <p className="text-slate-400 text-sm px-5 py-6 text-center">No struggling areas detected.</p>
              : <div className="divide-y divide-slate-50">
                  {struggling.map(s => (
                    <div key={s.subtopic} className="flex items-center justify-between px-5 py-3">
                      <div>
                        <p className="text-sm font-bold text-slate-800">{s.subtopic}</p>
                        <p className="text-xs text-slate-400">{s.topic} · {s.total} attempts</p>
                      </div>
                      <span className="font-black text-rose-600 text-sm">{s.accuracy}%</span>
                    </div>
                  ))}
                </div>
            }
          </div>
          {strong.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center gap-2">
                <TrendingUp size={15} className="text-emerald-500" />
                <h2 className="font-black text-slate-900 text-sm">Strongest topics</h2>
              </div>
              <div className="divide-y divide-slate-50">
                {strong.map(s => (
                  <div key={s.subtopic} className="flex items-center justify-between px-5 py-3">
                    <div>
                      <p className="text-sm font-bold text-slate-800">{s.subtopic}</p>
                      <p className="text-xs text-slate-400">{s.topic} · {s.total} attempts</p>
                    </div>
                    <span className="font-black text-emerald-600 text-sm">{s.accuracy}%</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {topicBreakdown.length > 0 && (
        <SectionCard
          title="Topic Breakdown by Year & Level"
          description="Strongest and weakest topics within each active student cohort."
        >
          <div className="divide-y divide-slate-100">
            {topicBreakdown.map(group => (
              <div key={group.key} className="py-5 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
                  <h3 className="font-black text-slate-900">
                    {group.yearGroup} <span className="text-slate-400 font-bold">/</span> {group.level}
                  </h3>
                  <p className="text-xs font-bold text-slate-400">
                    {group.students} {group.students === 1 ? "student" : "students"}
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
                  <div>
                    <p className="text-xs font-black uppercase tracking-wide text-emerald-700 mb-1">Strongest</p>
                    <div className="divide-y divide-slate-50">{renderTopicList(group.strongest, "strong")}</div>
                  </div>
                  <div>
                    <p className="text-xs font-black uppercase tracking-wide text-rose-700 mb-1">Weakest</p>
                    <div className="divide-y divide-slate-50">{renderTopicList(group.weakest, "weak")}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </SectionCard>
      )}

      {/* full topic table */}
      {platformTopics.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100">
            <h2 className="font-black text-slate-900 text-base">All Topics</h2>
            <p className="text-xs text-slate-400 mt-0.5">Sorted by accuracy ascending — weakest first</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100">
                  {["Subtopic", "Topic", "Attempts", "Accuracy"].map((h, i) => (
                    <th key={h} className={`text-xs font-black text-slate-400 uppercase tracking-wider px-5 py-3 ${i >= 2 ? "text-right" : "text-left"} ${i === 1 ? "hidden md:table-cell" : ""}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {platformTopics.map(s => (
                  <tr key={s.subtopic} className="hover:bg-slate-50 transition-colors">
                    <td className="px-5 py-3 font-bold text-slate-800">{s.subtopic}</td>
                    <td className="px-5 py-3 text-slate-500 hidden md:table-cell">{s.topic}</td>
                    <td className="px-5 py-3 text-right text-slate-500">{s.total}</td>
                    <td className="px-5 py-3 text-right">
                      <span className={`font-black ${s.accuracy < 60 ? "text-rose-600" : s.accuracy >= 80 ? "text-emerald-600" : "text-amber-600"}`}>
                        {s.accuracy}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* 1. ENROLMENT OVER TIME                                                 */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      <SectionCard
        title="Enrolment Over Time"
        description="Total active student count per week for the last 12 weeks. Growth or decline is immediately visible."
      >
        {enrolmentWeeks.length === 0
          ? <p className="text-slate-400 text-sm text-center py-10">Loading…</p>
          : (
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={enrolmentWeeks} margin={{ top: 4, right: 16, left: -16, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: C.slate }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: C.slate }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip content={<ChartTip />} />
                <Line
                  type="monotone" dataKey="count" name="students"
                  stroke={C.blue} strokeWidth={2.5}
                  dot={{ r: 3, fill: C.blue, strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                />
              </LineChart>
            </ResponsiveContainer>
          )
        }
      </SectionCard>

      {/* ════════════════════════════════════════════════════════════════════════ */}
      {/* 2. ATTENDANCE RATE BY CLASS                                            */}
      {/* ════════════════════════════════════════════════════════════════════════ */}
      <SectionCard
        title="Attendance Rate by Class"
        description="Overall attendance rate per session. Red = group class below 70%. Amber = small class with a student missing 2+ sessions this month. Click a bar to open that class."
      >
        {classAtt.length === 0
          ? <p className="text-slate-400 text-sm text-center py-10">Loading…</p>
          : <>
              <ResponsiveContainer width="100%" height={Math.max(160, classAtt.length * 44)}>
                <BarChart data={classAtt} layout="vertical" margin={{ top: 0, right: 72, left: 64, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                  <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11, fill: C.slate }}
                    axisLine={false} tickLine={false} tickFormatter={v => `${v}%`} />
                  <YAxis type="category" dataKey="sessionTime" width={60}
                    tick={{ fontSize: 11, fill: C.slate }} axisLine={false} tickLine={false} />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const d = payload[0].payload;
                      return (
                        <div className="bg-white border border-slate-200 rounded-xl shadow-sm px-3 py-2 text-xs">
                          <p className="font-bold text-slate-700">{d.sessionTime}</p>
                          <p className="font-black text-slate-900">{d.rate}% attendance</p>
                          <p className="text-slate-400">{d.classSize} students enrolled</p>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="rate" name="attendance" radius={[0, 4, 4, 0]}
                    style={{ cursor: onNavigateToClass ? "pointer" : "default" }}
                    onClick={d => onNavigateToClass?.(d.sessionTime)}
                  >
                    {classAtt.map(entry => (
                      <Cell key={entry.sessionTime}
                        fill={entry.flag === "red" ? C.red : entry.flag === "amber" ? C.amber : C.blue} />
                    ))}
                    <LabelList dataKey="classSize" position="right"
                      formatter={v => `${v} students`} style={{ fontSize: 11, fill: C.slate }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
              <div className="flex flex-wrap gap-4 mt-4 text-xs text-slate-500">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: C.red }} />
                  Group class (8+) below 70%
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: C.amber }} />
                  Small class: student with 2+ absences this month
                </span>
              </div>
            </>
        }
      </SectionCard>

      {/* ── Chart 4: Revenue This Month vs Last Month ── */}
      <SectionCard title="Revenue" description="Estimated tutor pay based on present students this month vs last month.">
        {(() => {
          const diff = revenue.thisMonth - revenue.lastMonth;
          const pctChg = revenue.lastMonth > 0 ? Math.round(diff / revenue.lastMonth * 100) : null;
          const up = diff >= 0;
          return (
            <>
              <div className="flex items-end gap-8 mb-6">
                <div>
                  <p className="text-xs text-slate-500 uppercase tracking-wide mb-1">This Month</p>
                  <p className="text-3xl font-bold text-slate-900">{money(revenue.thisMonth)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 uppercase tracking-wide mb-1">Last Month</p>
                  <p className="text-2xl font-semibold text-slate-500">{money(revenue.lastMonth)}</p>
                </div>
                {pctChg !== null && (
                  <div className={`text-lg font-bold ${up ? "text-emerald-600" : "text-red-500"}`}>
                    {up ? "▲" : "▼"} {Math.abs(pctChg)}%
                  </div>
                )}
              </div>
              {revenue.byTutor.length > 0 && (
                <ResponsiveContainer width="100%" height={200}>
                  <BarChart data={revenue.byTutor} margin={{ top: 0, right: 0, left: 0, bottom: 40 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fill: C.slate, fontSize: 11 }} angle={-35} textAnchor="end" interval={0} />
                    <YAxis tick={{ fill: C.slate, fontSize: 11 }} tickFormatter={money} />
                    <Tooltip
                      content={({ active, payload, label }) => {
                        if (!active || !payload?.length) return null;
                        return (
                          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 rounded-xl shadow-sm px-3 py-2 text-xs">
                            <p className="font-bold text-slate-500 dark:text-slate-300 mb-1">{label}</p>
                            <p className="font-black text-slate-900 dark:text-slate-100">{money(payload[0].value)} pay</p>
                          </div>
                        );
                      }}
                    />
                    <Bar dataKey="total" fill={C.emerald} radius={[3, 3, 0, 0]}>
                      <LabelList dataKey="total" position="top" formatter={money} style={{ fill: C.slate, fontSize: 10 }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </>
          );
        })()}
      </SectionCard>

      {/* ── Chart 5: Cover Patterns ── */}
      <SectionCard
        title="Cover Patterns"
        description="Who's been absent most, and who's been stepping in to cover."
        action={
          <div className="flex gap-1">
            {[["month","This Month"],["3month","Last 3 Months"],["all","All Time"]].map(([v, label]) => (
              <button
                key={v}
                onClick={() => setCoverRange(v)}
                className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
                  coverRange === v
                    ? "bg-slate-100 text-slate-900 shadow-sm dark:bg-white/10 dark:text-slate-100"
                    : "text-slate-500 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">Most Absent Tutors</p>
            {coverData.absent.length === 0 ? (
              <p className="text-sm text-slate-500">No absences recorded.</p>
            ) : coverData.absent.map((row, i) => (
              <div key={row.name} className="flex items-center justify-between py-1.5 border-b border-slate-100">
                <span className="flex items-center gap-2 text-sm text-slate-700">
                  <span className="text-slate-400 w-4">{i + 1}.</span>
                  {row.name}
                </span>
                <span className="font-bold text-sm" style={{ color: C.red }}>{row.count}</span>
              </div>
            ))}
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">Most Covering Tutors</p>
            {coverData.covering.length === 0 ? (
              <p className="text-sm text-slate-500">No approved covers recorded.</p>
            ) : coverData.covering.map((row, i) => (
              <div key={row.name} className="flex items-center justify-between py-1.5 border-b border-slate-100">
                <span className="flex items-center gap-2 text-sm text-slate-700">
                  <span className="text-slate-400 w-4">{i + 1}.</span>
                  {row.name}
                </span>
                <span className="font-bold text-sm" style={{ color: C.emerald }}>{row.count}</span>
              </div>
            ))}
          </div>
        </div>
      </SectionCard>

      {/* ── Chart 6: Subject and Level Breakdown ── */}
      <SectionCard title="Student Breakdown" description="Distribution of active students by year group and level.">
        {(breakdown.yearGroup.length === 0 && breakdown.level.length === 0) ? (
          <p className="text-sm text-slate-500">No data yet.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              { label: "Year Group", data: breakdown.yearGroup },
              { label: "Level",      data: breakdown.level      },
            ].map(({ label, data }) => {
              const total = data.reduce((s, d) => s + d.value, 0);
              const chartData = data.map(d => ({ ...d, percent: pct(d.value, total) }));
              return (
                <div key={label}>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">{label}</p>
                  <ResponsiveContainer width="100%" height={200}>
                    <PieChart>
                      <Pie
                        data={chartData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={50}
                        outerRadius={80}
                        paddingAngle={2}
                      >
                        {chartData.map((_, i) => (
                          <Cell key={i} fill={DONUT_PALETTE[i % DONUT_PALETTE.length]} />
                        ))}
                      </Pie>
                      <Tooltip content={<PieTip />} />
                      <Legend
                        iconType="circle"
                        iconSize={8}
                        wrapperStyle={{ fontSize: 11, color: "#64748b" }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      {/* ── Chart 3: Attendance Rate by Student ── */}
      <SectionCard
        title="Attendance Rate by Student"
        description="All active students sorted by risk. Click a row to open the student profile."
      >
        {studentAtt.length === 0 ? (
          <p className="text-sm text-slate-500">No data yet.</p>
        ) : (() => {
          const cols = [
            { key: "full_name",   label: "Student"              },
            { key: "rateAll",     label: "All-Time"             },
            { key: "rateMonth",   label: "This Month"           },
            { key: "consecutive", label: "Consecutive Absences" },
          ];
          const toggle = key => setAttSort(s =>
            s.col === key ? { col: key, dir: s.dir === "desc" ? "asc" : "desc" } : { col: key, dir: "desc" }
          );
          const sorted = [...studentAtt].sort((a, b) => {
            const av = a[attSort.col] ?? -1;
            const bv = b[attSort.col] ?? -1;
            if (typeof av === "string") return attSort.dir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
            return attSort.dir === "asc" ? av - bv : bv - av;
          });
          return (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100">
                    {cols.map(c => (
                      <th
                        key={c.key}
                        onClick={() => toggle(c.key)}
                        className="py-2 pr-4 text-left text-xs font-semibold text-slate-500 uppercase tracking-wide cursor-pointer select-none hover:text-slate-900 dark:text-slate-300 dark:hover:text-white whitespace-nowrap"
                      >
                        {c.label}
                        {attSort.col === c.key && (
                          <span className="ml-1">{attSort.dir === "desc" ? "↓" : "↑"}</span>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sorted.map(s => {
                    const atRisk = s.consecutive >= 3;
                    return (
                      <tr
                        key={s.student_id}
                        onClick={() => onViewStudent?.(s)}
                        className={`border-b border-slate-100 cursor-pointer transition-colors ${atRisk ? "bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/30" : "hover:bg-slate-50 dark:hover:bg-white/5"}`}
                      >
                        <td className="py-2 pr-4 font-medium text-slate-800 dark:text-slate-100">{s.full_name}</td>
                        <td className="py-2 pr-4">
                          <span style={{ color: s.rateAll < 70 ? C.red : s.rateAll < 85 ? C.amber : C.emerald }}>
                            {s.rateAll}%
                          </span>
                        </td>
                        <td className="py-2 pr-4">
                          {s.rateMonth === null ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            <span style={{ color: s.rateMonth < 70 ? C.red : s.rateMonth < 85 ? C.amber : C.emerald }}>
                              {s.rateMonth}%
                            </span>
                          )}
                        </td>
                        <td className="py-2 pr-4">
                          {atRisk ? (
                            <span className="font-bold" style={{ color: C.red }}>{s.consecutive} ⚠</span>
                          ) : (
                            <span className={s.consecutive > 0 ? "text-amber-600" : "text-slate-500"}>
                              {s.consecutive}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        })()}
      </SectionCard>

    </div>
  );
}
