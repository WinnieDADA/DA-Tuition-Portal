export const DIFF_WEIGHTS = {
  "Working towards": 50,
  Basic: 100,
  Consolidating: 250,
  Difficult: 375,
  Mastered: 500,
};

export const DIFF_ORDER = ["Working towards", "Basic", "Consolidating", "Mastered"];

export const RANK_LEVELS = [
  { level: 1, minMMR: 0, title: "Novice" },
  { level: 2, minMMR: 200, title: "Apprentice" },
  { level: 3, minMMR: 600, title: "Scholar" },
  { level: 4, minMMR: 1500, title: "Expert", minAccuracy: 65 },
  { level: 5, minMMR: 3500, title: "Master", minAccuracy: 70, minStrongWeeks: 3 },
  { level: 6, minMMR: 7000, title: "Grandmaster", minAccuracy: 80, minStrongWeeks: 4 },
];

export function schoolEvidenceBonus(percentage) {
  const pct = Number(percentage);
  if (!Number.isFinite(pct)) return 0;
  if (pct >= 100) return 1000;
  if (pct >= 90) return 500;
  if (pct >= 80) return 250;
  if (pct >= 70) return 100;
  return 0;
}

export function calculateBaseSkillMMR(results = []) {
  const subs = {};
  results.forEach(r => {
    if (!r.subtopic) return;
    if (!subs[r.subtopic]) {
      subs[r.subtopic] = { correct: 0, total: 0, difficulty: r.difficulty || "Basic" };
    }
    subs[r.subtopic].correct += r.score || 0;
    subs[r.subtopic].total += r.total || 1;
    if (DIFF_ORDER.indexOf(r.difficulty) > DIFF_ORDER.indexOf(subs[r.subtopic].difficulty)) {
      subs[r.subtopic].difficulty = r.difficulty;
    }
  });

  return Math.round(Object.values(subs).reduce((sum, { correct, total, difficulty }) => {
    const accuracy = total > 0 ? correct / total : 0;
    const confidence = Math.min(1, total / 20);
    return sum + accuracy * (DIFF_WEIGHTS[difficulty] || 100) * confidence;
  }, 0));
}

export function calculateOverallAccuracy(results = []) {
  const total = results.reduce((sum, r) => sum + (r.total || 1), 0);
  if (!total) return null;
  const correct = results.reduce((sum, r) => sum + (r.score || 0), 0);
  return Math.round((correct / total) * 100);
}

export function calculateStrongWeeks(results = []) {
  const buckets = weeklyBuckets(results);
  return buckets.filter(({ correct, total }) => total >= 10 && correct / total >= 0.7).length;
}

export function calculateConsistencyBonus(results = []) {
  const strongWeeks = calculateStrongWeeks(results);
  return Math.min(600, strongWeeks * 50);
}

export function calculateNoHintBonus(results = []) {
  const noHintCorrect = results.filter(r => r.source === "free_practice" && Number(r.score) === 1).length;
  return Math.min(300, noHintCorrect * 2);
}

export function calculateImprovementBonus(results = []) {
  const bySubtopic = {};
  results.forEach(r => {
    if (!r.subtopic) return;
    if (!bySubtopic[r.subtopic]) bySubtopic[r.subtopic] = [];
    bySubtopic[r.subtopic].push(r);
  });

  let improvedCount = 0;
  Object.values(bySubtopic).forEach(rows => {
    const sorted = [...rows].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    if (sorted.length < 20) return;
    const first = sorted.slice(0, 10);
    const latest = sorted.slice(-10);
    const firstPct = ratio(first);
    const latestPct = ratio(latest);
    if (firstPct < 0.6 && latestPct >= 0.75) improvedCount += 1;
  });

  return Math.min(600, improvedCount * 75);
}

export function calculateQotdBonus(qotdAttempts = []) {
  return qotdAttempts
    .filter(a => a.correct !== false)
    .reduce((sum, a) => sum + (a.mmr_bonus || 0), 0);
}

export function calculateSchoolEvidenceMMR(evidenceRows = []) {
  return evidenceRows
    .filter(row => row.status === "approved")
    .reduce((sum, row) => sum + schoolEvidenceBonus(row.percentage), 0);
}

export function calculateMmrBreakdown({ results = [], qotdAttempts = [], schoolEvidence = [] } = {}) {
  const baseSkill = calculateBaseSkillMMR(results);
  const qotd = calculateQotdBonus(qotdAttempts);
  const noHint = calculateNoHintBonus(results);
  const consistency = calculateConsistencyBonus(results);
  const improvement = calculateImprovementBonus(results);
  const schoolEvidenceBonusTotal = calculateSchoolEvidenceMMR(schoolEvidence);
  const total = baseSkill + qotd + noHint + consistency + improvement + schoolEvidenceBonusTotal;

  return {
    total,
    baseSkill,
    qotd,
    noHint,
    consistency,
    improvement,
    schoolEvidence: schoolEvidenceBonusTotal,
    overallPct: calculateOverallAccuracy(results),
    strongWeeks: calculateStrongWeeks(results),
  };
}

export function isRankUnlocked(rank, mmr, metrics = {}) {
  if (mmr < rank.minMMR) return false;
  if (rank.minAccuracy && (metrics.overallPct ?? 0) < rank.minAccuracy) return false;
  if (rank.minStrongWeeks && (metrics.strongWeeks ?? 0) < rank.minStrongWeeks) return false;
  return true;
}

export function getCurrentRank(mmr, metrics = {}) {
  return [...RANK_LEVELS].reverse().find(rank => isRankUnlocked(rank, mmr, metrics)) || RANK_LEVELS[0];
}

export function getNextRank(mmr, metrics = {}) {
  return RANK_LEVELS.find(rank => !isRankUnlocked(rank, mmr, metrics)) || null;
}

export function rankRequirementText(rank) {
  const parts = [`${rank.minMMR}+ MMR`];
  if (rank.minAccuracy) parts.push(`${rank.minAccuracy}%+ quiz average`);
  if (rank.minStrongWeeks) parts.push(`${rank.minStrongWeeks}+ strong weeks`);
  return parts.join(" + ");
}

function ratio(rows) {
  const total = rows.reduce((sum, r) => sum + (r.total || 1), 0);
  if (!total) return 0;
  const correct = rows.reduce((sum, r) => sum + (r.score || 0), 0);
  return correct / total;
}

function weeklyBuckets(results = []) {
  if (!results.length) return [];
  const sorted = [...results].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const t0 = new Date(sorted[0].created_at).getTime();
  const buckets = {};
  sorted.forEach(r => {
    const w = Math.floor((new Date(r.created_at).getTime() - t0) / (7 * 864e5)) + 1;
    if (!buckets[w]) buckets[w] = { week: w, correct: 0, total: 0 };
    buckets[w].correct += r.score || 0;
    buckets[w].total += r.total || 1;
  });
  return Object.values(buckets).sort((a, b) => a.week - b.week);
}
