import { useState, useEffect } from "react";
import { supabase } from "./supabaseClient";
import { AnimatePresence } from "framer-motion";
import AnimatedListItem from "./ui/AnimatedListItem";
import { Copy, Check, Search, ChevronDown, ChevronRight, RefreshCw } from "lucide-react";

// ── Codename generator (mirrors StudentDashboard) ─────────────────────────────
const CN_ADJ  = ["Azure","Bold","Calm","Dark","Epic","Fast","Gold","Iron","Jade","Keen","Lunar","Mystic","Nova","Onyx","Pure","Quick","Royal","Steel","Teal","Ultra","Vivid","Wild","Xenon","Young","Zinc"];
const CN_NOUN = ["Bear","Crane","Drake","Eagle","Fox","Ghost","Hawk","Iris","Jaguar","Kite","Lynx","Moth","Orca","Puma","Quail","Raven","Shark","Tiger","Umbra","Viper","Wolf","Xerus","Yak","Zeal","Apex"];

function getCodename(studentId) {
  let h = 5381;
  for (let i = 0; i < studentId.length; i++) h = (((h << 5) + h) ^ studentId.charCodeAt(i)) | 0;
  const abs = Math.abs(h);
  return `${CN_ADJ[abs % CN_ADJ.length]}${CN_NOUN[(abs >> 4) % CN_NOUN.length]}${(abs >> 8) % 90 + 10}`;
}

// ── Chronological session sort (mirrors SessionManager) ───────────────────────
const DAYS_ORDER = { "Mon": 1, "Tue": 2, "Wed": 3, "Thu": 4, "Fri": 5, "Sat": 6, "Sun": 7 };
function sessionWeight(s) {
  let w = 0;
  const day = Object.keys(DAYS_ORDER).find(d => s.includes(d));
  if (day) w += DAYS_ORDER[day] * 1000;
  const t = s.match(/\d+/);
  if (t) { let h = parseInt(t[0]); if (h >= 1 && h <= 7) h += 12; w += h; }
  return isNaN(w) ? 0 : w;
}

// ── Copy button ───────────────────────────────────────────────────────────────
function CopyBtn({ text }) {
  const [copied, setCopied] = useState(false);
  function handleCopy() {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <button
      onClick={handleCopy}
      className="w-7 h-7 flex items-center justify-center rounded-lg bg-slate-100 hover:bg-blue-100 text-slate-400 hover:text-blue-600 transition-all"
      title="Copy codename"
    >
      {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
    </button>
  );
}

// ── Main component ────────────────────────────────────────────────────────────
export default function CodenameDirectory({ tutorId = null }) {
  const [profiles,    setProfiles]    = useState([]);
  const [mastery,     setMastery]     = useState({}); // { student_id: mmr }
  const [loading,     setLoading]     = useState(true);
  const [refreshing,  setRefreshing]  = useState(false);
  const [search,      setSearch]      = useState("");
  const [expanded,    setExpanded]    = useState({});

  useEffect(() => { fetchData(); }, [tutorId]); // eslint-disable-line

  async function fetchData(isRefresh = false) {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);

    let profileQuery = supabase.from("profiles").select("*").order("full_name");
    if (tutorId) profileQuery = profileQuery.eq("tutor_id", tutorId);

    const [{ data: profilesData }, { data: masteryData }] = await Promise.all([
      profileQuery,
      supabase.from("topic_mastery").select("student_id, points"),
    ]);

    if (profilesData) setProfiles(profilesData);

    if (masteryData) {
      const mmrMap = {};
      masteryData.forEach(m => {
        mmrMap[m.student_id] = (mmrMap[m.student_id] || 0) + (m.points || 0);
      });
      setMastery(mmrMap);
    }

    setLoading(false);
    setRefreshing(false);
  }

  // ── Derived data ─────────────────────────────────────────────────────────────
  const filtered = profiles.filter(p => {
    const q = search.toLowerCase();
    return (
      p.full_name?.toLowerCase().includes(q) ||
      getCodename(p.student_id).toLowerCase().includes(q) ||
      p.session_time?.toLowerCase().includes(q) ||
      p.year_group?.toLowerCase().includes(q)
    );
  });

  // Group by session
  const grouped = filtered.reduce((acc, p) => {
    const s = p.session_time || "Unknown Session";
    if (!acc[s]) acc[s] = [];
    acc[s].push(p);
    return acc;
  }, {});

  const sessions = Object.keys(grouped).sort((a, b) => sessionWeight(a) - sessionWeight(b));

  // Global MMR ranking (for rank badge)
  const allRanked = [...profiles]
    .map(p => ({ id: p.student_id, mmr: mastery[p.student_id] || 0 }))
    .sort((a, b) => b.mmr - a.mmr);
  const rankMap = {};
  allRanked.forEach((e, i) => { rankMap[e.id] = i + 1; });

  function toggleSession(s) {
    setExpanded(prev => ({ ...prev, [s]: !prev[s] }));
  }

  if (loading) {
    return <div className="flex items-center justify-center py-32 text-slate-400 font-medium">Loading directory…</div>;
  }

  return (
    <div className="bg-slate-50 min-h-screen py-10 px-4">
      <div className="max-w-5xl mx-auto">

        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8 px-2">
          <div>
            <h2 className="font-cinzel font-semibold text-da-navy text-2xl md:text-3xl tracking-wide">Codenames</h2>
            <p className="text-slate-500 font-medium mt-1">
              Real name → leaderboard codename mapping for all students.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => fetchData(true)}
              disabled={refreshing}
              title="Refresh leaderboard"
              className="flex items-center gap-2 px-4 py-2.5 bg-white border border-slate-200 hover:border-slate-400 text-slate-700 rounded-2xl font-bold text-sm transition-all shrink-0 disabled:opacity-50"
            >
              <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
            <button
              onClick={() => {
                const rows = profiles.map(p =>
                  `${p.full_name}\t${getCodename(p.student_id)}\t${p.session_time || ""}\t${mastery[p.student_id] || 0} MMR`
                );
                navigator.clipboard.writeText("Name\tCodename\tSession\tMMR\n" + rows.join("\n"));
              }}
              className="flex items-center gap-2 px-5 py-2.5 bg-white border border-slate-200 hover:border-slate-400 text-slate-700 rounded-2xl font-bold text-sm transition-all shrink-0"
            >
              <Copy size={14} /> Copy all to clipboard
            </button>
          </div>
        </div>

        {/* Search */}
        <div className="relative mb-6">
          <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search by name, codename, session, or year…"
            className="w-full pl-11 pr-4 py-3 bg-white border border-slate-200 rounded-2xl font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition-all"
          />
        </div>

        {/* Overall MMR leaderboard summary */}
        <div className="bg-white rounded-[28px] border border-slate-200 shadow-sm p-6 mb-6">
          <h3 className="font-black text-slate-900 text-lg mb-4">Overall MMR Leaderboard</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100">
                  <th className="text-left pb-3 pl-2 text-xs font-black uppercase tracking-wider text-slate-400 w-10">#</th>
                  <th className="text-left pb-3 text-xs font-black uppercase tracking-wider text-slate-400">Real Name</th>
                  <th className="text-left pb-3 text-xs font-black uppercase tracking-wider text-slate-400">Codename</th>
                  <th className="text-left pb-3 text-xs font-black uppercase tracking-wider text-slate-400 hidden md:table-cell">Session</th>
                  <th className="text-right pb-3 pr-2 text-xs font-black uppercase tracking-wider text-slate-400">MMR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {allRanked.slice(0, 10).map((entry, i) => {
                  const p = profiles.find(x => x.student_id === entry.id);
                  if (!p) return null;
                  const cn = getCodename(p.student_id);
                  const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : null;
                  return (
                    <tr key={p.student_id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 pl-2 font-black text-slate-400 text-sm">
                        {medal || `#${i + 1}`}
                      </td>
                      <td className="py-3">
                        <p className="font-bold text-slate-900">{p.full_name}</p>
                        <p className="text-xs text-slate-400 font-medium">{p.year_group}</p>
                      </td>
                      <td className="py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-slate-700 text-sm">{cn}</span>
                          <CopyBtn text={cn} />
                        </div>
                      </td>
                      <td className="py-3 hidden md:table-cell">
                        <span className="text-xs font-medium text-slate-500">{p.session_time || "—"}</span>
                      </td>
                      <td className="py-3 pr-2 text-right font-black text-slate-900">{entry.mmr}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {allRanked.length > 10 && (
              <p className="text-xs text-slate-400 font-medium text-center mt-3">
                Showing top 10 · {allRanked.length - 10} more below in session view
              </p>
            )}
          </div>
        </div>

        {/* Session-grouped directory */}
        <div className="space-y-4">
          {sessions.length === 0 ? (
            <div className="text-center py-20 bg-white rounded-3xl border border-slate-200">
              <p className="text-slate-400 font-medium">No students match your search.</p>
            </div>
          ) : (
            <AnimatePresence mode="popLayout">
            {sessions.map(session => {
              const students = grouped[session];
              const isOpen   = expanded[session] !== false; // open by default
              return (
                <AnimatedListItem key={session}>
                <div className="bg-white rounded-[24px] border border-slate-200 shadow-sm overflow-hidden">
                  {/* Session header */}
                  <button
                    onClick={() => toggleSession(session)}
                    className="w-full flex items-center justify-between p-5 bg-slate-50 hover:bg-slate-100 transition-colors text-left"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-3 h-3 rounded-full bg-blue-600 shrink-0" />
                      <span className="font-black text-slate-900 text-base">{session}</span>
                      <span className="text-xs font-bold text-slate-400 bg-white border border-slate-200 px-2.5 py-1 rounded-xl">
                        {students.length} students
                      </span>
                    </div>
                    {isOpen ? <ChevronDown size={18} className="text-slate-400" /> : <ChevronRight size={18} className="text-slate-400" />}
                  </button>

                  {/* Student rows */}
                  {isOpen && (
                    <div className="divide-y divide-slate-50">
                      {students
                        .sort((a, b) => (mastery[b.student_id] || 0) - (mastery[a.student_id] || 0))
                        .map(p => {
                          const cn   = getCodename(p.student_id);
                          const mmr  = mastery[p.student_id] || 0;
                          const rank = rankMap[p.student_id];

                          return (
                            <div key={p.student_id} className="flex items-center gap-4 px-5 py-3.5 hover:bg-slate-50 transition-colors">
                              {/* Rank badge */}
                              <div className="w-8 text-center font-black text-xs text-slate-400 shrink-0">
                                {rank <= 3
                                  ? ["🥇","🥈","🥉"][rank - 1]
                                  : `#${rank}`}
                              </div>

                              {/* Real name */}
                              <div className="flex-1 min-w-0">
                                <p className="font-bold text-slate-900 text-sm truncate">{p.full_name}</p>
                                <p className="text-xs text-slate-400 font-medium">{p.year_group} · {p.school || "No school"}</p>
                              </div>

                              {/* Codename */}
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-mono font-bold text-slate-700 text-sm hidden sm:block">{cn}</span>
                                <CopyBtn text={cn} />
                              </div>

                              {/* MMR */}
                              <div className="text-right shrink-0 w-16">
                                <p className="font-black text-slate-900 text-sm">{mmr}</p>
                                <p className="text-[10px] text-slate-400 font-bold uppercase">MMR</p>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
                </AnimatedListItem>
              );
            })}
            </AnimatePresence>
          )}
        </div>

        <p className="text-xs text-slate-400 text-center mt-8 font-medium">
          Codenames are deterministic — the same student will always have the same code. Students only see codenames on their leaderboard, never real names.
        </p>
      </div>
    </div>
  );
}
