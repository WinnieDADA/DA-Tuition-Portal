const THRESHOLD_KEY = "da:intervention_thresholds";

export const DEFAULT_THRESHOLDS = {
  accuracyPct: 55,
  dayWindow: 14,
  minAttempts: 5,
  inactiveDays: 14,
};

const THRESHOLD_LIMITS = {
  accuracyPct: [30, 80],
  dayWindow: [7, 60],
  minAttempts: [2, 20],
  inactiveDays: [7, 60],
};

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function normalizeThresholds(input = {}) {
  return Object.fromEntries(
    Object.entries(DEFAULT_THRESHOLDS).map(([key, fallback]) => {
      const [min, max] = THRESHOLD_LIMITS[key];
      return [key, clampNumber(input[key], min, max, fallback)];
    }),
  );
}

export function loadThresholds() {
  try {
    const raw = localStorage.getItem(THRESHOLD_KEY);
    if (!raw) return { ...DEFAULT_THRESHOLDS };
    return normalizeThresholds({ ...DEFAULT_THRESHOLDS, ...JSON.parse(raw) });
  } catch {
    return { ...DEFAULT_THRESHOLDS };
  }
}

export function saveThresholds(t) {
  localStorage.setItem(THRESHOLD_KEY, JSON.stringify(normalizeThresholds(t)));
}
