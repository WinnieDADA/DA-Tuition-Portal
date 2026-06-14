/**
 * src/lib/recommendBooklet.js
 *
 * Pure-code booklet recommendation engine — no AI credits consumed.
 *
 * Returns TWO suggestions each time it is called:
 *
 *   morePractice  — A booklet on the student's most recently practised topic,
 *                   at a difficulty adjusted by their accuracy on that topic
 *                   (harder if doing well, easier if struggling).
 *
 *   nextTopic     — A booklet on the next uncovered topic in the student's
 *                   syllabus sequence, at a difficulty appropriate to their
 *                   overall skill level.
 */

// ── Topic-matching helpers ────────────────────────────────────────────────────

const MATCH_NOISE = /\b(basic|advanced|intro|introduction|further|applied|extended|and|or|the|a|in|of|to|for|with)\b/gi;

function tokenizeForMatch(str) {
  return String(str)
    .toLowerCase()
    .replace(MATCH_NOISE, " ")
    .replace(/[^a-z0-9\s]/gi, " ")
    .split(/\s+/)
    .filter(t => t.length > 2);
}

/**
 * Jaccard similarity between two topic strings after noise-stripping.
 * Also handles common abbreviations:  trig ↔ trigonometry,  sim ↔ simultaneous, etc.
 */
const ABBREV = {
  trig: "trigonometry",
  sim:  "simultaneous",
  alg:  "algebra",
  geo:  "geometry",
  prob: "probability",
  stat: "statistics",
  calc: "calculus",
  quad: "quadratic",
  lin:  "linear",
  eq:   "equation",
  eqs:  "equations",
};

function expand(tokens) {
  return tokens.map(t => ABBREV[t] ?? t);
}

export function topicSimilarity(a, b) {
  const ta = new Set(expand(tokenizeForMatch(a)));
  const tb = new Set(expand(tokenizeForMatch(b)));
  if (ta.size === 0 || tb.size === 0) return 0;
  const overlap = [...ta].filter(t => tb.has(t)).length;
  return overlap / Math.max(ta.size, tb.size);
}

// ── Difficulty helpers ────────────────────────────────────────────────────────

/** Map accuracy (0–1) to a base star rating (1–5). */
function accuracyToBaseDiff(accuracy) {
  if (accuracy >= 0.80) return 4;
  if (accuracy >= 0.65) return 3;
  if (accuracy >= 0.50) return 2;
  return 1;
}

/**
 * Given base difficulty and accuracy, decide what to recommend.
 * Up if ≥ 75%, down if < 50%, same otherwise.
 */
function adjustedDiff(baseDiff, accuracy) {
  if (accuracy >= 0.75) return Math.min(5, baseDiff + 1);
  if (accuracy < 0.50)  return Math.max(1, baseDiff - 1);
  return baseDiff;
}

// ── Booklet scoring ───────────────────────────────────────────────────────────

/**
 * Score a booklet against a target topic + difficulty.
 * Returns 0 if the booklet has no meaningful topic overlap.
 * Topic relevance is the primary signal; difficulty proximity is secondary.
 */
function scoreBooklet(booklet, targetTopic, targetDiff) {
  const topics = booklet.topics || [];
  if (topics.length === 0) return 0;

  const bestTopicScore = Math.max(...topics.map(t => topicSimilarity(t, targetTopic)));
  if (bestTopicScore < 0.25) return 0; // no meaningful match

  const diffPenalty = Math.abs((booklet.difficulty || 3) - targetDiff);
  return bestTopicScore * 10 - diffPenalty;
}

/** Return the highest-scoring pending booklet for a target topic + difficulty. */
function pickBooklet(pendingBooklets, targetTopic, targetDiff) {
  const scored = pendingBooklets
    .map(b => ({ booklet: b, score: scoreBooklet(b, targetTopic, targetDiff) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored[0]?.booklet ?? null;
}

// ── Reason string builders ────────────────────────────────────────────────────

function pct(accuracy) {
  return `${Math.round(accuracy * 100)}%`;
}

function morePracticeReason(topic, accuracy, baseDiff, recommendedDiff) {
  const accDesc =
    accuracy === null   ? null
    : accuracy >= 0.75  ? `${pct(accuracy)} accuracy — doing well`
    : accuracy >= 0.50  ? `${pct(accuracy)} accuracy — consolidating`
    :                     `${pct(accuracy)} accuracy — building confidence`;

  const diffDesc =
    recommendedDiff > baseDiff ? "Stepping up to a harder booklet to push further."
    : recommendedDiff < baseDiff ? "Trying an easier booklet to build solid foundations."
    : "Staying at the same difficulty to keep consolidating.";

  return [
    `Most recently practised: ${topic}.`,
    accDesc,
    diffDesc,
  ].filter(Boolean).join(" ");
}

function nextTopicReason(nextTopic, baseDiff) {
  return `Next topic in your syllabus: ${nextTopic}. Starting at ${baseDiff}★ — adjust once you see how you go.`;
}

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * @param {object} opts
 * @param {object[]} opts.results          student_results rows [{ topic, score, total, created_at }]
 * @param {object[]} opts.masteryList      topic_mastery rows  [{ subtopic, mastery_level, points }]
 * @param {object}   opts.syllabusState    { [topic]: bool } — tutor-marked coverage
 * @param {string}   opts.yearGroup        "Year 9"
 * @param {object[]} opts.pendingBooklets  booklets not yet completed (already year-filtered)
 * @param {object}   opts.SYLLABUS         { [year]: { [area]: string[] } }
 *
 * @returns {{
 *   morePractice: { booklet, reason, targetTopic, targetDiff, accuracy } | null,
 *   nextTopic:    { booklet, reason, targetTopic, targetDiff } | null,
 *   currentTopic:      string | null,
 *   nextSyllabusTopic: string | null,
 *   currentAccuracy:   number | null,
 * }}
 */
export function recommendBooklets({
  results,
  _masteryList,
  syllabusState,
  yearGroup,
  pendingBooklets,
  SYLLABUS,
}) {
  if (!pendingBooklets || pendingBooklets.length === 0) {
    return { morePractice: null, nextTopic: null, currentTopic: null, nextSyllabusTopic: null, currentAccuracy: null };
  }

  // ── 1. Build topic-level accuracy from quiz results ───────────────────────
  const topicStats = {}; // { [topic]: { correct, total, lastSeen } }
  (results || []).forEach(r => {
    if (!r.topic) return;
    if (!topicStats[r.topic]) {
      topicStats[r.topic] = { correct: 0, total: 0, lastSeen: null };
    }
    topicStats[r.topic].correct += r.score  || 0;
    topicStats[r.topic].total   += r.total  || 1;
    const d = r.created_at ? new Date(r.created_at) : null;
    if (d && (!topicStats[r.topic].lastSeen || d > topicStats[r.topic].lastSeen)) {
      topicStats[r.topic].lastSeen = d;
    }
  });

  // ── 2. Current topic = most recently practised ────────────────────────────
  let currentTopic = null;
  let latestDate   = null;
  Object.entries(topicStats).forEach(([topic, stats]) => {
    if (stats.lastSeen && (!latestDate || stats.lastSeen > latestDate)) {
      latestDate   = stats.lastSeen;
      currentTopic = topic;
    }
  });

  // ── 3. Accuracy + difficulty for current topic ────────────────────────────
  const currentStats    = currentTopic ? topicStats[currentTopic] : null;
  const currentAccuracy = currentStats && currentStats.total > 0
    ? currentStats.correct / currentStats.total
    : null;
  const baseDiff     = currentAccuracy !== null ? accuracyToBaseDiff(currentAccuracy) : 3;
  const moreDiff     = currentAccuracy !== null ? adjustedDiff(baseDiff, currentAccuracy) : baseDiff;

  // ── 4. Next uncovered syllabus topic ─────────────────────────────────────
  const syllabusForYear = (SYLLABUS || {})[yearGroup] || {};
  const orderedTopics   = Object.values(syllabusForYear).flat();
  const coveredSet      = new Set(
    Object.keys(syllabusState || {}).filter(k => syllabusState[k])
  );

  let nextSyllabusTopic = null;

  if (orderedTopics.length > 0) {
    // Locate where the current topic sits in the syllabus sequence
    let startIdx = 0;
    if (currentTopic) {
      let bestSim = 0;
      let bestIdx = -1;
      orderedTopics.forEach((st, i) => {
        const sim = topicSimilarity(st, currentTopic);
        if (sim > bestSim) { bestSim = sim; bestIdx = i; }
      });
      if (bestIdx >= 0 && bestSim >= 0.3) {
        startIdx = bestIdx + 1; // start looking AFTER the current topic
      }
    }

    // First uncovered topic starting from startIdx
    for (let i = startIdx; i < orderedTopics.length; i++) {
      if (!coveredSet.has(orderedTopics[i])) {
        nextSyllabusTopic = orderedTopics[i];
        break;
      }
    }
    // If nothing after current, wrap around to the beginning
    if (!nextSyllabusTopic) {
      nextSyllabusTopic = orderedTopics.find(t => !coveredSet.has(t)) ?? null;
    }
  }

  // ── 5. Pick booklets ──────────────────────────────────────────────────────

  // "More practice" — current topic, adjusted difficulty
  const mpBooklet = currentTopic
    ? pickBooklet(pendingBooklets, currentTopic, moreDiff)
    : null;

  // "Next topic" — next syllabus topic, at the student's general skill level
  // (use baseDiff since they haven't studied this topic yet)
  const ntBooklet = nextSyllabusTopic
    ? pickBooklet(pendingBooklets, nextSyllabusTopic, baseDiff)
    : null;

  // ── 6. Build results ──────────────────────────────────────────────────────
  return {
    morePractice: mpBooklet
      ? {
          booklet:     mpBooklet,
          reason:      morePracticeReason(currentTopic, currentAccuracy, baseDiff, moreDiff),
          targetTopic: currentTopic,
          targetDiff:  moreDiff,
          accuracy:    currentAccuracy,
        }
      : null,

    nextTopic: ntBooklet
      ? {
          booklet:     ntBooklet,
          reason:      nextTopicReason(nextSyllabusTopic, baseDiff),
          targetTopic: nextSyllabusTopic,
          targetDiff:  baseDiff,
        }
      : null,

    currentTopic,
    nextSyllabusTopic,
    currentAccuracy,
  };
}
