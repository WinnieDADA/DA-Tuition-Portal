import { createContext, useContext, useState, useCallback, useRef } from "react";
import { AlertTriangle } from "lucide-react";
import Modal from "./Modal";
import Button from "./Button";

// ─────────────────────────────────────────────────────────────────────────
// Confirm system — drop-in replacement for window.confirm() that uses our
// modal style. Imperative API: returns a promise that resolves to true/false.
//
// Wrap your app in <ConfirmProvider>, then anywhere inside:
//
//   const confirm = useConfirm();
//   if (await confirm("Delete this student?")) {
//     // proceed
//   }
//
// Customise:
//   await confirm("Delete?", {
//     description: "This action cannot be undone.",
//     confirmLabel: "Delete",
//     cancelLabel:  "Keep",
//     variant: "danger", // or "primary"
//     title: "Remove student",
//   });
// ─────────────────────────────────────────────────────────────────────────

const ConfirmContext = createContext(null);

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    throw new Error("useConfirm must be used inside a <ConfirmProvider>");
  }
  return ctx;
}

export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null);
  const resolveRef = useRef(null);

  const confirm = useCallback((message, opts = {}) => {
    return new Promise((resolve) => {
      resolveRef.current = resolve;
      setState({
        message,
        title:        opts.title        || "Are you sure?",
        description:  opts.description  || null,
        confirmLabel: opts.confirmLabel || "Confirm",
        cancelLabel:  opts.cancelLabel  || "Cancel",
        variant:      opts.variant      || "danger",
      });
    });
  }, []);

  const handleClose = useCallback((value) => {
    if (resolveRef.current) {
      resolveRef.current(value);
      resolveRef.current = null;
    }
    setState(null);
  }, []);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {state && (
        <Modal
          open
          onClose={() => handleClose(false)}
          title={state.title}
          size="sm"
        >
          <div className="flex gap-4">
            <div className="shrink-0 w-10 h-10 bg-rose-100 rounded-xl flex items-center justify-center">
              <AlertTriangle size={20} className="text-rose-600" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-slate-900 font-bold mb-1">{state.message}</p>
              {state.description && (
                <p className="text-sm text-slate-500 font-medium">{state.description}</p>
              )}
            </div>
          </div>
          <Modal.Footer>
            <Button variant="secondary" onClick={() => handleClose(false)}>
              {state.cancelLabel}
            </Button>
            <Button variant={state.variant} onClick={() => handleClose(true)}>
              {state.confirmLabel}
            </Button>
          </Modal.Footer>
        </Modal>
      )}
    </ConfirmContext.Provider>
  );
}
