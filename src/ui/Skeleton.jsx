/**
 * Skeleton loaders — use instead of spinners while data loads.
 *
 * Base component:
 *   <Skeleton className="h-4 w-32 rounded" />
 *
 * Pre-built layouts:
 *   <SkeletonCard />          — stat card placeholder (icon + number + label)
 *   <SkeletonRow />           — table/list row placeholder
 *   <SkeletonTable rows={5} /> — multiple rows stacked
 *   <SkeletonProfile />       — avatar + two lines of text
 */

// ── Base pulse block ──────────────────────────────────────────────────────────
export function Skeleton({ className = "" }) {
  return (
    <div
      className={`animate-pulse bg-slate-200 dark:bg-slate-700 ${className}`}
    />
  );
}

// ── Stat card (matches the summary cards in Dashboard / SessionManager) ───────
export function SkeletonCard() {
  return (
    <div className="bg-white rounded-2xl p-5 shadow-sm border border-slate-100 space-y-3">
      <div className="flex items-center justify-between">
        <Skeleton className="h-4 w-24 rounded" />
        <Skeleton className="h-8 w-8 rounded-xl" />
      </div>
      <Skeleton className="h-8 w-16 rounded" />
      <Skeleton className="h-3 w-32 rounded" />
    </div>
  );
}

// ── Single table / list row ───────────────────────────────────────────────────
export function SkeletonRow({ cols = 4 }) {
  const widths = ["w-32", "w-20", "w-28", "w-16", "w-24"];
  return (
    <div className="flex items-center gap-4 px-4 py-3">
      <Skeleton className="h-8 w-8 rounded-full flex-shrink-0" />
      {Array.from({ length: cols }).map((_, i) => (
        <Skeleton
          key={i}
          className={`h-3.5 rounded flex-shrink-0 ${widths[i % widths.length]}`}
        />
      ))}
    </div>
  );
}

// ── Multiple rows stacked ─────────────────────────────────────────────────────
export function SkeletonTable({ rows = 5, cols = 4 }) {
  return (
    <div className="divide-y divide-slate-100">
      {Array.from({ length: rows }).map((_, i) => (
        <SkeletonRow key={i} cols={cols} />
      ))}
    </div>
  );
}

// ── Avatar + two lines (e.g. student list item) ───────────────────────────────
export function SkeletonProfile() {
  return (
    <div className="flex items-center gap-3 p-3">
      <Skeleton className="h-10 w-10 rounded-full flex-shrink-0" />
      <div className="flex-1 space-y-2">
        <Skeleton className="h-3.5 w-32 rounded" />
        <Skeleton className="h-3 w-20 rounded" />
      </div>
    </div>
  );
}

export default Skeleton;
