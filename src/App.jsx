import { useState, useEffect, useRef } from "react";
import { motion as Motion, AnimatePresence } from "framer-motion";
import { supabase } from "./supabaseClient";
import LoginScreen from "./LoginScreen";
import QuestionEngine from "./QuestionEngine";
import StudentDashboard from "./StudentDashboard";
import SessionManager from "./SessionManager";
import RecordsView from "./RecordsView";
import DACrest from "./ui/DACrest";
import Dashboard from "./Dashboard";
import ParentDashboard from "./ParentDashboard";
import CodenameDirectory from "./CodenameDirectory";
import TutorStudentProfile from "./TutorStudentProfile";
import BookletLibrary from "./BookletLibrary";
import ChangeLog from "./ChangeLog";
import TutorDirectory from "./TutorDirectory";
import AdminAnalytics from "./AdminAnalytics";
import EnrollmentRequests from "./EnrollmentRequests";
import CoverQueue from "./CoverQueue";
import PayRecordsView from "./PayRecordsView";
import NotificationBell from "./NotificationBell";
import ChangePasswordModal from "./ChangePasswordModal";
import { ThemeProvider, useTheme } from "./ThemeContext";
import { MotionProvider } from "./MotionContext";
import { ToastProvider } from "./ui/Toast";
import { ConfirmProvider } from "./ui/Confirm";
import PageTransition from "./ui/PageTransition";
import { THEME_SETS } from "./lib/pastelTheme.js";
import SettingsView from "./SettingsView";
import PWAInstallPrompt from "./PWAInstallPrompt";
import {
  Users, BookOpen, Settings, LogOut, ClipboardList,
  LayoutDashboard, Menu, X, Hash, Library, ScrollText, Moon, Sun, UserCog, BarChart2,
  ChevronDown, ChevronUp, ChevronRight, Sparkles, ClipboardCheck, CalendarClock, Receipt,
} from "lucide-react";

const ALL_PALETTE_IDS = THEME_SETS.map((_, index) => `palette_${index}`);

// ── Combined view: Sessions & Students + Class Records ────────────────────────
function SessionsView({ onImpersonate, onViewProfile, role, tutorId, currentUserId, currentUserName, onCoverMode, coverSessions, highlightSession, onClearHighlight }) {
  const [sub, setSub] = useState("students");
  return (
    <div className="flex flex-col h-full">
      <div className="flex gap-1 px-4 pt-4 pb-0 bg-slate-50 border-b border-slate-200 shrink-0">
        {[
          { id: "students", label: "Students", icon: Users },
          { id: "records",  label: "Records",  icon: ClipboardList },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setSub(id)}
            className={`flex items-center gap-1.5 px-4 py-2.5 rounded-t-xl text-sm font-bold border-b-2 transition-all ${
              sub === id
                ? "border-blue-600 text-blue-700 bg-white"
                : "border-transparent text-slate-500 hover:text-slate-700"
            }`}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto">
        {sub === "students" ? (
          <SessionManager
            onImpersonate={onImpersonate}
            onViewProfile={onViewProfile}
            role={role}
            tutorId={tutorId}
            currentUserId={currentUserId}
            currentUserName={currentUserName}
            onCoverMode={onCoverMode}
            coverSessions={coverSessions}
            highlightSession={highlightSession}
            onClearHighlight={onClearHighlight}
          />
        ) : (
          <RecordsView tutorId={tutorId} />
        )}
      </div>
    </div>
  );
}

// ── Combined view: Tutors + Enrollment Requests + Cover Queue ─────────────────
function StaffView({ onImpersonate }) {
  const [sub, setSub] = useState("tutors");
  return (
    <div className="flex flex-col h-full">
      <div className="flex gap-1 px-4 pt-4 pb-0 bg-slate-50 border-b border-slate-200 shrink-0">
        {[
          { id: "tutors",      label: "Tutors",   icon: UserCog        },
          { id: "enrollments", label: "Requests", icon: ClipboardCheck },
          { id: "cover",       label: "Cover",    icon: CalendarClock  },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setSub(id)}
            className={`flex items-center gap-1.5 px-4 py-2.5 rounded-t-xl text-sm font-bold border-b-2 transition-all ${
              sub === id
                ? "border-blue-600 text-blue-700 bg-white"
                : "border-transparent text-slate-500 hover:text-slate-700"
            }`}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto">
        {sub === "tutors"        ? <TutorDirectory onImpersonate={onImpersonate} />
         : sub === "enrollments" ? <EnrollmentRequests />
         : <CoverQueue />}
      </div>
    </div>
  );
}

const NAV_ITEMS = [
  { id: "overview",    label: "Home",          icon: LayoutDashboard, roles: ["admin", "teacher"] },
  { id: "sessions",    label: "Sessions",      icon: Users,           roles: ["admin", "teacher"] },
  { id: "engine",      label: "Question Bank", icon: BookOpen,        roles: ["admin", "teacher"] },
  { id: "staff",       label: "Staff",         icon: UserCog,         roles: ["admin"]            },
  { id: "pay-records", label: "Pay Records",   icon: Receipt,         roles: ["admin"]            },
  { id: "settings",    label: "Settings",      icon: Settings,        roles: ["admin", "teacher"] },
];

// Secondary nav — hidden behind a "More" toggle
const NAV_ITEMS_SECONDARY = [
  { id: "codenames",  label: "Codenames",           icon: Hash,            roles: ["admin", "teacher"] },
  { id: "booklets",   label: "Booklet Library",     icon: Library,         roles: ["admin"]            },
  { id: "platform",   label: "Centre Analytics",    icon: BarChart2,       roles: ["admin"]            },
  { id: "changelog",  label: "Changelog",           icon: ScrollText,      roles: ["admin", "teacher"] },
];

// ── Session timeout constants ─────────────────────────────────────────────────
// Sessions last up to SESSION_DURATION_MS from login time.
// Because we use sessionStorage (not localStorage), closing the browser tab
// wipes the timestamp → user must log in again even if the JWT is still valid.
const SESSION_DURATION_MS = 10 * 60 * 60 * 1000; // 10 hours
const SESSION_KEY = "da_session_start";
const GOOGLE_OAUTH_PENDING_KEY = "da_google_oauth_pending";

function AppInner() {
  const { setRandomPaletteIds, setThemeScope } = useTheme();
  const [isLoggedIn, setIsLoggedIn]   = useState(false);
  const [role, setRole]               = useState(null);
  const [currentUserId, setCurrentUserId] = useState(null);           // staff auth UUID
  const [currentStudentId, setCurrentStudentId]       = useState(null);
  const [impersonatedStudentId, setImpersonatedStudentId] = useState(null);
  const [impersonatedTutorId, setImpersonatedTutorId]   = useState(null);
  const [impersonatedTutorName, setImpersonatedTutorName] = useState(null);
  const [coverTutorId,       setCoverTutorId]       = useState(null);
  const [coverTutorName,     setCoverTutorName]     = useState(null);
  const [coverSessions,      setCoverSessions]      = useState(null); // string[] of session_times being covered
  const [currentUserName, setCurrentUserName] = useState("");
  const [teacherView, setTeacherView] = useState("overview");
  const [sidebarOpen,  setSidebarOpen]  = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    try { return parseInt(localStorage.getItem('tutor_sidebar_width') || '256', 10); } catch { return 256; }
  });
  const [isDragging,   setIsDragging]   = useState(false);
  const dragStartX = useRef(0);
  const dragStartW = useRef(0);
  const swipeTouchStartX = useRef(null);
  const swipeTouchStartY = useRef(null);
  // Always holds the latest handleLogout so the expiry interval can call it
  // without needing to be recreated on every render.
  const logoutRef  = useRef(null);
  // Derived — icon-only mode when narrower than 100px
  const sidebarCollapsed = sidebarWidth < 100;

  function startSidebarDrag(e) {
    e.preventDefault();
    dragStartX.current = e.clientX;
    dragStartW.current = sidebarWidth;
    setIsDragging(true);

    // Capture the pointer so the drag keeps firing even if the cursor
    // (or finger) leaves the handle element.
    const pointerId = e.pointerId;
    const target    = e.currentTarget;
    if (pointerId != null && target?.setPointerCapture) {
      try { target.setPointerCapture(pointerId); } catch {}
    }

    function onMove(ev) {
      const next = Math.max(64, Math.min(480, dragStartW.current + ev.clientX - dragStartX.current));
      setSidebarWidth(next);
    }
    function onUp() {
      setIsDragging(false);
      setSidebarWidth(w => {
        const snapped = w < 100 ? 64 : Math.max(160, w);
        try { localStorage.setItem('tutor_sidebar_width', String(snapped)); } catch {}
        return snapped;
      });
      if (pointerId != null && target?.releasePointerCapture) {
        try { target.releasePointerCapture(pointerId); } catch {}
      }
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup',   onUp);
      document.removeEventListener('pointercancel', onUp);
    }

    // Pointer events unify mouse, touch and pen handling — no separate
    // touchstart/touchmove pathway needed for tablets.
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup',   onUp);
    document.addEventListener('pointercancel', onUp);
  }
  // Suppress text selection while dragging the sidebar
  useEffect(() => {
    if (isDragging) {
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'col-resize';
    } else {
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    }
    return () => {
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
    };
  }, [isDragging]);

  const [highlightSession, setHighlightSession] = useState(null);
  const [navMoreOpen, setNavMoreOpen] = useState(false);

  // Close mobile sidebar and nav "More" dropdown on Escape
  useEffect(() => {
    function handleKey(e) {
      if (e.key !== "Escape") return;
      if (sidebarOpen) setSidebarOpen(false);
      if (navMoreOpen) setNavMoreOpen(false);
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [sidebarOpen, navMoreOpen]);

  function handleSwipeTouchStart(e) {
    swipeTouchStartX.current = e.touches[0].clientX;
    swipeTouchStartY.current = e.touches[0].clientY;
  }
  function handleSwipeTouchEnd(e) {
    if (swipeTouchStartX.current == null) return;
    const startX = swipeTouchStartX.current;
    const dx = e.changedTouches[0].clientX - startX;
    const dy = Math.abs(e.changedTouches[0].clientY - swipeTouchStartY.current);
    swipeTouchStartX.current = null;
    swipeTouchStartY.current = null;
    if (dy > 60) return; // diagonal scroll — ignore
    if (startX < 30 && dx > 60) {
      setSidebarOpen(true);  // right-swipe from left edge → open
    } else if (dx < -60) {
      setSidebarOpen(false); // left-swipe → close
    }
  }

  const [profileStudent, setProfileStudent] = useState(null);
  const [showChangePwd, setShowChangePwd]   = useState(false);
  const [mustChangePwd, setMustChangePwd]   = useState(false); // true = first-login forced change
  const activeThemeScope = impersonatedStudentId
    ? `student:${impersonatedStudentId}`
    : role === "student" && currentStudentId
    ? `student:${currentStudentId}`
    : (role === "admin" || role === "teacher") && currentUserId
    ? `staff:${currentUserId}`
    : role || "global";

  useEffect(() => {
    setThemeScope(activeThemeScope);
  }, [activeThemeScope, setThemeScope]);

  useEffect(() => {
    if ((role === "admin" || role === "teacher") && !impersonatedStudentId) {
      setRandomPaletteIds(ALL_PALETTE_IDS);
    }
  }, [role, impersonatedStudentId, setRandomPaletteIds]);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session) return; // No session — show login screen. No localStorage fallback.

      // ── Session-timeout gate ──────────────────────────────────────────────
      // We use sessionStorage so the timestamp is wiped whenever the browser
      // tab is closed — preventing auto-login on next open.
      // If the timestamp is missing (new tab / browser closed) OR is older
      // than SESSION_DURATION_MS, kill the JWT and show the login screen.
      const raw = sessionStorage.getItem(SESSION_KEY);
      const oauthPending = sessionStorage.getItem(GOOGLE_OAUTH_PENDING_KEY);
      if (!raw && oauthPending) {
        sessionStorage.removeItem(GOOGLE_OAUTH_PENDING_KEY);
        sessionStorage.setItem(SESSION_KEY, String(Date.now()));
      } else if (!raw || Date.now() - parseInt(raw, 10) > SESSION_DURATION_MS) {
        await supabase.auth.signOut();
        return;
      }
      // ─────────────────────────────────────────────────────────────────────

      const userId    = session.user.id;
      const userEmail = session.user.email;

      // ── 1. Staff (admin / teacher) ────────────────────────────────────────
      const staffSelect = "id, role, status, full_name, email";
      const { data: staffById } = await supabase
        .from("staff_roles")
        .select(staffSelect)
        .eq("id", userId)
        .maybeSingle();
      let staffData = staffById;

      if (!staffData && userEmail && session.user.app_metadata?.provider === "google") {
        const { data: googleStaff } = await supabase
          .rpc("resolve_staff_google_login", { p_email: userEmail.toLowerCase() })
          .maybeSingle();
        staffData = googleStaff;
      }

      if (staffData) {
        if (staffData.status === "pending") {
          await supabase.auth.signOut();
          return;
        }
        if (userEmail && staffData.email !== userEmail) {
          await supabase.from("staff_roles").update({ email: userEmail }).eq("id", staffData.id);
        }
        if (staffData.full_name) setCurrentUserName(staffData.full_name);
        handleLogin(staffData.role, staffData.id);
        return;
      }

      if (session.user.app_metadata?.provider === "google") {
        await supabase.auth.signOut();
        sessionStorage.removeItem(SESSION_KEY);
        return;
      }

      // ── 2. Parent ─────────────────────��──────────────────────────��────────
      const { data: parentData } = await supabase
        .from("parent_profiles")
        .select("student_id")
        .eq("id", userId)
        .maybeSingle();
      if (parentData) { handleLogin("parent", parentData.student_id); return; }

      // ── 3. Student (auth_user_id links the session to a profile) ─────────
      const { data: studentData } = await supabase
        .from("profiles")
        .select("student_id, must_change_password")
        .eq("auth_user_id", userId)
        .single();

      if (studentData) {
        handleLogin("student", studentData.student_id);
        if (studentData.must_change_password) setShowChangePwd(true);
      }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // assignedRole, id, mustChangePwd (students only)
  const handleLogin = (assignedRole, id, mustChangePwd = false, name = "") => {
    // Stamp the login time so the expiry check knows when this session started.
    sessionStorage.setItem(SESSION_KEY, String(Date.now()));
    setRole(assignedRole);
    if (assignedRole === "student" || assignedRole === "parent") {
      setCurrentStudentId(id);
    } else {
      setCurrentUserId(id);
      setTeacherView("overview");
      if (name) setCurrentUserName(name);
    }
    if (mustChangePwd) {
      setMustChangePwd(true);
      setShowChangePwd(true);
    }
    setIsLoggedIn(true);
  };

  const handleLogout = async () => {
    sessionStorage.removeItem(SESSION_KEY);
    // Always sign out via Supabase Auth — works for all roles including students.
    await supabase.auth.signOut();
    setIsLoggedIn(false);
    setRole(null);
    setCurrentStudentId(null);
    setCurrentUserId(null);
    setImpersonatedStudentId(null);
    setImpersonatedTutorId(null);
    setImpersonatedTutorName(null);
    setCoverTutorId(null);
    setCoverTutorName(null);
    setShowChangePwd(false);
    setMustChangePwd(false);
  };

  // Keep logoutRef pointing at the latest handleLogout on every render.
  useEffect(() => { logoutRef.current = handleLogout; });

  // Periodically (every 60 s) and whenever the user returns to the tab,
  // check whether the session has aged past SESSION_DURATION_MS and force
  // logout if so.
  useEffect(() => {
    const check = () => {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (raw && Date.now() - parseInt(raw, 10) > SESSION_DURATION_MS) {
        logoutRef.current?.();
      }
    };
    const timer = setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function navigate(view) {
    setTeacherView(view);
    setSidebarOpen(false);
    // Auto-expand More if navigating to a secondary item
    if (NAV_ITEMS_SECONDARY.some(item => item.id === view)) setNavMoreOpen(true);
  }

  function handleImpersonateTutor({ id, name }) {
    setImpersonatedTutorId(id);
    setImpersonatedTutorName(name);
    setTeacherView("sessions"); // land on the Sessions view for that tutor
  }

  function exitTutorView() {
    setImpersonatedTutorId(null);
    setImpersonatedTutorName(null);
    setTeacherView("staff");
  }

  function handleCoverMode({ id, name, sessions }) {
    setCoverTutorId(id);
    setCoverTutorName(name);
    setCoverSessions(sessions && sessions.length > 0 ? sessions : null);
    setTeacherView("sessions");
  }

  function exitCoverMode() {
    setCoverTutorId(null);
    setCoverTutorName(null);
    setCoverSessions(null);
  }

  // Resolve which tutor's students to show in SessionManager / Dashboard
  // Priority: admin impersonation > cover mode > teacher's own id > null (admin sees all)
  const activeTutorId = impersonatedTutorId
    ? impersonatedTutorId
    : coverTutorId
    ? coverTutorId
    : role === "teacher"
    ? currentUserId
    : null;

  const visibleNav          = NAV_ITEMS.filter(item => item.roles.includes(role));
  const visibleSecondaryNav = NAV_ITEMS_SECONDARY.filter(item => item.roles.includes(role));

  // ── 0. LOGIN ───────────────────────────────────────────────────────────────
  if (!isLoggedIn) return <LoginScreen onLogin={handleLogin} />;

  // ── 1. PARENT VIEW ────────────────────────────────────────────────────────
  if (role === "parent") {
    return <ParentDashboard studentId={currentStudentId} onLogout={handleLogout} />;
  }

  // ── 1b. STUDENT VIEW ───────────────────────────────────────────────────────
  if (role === "student" || impersonatedStudentId) {
    const activeStudentId = role === "student" ? currentStudentId : impersonatedStudentId;
    return (
      <div className="flex flex-col h-screen overflow-hidden bg-slate-50 w-full">
        {(role === "admin" || role === "teacher") && impersonatedStudentId && (
          <div className="bg-amber-600 text-white px-4 py-2 flex justify-between items-center text-xs font-bold shadow-md w-full z-50 shrink-0">
            <span>VIEWING AS STUDENT: {impersonatedStudentId}</span>
            <button
              onClick={() => setImpersonatedStudentId(null)}
              className="bg-white/20 hover:bg-white/30 px-3 py-1 rounded-md transition-all font-bold"
            >
              Exit Student View
            </button>
          </div>
        )}
        {/* First-login forced password change — blocks all other UI */}
        {showChangePwd && mustChangePwd && role === "student" && (
          <ChangePasswordModal
            required
            onClose={() => { setShowChangePwd(false); setMustChangePwd(false); }}
          />
        )}
        <div className="flex-1 overflow-hidden">
          <StudentDashboard
            studentId={activeStudentId}
            viewOnly={impersonatedStudentId !== null}
            onLogout={role === "student" ? handleLogout : null}
          />
        </div>
      </div>
    );
  }

  // ── 2. TUTOR STUDENT PROFILE (full-screen overlay) ────────────────────────
  if (profileStudent) {
    return (
      <TutorStudentProfile
        student={profileStudent}
        onBack={() => setProfileStudent(null)}
      />
    );
  }

  // ── 3. ADMIN / TEACHER VIEW ────────────────────────────────────────────────
  return (
    <div
      className="flex min-h-screen w-full bg-slate-50 relative"
      onTouchStart={handleSwipeTouchStart}
      onTouchEnd={handleSwipeTouchEnd}
    >

      {/* Mobile overlay backdrop */}
      <AnimatePresence>
        {sidebarOpen && (
          <Motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="fixed inset-0 bg-black/40 z-20 md:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* Sidebar */}
      <Motion.aside
        initial={false}
        animate={{ width: sidebarWidth }}
        transition={isDragging ? { duration: 0 } : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        className={`
          fixed md:sticky md:top-0 md:h-screen inset-y-0 left-0 z-30
          shrink-0 bg-da-navy da-sidebar text-white/70 flex flex-col border-r border-white/10
          transition-transform duration-200 ease-in-out
          transform ${sidebarOpen ? "translate-x-0" : "-translate-x-full"}
          md:translate-x-0
        `}
      >
        {/* ── Drag-to-resize handle (mouse, touch, and pen) ── */}
        <div
          onPointerDown={startSidebarDrag}
          // Slightly wider on touch screens so it's actually grabbable with a finger.
          className="absolute right-0 top-0 h-full w-1.5 md:w-1.5 touch:w-3 cursor-col-resize z-20 group hidden md:block"
          style={{ touchAction: 'none' }}
          title="Drag to resize"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
        >
          <div className="h-full w-full group-hover:bg-blue-500/30 transition-colors" />
        </div>
        {/* Logo */}
        <div className="p-4 border-b border-white/10 flex items-center justify-between overflow-hidden">
          {!sidebarCollapsed && (
            <div className="flex items-center gap-3 min-w-0">
              <img src="/da-monogram.png" alt="DA" className="shrink-0 w-9 h-9 object-contain" />
              <div className="min-w-0">
                <div className="font-cinzel font-semibold text-white text-base tracking-wide leading-tight truncate">
                  DA TUITION
                </div>
                <div className="text-[10px] text-da-gold/70 font-medium tracking-widest uppercase truncate">
                  {role} Portal
                </div>
              </div>
            </div>
          )}
          {sidebarCollapsed && (
            <div className="mx-auto shrink-0">
              <img src="/da-monogram.png" alt="DA" className="w-8 h-8 object-contain" />
            </div>
          )}
          <button
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
            className="md:hidden p-1.5 rounded-lg text-white/40 hover:text-white hover:bg-white/10 transition-all shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tutor impersonation badge in sidebar */}
        {impersonatedTutorId && (
          <div className="mx-4 mt-3 px-3 py-2 bg-da-gold/20 border border-da-gold/40 rounded-xl text-xs text-da-gold font-bold">
            Viewing: {impersonatedTutorName || "Tutor"}
          </div>
        )}

        {/* Nav */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {visibleNav.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => navigate(id)}
              title={sidebarCollapsed ? label : undefined}
              aria-label={label}
              aria-current={teacherView === id ? "page" : undefined}
              className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl font-bold transition-all text-left ${
                teacherView === id
                  ? "bg-da-gold text-da-navy shadow-lg shadow-da-gold/20"
                  : "hover:bg-white/10 hover:text-white"
              } ${sidebarCollapsed ? "justify-center" : ""}`}
            >
              <Icon size={18} className="shrink-0" />
              {!sidebarCollapsed && <span className="font-cinzel font-semibold tracking-wide text-sm">{label}</span>}
            </button>
          ))}

          {/* More toggle — hide when collapsed */}
          {!sidebarCollapsed && visibleSecondaryNav.length > 0 && (
            <>
              <button
                onClick={() => setNavMoreOpen(v => !v)}
                aria-expanded={navMoreOpen}
                aria-label={navMoreOpen ? "Show less navigation items" : "Show more navigation items"}
                className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl font-bold transition-all text-left text-white/30 hover:bg-white/10 hover:text-white/70 text-sm mt-1"
              >
                {navMoreOpen ? <ChevronUp size={15} className="shrink-0" /> : <ChevronDown size={15} className="shrink-0" />}
                {navMoreOpen ? "Show less" : "More"}
              </button>
              {navMoreOpen && visibleSecondaryNav.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  onClick={() => navigate(id)}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all text-left text-sm ${
                    teacherView === id
                      ? "bg-da-gold text-da-navy shadow-lg shadow-da-gold/20"
                      : "hover:bg-white/10 hover:text-white text-white/50"
                  }`}
                >
                  <Icon size={16} className="shrink-0" />
                  <span className="font-cinzel font-semibold tracking-wide">{label}</span>
                </button>
              ))}
            </>
          )}
          {/* Secondary nav icons when collapsed */}
          {sidebarCollapsed && visibleSecondaryNav.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => navigate(id)}
              title={label}
              className={`w-full flex items-center justify-center px-3 py-3 rounded-xl font-bold transition-all ${
                teacherView === id
                  ? "bg-da-gold text-da-navy shadow-lg shadow-da-gold/20"
                  : "hover:bg-white/10 hover:text-white text-white/30"
              }`}
            >
              <Icon size={16} className="shrink-0" />
            </button>
          ))}
        </nav>

        {/* Bottom controls */}
        <div className="p-3 border-t border-white/10 space-y-1">
          {/* Notifications */}
          <div className={`flex items-center gap-3 px-3 py-2 ${sidebarCollapsed ? "justify-center" : ""}`}>
            <NotificationBell isTutor={true} placement="sidebar" />
            {!sidebarCollapsed && <span className="font-cinzel font-semibold text-white/40 text-sm tracking-wide">Notifications</span>}
          </div>
          {/* Collapse / expand toggle */}
          <button
            onClick={() => {
              if (sidebarCollapsed) {
                // Expand: restore last saved width (minimum 160)
                const saved = parseInt(localStorage.getItem('tutor_sidebar_width') || '256', 10);
                setSidebarWidth(saved < 160 ? 256 : saved);
              } else {
                // Collapse: save current width then snap to icon
                try { localStorage.setItem('tutor_sidebar_width', String(sidebarWidth)); } catch {}
                setSidebarWidth(64);
              }
            }}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl font-bold transition-all text-white/40 hover:text-white hover:bg-white/10 ${sidebarCollapsed ? "justify-center" : ""}`}
          >
            <ChevronRight size={18} className={`shrink-0 transition-transform ${sidebarCollapsed ? "" : "rotate-180"}`} />
            {!sidebarCollapsed && "Collapse"}
          </button>
          {impersonatedTutorId && (
            <button
              onClick={exitTutorView}
              title={sidebarCollapsed ? "Exit Tutor View" : undefined}
              aria-label="Exit Tutor View"
              className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl font-bold transition-all text-da-gold hover:text-da-gold-light hover:bg-da-gold/10 ${sidebarCollapsed ? "justify-center" : ""}`}
            >
              <UserCog size={18} className="shrink-0" />
              {!sidebarCollapsed && "Exit Tutor View"}
            </button>
          )}
          <button
            onClick={handleLogout}
            title={sidebarCollapsed ? "Sign Out" : undefined}
            aria-label="Sign Out"
            className={`w-full flex items-center gap-3 px-3 py-3 rounded-xl font-bold transition-all text-white/40 hover:text-rose-400 hover:bg-rose-500/10 ${sidebarCollapsed ? "justify-center" : ""}`}
          >
            <LogOut size={18} className="shrink-0" />
            {!sidebarCollapsed && "Sign Out"}
          </button>
        </div>
      </Motion.aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0">

        {showChangePwd && <ChangePasswordModal onClose={() => setShowChangePwd(false)} />}

        {/* Tutor impersonation banner */}
        {impersonatedTutorId && (
          <div className="bg-amber-600 text-white px-4 py-2 flex justify-between items-center text-xs font-bold shadow-md z-10 shrink-0">
            <span>VIEWING AS TUTOR: {impersonatedTutorName || impersonatedTutorId}</span>
            <button onClick={exitTutorView} className="bg-white/20 hover:bg-white/30 px-3 py-1 rounded-md transition-all font-bold">
              Exit Tutor View
            </button>
          </div>
        )}

        {/* Cover mode banner */}
        {coverTutorId && !impersonatedTutorId && (
          <div className="bg-violet-600 text-white px-4 py-2 flex justify-between items-center text-xs font-bold shadow-md z-10 shrink-0">
            <span>
              COVER MODE — {coverTutorName ?? "another tutor"}
              {coverSessions && coverSessions.length > 0 && (
                <span className="ml-2 font-normal opacity-80">
                  ({coverSessions.join(", ")})
                </span>
              )}
            </span>
            <button onClick={exitCoverMode} className="bg-white/20 hover:bg-white/30 px-3 py-1 rounded-md transition-all font-bold">
              Return to My Classes
            </button>
          </div>
        )}

        {/* Mobile top bar */}
        <header className="md:hidden flex items-center gap-3 px-4 py-3 bg-da-navy da-sidebar border-b border-white/10 sticky top-0 z-20 shadow-sm">
          <button
            onClick={() => setSidebarOpen(true)}
            aria-label="Open navigation menu"
            className="p-2 rounded-xl text-white/60 hover:bg-white/10 transition-all"
          >
            <Menu size={20} />
          </button>
          <div className="flex items-center gap-2">
            <img src="/da-monogram.png" alt="DA" className="w-6 h-6 object-contain" />
            <span className="font-cinzel font-semibold text-white text-sm tracking-wide">DA TUITION</span>
          </div>
          <div className="ml-auto flex items-center gap-1">
            <NotificationBell isTutor={true} />
          </div>
        </header>

        {/* Page */}
        <main className="flex-1 overflow-y-auto">
          <PageTransition motionKey={teacherView} className="min-h-full">
            {teacherView === "overview" && (
              <Dashboard
                tutorId={activeTutorId}
                currentUserId={currentUserId}
                role={role}
                userName={impersonatedTutorName || coverTutorName || currentUserName}
                onNavigateToSession={sessionTime => {
                  setHighlightSession(sessionTime);
                  navigate("sessions");
                }}
              />
            )}
            {teacherView === "sessions" && (
              <SessionsView
                onImpersonate={setImpersonatedStudentId}
                onViewProfile={setProfileStudent}
                role={role}
                tutorId={activeTutorId}
                currentUserId={currentUserId}
                currentUserName={currentUserName}
                onCoverMode={handleCoverMode}
                coverSessions={coverTutorId && !impersonatedTutorId ? coverSessions : null}
                highlightSession={highlightSession}
                onClearHighlight={() => setHighlightSession(null)}
              />
            )}
            {teacherView === "engine" && <QuestionEngine role={role} />}
            {teacherView === "codenames" && <CodenameDirectory tutorId={activeTutorId} />}
            {teacherView === "booklets" && role === "admin" && <BookletLibrary />}
            {teacherView === "staff" && role === "admin" && (
              <StaffView onImpersonate={handleImpersonateTutor} />
            )}
            {teacherView === "pay-records"  && role === "admin" && <PayRecordsView />}
            {teacherView === "platform" && role === "admin" && (
              <AdminAnalytics
                onNavigate={setTeacherView}
                onNavigateToClass={st => { setHighlightSession(st); setTeacherView("sessions"); }}
                onViewStudent={setProfileStudent}
              />
            )}
            {teacherView === "changelog" && <ChangeLog />}
            {teacherView === "settings" && <SettingsView onChangePassword={() => setShowChangePwd(true)} userName={currentUserName} onChangeName={setCurrentUserName} userId={currentUserId} userRole={role} />}
          </PageTransition>
        </main>
      </div>
      <PWAInstallPrompt />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <MotionProvider>
        <ToastProvider>
          <ConfirmProvider>
            <AppInner />
          </ConfirmProvider>
        </ToastProvider>
      </MotionProvider>
    </ThemeProvider>
  );
}
