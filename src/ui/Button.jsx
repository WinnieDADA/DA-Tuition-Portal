// ─────────────────────────────────────────────────────────────────────────
// <Button> — the only button you should reach for in new code.
//
//   <Button>Save</Button>                    // primary, md
//   <Button variant="danger">Delete</Button>
//   <Button variant="secondary" size="sm">Cancel</Button>
//   <Button variant="ghost" icon={X} />      // icon-only
//   <Button loading>Saving…</Button>          // spinner replaces icon
//
// Variants: primary | secondary | danger | success | warning | ghost
// Sizes:    sm | md | lg
// Block:    set `block` for full-width
// ─────────────────────────────────────────────────────────────────────────
const VARIANTS = {
  primary:
    "bg-da-navy hover:bg-da-navy-800 text-da-gold shadow-sm hover:shadow-md border border-da-gold/30",
  secondary:
    "bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300",
  danger:
    "bg-rose-600 hover:bg-rose-700 text-white shadow-sm hover:shadow-md",
  success:
    "bg-violet-600 hover:bg-violet-700 text-white shadow-sm hover:shadow-md",
  warning:
    "bg-amber-500 hover:bg-amber-600 text-white shadow-sm hover:shadow-md",
  ghost:
    "bg-transparent text-slate-600 hover:bg-slate-100",
};

const SIZES = {
  sm: "text-xs   px-3 py-1.5 rounded-lg  gap-1.5",
  md: "text-sm   px-5 py-2.5 rounded-xl  gap-2",
  lg: "text-base px-6 py-3.5 rounded-2xl gap-2",
};

const ICON_SIZE = { sm: 14, md: 16, lg: 18 };

export default function Button({
  children,
  variant   = "primary",
  size      = "md",
  block     = false,
  loading   = false,
  disabled  = false,
  icon: Icon,
  iconRight = false,
  type      = "button",
  className = "",
  ...rest
}) {
  const isDisabled = disabled || loading;
  const base =
    "inline-flex items-center justify-center font-bold " +
    "transition-all disabled:opacity-50 disabled:cursor-not-allowed " +
    "focus:outline-none focus:ring-2 focus:ring-da-gold/30";

  const cls = [
    base,
    VARIANTS[variant] || VARIANTS.primary,
    SIZES[size] || SIZES.md,
    block ? "w-full" : "",
    className,
  ].join(" ");

  const iconEl = loading ? (
    <Spinner size={ICON_SIZE[size]} />
  ) : Icon ? (
    <Icon size={ICON_SIZE[size]} />
  ) : null;

  return (
    <button
      type={type}
      className={cls}
      disabled={isDisabled}
      {...rest}
    >
      {!iconRight && iconEl}
      {children}
      {iconRight && iconEl}
    </button>
  );
}

function Spinner({ size = 16 }) {
  return (
    <div
      className="border-2 border-white/40 border-t-white rounded-full animate-spin"
      style={{ width: size, height: size }}
    />
  );
}
