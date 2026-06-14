import { useState, useEffect, useCallback } from "react";
import { supabase } from "./supabaseClient";
import { Search, Download, DollarSign, CheckCircle, Clock, CreditCard, X, UserX } from "lucide-react";
import QueryState from "./QueryState";
import { SkeletonRow } from "./ui/Skeleton";
import { tokens } from "./ui/theme";

function parseHours(sessionTime) {
  if (!sessionTime) return 0;
  const match = sessionTime.match(/(\d+(?::\d+)?)\s*-\s*(\d+(?::\d+)?)/);
  if (!match) return 0;
  const toH = (s) => {
    const [h, m = "0"] = s.split(":");
    return parseInt(h, 10) + parseInt(m, 10) / 60;
  };
  return Math.max(0, toH(match[2]) - toH(match[1]));
}

function fmtDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

function fmtCurrency(n) {
  return "$" + Number(n || 0).toFixed(2);
}

function escapeCSV(val) {
  if (val === null || val === undefined) return "";
  const s = String(val);
  return s.includes(",") || s.includes('"') || s.includes("\n")
    ? '"' + s.replace(/"/g, '""') + '"'
    : s;
}

// pending if any present student is pending; paid if all present are paid; else approved
function effectiveStatus(presentRecords) {
  if (presentRecords.length === 0) return "pending";
  if (presentRecords.every(r => r.pay_status === "paid")) return "paid";
  if (presentRecords.some(r => r.pay_status === "pending")) return "pending";
  return "approved";
}

function groupIntoSessions(enriched) {
  const groups = {};
  enriched.forEach(r => {
    const key = `${r.session_time}|${r.date}|${r.tutor_id}`;
    if (!groups[key]) {
      groups[key] = {
        key,
        session_time: r.session_time,
        date:         r.date,
        tutor_id:     r.tutor_id,
        tutorName:    r.tutorName,
        hours:        r.hours,
        presentRecords: [],
        absentRecords:  [],
        allRecords:     [],
        totalPay:     0,
      };
    }
    groups[key].allRecords.push(r);
    if (r.present === true) {
      groups[key].presentRecords.push(r);
      groups[key].totalPay += r.pay;
    } else {
      groups[key].absentRecords.push(r);
    }
  });
  return Object.values(groups).sort((a, b) => {
    if (b.date !== a.date) return b.date.localeCompare(a.date);
    return (a.session_time || "").localeCompare(b.session_time || "");
  });
}

const PAY_STATUS_META = {
  pending:  { label: "Pending",  cls: "bg-amber-50 text-amber-700 border-amber-200",       Icon: Clock },
  approved: { label: "Approved", cls: "bg-emerald-50 text-emerald-700 border-emerald-200", Icon: CheckCircle },
  paid:     { label: "Paid",     cls: "bg-blue-50 text-blue-700 border-blue-200",          Icon: CreditCard },
};

const STATUS_CYCLE = { pending: "approved", approved: "paid", paid: "pending" };

const SELECT_CLS =
  "px-3 py-2 text-sm font-medium border border-slate-200 rounded-xl bg-slate-50 " +
  "focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all";

function exportToCSV(sessions) {
  const today = new Date().toISOString().slice(0, 10);
  const headers = [
    "Session", "Tutor", "Date", "Student Name", "Year Group",
    "Present", "Hours", "Band Rate ($/hr)", "Student Pay ($)", "Session Status",
  ];
  const lines = [
    headers.join(","),
    ...sessions.flatMap(s => {
      const status = PAY_STATUS_META[effectiveStatus(s.presentRecords)]?.label ?? "Pending";
      return s.allRecords.map(r => [
        escapeCSV(s.session_time),
        escapeCSV(s.tutorName),
        escapeCSV(s.date),
        escapeCSV(r.profiles?.full_name || r.student_id),
        escapeCSV(r.profiles?.year_group || ""),
        r.present === true ? "Yes" : "No",
        r.present === true ? r.hours.toFixed(1) : "0",
        r.present === true ? r.rate.toFixed(2) : "0",
        r.present === true ? r.pay.toFixed(2) : "0.00",
        escapeCSV(status),
      ].join(","));
    }),
  ];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `pay-records-${today}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function PayRecordsView() {
  const [records,    setRecords]    = useState([]);
  const [rates,      setRates]      = useState({});
  const [tutorNames, setTutorNames] = useState({});
  const [loading,    setLoading]    = useState(true);
  const [error,      setError]      = useState(null);
  const [updatingId, setUpdatingId] = useState(null);

  const [search,        setSearch]        = useState(() => sessionStorage.getItem("da_pay_search")  ?? "");
  const [filterTutor,   setFilterTutor]   = useState(() => sessionStorage.getItem("da_pay_tutor")   ?? "all");
  const [filterSession, setFilterSession] = useState(() => sessionStorage.getItem("da_pay_session") ?? "all");
  const [filterStatus,  setFilterStatus]  = useState(() => sessionStorage.getItem("da_pay_status")  ?? "all");
  const [filterFrom,    setFilterFrom]    = useState(() => {
    const stored = sessionStorage.getItem("da_pay_from");
    if (stored) return stored;
    const d = new Date();
    d.setDate(d.getDate() - 60);
    return d.toISOString().slice(0, 10);
  });
  const [filterTo,      setFilterTo]      = useState(() => sessionStorage.getItem("da_pay_to")      ?? "");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let recQ = supabase
        .from("class_records")
        .select(`
          student_id, session_time, tutor_id, date, week_number,
          present, pay_status, updated_at,
          profiles ( full_name, year_group )
        `)
        .order("date",         { ascending: false })
        .order("session_time", { ascending: true });
      if (filterFrom) recQ = recQ.gte("date", filterFrom);
      if (filterTo)   recQ = recQ.lte("date", filterTo);
      const { data: rawRecords, error: recErr } = await recQ;
      if (recErr) throw recErr;

      const tutorIds = [
        ...new Set((rawRecords || []).map(r => r.tutor_id).filter(id => id && id.length > 8)),
      ];
      const nameMap = {};
      if (tutorIds.length > 0) {
        const { data: staff } = await supabase
          .from("staff_roles")
          .select("id, full_name")
          .in("id", tutorIds);
        (staff || []).forEach(s => { nameMap[s.id] = s.full_name || `Tutor ${s.id.slice(0, 6)}`; });
      }

      const { data: ratesData } = await supabase
        .from("tuition_rates")
        .select("year_group, rate_per_hour");
      const ratesMap = {};
      (ratesData || []).forEach(r => { ratesMap[r.year_group] = Number(r.rate_per_hour); });

      setRecords(rawRecords || []);
      setTutorNames(nameMap);
      setRates(ratesMap);
    } catch (err) {
      console.error("PayRecordsView load failed:", err);
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [filterFrom, filterTo]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => { sessionStorage.setItem("da_pay_search",  search);        }, [search]);
  useEffect(() => { sessionStorage.setItem("da_pay_tutor",   filterTutor);   }, [filterTutor]);
  useEffect(() => { sessionStorage.setItem("da_pay_session", filterSession); }, [filterSession]);
  useEffect(() => { sessionStorage.setItem("da_pay_status",  filterStatus);  }, [filterStatus]);
  useEffect(() => { sessionStorage.setItem("da_pay_from",    filterFrom);    }, [filterFrom]);
  useEffect(() => { sessionStorage.setItem("da_pay_to",      filterTo);      }, [filterTo]);

  const enriched = records.map(r => {
    const hours = parseHours(r.session_time);
    const rate  = rates[r.profiles?.year_group] ?? 0;
    return {
      ...r,
      tutorName: tutorNames[r.tutor_id] || (r.tutor_id ? "Unknown" : "Admin"),
      hours,
      rate,
      pay: hours * rate,
    };
  });

  const sessions = groupIntoSessions(enriched);

  const tutorOptions   = [...new Set(sessions.map(s => s.tutorName))].sort();
  const sessionOptions = [...new Set(sessions.map(s => s.session_time).filter(Boolean))].sort();

  const filteredSessions = sessions.filter(s => {
    const effStatus = effectiveStatus(s.presentRecords);
    if (filterTutor   !== "all" && s.tutorName    !== filterTutor)   return false;
    if (filterSession !== "all" && s.session_time !== filterSession) return false;
    if (filterStatus  !== "all" && effStatus       !== filterStatus)  return false;
    if (filterFrom && s.date < filterFrom) return false;
    if (filterTo   && s.date > filterTo)   return false;
    if (search) {
      const q = search.toLowerCase();
      const hasMatch =
        s.tutorName.toLowerCase().includes(q) ||
        s.allRecords.some(r => (r.profiles?.full_name || "").toLowerCase().includes(q));
      if (!hasMatch) return false;
    }
    return true;
  });

  const totalPay      = filteredSessions.reduce((sum, s) => sum + s.totalPay, 0);
  const approvedPay   = filteredSessions
    .filter(s => effectiveStatus(s.presentRecords) !== "pending")
    .reduce((sum, s) => sum + s.totalPay, 0);
  const pendingCnt    = filteredSessions.filter(s => effectiveStatus(s.presentRecords) === "pending").length;
  const totalPresent  = filteredSessions.reduce((sum, s) => sum + s.presentRecords.length, 0);

  async function cycleSessionStatus(session) {
    const effStatus = effectiveStatus(session.presentRecords);
    const next = STATUS_CYCLE[effStatus] || "approved";
    setUpdatingId(session.key);
    let updateQ = supabase
      .from("class_records")
      .update({ pay_status: next })
      .eq("session_time", session.session_time)
      .eq("date",         session.date);
    updateQ = session.tutor_id === null
      ? updateQ.is("tutor_id", null)
      : updateQ.eq("tutor_id", session.tutor_id);
    const { error: upErr, count: upCount } = await updateQ.select("id", { count: "exact", head: true });
    if (upErr) {
      console.error("PayRecordsView: pay_status update failed", upErr);
      setError(new Error("Failed to update pay status: " + (upErr.message || upErr.code)));
    } else if (upCount === 0) {
      console.error("PayRecordsView: pay_status update matched 0 rows", session);
      setError(new Error("Pay status update matched no records — the session may have been deleted."));
    } else {
      setRecords(prev =>
        prev.map(r =>
          r.session_time === session.session_time &&
          r.date         === session.date &&
          r.tutor_id     === session.tutor_id
            ? { ...r, pay_status: next }
            : r
        )
      );
    }
    setUpdatingId(null);
  }

  function clearFilters() {
    setSearch(""); setFilterTutor("all"); setFilterSession("all");
    setFilterStatus("all"); setFilterFrom(""); setFilterTo("");
    ["da_pay_search","da_pay_tutor","da_pay_session","da_pay_status","da_pay_from","da_pay_to"]
      .forEach(k => sessionStorage.removeItem(k));
  }

  const hasFilters = search || filterTutor !== "all" || filterSession !== "all" ||
    filterStatus !== "all" || filterFrom || filterTo;

  return (
    <div className="max-w-7xl mx-auto p-8">

      {/* ── Page header ── */}
      <div className="mb-8">
        <h2 className="font-cinzel font-semibold text-da-navy text-2xl md:text-3xl tracking-wide">
          Pay Records
        </h2>
        <p className="text-slate-500 font-medium mt-1">
          Review and approve session pay records for all tutors
        </p>
      </div>

      {/* ── Summary cards ── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
        <div className={`${tokens.card} p-5`}>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Total (filtered)</p>
          <p className="text-2xl font-black text-slate-900 mt-1">{fmtCurrency(totalPay)}</p>
        </div>
        <div className={`${tokens.card} p-5`}>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Approved / Paid</p>
          <p className="text-2xl font-black text-emerald-700 mt-1">{fmtCurrency(approvedPay)}</p>
        </div>
        <div className={`${tokens.card} p-5`}>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Pending sessions</p>
          <p className="text-2xl font-black text-amber-600 mt-1">{pendingCnt}</p>
        </div>
        <div className={`${tokens.card} p-5`}>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Students present</p>
          <p className="text-2xl font-black text-slate-700 mt-1">{totalPresent}</p>
        </div>
      </div>

      {/* ── Filter bar ── */}
      <div className={`flex flex-wrap items-center gap-3 mb-6 p-4 ${tokens.card}`}>
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search student or tutor…"
            className="pl-8 pr-4 py-2 text-sm border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 w-52 transition-all"
          />
        </div>

        <select value={filterTutor}   onChange={e => setFilterTutor(e.target.value)}   className={SELECT_CLS}>
          <option value="all">All tutors</option>
          {tutorOptions.map(t => <option key={t} value={t}>{t}</option>)}
        </select>

        <select value={filterSession} onChange={e => setFilterSession(e.target.value)} className={SELECT_CLS}>
          <option value="all">All sessions</option>
          {sessionOptions.map(s => <option key={s} value={s}>{s}</option>)}
        </select>

        <select value={filterStatus}  onChange={e => setFilterStatus(e.target.value)}  className={SELECT_CLS}>
          <option value="all">All statuses</option>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="paid">Paid</option>
        </select>

        <input type="date" value={filterFrom} onChange={e => setFilterFrom(e.target.value)} className={SELECT_CLS} title="From date" />
        <input type="date" value={filterTo}   onChange={e => setFilterTo(e.target.value)}   className={SELECT_CLS} title="To date" />

        <span className="text-sm font-bold text-slate-400">
          {filteredSessions.length} session{filteredSessions.length !== 1 ? "s" : ""}
        </span>

        {hasFilters && (
          <button
            onClick={clearFilters}
            className="flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-slate-700 transition-colors"
          >
            <X size={12} /> Clear
          </button>
        )}

        <button
          onClick={() => exportToCSV(filteredSessions)}
          disabled={filteredSessions.length === 0}
          className="ml-auto flex items-center gap-2 px-4 py-2 bg-da-navy text-white rounded-xl text-sm font-bold hover:bg-da-navy/90 transition-all disabled:opacity-50 shrink-0"
        >
          <Download size={14} />
          Export CSV
        </button>
      </div>

      {/* ── Content ── */}
      {error ? (
        <QueryState loading={false} error={error} onRetry={load} minHeight="40vh" />
      ) : loading ? (
        <div className={`${tokens.card} overflow-hidden`}>
          <div className="divide-y divide-slate-100">
            {[0, 1, 2, 3, 4].map(i => <SkeletonRow key={i} cols={6} />)}
          </div>
        </div>
      ) : filteredSessions.length === 0 ? (
        <div className="text-center py-20 bg-slate-50 border-2 border-dashed border-slate-200 rounded-3xl">
          <DollarSign size={40} className="mx-auto mb-4 text-slate-300" />
          {sessions.length === 0 ? (
            <>
              <p className="text-slate-500 font-bold text-lg">No pay records yet</p>
              <p className="text-sm text-slate-400 mt-1">Pay records appear here once class attendance has been recorded.</p>
            </>
          ) : (
            <>
              <p className="text-slate-500 font-bold text-lg">No sessions match your filters</p>
              <button onClick={clearFilters} className="mt-4 px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-700 text-sm font-bold transition-colors">
                Clear all filters
              </button>
            </>
          )}
        </div>
      ) : (
        <div className={`${tokens.card} overflow-hidden`}>
          {/* Column headers */}
          <div className="hidden lg:grid grid-cols-[1.6fr_1.6fr_1fr_3fr_110px_130px] gap-4 px-6 py-3 border-b border-slate-100 bg-slate-50 sticky top-0 z-10">
            {["Session", "Tutor", "Date", "Attendance", "Pay", "Status"].map(h => (
              <span key={h} className="text-xs font-bold uppercase tracking-wider text-slate-400">{h}</span>
            ))}
          </div>

          <div className="divide-y divide-slate-100">
            {filteredSessions.map(s => {
              const effStatus  = effectiveStatus(s.presentRecords);
              const statusMeta = PAY_STATUS_META[effStatus] ?? PAY_STATUS_META.pending;
              const busy       = updatingId === s.key;
              const { Icon }   = statusMeta;

              const presentNames = s.presentRecords
                .map(r => r.profiles?.full_name || "Unknown")
                .sort();
              const absentNames  = s.absentRecords
                .map(r => r.profiles?.full_name || "Unknown")
                .sort();

              return (
                <div key={s.key} className="hover:bg-slate-50/70 transition-colors">
                  {/* Desktop row */}
                  <div className="hidden lg:grid grid-cols-[1.6fr_1.6fr_1fr_3fr_110px_130px] gap-4 px-6 py-4 items-start">
                    {/* Session */}
                    <div>
                      <p className="font-black text-base text-slate-900">{s.session_time || "—"}</p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {s.presentRecords.length} present
                        {absentNames.length > 0 && `, ${absentNames.length} away`}
                      </p>
                    </div>

                    {/* Tutor */}
                    <span className="text-sm text-slate-600 font-medium pt-0.5 truncate">{s.tutorName}</span>

                    {/* Date */}
                    <span className="text-sm text-slate-500 pt-0.5">{fmtDate(s.date)}</span>

                    {/* Attendance: present + absent names */}
                    <div className="pt-0.5 space-y-1">
                      {presentNames.length > 0 && (
                        <div className="flex flex-wrap gap-x-2 gap-y-0.5">
                          {presentNames.map((name, i) => (
                            <span key={i} className="text-xs font-medium text-slate-700">{name}</span>
                          ))}
                        </div>
                      )}
                      {absentNames.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <UserX size={11} className="text-red-400 shrink-0" />
                          {absentNames.map((name, i) => (
                            <span key={i} className="text-xs font-medium text-red-400 line-through">{name}</span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Pay (present students only) */}
                    <span className="text-sm font-black text-slate-900 pt-0.5">{fmtCurrency(s.totalPay)}</span>

                    {/* Status */}
                    <button
                      onClick={() => cycleSessionStatus(s)}
                      disabled={busy}
                      title="Click to advance: Pending → Approved → Paid"
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold transition-all hover:opacity-75 disabled:opacity-50 self-start ${statusMeta.cls}`}
                    >
                      <Icon size={10} />
                      {busy ? "…" : statusMeta.label}
                    </button>
                  </div>

                  {/* Mobile card */}
                  <div className="lg:hidden px-4 py-3 flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="font-black text-base text-slate-900">{s.session_time || "—"}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {s.tutorName} · {fmtDate(s.date)}
                      </p>
                      {presentNames.length > 0 && (
                        <p className="text-xs text-slate-600 mt-1">{presentNames.join(", ")}</p>
                      )}
                      {absentNames.length > 0 && (
                        <p className="text-xs text-red-400 mt-0.5 flex items-center gap-1">
                          <UserX size={10} />
                          <span className="line-through">{absentNames.join(", ")}</span>
                        </p>
                      )}
                      <p className="text-sm font-black text-slate-900 mt-1">{fmtCurrency(s.totalPay)}</p>
                    </div>
                    <button
                      onClick={() => cycleSessionStatus(s)}
                      disabled={busy}
                      className={`shrink-0 mt-0.5 inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs font-bold transition-all hover:opacity-75 disabled:opacity-50 ${statusMeta.cls}`}
                    >
                      {busy ? "…" : statusMeta.label}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Footer */}
          <div className="hidden lg:grid grid-cols-[1.6fr_1.6fr_1fr_3fr_110px_130px] gap-4 px-6 py-3 border-t border-slate-200 bg-slate-50">
            <span className="text-sm font-bold text-slate-500 col-span-4">
              {filteredSessions.length} session{filteredSessions.length !== 1 ? "s" : ""} · {totalPresent} present
            </span>
            <span className="text-sm font-black text-slate-900">{fmtCurrency(totalPay)}</span>
            <span />
          </div>
        </div>
      )}
    </div>
  );
}
