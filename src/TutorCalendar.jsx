import { useState, useEffect, useRef } from "react";
import { supabase } from "./supabaseClient";
import { ChevronLeft, ChevronRight, Calendar, Users } from "lucide-react";

const DAYS = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];

// Canonical timetable blocks — used to snap raw hour to correct 24h value
const _CAL_BLOCKS = {
  Mon: [{s:17},{s:19}], Tue: [{s:17},{s:19}], Wed: [{s:17},{s:19}],
  Thu: [{s:17},{s:19}], Fri: [{s:17},{s:19}],
  Sat: [{s:9},{s:12},{s:14},{s:16}],
  Sun: [{s:10},{s:13},{s:15},{s:17}],
};

function parseSession(str) {
  if (!str) return null;
  const dayAliases = {
    monday:'Mon', mon:'Mon', tuesday:'Tue', tue:'Tue', tues:'Tue',
    wednesday:'Wed', wed:'Wed', thursday:'Thu', thu:'Thu', thurs:'Thu',
    friday:'Fri', fri:'Fri', saturday:'Sat', sat:'Sat', sunday:'Sun', sun:'Sun',
  };
  const lower = str.trim().toLowerCase();
  let day = null;
  for (const [alias, canonical] of Object.entries(dayAliases).sort((a,b) => b[0].length - a[0].length)) {
    if (lower.startsWith(alias)) { day = canonical; break; }
  }
  if (!day) return null;

  const rangeMatch = str.match(/(\d+)\s*(?:-|to)\s*\d+/i);
  if (rangeMatch) {
    const raw = parseInt(rangeMatch[1], 10);
    const blocks = _CAL_BLOCKS[day] || [];
    const candidates = [raw, raw < 12 ? raw + 12 : null, raw >= 13 ? raw - 12 : null].filter(x => x != null && x >= 0 && x <= 23);
    let best = null, bestDist = Infinity;
    for (const blk of blocks) {
      for (const c of candidates) {
        const d = Math.abs(c - blk.s);
        if (d < bestDist) { bestDist = d; best = blk; }
      }
    }
    const h = (best && bestDist <= 3) ? best.s : (raw >= 1 && raw <= 9 ? raw + 12 : raw);
    return { day, h, m: 0 };
  }

  const t = str.match(/(\d+)(?::(\d+))?\s*(am|pm)/i);
  if (!t) return null;
  let h = parseInt(t[1]), m = parseInt(t[2] || "0");
  if (t[3].toLowerCase() === "pm" && h !== 12) h += 12;
  if (t[3].toLowerCase() === "am" && h === 12) h = 0;
  return { day, h, m };
}

function fmtTime(h, m) {
  const ampm = h >= 12 ? "pm" : "am";
  const h12 = h % 12 || 12;
  return m ? `${h12}:${String(m).padStart(2,"0")}${ampm}` : `${h12}${ampm}`;
}

function addWeeksISO(isoDate, weeks) {
  if (!isoDate) return "";
  const d = new Date(isoDate + "T00:00:00");
  d.setDate(d.getDate() + weeks * 7);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

/** Monday of the week containing `date` */
function getMondayOf(date) {
  const d = new Date(date);
  const dow = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - dow);
  d.setHours(0, 0, 0, 0);
  return d;
}

function getTermAndWeek(weekMonday, termDates) {
  for (let t = 1; t <= 4; t++) {
    const startISO = termDates[`t${t}`];
    if (!startISO) continue;
    const termMonday = getMondayOf(new Date(startISO + "T00:00:00"));
    const diffMs    = weekMonday - termMonday;
    const diffWeeks = Math.round(diffMs / (7 * 24 * 60 * 60 * 1000));
    if (diffWeeks >= 0 && diffWeeks < 10) return { term: t, week: diffWeeks + 1 };
  }
  if (!termDates.t1) return null;
  const firstDay = getMondayOf(new Date(termDates.t1 + "T00:00:00"));
  if (weekMonday < firstDay) return { term: null, week: null, label: "Before T1" };
  return { term: null, week: null, label: "Holiday" };
}

function fmtShortDate(date) {
  return `${String(date.getDate()).padStart(2,"0")}/${String(date.getMonth()+1).padStart(2,"0")}`;
}

function toISO(date) {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
}

/** Returns the 3-letter DOW for an ISO date string (e.g. "2026-05-23" → "Sat") */
function dowFromISO(iso) {
  const d = new Date(iso + "T00:00:00");
  return ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][d.getDay()];
}

export default function TutorCalendar({ tutorId, onSessionClick }) {
  const [view,         setView]         = useState("week");
  const [weekOffset,   setWeekOffset]   = useState(0);
  const [sessionMap,   setSessionMap]   = useState({});   // { day: [{session_time, count, parsed}] }
  const [allCovers,    setAllCovers]    = useState([]);   // flat accepted cover_requests[]
  const [monthDate,    setMonthDate]    = useState(new Date());
  const [examsByDate,  setExamsByDate]  = useState({});
  const [hoveredTile,  setHoveredTile]  = useState(null); // { dateStr, sessions, covers, exams, x, y, above }
  const calRef = useRef(null);

  const termDates = (() => {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith("termDates_")) {
          const val = JSON.parse(localStorage.getItem(key));
          if (val && val.t1) return val;
        }
      }
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith("termStart_")) {
          const t1 = localStorage.getItem(key);
          if (t1) return { t1, t2: addWeeksISO(t1,12), t3: addWeeksISO(t1,24), t4: addWeeksISO(t1,36) };
        }
      }
    } catch {}
    return { t1: "", t2: "", t3: "", t4: "" };
  })();

  const displayMonday = (() => {
    const m = getMondayOf(new Date());
    m.setDate(m.getDate() + weekOffset * 7);
    return m;
  })();

  const weekDates = DAYS.map((_, i) => {
    const d = new Date(displayMonday);
    d.setDate(displayMonday.getDate() + i);
    return d;
  });

  const termWeekInfo = getTermAndWeek(displayMonday, termDates);

  useEffect(() => {
    async function load() {
      const { data: { user } } = await supabase.auth.getUser();

        // ── Fetch session data from the authoritative source ─────────────────
      // Tutors: junction table is authoritative for session_time.
      //   If a row's session_time is null (student added before junction table
      //   was introduced), fall back to profiles.session_time so the class
      //   still appears on the calendar.
      // Admin (no tutorId): show only the admin's direct students
      //   (profiles.tutor_id IS NULL). Previously this fetched ALL unenrolled
      //   profiles, which caused sessions from other tutors' students to bleed
      //   into the admin calendar.
      let sessionEntries = []; // [{student_id, session_time}]
      if (tutorId) {
        const { data: enrollments } = await supabase
          .from("tutor_student_enrollments")
          .select("student_id, session_time")
          .eq("tutor_id", tutorId);
        const raw = enrollments || [];

        // For entries missing session_time, fetch from profiles as fallback
        const missingIds = raw.filter(e => !e.session_time).map(e => e.student_id);
        let profileFallback = {};
        if (missingIds.length > 0) {
          const { data: pf } = await supabase
            .from("profiles")
            .select("student_id, session_time")
            .in("student_id", missingIds);
          (pf || []).forEach(p => { profileFallback[p.student_id] = p.session_time; });
        }
        sessionEntries = raw.map(e => ({
          student_id:   e.student_id,
          session_time: e.session_time || profileFallback[e.student_id] || null,
        }));
      } else {
        // Admin view: only direct students (no assigned tutor)
        const { data: adminProf } = await supabase
          .from("profiles")
          .select("student_id, session_time")
          .is("tutor_id", null)
          .is("archived_at", null);
        sessionEntries = (adminProf || []).map(p => ({
          student_id:   p.student_id,
          session_time: p.session_time,
        }));
      }

      // Cover classes: use tutorId when available, fall back to the logged-in
      // user's auth ID (handles edge case where tutorId != user.id).
      const coverTutorFilter = tutorId || user?.id;
      const { data: coverData } = await (coverTutorFilter
        ? supabase.from("cover_requests")
            .select("*")
            .eq("requesting_tutor_id", coverTutorFilter)
            .eq("status", "accepted")
        : Promise.resolve({ data: [] }));

      const studentIds = sessionEntries.map(e => e.student_id).filter(Boolean);
      if (studentIds.length > 0) {
        const { data: examData } = await supabase
          .from("student_exams")
          .select("exam_date, exam_name, subject, profiles(full_name)")
          .in("student_id", studentIds)
          .order("exam_date");
        const grouped = {};
        (examData || []).forEach(e => {
          if (!grouped[e.exam_date]) grouped[e.exam_date] = [];
          grouped[e.exam_date].push(e);
        });
        setExamsByDate(grouped);
      }

      // Build session map: { day → [{session_time, count, parsed}] }
      const counts = {};
      sessionEntries.forEach(e => {
        if (e.session_time) counts[e.session_time] = (counts[e.session_time] || 0) + 1;
      });
      const byDay = {};
      DAYS.forEach(d => (byDay[d] = []));
      Object.entries(counts).forEach(([st, count]) => {
        const p = parseSession(st);
        if (p) byDay[p.day].push({ session_time: st, count, parsed: p });
      });
      DAYS.forEach(d => byDay[d].sort((a, b) => a.parsed.h * 60 + a.parsed.m - (b.parsed.h * 60 + b.parsed.m)));
      setSessionMap(byDay);

      // Store all accepted covers as flat array (with cover_date field)
      const covers = (coverData || []).map(c => ({
        ...c,
        parsed: parseSession(c.session_time),
      })).filter(c => c.parsed);
      setAllCovers(covers);
    }
    load();
  }, [tutorId]);

  /**
   * Get covers relevant to a specific calendar date.
   * - Recurring covers (cover_date == null): show on every occurrence of that day-of-week.
   * - Specific covers (cover_date set): show only on the exact date.
   */
  function getCoversForDate(dateStr) {
    const dow = dowFromISO(dateStr);
    return allCovers.filter(c =>
      c.cover_date === dateStr ||                          // exact date match
      (!c.cover_date && c.parsed?.day === dow)            // recurring on this weekday
    );
  }

  // ── Month view helpers ────────────────────────────────────────────────────
  const yr = monthDate.getFullYear(), mo = monthDate.getMonth();
  const firstDow = (new Date(yr, mo, 1).getDay() + 6) % 7;
  const daysInMo = new Date(yr, mo + 1, 0).getDate();
  const grid = [...Array(firstDow).fill(null), ...Array.from({ length: daysInMo }, (_, i) => i + 1)];
  while (grid.length % 7 !== 0) grid.push(null);

  const today = new Date();
  today.setHours(0,0,0,0);

  /** Build hover payload for a tile and position the tooltip smartly. */
  function buildHoverPayload(dateStr, domRect) {
    const dow      = dowFromISO(dateStr);
    const sessions = sessionMap[dow] || [];
    const covers   = getCoversForDate(dateStr);
    const exams    = examsByDate[dateStr] || [];
    if (!sessions.length && !covers.length && !exams.length) return;

    // Position: below by default, above if near bottom of viewport
    const viewH = window.innerHeight;
    const above = domRect.bottom + 200 > viewH - 20;
    setHoveredTile({
      dateStr, sessions, covers, exams,
      x: domRect.left + domRect.width / 2,
      y: above ? domRect.top - 8 : domRect.bottom + 6,
      above,
    });
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden" ref={calRef}>
      {/* ── Header ── */}
      <div className="border-b border-slate-100">
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <Calendar size={16} className="text-da-gold shrink-0" />
            <h3 className="font-black text-slate-900 text-sm">Schedule</h3>
            <div className="hidden sm:flex items-center gap-3 text-[10px] font-bold text-slate-400 ml-1">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-sm schedule-class-dot inline-block" /> My classes
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-sm schedule-cover-dot inline-block" /> Cover
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full schedule-exam-dot inline-block" /> Exam
              </span>
            </div>
          </div>
          <div className="flex bg-slate-100 rounded-xl p-0.5 shrink-0">
            {["week","month"].map(v => (
              <button key={v} onClick={() => setView(v)}
                className={`px-3 py-1.5 text-[11px] font-black rounded-lg capitalize transition-all ${
                  view === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-400 hover:text-slate-600"
                }`}
              >
                {v}
              </button>
            ))}
          </div>
        </div>

        {/* Week nav bar */}
        {view === "week" && (
          <div className="flex items-center justify-between px-4 pb-2.5">
            <button onClick={() => setWeekOffset(o => o - 1)} className="p-1 rounded-lg hover:bg-slate-100 transition-all">
              <ChevronLeft size={14} className="text-slate-400" />
            </button>
            <div className="flex flex-col items-center gap-0.5">
              {termWeekInfo?.term ? (
                <span className="text-xs font-black text-da-navy">T{termWeekInfo.term} · Week {termWeekInfo.week}</span>
              ) : termWeekInfo?.label ? (
                <span className="text-[10px] font-bold text-slate-400">{termWeekInfo.label}</span>
              ) : (
                <span className="text-[10px] font-bold text-slate-400">Set term dates in Class Records</span>
              )}
              <span className="text-[10px] text-slate-400 font-medium">
                {fmtShortDate(weekDates[0])} – {fmtShortDate(weekDates[6])}
              </span>
            </div>
            <button onClick={() => setWeekOffset(o => o + 1)} className="p-1 rounded-lg hover:bg-slate-100 transition-all">
              <ChevronRight size={14} className="text-slate-400" />
            </button>
          </div>
        )}

        {/* Month nav bar */}
        {view === "month" && (
          <div className="flex items-center justify-between px-4 pb-2.5 sm:justify-end sm:gap-2 sm:pb-0 sm:-mt-1 sm:pr-4">
            <div className="flex sm:hidden items-center gap-2 text-[9px] font-bold text-slate-400">
              <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-sm schedule-class-dot inline-block" /> Classes</span>
              <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full schedule-exam-dot inline-block" /> Exam</span>
            </div>
            <div className="flex items-center gap-1">
              <button onClick={() => setMonthDate(new Date(yr, mo - 1))} className="p-1 rounded-lg hover:bg-slate-100 transition-all">
                <ChevronLeft size={14} className="text-slate-400" />
              </button>
              <span className="text-xs font-black text-slate-700 w-28 text-center">
                {MONTH_NAMES[mo]} {yr}
              </span>
              <button onClick={() => setMonthDate(new Date(yr, mo + 1))} className="p-1 rounded-lg hover:bg-slate-100 transition-all">
                <ChevronRight size={14} className="text-slate-400" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── Weekly view ── */}
      {view === "week" && (
        <div className="grid grid-cols-7 divide-x divide-slate-100">
          {DAYS.map((day, idx) => {
            const colDate  = weekDates[idx];
            const dateStr  = toISO(colDate);
            const isToday  = colDate.getTime() === today.getTime();
            const own      = sessionMap[day] || [];
            const covers   = getCoversForDate(dateStr);
            const dayExams = examsByDate[dateStr] || [];

            return (
              <div key={day} className={isToday ? "bg-da-ivory" : ""}>
                <div className={`py-1.5 text-center border-b border-slate-100 ${isToday ? "bg-da-navy" : ""}`}>
                  <p className={`text-[11px] font-black ${isToday ? "text-da-gold" : "text-slate-500"}`}>{day}</p>
                  <p className={`text-[10px] font-medium ${isToday ? "text-white/60" : "text-slate-400"}`}>
                    {fmtShortDate(colDate)}
                  </p>
                </div>

                <div className="p-1.5 space-y-1 min-h-[100px]">
                  {/* Own session pills */}
                  {own.map((s, i) => (
                    <button
                      key={i}
                      onClick={() => onSessionClick && onSessionClick(s.session_time)}
                      className={`w-full text-left rounded-lg px-1.5 py-1 leading-tight transition-all ${
                        onSessionClick
                          ? "schedule-class-pill hover:opacity-90 active:scale-95"
                          : "schedule-class-pill"
                      }`}
                    >
                      <p className="text-[10px] font-black">{fmtTime(s.parsed.h, s.parsed.m)}</p>
                      <p className="text-[9px] font-bold opacity-70 flex items-center gap-0.5">
                        <Users size={7} /> {s.count}
                      </p>
                    </button>
                  ))}

                  {/* Cover pills */}
                  {covers.map((c, i) => (
                    <div key={`cover-${i}`} className="w-full rounded-lg px-1.5 py-1 leading-tight schedule-cover-pill">
                      <p className="text-[10px] font-black">{fmtTime(c.parsed.h, c.parsed.m)}</p>
                      <p className="text-[9px] font-bold opacity-70 truncate">{c.target_tutor_name}</p>
                    </div>
                  ))}

                  {/* Exam pills */}
                  {dayExams.map((e, i) => (
                    <div key={`exam-${i}`} className="w-full rounded-lg px-1.5 py-1 leading-tight schedule-exam-pill border">
                      <p className="text-[9px] font-black truncate">{e.exam_name || "Exam"}</p>
                      <p className="text-[8px] font-medium opacity-70 truncate">{e.profiles?.full_name}</p>
                    </div>
                  ))}

                  {own.length === 0 && covers.length === 0 && dayExams.length === 0 && (
                    <p className="text-[9px] text-slate-200 text-center pt-5 font-bold">–</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Monthly view ── */}
      {view === "month" && (
        <div className="p-4">
          <div className="grid grid-cols-7 mb-2">
            {DAYS.map(d => (
              <div key={d} className="text-center text-[10px] font-black text-slate-400 py-1">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {grid.map((day, i) => {
              if (!day) return <div key={i} />;
              const date    = new Date(yr, mo, day);
              const dateStr = toISO(date);
              const dow     = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][date.getDay()];
              const hasOwn   = (sessionMap[dow] || []).length > 0;
              const hasCovers = getCoversForDate(dateStr).length > 0;
              const hasExam  = !!examsByDate[dateStr];
              const isToday  = date.toDateString() === new Date().toDateString();
              const hasAny   = hasOwn || hasCovers || hasExam;

              return (
                <div
                  key={i}
                  className={`aspect-square flex flex-col items-center justify-start pt-1.5 rounded-xl text-xs font-black transition-all cursor-default select-none ${
                    isToday
                      ? "bg-da-navy text-da-gold"
                      : hasExam
                      ? "schedule-exam-tile ring-1"
                      : hasCovers
                      ? "schedule-cover-tile ring-1"
                      : hasOwn
                      ? "schedule-class-tile ring-1"
                      : "text-slate-300"
                  }`}
                  onMouseEnter={hasAny ? (e) => buildHoverPayload(dateStr, e.currentTarget.getBoundingClientRect()) : undefined}
                  onMouseLeave={hasAny ? () => setHoveredTile(null) : undefined}
                >
                  {day}
                  <div className="flex gap-0.5 mt-0.5">
                    {hasOwn    && <div className="w-1.5 h-1.5 rounded-full schedule-class-dot" />}
                    {hasCovers && <div className="w-1.5 h-1.5 rounded-full schedule-cover-dot" />}
                    {hasExam   && <div className="w-1.5 h-1.5 rounded-full schedule-exam-dot" />}
                  </div>
                </div>
              );
            })}
          </div>

          {/* ── Unified hover tooltip ── */}
          {hoveredTile && (
            <div
              className="fixed z-50 bg-white border border-slate-200 rounded-xl shadow-xl p-3 min-w-[190px] max-w-[260px] pointer-events-none"
              style={{
                left: hoveredTile.x,
                top:  hoveredTile.above ? undefined : hoveredTile.y,
                bottom: hoveredTile.above ? `calc(100vh - ${hoveredTile.y}px)` : undefined,
                transform: "translateX(-50%)",
              }}
            >
              {/* Date header */}
              <p className="text-[10px] font-black text-slate-500 uppercase tracking-wider mb-2">
                {new Date(hoveredTile.dateStr + "T00:00:00").toLocaleDateString("en-AU", {
                  weekday: "short", day: "numeric", month: "short",
                })}
              </p>

              {/* My classes */}
              {hoveredTile.sessions.length > 0 && (
                <div className="mb-2">
                  <p className="text-[9px] font-black schedule-class-label uppercase tracking-wider mb-1">My classes</p>
                  {hoveredTile.sessions.map((s, i) => (
                    <div key={i} className="flex items-center justify-between gap-2 mb-0.5">
                      <span className="text-xs font-black text-slate-800">{s.session_time}</span>
                      <span className="text-[10px] text-slate-400 font-medium flex items-center gap-0.5">
                        <Users size={9} /> {s.count} student{s.count !== 1 ? "s" : ""}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Cover duties */}
              {hoveredTile.covers.length > 0 && (
                <div className={`mb-2 ${hoveredTile.sessions.length > 0 ? "pt-2 border-t border-slate-100" : ""}`}>
                  <p className="text-[9px] font-black schedule-cover-label uppercase tracking-wider mb-1">Cover duties</p>
                  {hoveredTile.covers.map((c, i) => (
                    <div key={i} className="flex items-start justify-between gap-2 mb-0.5">
                      <span className="text-xs font-black text-slate-800">{c.session_time}</span>
                      <span className="text-[10px] schedule-cover-label font-bold text-right">{c.target_tutor_name}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Exams */}
              {hoveredTile.exams.length > 0 && (
                <div className={`${(hoveredTile.sessions.length > 0 || hoveredTile.covers.length > 0) ? "pt-2 border-t border-slate-100" : ""}`}>
                  <p className="text-[9px] font-black schedule-exam-label uppercase tracking-wider mb-1">Exams</p>
                  {hoveredTile.exams.map((e, i) => (
                    <div key={i} className="flex flex-col mb-1 last:mb-0">
                      <span className="text-xs font-black text-slate-800">{e.exam_name || "Exam"}</span>
                      <span className="text-[10px] text-slate-400 font-medium">
                        {e.profiles?.full_name}{e.subject ? ` · ${e.subject}` : ""}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
