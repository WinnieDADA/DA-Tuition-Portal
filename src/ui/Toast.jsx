import { createContext, useContext, useState, useCallback, useEffect } from "react";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";

// ─────────────────────────────────────────────────────────────────────────
// Toast system — global success/error/info messages, replacing alert().
//
// Wrap your app in <ToastProvider>, then anywhere inside:
//
//   const toast = useToast();
//   toast.success("Student added");
//   toast.error("Bulk import failed", { description: err.message });
//   toast.info("3 students re-imported");
//
// Toasts auto-dismiss after 4 seconds (configurable per toast) and stack
// in the bottom-right corner.
// ─────────────────────────────────────────────────────────────────────────

const ToastContext = createContext(null);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used inside a <ToastProvider>");
  }
  return ctx;
}

const STYLES = {
  success: {
    bar:   "border-emerald-200 bg-white",
    accent:"bg-emerald-500",
    Icon:  CheckCircle2,
    iconColor: "text-emerald-600",
  },
  error: {
    bar:   "border-rose-200 bg-white",
    accent:"bg-rose-500",
    Icon:  AlertCircle,
    iconColor: "text-rose-600",
  },
  info: {
    bar:   "border-blue-200 bg-white",
    accent:"bg-blue-500",
    Icon:  Info,
    iconColor: "text-blue-600",
  },
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const push = useCallback((variant, message, opts = {}) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const duration = opts.duration ?? 4000;
    setToasts(prev => [...prev, { id, variant, message, description: opts.description }]);
    if (duration > 0) {
      setTimeout(() => dismiss(id), duration);
    }
    return id;
  }, [dismiss]);

  const api = {
    success: (msg, opts) => push("success", msg, opts),
    error:   (msg, opts) => push("error",   msg, opts),
    info:    (msg, opts) => push("info",    msg, opts),
    dismiss,
  };

  return (
    <ToastContext.Provider value={api}>
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </ToastContext.Provider>
  );
}

function ToastViewport({ toasts, onDismiss }) {
  return (
    <div
      className="fixed bottom-6 right-6 z-[100] flex flex-col gap-3 max-w-sm w-[calc(100vw-3rem)] sm:w-96 pointer-events-none"
      aria-live="polite"
      aria-atomic="true"
    >
      {toasts.map(t => (
        <ToastItem key={t.id} {...t} onDismiss={() => onDismiss(t.id)} />
      ))}
    </div>
  );
}

function ToastItem({ variant, message, description, onDismiss }) {
  const style = STYLES[variant] || STYLES.info;
  const { Icon } = style;
  const [entering, setEntering] = useState(true);

  useEffect(() => {
    const t = requestAnimationFrame(() => setEntering(false));
    return () => cancelAnimationFrame(t);
  }, []);

  return (
    <div
      className={`pointer-events-auto relative overflow-hidden border rounded-2xl shadow-lg ${style.bar} transform transition-all duration-200 ${
        entering ? "translate-y-3 opacity-0" : "translate-y-0 opacity-100"
      }`}
      role="status"
    >
      {/* Accent bar */}
      <div className={`absolute left-0 top-0 bottom-0 w-1 ${style.accent}`} />
      <div className="pl-4 pr-3 py-3.5 flex items-start gap-3">
        <Icon size={18} className={`${style.iconColor} shrink-0 mt-0.5`} />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-slate-900 break-words">{message}</p>
          {description && (
            <p className="text-xs text-slate-500 font-medium mt-0.5 break-words">{description}</p>
          )}
        </div>
        <button
          onClick={onDismiss}
          className="shrink-0 text-slate-400 hover:text-slate-700 hover:bg-slate-100 p-1 rounded-md transition -mt-0.5"
          aria-label="Dismiss"
        >
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
