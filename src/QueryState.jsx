import { AlertCircle, RefreshCw } from "lucide-react";
import { ContentReveal } from "./ui/PageTransition";

/**
 * Renders a consistent loading / error / empty placeholder for any
 * Supabase-backed view. Use anywhere a screen depends on a fetch.
 *
 * Usage:
 *   if (loading || error) {
 *     return <QueryState loading={loading} error={error} onRetry={load} />;
 *   }
 *
 * Or wrap children directly:
 *   <QueryState loading={loading} error={error} onRetry={load}
 *               empty={items.length === 0} emptyMessage="No students yet.">
 *     {... main content ...}
 *   </QueryState>
 */
export default function QueryState({
  loading,
  error,
  onRetry,
  empty = false,
  emptyMessage = "Nothing to show yet.",
  minHeight = "40vh",
  children,
}) {
  if (loading) {
    return (
      <div
        className="flex items-center justify-center"
        style={{ minHeight }}
      >
        <div className="flex items-center gap-3 text-slate-400">
          <div className="w-4 h-4 border-2 border-slate-300 border-t-slate-600 rounded-full animate-spin" />
          <span className="text-sm font-medium">Loading…</span>
        </div>
      </div>
    );
  }

  if (error) {
    const message =
      (error && typeof error === "object" && error.message) ||
      "Couldn't load this view. Check your connection and try again.";
    return (
      <div
        className="flex items-center justify-center px-6"
        style={{ minHeight }}
      >
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-6 max-w-md w-full text-center">
          <div className="w-10 h-10 bg-rose-100 rounded-xl flex items-center justify-center mx-auto mb-3">
            <AlertCircle size={20} className="text-rose-600" />
          </div>
          <p className="text-rose-800 font-black mb-1">Something went wrong</p>
          <p className="text-rose-700/80 text-sm mb-4 font-medium break-words">
            {message}
          </p>
          {onRetry && (
            <button
              onClick={onRetry}
              className="inline-flex items-center gap-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm px-5 py-2 rounded-xl transition shadow-sm"
            >
              <RefreshCw size={14} />
              Try again
            </button>
          )}
        </div>
      </div>
    );
  }

  if (empty) {
    return (
      <div
        className="flex items-center justify-center text-slate-400 text-sm font-medium"
        style={{ minHeight }}
      >
        {emptyMessage}
      </div>
    );
  }

  return (
    <ContentReveal className="min-h-full">
      {children ?? null}
    </ContentReveal>
  );
}
