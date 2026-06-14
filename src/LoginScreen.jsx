import { useState } from "react";
import { supabase } from "./supabaseClient";
import { Mail, User, LogIn, Lock, GraduationCap, ShieldCheck, KeyRound, ArrowLeft, CheckCircle } from "lucide-react";
import Button from "./ui/Button";
import Field  from "./ui/Field";
import { tokens } from "./ui/theme";
import DACrest from "./ui/DACrest";

const GOOGLE_OAUTH_PENDING_KEY = "da_google_oauth_pending";

// ─── Small in-file helpers ────────────────────────────────────────────────
// (Kept local since they're only used by the login flows.)

function ScreenShell({ children }) {
  return (
    <div className="login-gradient-bg min-h-screen flex flex-col justify-start items-center px-4 py-8 w-full overflow-y-auto">
      {/* Brand header */}
      <div className="mb-5 flex flex-col items-center">
        <img
          src="/da-logo-full.png"
          alt="DA Tuition"
          className="w-60 h-auto mix-blend-multiply select-none pointer-events-none"
          draggable={false}
        />
      </div>
      {/* Card */}
      <div className="w-full max-w-[420px] bg-white rounded-2xl shadow-lg shadow-slate-900/10 px-8 py-8">
        {children}
      </div>
      {/* Footer */}
      <p className="mt-6 text-slate-500 text-xs font-medium tracking-wider">
        © {new Date().getFullYear()} DA Tuition. All rights reserved.
      </p>
    </div>
  );
}

function ErrorBanner({ message }) {
  if (!message) return null;
  return (
    <div className={`mb-5 p-4 rounded-2xl text-sm font-semibold text-center ${tokens.palette.danger.soft} border`}>
      {message}
    </div>
  );
}

function BackLink({ onClick, label = "Back to login" }) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-2 text-slate-400 hover:text-slate-600 text-sm font-bold mb-6 transition-colors"
    >
      <ArrowLeft size={15} /> {label}
    </button>
  );
}

// ─── Component ─────────────────────────────────────────────────────────────

export default function LoginScreen({ onLogin }) {
  const [activeTab, setActiveTab] = useState("student"); // "student" | "staff"
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Staff login fields
  const [email,    setEmail]    = useState("");
  const [password, setPassword] = useState("");

  // Student login fields
  const [studentId,       setStudentId]       = useState("");
  const [studentPassword, setStudentPassword] = useState("");

  // Tutor registration flow: null | 'code' | 'register' | 'success'
  const [tutorStep,    setTutorStep]    = useState(null);
  const [inviteCode,   setInviteCode]   = useState("");
  const [regName,      setRegName]      = useState("");
  const [regEmail,     setRegEmail]     = useState("");

  const handleStudentLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const id = studentId.trim();
      // Students authenticate via Supabase Auth with a synthetic email that is
      // never shown in the UI. The student continues to type only their ID + password.
      const syntheticEmail = `${id}@students.datuition.local`;
      const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
        email:    syntheticEmail,
        password: studentPassword,
      });
      // Keep the error message deliberately ambiguous to avoid leaking which IDs exist.
      if (authError || !authData?.user) throw new Error("Incorrect student ID or password.");

      // Check whether a first-login password change is required.
      let { data: profileData } = await supabase
        .from("profiles")
        .select("student_id, must_change_password")
        .eq("auth_user_id", authData.user.id)
        .maybeSingle();

      if (!profileData) {
        const { data: typedProfile } = await supabase
          .from("profiles")
          .select("student_id, must_change_password")
          .ilike("student_id", id)
          .maybeSingle();
        profileData = typedProfile;
      }

      onLogin("student", profileData?.student_id || id, profileData?.must_change_password ?? false);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleStaffLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const { data: authData, error: authError } = await supabase.auth.signInWithPassword({ email, password });
      if (authError) {
        if (authError.message?.toLowerCase().includes("banned")) {
          throw new Error("This account has been archived. Contact your admin to reinstate access.");
        }
        throw authError;
      }

      const { data: roleData, error: roleError } = await supabase
        .from("staff_roles")
        .select("role, status, full_name")
        .eq("id", authData.user.id)
        .single();

      if (roleError || !roleData) {
        await supabase.auth.signOut();
        throw new Error("Account verified, but no staff role assigned. Contact Admin.");
      }

      if (roleData.status === "pending") {
        await supabase.auth.signOut();
        throw new Error("Your account is pending approval. An admin will review it shortly.");
      }

      // Update email in staff_roles in case it changed
      await supabase.from("staff_roles").update({ email: authData.user.email }).eq("id", authData.user.id);

      onLogin(roleData.role, authData.user.id, false, roleData.full_name || "");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleStaffLogin = async () => {
    setLoading(true);
    setError(null);
    try {
      sessionStorage.setItem(GOOGLE_OAUTH_PENDING_KEY, "1");
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: window.location.origin,
          queryParams: {
            prompt: "select_account",
          },
        },
      });
      if (oauthError) {
        sessionStorage.removeItem(GOOGLE_OAUTH_PENDING_KEY);
        throw oauthError;
      }
    } catch (err) {
      setError(err.message || "Could not start Google login.");
      setLoading(false);
    }
  };

  // Step 1: verify invite code via a SECURITY DEFINER RPC so that
  // app_settings.tutor_invite_code is never directly readable by anon clients.
  async function handleCodeSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const { data: valid, error: rpcError } = await supabase
        .rpc("verify_tutor_invite_code", { p_code: inviteCode.trim() });

      if (rpcError) throw new Error("Could not verify code. Please try again.");
      if (!valid)   throw new Error("Incorrect invite code. Please check with your admin.");

      setTutorStep("register");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  // Step 2: store application in pending_tutors (no auth account yet)
  async function handleRegisterSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (!regName.trim())  throw new Error("Please enter your full name.");
      if (!regEmail.trim()) throw new Error("Please enter your email address.");

      const { data: existing } = await supabase
        .from("pending_tutors")
        .select("id")
        .eq("email", regEmail.trim().toLowerCase())
        .maybeSingle();

      if (existing) {
        throw new Error("An application with this email already exists. Please wait for admin approval.");
      }

      const { data: activeStaff } = await supabase
        .from("staff_roles")
        .select("id, status")
        .eq("email", regEmail.trim().toLowerCase())
        .maybeSingle();

      // Block re-registration only for active accounts.
      // Archived tutors are allowed to re-apply — approve-tutor handles restoration.
      if (activeStaff && activeStaff.status !== "archived") {
        throw new Error("An account with this email already exists. Please log in using the Staff tab.");
      }

      const { error: insertError } = await supabase.from("pending_tutors").insert({
        full_name: regName.trim(),
        email:     regEmail.trim().toLowerCase(),
      });

      if (insertError) throw insertError;
      setTutorStep("success");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function resetTutorFlow() {
    setTutorStep(null);
    setInviteCode("");
    setRegName("");
    setRegEmail("");
    setError(null);
  }

  // ── Tutor registration: success ────────────────────────────────────────
  if (tutorStep === "success") {
    return (
      <ScreenShell>
        <div className="text-center">
          <div className="w-16 h-16 bg-violet-100 rounded-full flex items-center justify-center mx-auto mb-5">
            <CheckCircle size={32} className="text-violet-600" />
          </div>
          <h2 className="text-2xl font-black text-slate-900 mb-2">Application Submitted!</h2>
          <p className="text-slate-500 text-sm leading-relaxed mb-6">
            Your account has been created and is pending approval. An admin will review your application and activate your account shortly.
          </p>
          <Button variant="secondary" size="lg" block onClick={resetTutorFlow}>
            Back to Login
          </Button>
        </div>
      </ScreenShell>
    );
  }

  // ── Tutor registration: invite code ────────────────────────────────────
  if (tutorStep === "code") {
    return (
      <ScreenShell subtitle="Tutor Registration">
        <BackLink onClick={resetTutorFlow} />
        <h2 className="text-xl font-black text-slate-900 mb-1">Enter Invite Code</h2>
        <p className="text-sm text-slate-500 mb-6">Ask your admin for the tutor invite code to get started.</p>
        <ErrorBanner message={error} />
        <form onSubmit={handleCodeSubmit} className="space-y-4">
          <Field
            label="Invite code"
            icon={KeyRound}
            required
            value={inviteCode}
            onChange={e => setInviteCode(e.target.value)}
            placeholder="e.g. MATHENG2025"
            className="font-bold tracking-widest uppercase"
          />
          <Button type="submit" size="lg" block loading={loading}>
            {loading ? "Verifying…" : "Continue"}
          </Button>
        </form>
      </ScreenShell>
    );
  }

  // ── Tutor registration: name + email ───────────────────────────────────
  if (tutorStep === "register") {
    return (
      <ScreenShell subtitle="Create Tutor Account">
        <BackLink onClick={() => { setTutorStep("code"); setError(null); }} label="Back" />
        <h2 className="text-xl font-black text-slate-900 mb-1">Create your account</h2>
        <p className="text-sm text-slate-500 mb-6">Fill in your details. An admin will approve your account before you can log in.</p>
        <ErrorBanner message={error} />
        <form onSubmit={handleRegisterSubmit} className="space-y-4">
          <Field
            label="Full name"
            icon={User}
            required
            value={regName}
            onChange={e => setRegName(e.target.value)}
            placeholder="Full name"
          />
          <Field
            label="Email"
            type="email"
            icon={Mail}
            required
            value={regEmail}
            onChange={e => setRegEmail(e.target.value)}
            placeholder="Email address"
          />
          <p className="text-xs text-slate-400 leading-relaxed">
            Your account will be reviewed by an admin. Once approved, you can use Google login or backup staff credentials.
          </p>
          <Button type="submit" size="lg" block loading={loading}>
            {loading ? "Submitting…" : "Submit Application"}
          </Button>
        </form>
      </ScreenShell>
    );
  }

  // ── Main login ─────────────────────────────────────────────────────────
  return (
    <ScreenShell>
      {/* Tab switcher */}
      <div className="flex border-b border-slate-200 mb-7">
        {[
          { id: "student", label: "Student", Icon: GraduationCap },
          { id: "staff",   label: "Staff",   Icon: ShieldCheck   },
        ].map(({ id, label, Icon }) => (
          <button
            key={id}
            onClick={() => { setActiveTab(id); setError(null); }}
            className={`flex-1 py-3 flex justify-center items-center gap-2 font-semibold text-sm transition-all border-b-2 -mb-px ${
              activeTab === id
                ? "border-da-navy text-da-navy"
                : "border-transparent text-slate-400 hover:text-slate-600"
            }`}
          >
            <Icon size={16} /> {label}
          </button>
        ))}
      </div>

      <ErrorBanner message={error} />

      {activeTab === "student" && (
        <form onSubmit={handleStudentLogin} className="space-y-5">
          <Field
            label="Student ID"
            icon={User}
            required
            value={studentId}
            onChange={e => setStudentId(e.target.value)}
            placeholder="Your student ID"
          />
          <Field
            label="Password"
            type="password"
            icon={Lock}
            required
            value={studentPassword}
            onChange={e => setStudentPassword(e.target.value)}
            placeholder="Your password"
          />
          <Button type="submit" size="lg" block loading={loading} icon={loading ? null : LogIn} iconRight>
            {loading ? "Authenticating…" : "Enter Portal"}
          </Button>
        </form>
      )}

      {activeTab === "staff" && (
        <>
          <Button
            type="button"
            size="lg"
            block
            variant="secondary"
            loading={loading}
            icon={loading ? null : ShieldCheck}
            onClick={handleGoogleStaffLogin}
          >
            {loading ? "Opening Google..." : "Continue with Google"}
          </Button>

          <div className="flex items-center gap-3 my-5">
            <div className="h-px flex-1 bg-slate-100" />
            <span className="text-[11px] font-black uppercase tracking-wide text-slate-400">
              Backup staff login
            </span>
            <div className="h-px flex-1 bg-slate-100" />
          </div>

          <form onSubmit={handleStaffLogin} className="space-y-5">
            <Field
              label="Email"
              type="email"
              icon={Mail}
              required
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="admin@tuition.com"
            />
            <Field
              label="Password"
              type="password"
              icon={Lock}
              required
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="••••••••"
            />
            <Button
              type="submit"
              size="lg"
              block
              loading={loading}
              icon={loading ? null : LogIn}
              iconRight
            >
              {loading ? "Authenticating…" : "Access Dashboard"}
            </Button>
          </form>

          <div className="mt-6 pt-6 border-t border-slate-100 text-center">
            <p className="text-xs text-slate-400 mb-2">New tutor joining the team?</p>
            <button
              onClick={() => { setTutorStep("code"); setError(null); }}
              className="text-sm font-bold text-da-navy hover:text-da-navy-700 transition-colors"
            >
              Create a tutor account →
            </button>
          </div>
        </>
      )}
    </ScreenShell>
  );
}
