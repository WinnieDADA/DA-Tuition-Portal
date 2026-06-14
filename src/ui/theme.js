// ─────────────────────────────────────────────────────────────────────────
// Design tokens — single source of truth for colours, sizing, and the
// recurring class strings used across the app. Import these from anywhere
// you'd otherwise hand-write the same Tailwind combo for the third time.
//
//   import { tokens } from "./ui/theme";
//   <input className={tokens.field} />
//
// Prefer the components in ./Button, ./Modal, ./Field where possible —
// these tokens exist for the bits that don't justify a full component.
// ─────────────────────────────────────────────────────────────────────────

export const tokens = {
  // ── Surfaces ─────────────────────────────────────────────────────────
  card:    "bg-white rounded-2xl border border-slate-200 shadow-sm",
  cardLg:  "bg-white rounded-3xl border border-slate-200 shadow-sm",

  // ── Form input — the look used by every text/email/number field ──────
  field:
    "w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 " +
    "text-sm font-medium text-slate-900 placeholder:text-slate-400 " +
    "focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 " +
    "outline-none transition disabled:opacity-60 disabled:bg-slate-50",

  // ── Labels above inputs ──────────────────────────────────────────────
  label: "text-xs font-bold text-slate-600 uppercase tracking-wider mb-1.5 block",

  // ── Modal scaffolding (used by Modal.jsx; exposed for one-offs) ──────
  modalBackdrop:  "fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm",
  modalContainer: "bg-white rounded-3xl shadow-xl border border-slate-200 w-full overflow-hidden",
  modalHeader:    "px-6 py-4 border-b border-slate-100 flex items-center justify-between",

  // ── Semantic colours ─────────────────────────────────────────────────
  // For one-off backgrounds, badges, alerts, etc. Pick from the palette.
  palette: {
    primary: { bg: "bg-blue-600",    hover: "hover:bg-blue-700",    soft: "bg-blue-50    text-blue-700    border-blue-200"    },
    danger:  { bg: "bg-rose-600",    hover: "hover:bg-rose-700",    soft: "bg-rose-50    text-rose-700    border-rose-200"    },
    success: { bg: "bg-violet-600", hover: "hover:bg-violet-700", soft: "bg-violet-50 text-violet-700 border-violet-200" },
    warning: { bg: "bg-amber-600",   hover: "hover:bg-amber-700",   soft: "bg-amber-50   text-amber-800   border-amber-200"   },
    neutral: { bg: "bg-slate-100",   hover: "hover:bg-slate-200",   soft: "bg-slate-50   text-slate-700   border-slate-200"   },
  },
};
