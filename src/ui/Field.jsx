import { tokens } from "./theme";

// ─────────────────────────────────────────────────────────────────────────
// <Field> — labelled input wrapper for forms. Replaces the repeated
// "<label><input className='...'/></label>" pattern across login, add
// student, password reset, etc.
//
//   <Field label="Email" value={email} onChange={e => setEmail(e.target.value)} />
//   <Field label="Password" type="password" icon={Lock} required />
//   <Field label="Notes" as="textarea" rows={4} />
//
// All standard HTML input props are forwarded. Pass `error` to show a red
// helper line below.
// ─────────────────────────────────────────────────────────────────────────

export default function Field({
  label,
  hint,
  error,
  icon: Icon,
  as = "input",
  className = "",
  id,
  ...rest
}) {
  const fieldId = id || (label ? `field-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` : undefined);

  const inputClass = [
    tokens.field,
    Icon ? "pl-11" : "",
    error ? "border-rose-300 focus:ring-rose-500/20 focus:border-rose-500" : "",
    className,
  ].join(" ");

  return (
    <div>
      {label && (
        <label htmlFor={fieldId} className={tokens.label}>
          {label}
        </label>
      )}
      <div className="relative">
        {Icon && (
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
            <Icon size={18} />
          </span>
        )}
        {as === "textarea" ? (
          <textarea id={fieldId} className={inputClass} {...rest} />
        ) : (
          <input id={fieldId} className={inputClass} {...rest} />
        )}
      </div>
      {hint && !error && (
        <p className="mt-1.5 text-xs text-slate-500 font-medium">{hint}</p>
      )}
      {error && (
        <p className="mt-1.5 text-xs text-rose-600 font-bold">{error}</p>
      )}
    </div>
  );
}
