import { Rocket, Sparkles, Wrench, Star } from "lucide-react";

const RELEASES = [
  {
    version: "1.3",
    date: "May 2026",
    tag: "feature",
    title: "Calendar, Syllabus Tracker & Homework",
    items: [
      "Tutor dashboard calendar — weekly and monthly views showing all recurring sessions and accepted cover classes",
      "Syllabus tracker — per-student topic checklist based on year group (Year 7–12 NSW curriculum), with progress bar and tick-off per topic",
      "Homework assignments — tutors assign homework (with optional booklet link, notes, and due date) to individual students or a whole class session at once",
      "Student dashboard Homework tab — students see pending and completed assignments with overdue items highlighted",
      "Tutor marks homework done from the student profile; class-wide assignments appear for all students in that session",
    ],
  },
  {
    version: "1.2",
    date: "May 2026",
    tag: "feature",
    title: "Roster & Selection Tools",
    items: [
      "Manual add student — form with name, year group, school, and session time; auto-generates credentials",
      "Select whole session — in select mode, each session header gets a select-all checkbox with partial-select indicator",
      "Student search bar — filter the entire roster by name in real time; matching sessions auto-expand",
      "Changelog updated to reflect all recent releases",
    ],
  },
  {
    version: "1.1",
    date: "May 2026",
    tag: "feature",
    title: "QoL & Exam Review",
    items: [
      "Keyboard shortcuts in Free Practice — press 1/2/3/4 to pick an answer, Enter to submit or advance",
      "Exam review mode — after an exam, step through every question to see which answers were right or wrong (correct answer not shown — student works it out themselves)",
      "Filter wrong / right answers in review with one-tap pills",
      "MMR history chart now includes QOTD bonuses in the cumulative weekly total",
      "MMR on tutor student profile now matches student dashboard (QOTD bonuses included)",
      "Notification bell items are expandable — click to reveal full message, sender name, and class time",
    ],
  },
  {
    version: "1.0",
    date: "May 2026",
    tag: "major",
    title: "Parent Portal, Notifications & Gamification",
    items: [
      "Parent portal — read-only view of child's stats, attendance, weak topics, weekly accuracy chart, and tutor notes",
      "Parent account creation and password reset via Supabase Edge Function (create-parent)",
      "In-app notifications — tutors send reminders to individual students from their profile",
      "Notify class — bulk notify all students in a session at once with sender name and class time attribution",
      "50:50 hint mechanic in Free Practice — eliminates one wrong answer, docks mastery credit to 50% if used",
      "Achievement badges — 14 unlockable badges shown as chips on Home tab and full grid in Progress tab",
      "Question of the Day — daily challenge picked from student's covered subtopics with LaTeX answer choices",
      "QOTD MMR bonus — correct QOTD answer awards an MMR bonus visible immediately on the student dashboard",
      "Dark mode — full theme toggle for tutor and admin views with ThemeContext",
      "Secondary nav (More dropdown) — Codenames, Booklet Library, Platform Analytics, and Changelog collapsed by default",
      "Tutor isolation — each tutor sees only their own students across all views",
      "Admin tutor impersonation — view and manage any tutor's class from the Tutors tab",
      "Password change modal for tutor and admin accounts",
    ],
  },
  {
    version: "0.9",
    date: "May 2026",
    tag: "major",
    title: "Booklet Library & AI Recommendations",
    items: [
      "Booklet Library — upload and organise PDF worksheets with difficulty ratings and topic tags",
      "AI-powered booklet recommendations on each student profile (top 3 ranked with reasoning via Gemini)",
      "Tutor Student Profile — rich per-student analytics view replacing the old impersonation flow for real students",
      "Booklet completion tracking — tutors can mark booklets done/not done per student from their profile",
      "Suggest-booklet Supabase Edge Function using Gemini 2.0 Flash",
    ],
  },
  {
    version: "0.8",
    date: "May 2026",
    tag: "major",
    title: "Student Features & Leaderboard",
    items: [
      "Study streak — consecutive days with quiz activity shown on student home screen",
      "Personal goals — students set accuracy targets per subtopic with live progress bars",
      "Exam history — full session-grouped quiz history with subtopic breakdown",
      "Full class leaderboard tab — live ranked board across all students using aggregated MMR",
      "PDF progress reports — tutors generate printable reports from each student card",
    ],
  },
  {
    version: "0.7",
    date: "May 2026",
    tag: "major",
    title: "AI Question Generation",
    items: [
      "Gemini 2.0 Flash edge function — generate parameterised multiple-choice questions from topic/subtopic/difficulty",
      "AI Generate view inside Question Engine with review queue — add, dismiss, or regenerate questions",
      "Prerequisite dependency mapping in the mastery tree (shown in student progress and tutor profile)",
      "Question Bank Analytics tab — accuracy heatmap and difficulty distribution",
    ],
  },
  {
    version: "0.6",
    date: "April 2026",
    tag: "major",
    title: "Exam Hall & Question Bank",
    items: [
      "Exam paper builder — assemble exams from the question bank with drag-and-drop ordering",
      "Configurable exam timer with intro screen and auto-submit",
      "Student exam loop fix — exams now flow correctly without getting stuck",
      "Exam mode rewrite — separate quiz and exam flows in StudentQuiz",
    ],
  },
  {
    version: "0.5",
    date: "April 2026",
    tag: "feature",
    title: "Student Profiles & Analytics",
    items: [
      "Tutor notes per student — saved inline on the student card",
      "Password reset modal — two-stage flow with generated credentials",
      "Student dashboard laptop layout fix",
      "recharts-powered analytics widgets (accuracy over time, MMR trend)",
    ],
  },
  {
    version: "0.4",
    date: "March 2026",
    tag: "feature",
    title: "Security & Identity",
    items: [
      "Secure student login — deterministic student IDs from name (djb2 hash) so data persists if student is re-added",
      "SHA-256 password hashing with app salt",
      "Bulk student import with auto-generated credentials",
      "Codename directory for anonymous leaderboards",
    ],
  },
  {
    version: "0.3",
    date: "March 2026",
    tag: "feature",
    title: "MMR & Student Dashboard",
    items: [
      "Rewritten MMR formula — difficulty-weighted accuracy × volume, capped per subtopic",
      "Rank ladder: Novice → Apprentice → Scholar → Expert → Master → Grandmaster",
      "Free Practice mode for students between sessions",
      "Per-question saving and subtopic attribution fixed",
    ],
  },
  {
    version: "0.2",
    date: "February 2026",
    tag: "polish",
    title: "Layout & Mobile",
    items: [
      "Full mobile-responsive tutor dashboard with collapsible sidebar",
      "Overview dashboard with class-wide stats at a glance",
      "Sessions & Students view with expandable session groups",
    ],
  },
  {
    version: "0.1",
    date: "January 2026",
    tag: "polish",
    title: "Initial build",
    items: [
      "React + Vite + Tailwind + Supabase foundation",
      "Login screen with role detection (admin / teacher / student)",
      "Question engine with parameterised template builder",
      "Class records view",
    ],
  },
];

const TAG_STYLES = {
  major:   { bg: "bg-blue-100 text-blue-800",   icon: <Rocket   size={11} />, label: "Major" },
  feature: { bg: "bg-violet-100 text-violet-800", icon: <Sparkles size={11} />, label: "Feature" },
  fix:     { bg: "bg-amber-100 text-amber-800",  icon: <Wrench   size={11} />, label: "Fix" },
  polish:  { bg: "bg-slate-100 text-slate-600",  icon: <Star     size={11} />, label: "Polish" },
};

export default function ChangeLog() {
  return (
    <div className="p-6 md:p-10 max-w-3xl mx-auto">
      <div className="mb-8">
        <h1 className="font-cinzel font-semibold text-da-navy text-2xl md:text-3xl tracking-wide mb-1">Changelog</h1>
        <p className="text-slate-500 text-sm">What's been built and when.</p>
      </div>

      <div className="relative">
        {/* Vertical timeline line */}
        <div className="absolute left-[7px] top-2 bottom-2 w-px bg-slate-200" />

        <div className="space-y-8">
          {RELEASES.map((release) => {
            const tag = TAG_STYLES[release.tag] || TAG_STYLES.polish;
            return (
              <div key={release.version} className="relative pl-8">
                {/* Dot */}
                <div className="absolute left-0 top-1.5 w-[15px] h-[15px] rounded-full bg-white border-2 border-blue-400" />

                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <span className="text-xs font-black text-slate-400 uppercase tracking-widest">v{release.version}</span>
                  <span className="text-xs text-slate-400">{release.date}</span>
                  <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${tag.bg}`}>
                    {tag.icon} {tag.label}
                  </span>
                </div>

                <h2 className="text-base font-black text-slate-900 mb-3">{release.title}</h2>

                <ul className="space-y-1.5">
                  {release.items.map((item, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm text-slate-600">
                      <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-slate-300 shrink-0" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
