import { useState, useEffect, useRef } from "react";
import { Bell, X, CheckCheck, Info, Trophy, BookOpen, Clock, ChevronDown, ChevronUp, User, Calendar } from "lucide-react";
import { supabase } from "./supabaseClient";
import { useToast } from "./ui/Toast";

const TYPE_STYLES = {
  info:        { icon: Info,     bg: "bg-blue-50",    text: "text-blue-700",   border: "border-blue-100"  },
  achievement: { icon: Trophy,   bg: "bg-amber-50",   text: "text-amber-700",  border: "border-amber-100" },
  homework:    { icon: BookOpen, bg: "bg-violet-50",  text: "text-violet-700", border: "border-violet-100"},
  exam:        { icon: Clock,    bg: "bg-rose-50",    text: "text-rose-700",   border: "border-rose-100"  },
  warning:     { icon: Clock,    bg: "bg-orange-50",  text: "text-orange-700", border: "border-orange-100"},
  success:     { icon: Trophy,   bg: "bg-emerald-50", text: "text-emerald-700",border: "border-emerald-100"},
};

function timeAgo(dateStr) {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1)   return "just now";
  if (mins < 60)  return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24)   return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7)   return `${days}d ago`;
  return new Date(dateStr).toLocaleDateString("en-AU", { day: "numeric", month: "short" });
}

// placement="down"    → dropdown opens downward (default, for top bars)
// placement="sidebar" → dropdown opens to the right (for left sidebars)
export default function NotificationBell({ studentId, isTutor = false, placement = "down" }) {
  const toast = useToast();
  const [open, setOpen]           = useState(false);
  const [notifs, setNotifs]       = useState([]);
  const [loading, setLoading]     = useState(false);
  const [expandedId, setExpandedId] = useState(null);
  const [replyText, setReplyText] = useState("");
  const [replySendingId, setReplySendingId] = useState(null);
  const [staffName, setStaffName] = useState("");
  const ref                       = useRef(null);

  const unread = notifs.filter(n => !n.read).length;

  useEffect(() => {
    fetchNotifs();
  }, [studentId]);

  useEffect(() => {
    if (!isTutor) return;
    let cancelled = false;
    async function loadStaffName() {
      const { data: authData } = await supabase.auth.getUser();
      const user = authData?.user;
      if (!user) return;
      const { data } = await supabase
        .from("staff_roles")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle();
      if (!cancelled) setStaffName(data?.full_name || user.user_metadata?.full_name || "Tutor");
    }
    loadStaffName();
    return () => { cancelled = true; };
  }, [isTutor]);

  // Close on outside click
  useEffect(() => {
    function handle(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    }
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, []);

  async function fetchNotifs() {
    setLoading(true);
    try {
      if (isTutor) {
        const { data } = await supabase
          .from("staff_notifications")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(30);
        setNotifs(data || []);
        setLoading(false);
        return;
      }

      let query = supabase
        .from("notifications")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(30);

      if (!isTutor && studentId) {
        // Student sees their own + broadcasts (student_id = null)
        query = supabase
          .from("notifications")
          .select("*")
          .or(`student_id.eq.${studentId},student_id.is.null`)
          .order("created_at", { ascending: false })
          .limit(30);
      }

      const { data } = await query;
      setNotifs(data || []);
    } catch (e) {
      console.error("Failed to fetch notifications", e);
    }
    setLoading(false);
  }

  async function markAllRead() {
    const unreadIds = notifs.filter(n => !n.read).map(n => n.id);
    if (!unreadIds.length) return;
    await supabase.from(isTutor ? "staff_notifications" : "notifications").update({ read: true }).in("id", unreadIds);
    setNotifs(prev => prev.map(n => ({ ...n, read: true })));
  }

  async function toggleExpand(n) {
    const isOpening = expandedId !== n.id;
    setExpandedId(isOpening ? n.id : null);
    setReplyText("");
    // Mark read when opening
    if (isOpening && !n.read) {
      await supabase.from(isTutor ? "staff_notifications" : "notifications").update({ read: true }).eq("id", n.id);
      setNotifs(prev => prev.map(x => x.id === n.id ? { ...x, read: true } : x));
    }
  }

  async function deleteNotif(id, e) {
    e.stopPropagation();
    await supabase.from(isTutor ? "staff_notifications" : "notifications").delete().eq("id", id);
    setNotifs(prev => prev.filter(n => n.id !== id));
    if (expandedId === id) setExpandedId(null);
  }

  async function sendReply(n, e) {
    e.stopPropagation();
    const message = replyText.trim();
    if (!isTutor || !n.student_id || !message) return;
    setReplySendingId(n.id);
    const sender = staffName || "Your tutor";
    const { error } = await supabase.from("notifications").insert({
      student_id: n.student_id,
      title: `Reply from ${sender}`,
      message,
      type: "info",
      read: false,
      sender_name: sender,
      session_time: n.session_time || null,
      subject: n.subject || null,
    });
    setReplySendingId(null);
    if (error) {
      toast.error("Reply failed", { description: error.message });
      return;
    }
    toast.success(`Reply sent to ${n.sender_name || "student"}`);
    setReplyText("");
  }

  return (
    <div className="relative" ref={ref}>
      {/* Bell button */}
      <button
        onClick={() => { setOpen(o => !o); if (!open) fetchNotifs(); }}
        className="relative p-2 rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition-all"
        aria-label="Notifications"
      >
        <Bell size={20} />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] bg-rose-500 text-white text-[10px] font-black rounded-full flex items-center justify-center px-1 leading-none">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {/* Dropdown */}
      {open && (
        <div className={`absolute w-80 bg-white rounded-2xl border border-slate-200 shadow-xl z-50 overflow-hidden ${
          placement === "sidebar"
            ? "left-full ml-3 bottom-0"          // opens rightward from sidebar
            : "right-0 top-11"                   // opens downward from top bar
        }`}>
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
            <span className="font-black text-sm text-slate-900">Notifications</span>
            <div className="flex items-center gap-2">
              {unread > 0 && (
                <button
                  onClick={markAllRead}
                  className="text-xs font-bold text-blue-600 hover:text-blue-700 flex items-center gap-1"
                >
                  <CheckCheck size={13} /> Mark all read
                </button>
              )}
              <button onClick={() => setOpen(false)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-400">
                <X size={14} />
              </button>
            </div>
          </div>

          {/* List */}
          <div className="max-h-[28rem] overflow-y-auto">
            {loading ? (
              <div className="text-center py-8 text-slate-400 text-sm">Loading…</div>
            ) : notifs.length === 0 ? (
              <div className="text-center py-10">
                <Bell size={28} className="mx-auto text-slate-200 mb-2" />
                <p className="text-slate-400 text-sm font-medium">No notifications yet</p>
              </div>
            ) : (
              notifs.map(n => {
                const style    = TYPE_STYLES[n.type] || TYPE_STYLES.info;
                const Icon     = style.icon;
                const isExpanded = expandedId === n.id;
                // Truncate message for collapsed view
                const shortMsg = n.message && n.message.length > 60
                  ? n.message.slice(0, 60) + "…"
                  : n.message;
                return (
                  <div
                    key={n.id}
                    className={`border-b border-slate-50 transition-colors ${!n.read ? "bg-blue-50/40" : ""} ${isExpanded ? "bg-slate-50" : "hover:bg-slate-50"}`}
                  >
                    {/* Collapsed row — always visible */}
                    <div
                      onClick={() => toggleExpand(n)}
                      className="flex items-start gap-3 px-4 py-3 cursor-pointer"
                    >
                      <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${style.bg}`}>
                        <Icon size={14} className={style.text} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className={`text-sm font-bold leading-tight ${!n.read ? "text-slate-900" : "text-slate-700"}`}>
                          {n.title}
                        </p>
                        {!isExpanded && shortMsg && (
                          <p className="text-xs text-slate-500 mt-0.5 leading-snug line-clamp-2">{shortMsg}</p>
                        )}
                        {/* Tutor + subject always visible in collapsed row */}
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          {n.sender_name && (
                            <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded-full flex items-center gap-1">
                              <User size={8} /> {n.sender_name}
                            </span>
                          )}
                          {n.subject && (
                            <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded-full">
                              {n.subject}
                            </span>
                          )}
                          {n.session_time && !n.subject && (
                            <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded-full flex items-center gap-1">
                              <Calendar size={8} /> {n.session_time}
                            </span>
                          )}
                          <span className="text-[10px] text-slate-400 font-medium">{timeAgo(n.created_at)}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0 ml-1">
                        {!n.read && (
                          <div className="w-2 h-2 rounded-full bg-blue-500" />
                        )}
                        <span className="text-slate-300">
                          {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        </span>
                      </div>
                    </div>

                    {/* Expanded detail panel */}
                    {isExpanded && (
                      <div className="px-4 pb-3 -mt-1 space-y-2">
                        <div className="flex items-start gap-2">
                          {n.message && (
                            <p className="flex-1 text-xs text-slate-600 leading-relaxed bg-white rounded-xl px-3 py-2 border border-slate-100">
                              {n.message}
                            </p>
                          )}
                          <button
                            onClick={(e) => deleteNotif(n.id, e)}
                            className="shrink-0 p-1.5 rounded-lg bg-white border border-slate-100 hover:bg-rose-50 hover:border-rose-200 text-slate-400 hover:text-rose-600 transition-all"
                            aria-label="Dismiss notification"
                          >
                            <X size={13} />
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {n.sender_name && (
                            <span className="flex items-center gap-1 text-[11px] font-bold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
                              <User size={10} /> {n.sender_name}
                            </span>
                          )}
                          {n.subject && (
                            <span className="flex items-center gap-1 text-[11px] font-bold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
                              {n.subject}
                            </span>
                          )}
                          {n.session_time && (
                            <span className="flex items-center gap-1 text-[11px] font-bold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
                              <Calendar size={10} /> {n.session_time}
                            </span>
                          )}
                        </div>
                        {isTutor && n.student_id && (
                          <div className="rounded-xl border border-slate-100 bg-white p-2 space-y-2">
                            <textarea
                              value={replyText}
                              onChange={e => setReplyText(e.target.value)}
                              rows={2}
                              placeholder={`Reply to ${n.sender_name || "student"}...`}
                              className="w-full resize-none rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none focus:border-blue-300"
                            />
                            <div className="flex justify-end">
                              <button
                                onClick={e => sendReply(n, e)}
                                disabled={replySendingId === n.id || !replyText.trim()}
                                className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-black hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                              >
                                {replySendingId === n.id ? "Sending..." : "Send reply"}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
