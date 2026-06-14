import { X } from "lucide-react";
import { tokens } from "./theme";
import { useEffect, useRef } from "react";

// ─────────────────────────────────────────────────────────────────────────
// <Modal> — drop-in replacement for the bespoke modal scaffolding repeated
// across SessionManager, TutorDirectory, BookletLibrary, ExamHall, etc.
//
//   <Modal open={isOpen} onClose={() => setOpen(false)} title="Reset password">
//     {body content}
//     <Modal.Footer>
//       <Button variant="secondary" onClick={...}>Cancel</Button>
//       <Button onClick={...}>Confirm</Button>
//     </Modal.Footer>
//   </Modal>
//
// Sizes: sm (max-w-sm) | md (max-w-md) | lg (max-w-lg) | xl (max-w-2xl)
// Click on the backdrop closes; press Escape closes — pass dismissable={false}
// to disable that (e.g. for confirmation-required flows).
// ─────────────────────────────────────────────────────────────────────────

const SIZE = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-lg",
  xl: "max-w-2xl",
};

export default function Modal({
  open,
  onClose,
  title,
  size = "md",
  dismissable = true,
  children,
}) {
  const dialogRef = useRef(null);

  // Escape closes the modal (capture phase so it beats any inner handlers)
  useEffect(() => {
    if (!open || !dismissable) return;
    function handleKey(e) {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose?.();
      }
    }
    document.addEventListener("keydown", handleKey, true);
    return () => document.removeEventListener("keydown", handleKey, true);
  }, [open, dismissable, onClose]);

  // Auto-focus the dialog so screen readers announce it on open
  useEffect(() => {
    if (open && dialogRef.current) dialogRef.current.focus();
  }, [open]);

  if (!open) return null;

  const handleBackdropClick = (e) => {
    if (!dismissable) return;
    if (e.target === e.currentTarget) onClose?.();
  };

  return (
    <div className={tokens.modalBackdrop} onClick={handleBackdropClick}>
      <div
        ref={dialogRef}
        className={`${tokens.modalContainer} ${SIZE[size] || SIZE.md}`}
        role="dialog"
        aria-modal="true"
        aria-label={title || undefined}
        tabIndex={-1}
        style={{ outline: "none" }}
      >
        {(title || dismissable) && (
          <div className={tokens.modalHeader}>
            <h3 className="font-black text-slate-900 text-lg">{title}</h3>
            {dismissable && onClose && (
              <button
                onClick={onClose}
                className="text-slate-400 hover:text-slate-700 hover:bg-slate-100 p-1.5 rounded-lg transition"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            )}
          </div>
        )}
        <div className="px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

Modal.Footer = function ModalFooter({ children, align = "right" }) {
  const justify = align === "between" ? "justify-between" : "justify-end";
  return (
    <div className={`flex gap-3 ${justify} pt-5 mt-5 border-t border-slate-100`}>
      {children}
    </div>
  );
};
