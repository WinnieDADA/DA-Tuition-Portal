import { useState } from "react";
import { supabase } from "./supabaseClient";
import { Lock, CheckCircle } from "lucide-react";
import Modal  from "./ui/Modal";
import Button from "./ui/Button";
import Field  from "./ui/Field";

/**
 * ChangePasswordModal
 *
 * Props:
 *   onClose   — called after the user successfully updates their password (or cancels in optional mode).
 *   required  — (bool, default false) when true the modal cannot be dismissed and the Cancel
 *               button is hidden.  Used for the first-login mandatory password change flow.
 */
export default function ChangePasswordModal({ onClose, required = false }) {
  const [newPassword, setNewPassword] = useState("");
  const [confirm,     setConfirm]     = useState("");
  const [saving,      setSaving]      = useState(false);
  const [error,       setError]       = useState(null);
  const [success,     setSuccess]     = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) { setError("Password must be at least 8 characters."); return; }
    if (newPassword !== confirm) { setError("Passwords do not match."); return; }
    setSaving(true);

    const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
    if (updateError) {
      setSaving(false);
      setError(updateError.message);
      return;
    }

    // If this was a forced first-login change, clear the flag on the profile.
    if (required) {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        await supabase
          .from("profiles")
          .update({ must_change_password: false })
          .eq("auth_user_id", user.id);
      }
    }

    setSaving(false);
    setSuccess(true);
  }

  // Success state �� no header, no close button needed (the Done button closes).
  if (success) {
    return (
      <Modal open onClose={onClose} size="sm" dismissable={false}>
        <div className="text-center py-2">
          <div className="w-12 h-12 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-3">
            <CheckCircle size={24} className="text-emerald-600" />
          </div>
          <h2 className="text-lg font-black text-slate-900 mb-1">Password updated</h2>
          <p className="text-sm text-slate-500 mb-5">Your new password is active immediately.</p>
          <Button block onClick={onClose}>Done</Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open onClose={required ? undefined : onClose} size="sm"
           title={required ? "Set your password" : "Change password"}
           dismissable={!required}>
      {required && (
        <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-800 font-medium">
          For your security, please set a new password before continuing.
        </div>
      )}
      <div className="flex items-center gap-3 mb-4">
        <div className="w-10 h-10 bg-blue-100 rounded-xl flex items-center justify-center shrink-0">
          <Lock size={18} className="text-blue-600" />
        </div>
        <p className="text-sm text-slate-500 font-medium">
          Pick a new password. At least 8 characters.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <Field
          label="New password"
          type="password"
          required
          value={newPassword}
          onChange={e => setNewPassword(e.target.value)}
          placeholder="Min. 8 characters"
        />
        <Field
          label="Confirm password"
          type="password"
          required
          value={confirm}
          onChange={e => setConfirm(e.target.value)}
          placeholder="Repeat new password"
          error={error}
        />
        <Modal.Footer>
          {!required && <Button variant="secondary" onClick={onClose}>Cancel</Button>}
          <Button type="submit" loading={saving}>
            {saving ? "Saving…" : "Update password"}
          </Button>
        </Modal.Footer>
      </form>
    </Modal>
  );
}
