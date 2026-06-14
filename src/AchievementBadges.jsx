import { useEffect, useMemo, useState } from "react";
import { supabase } from "./supabaseClient";

export const BADGES = [
  {
    id: "first_question",
    icon: "🌱",
    title: "First Step",
    desc: "Answered your first question",
    check: ({ totalQ }) => totalQ >= 1,
  },
  {
    id: "ten_questions",
    icon: "📚",
    title: "Getting Started",
    desc: "Answered 10 questions",
    check: ({ totalQ }) => totalQ >= 10,
  },
  {
    id: "century",
    icon: "💯",
    title: "Century",
    desc: "Answered 100 questions",
    check: ({ totalQ }) => totalQ >= 100,
  },
  {
    id: "five_hundred",
    icon: "⚡",
    title: "Power User",
    desc: "Answered 500 questions",
    check: ({ totalQ }) => totalQ >= 500,
  },
  {
    id: "sharpshooter",
    icon: "🎯",
    title: "Sharpshooter",
    desc: "80%+ accuracy across 20+ questions",
    check: ({ accuracy, totalQ }) => totalQ >= 20 && accuracy >= 80,
  },
  {
    id: "streak_3",
    icon: "🔥",
    title: "On Fire",
    desc: "3-day practice streak",
    check: ({ streak }) => streak >= 3,
  },
  {
    id: "streak_7",
    icon: "🌟",
    title: "Week Warrior",
    desc: "7-day practice streak",
    check: ({ streak }) => streak >= 7,
  },
  {
    id: "streak_30",
    icon: "🏅",
    title: "Iron Will",
    desc: "30-day practice streak",
    check: ({ streak }) => streak >= 30,
  },
  {
    id: "first_mastery",
    icon: "🏆",
    title: "Topic Master",
    desc: "Reached Mastered level in a subtopic",
    check: ({ masteredCount }) => masteredCount >= 1,
  },
  {
    id: "five_mastery",
    icon: "💎",
    title: "Diamond Student",
    desc: "Mastered 5 subtopics",
    check: ({ masteredCount }) => masteredCount >= 5,
  },
  {
    id: "breadth",
    icon: "🗺️",
    title: "Explorer",
    desc: "Practised across 5 different subtopics",
    check: ({ subtopicCount }) => subtopicCount >= 5,
  },
  {
    id: "qotd_correct",
    icon: "☀️",
    title: "Daily Champion",
    desc: "Got the Question of the Day correct 5 times",
    check: ({ qotdCorrect }) => qotdCorrect >= 5,
  },
  {
    id: "mmr_scholar",
    icon: "🎓",
    title: "Scholar",
    desc: "Reached Scholar rank (600+ MMR)",
    check: ({ mmr }) => mmr >= 600,
  },
  {
    id: "mmr_expert",
    icon: "🔮",
    title: "Expert",
    desc: "Reached Expert rank (1500+ MMR)",
    check: ({ mmr }) => mmr >= 1500,
  },
];

// compact=true  → pill chips, locked badges truncated to 4 (used on Home tab)
// compact=false → full grid with descriptions for all badges (used on Progress tab)
function buildAchievementStats({ results = [], mastery = [], qotdAttempts = [], streak = 0, mmr = 0 }) {
  const totalQ       = results.reduce((a, r) => a + (r.total || 1), 0);
  const totalCorrect = results.reduce((a, r) => a + (r.score  || 0), 0);
  const accuracy     = totalQ > 0 ? Math.round(totalCorrect / totalQ * 100) : 0;
  const subtopicCount = new Set(results.map(r => r.subtopic).filter(Boolean)).size;
  const masteredCount = (mastery || []).filter(m =>
    m.mastery_level === "Mastered" || m.mastery_level === "Master"
  ).length;
  const qotdCorrect = (qotdAttempts || []).filter(a => a.correct).length;

  return { totalQ, accuracy, subtopicCount, masteredCount, qotdCorrect, streak, mmr };
}

export function getEligibleAchievements(inputs) {
  const stats = buildAchievementStats(inputs);
  return BADGES.filter(b => b.check(stats));
}

export default function AchievementBadges({ studentId, results, mastery, qotdAttempts, streak, mmr, compact = true, onNewAchievement }) {
  const [persistedIds, setPersistedIds] = useState(() => new Set());
  const [achievementsLoaded, setAchievementsLoaded] = useState(false);

  const stats = useMemo(() => {
    return buildAchievementStats({ results, mastery, qotdAttempts, streak, mmr });
  }, [results, mastery, qotdAttempts, streak, mmr]);

  const eligible = useMemo(() => BADGES.filter(b => b.check(stats)), [stats]);

  useEffect(() => {
    if (!studentId) return;
    let cancelled = false;

    async function loadPersistedAchievements() {
      const { data, error } = await supabase
        .from("student_achievements")
        .select("achievement_id")
        .eq("student_id", studentId);

      if (!cancelled && !error) {
        setPersistedIds(new Set((data || []).map(row => row.achievement_id)));
        setAchievementsLoaded(true);
      }
    }

    loadPersistedAchievements();
    return () => { cancelled = true; };
  }, [studentId]);

  useEffect(() => {
    if (!studentId || !achievementsLoaded || eligible.length === 0) return;
    let cancelled = false;

    const missing = eligible.filter(b => !persistedIds.has(b.id));
    if (missing.length === 0) return;

    supabase
      .from("student_achievements")
      .upsert(
        missing.map(b => ({
          student_id: studentId,
          achievement_id: b.id,
          source: "auto",
          metadata: {
            title: b.title,
            totalQ: stats.totalQ,
            accuracy: stats.accuracy,
            streak: stats.streak,
            mmr: stats.mmr,
          },
        })),
        { onConflict: "student_id,achievement_id", ignoreDuplicates: true },
      )
      .then(({ error }) => {
        if (cancelled) return;
        if (error) console.warn("Could not persist achievements:", error.message);
        if (!error) {
          setPersistedIds(prev => {
            const next = new Set(prev);
            missing.forEach(b => next.add(b.id));
            return next;
          });
          missing.forEach(b => onNewAchievement?.(b));
        }
      });

    return () => { cancelled = true; };
  }, [studentId, achievementsLoaded, eligible, persistedIds, stats, onNewAchievement]);

  const displayIds = new Set([...persistedIds, ...eligible.map(b => b.id)]);
  const earned = BADGES.filter(b => displayIds.has(b.id));
  const locked = BADGES.filter(b => !displayIds.has(b.id));

  if (results.length === 0 && compact) return null;

  // ── Full view (Progress tab) ─────────────────────────────────────────────────
  if (!compact) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-base">🏅</span>
            <h3 className="font-black text-slate-900 text-base">Achievements</h3>
          </div>
          <span className="text-xs font-bold text-slate-400">{earned.length} / {BADGES.length} earned</span>
        </div>
        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {BADGES.map(b => {
            const isEarned = displayIds.has(b.id);
            return (
              <div
                key={b.id}
                className={`flex items-center gap-3 p-3 rounded-xl border transition-all ${
                  isEarned
                    ? "bg-amber-50 border-amber-200"
                    : "bg-slate-50 border-slate-200 opacity-50"
                }`}
              >
                <span className={`text-2xl leading-none shrink-0 ${!isEarned ? "grayscale" : ""}`}>{b.icon}</span>
                <div className="min-w-0">
                  <p className={`font-black text-sm ${isEarned ? "text-amber-900" : "text-slate-500"}`}>{b.title}</p>
                  <p className={`text-xs font-medium ${isEarned ? "text-amber-700" : "text-slate-400"}`}>{b.desc}</p>
                </div>
                {isEarned && (
                  <span className="ml-auto text-amber-400 text-lg shrink-0">✓</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // ── Compact view (Home tab) ──────────────────────────────────────────────────
  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-base">🏅</span>
          <h3 className="font-black text-slate-900 text-sm">Achievements</h3>
        </div>
        <span className="text-xs font-bold text-slate-400">{earned.length} / {BADGES.length} earned</span>
      </div>
      <div className="p-4">
        {earned.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-3">
            {earned.map(b => (
              <div
                key={b.id}
                title={b.desc}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 border border-amber-200 rounded-xl"
              >
                <span className="text-base leading-none">{b.icon}</span>
                <span className="text-xs font-black text-amber-800">{b.title}</span>
              </div>
            ))}
          </div>
        )}
        {locked.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {locked.slice(0, 4).map(b => (
              <div
                key={b.id}
                title={b.desc}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl opacity-50"
              >
                <span className="text-base leading-none grayscale">{b.icon}</span>
                <span className="text-xs font-bold text-slate-500">{b.title}</span>
              </div>
            ))}
            {locked.length > 4 && (
              <div className="flex items-center px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl opacity-40">
                <span className="text-xs font-bold text-slate-500">+{locked.length - 4} more</span>
              </div>
            )}
          </div>
        )}
        {results.length === 0 && (
          <p className="text-xs text-slate-400 font-medium text-center py-3">Complete some practice to earn achievements!</p>
        )}
      </div>
    </div>
  );
}
