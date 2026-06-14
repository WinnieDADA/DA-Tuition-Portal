import { useState, useEffect } from "react";
import { supabase } from "./supabaseClient";
import { RotateCcw, ChevronLeft, ChevronRight, Plus, Trash2, BookOpen } from "lucide-react";
import { useToast }   from "./ui/Toast";
import { useConfirm } from "./ui/Confirm";

// ── Admin card editor (shown when isTutor=true) ──────────────────────────────
function CardEditor({ onClose, onSaved }) {
  const [front, setFront]       = useState("");
  const [back, setBack]         = useState("");
  const [topic, setTopic]       = useState("");
  const [subtopic, setSubtopic] = useState("");
  const [yearGroup, setYearGroup] = useState("");
  const [saving, setSaving]     = useState(false);

  async function save() {
    if (!front.trim() || !back.trim() || !topic.trim()) return;
    setSaving(true);
    await supabase.from("flashcards").insert({
      front: front.trim(), back: back.trim(),
      topic: topic.trim(), subtopic: subtopic.trim(), year_group: yearGroup || null,
    });
    setSaving(false);
    onSaved();
    onClose();
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-xl">
        <h3 className="font-black text-slate-900 text-base mb-4">New Flashcard</h3>
        <div className="space-y-3 mb-5">
          <div className="grid grid-cols-2 gap-3">
            <input value={topic} onChange={e => setTopic(e.target.value)} placeholder="Topic*" className="px-3 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-blue-500" />
            <input value={subtopic} onChange={e => setSubtopic(e.target.value)} placeholder="Subtopic" className="px-3 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-blue-500" />
          </div>
          <input value={yearGroup} onChange={e => setYearGroup(e.target.value)} placeholder="Year group (e.g. Year 10)" className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-blue-500" />
          <textarea value={front} onChange={e => setFront(e.target.value)} placeholder="Front — formula name or question*" rows={2} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-blue-500 resize-none" />
          <textarea value={back} onChange={e => setBack(e.target.value)} placeholder="Back — formula, definition or worked example*" rows={4} className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-blue-500 resize-none font-mono" />
        </div>
        <div className="flex gap-3">
          <button onClick={onClose} className="flex-1 py-2.5 bg-slate-100 text-slate-700 font-bold rounded-xl text-sm hover:bg-slate-200 transition-all">Cancel</button>
          <button onClick={save} disabled={saving || !front.trim() || !back.trim() || !topic.trim()} className="flex-1 py-2.5 bg-blue-600 text-white font-bold rounded-xl text-sm hover:bg-blue-700 transition-all disabled:opacity-50">
            {saving ? "Saving…" : "Add Card"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Main flashcard component ─────────────────────────────────────────────────
export default function FlashcardMode({ studentId, profile, isTutor = false }) {
  const toast   = useToast();
  const confirm = useConfirm();

  const [cards, setCards]       = useState([]);
  const [progress, setProgress] = useState({}); // flashcard_id -> confidence
  const [idx, setIdx]           = useState(0);
  const [flipped, setFlipped]   = useState(false);
  const [loading, setLoading]   = useState(true);
  const [filter, setFilter]     = useState("all"); // "all" | "unknown" | "almost" | "know"
  const [addOpen, setAddOpen]   = useState(false);
  const [deleting, setDeleting] = useState(false);

  const yearGroup = profile?.year_group;

  useEffect(() => { fetchAll(); }, [studentId, yearGroup]);

  async function fetchAll() {
    setLoading(true);
    let q = supabase.from("flashcards").select("*").order("topic").order("subtopic");
    if (yearGroup) q = q.or(`year_group.eq.${yearGroup},year_group.is.null`);

    const [{ data: cardData }, { data: progData }] = await Promise.all([
      q,
      supabase.from("flashcard_progress").select("flashcard_id, confidence").eq("student_id", studentId),
    ]);

    setCards(cardData || []);
    const map = {};
    (progData || []).forEach(p => { map[p.flashcard_id] = p.confidence; });
    setProgress(map);
    setIdx(0);
    setFlipped(false);
    setLoading(false);
  }

  async function rate(confidence) {
    const card = filtered[idx];
    if (!card) return;
    await supabase.from("flashcard_progress").upsert(
      { student_id: studentId, flashcard_id: card.id, confidence, last_seen: new Date().toISOString() },
      { onConflict: "student_id,flashcard_id" }
    );
    setProgress(prev => ({ ...prev, [card.id]: confidence }));
    // Advance to next
    if (idx < filtered.length - 1) { setIdx(i => i + 1); setFlipped(false); }
  }

  async function deleteCard(cardId) {
    const ok = await confirm("Delete this flashcard?", {
      title: "Delete flashcard",
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (!ok) return;
    setDeleting(true);
    const { error } = await supabase.from("flashcards").delete().eq("id", cardId);
    setDeleting(false);
    if (error) {
      toast.error("Delete failed", { description: error.message });
      return;
    }
    await fetchAll();
    toast.success("Flashcard deleted");
  }

  const filtered = cards.filter(c => {
    if (filter === "all")     return true;
    if (filter === "unknown") return !progress[c.id] || progress[c.id] === "unknown";
    return progress[c.id] === filter;
  });

  const card = filtered[idx];

  const confCounts = {
    know:    cards.filter(c => progress[c.id] === "know").length,
    almost:  cards.filter(c => progress[c.id] === "almost").length,
    unknown: cards.filter(c => !progress[c.id] || progress[c.id] === "unknown").length,
  };

  if (loading) return <div className="text-slate-400 text-sm text-center py-16">Loading flashcards…</div>;

  if (cards.length === 0) {
    return (
      <div className="max-w-lg mx-auto py-16 text-center px-4">
        <BookOpen size={40} className="mx-auto text-slate-300 mb-4" />
        <h3 className="font-black text-slate-700 text-lg mb-2">No flashcards yet</h3>
        <p className="text-slate-400 text-sm mb-6">
          {isTutor
            ? "Add your first card using the button below."
            : "Your tutor hasn't added any flashcards yet. Check back soon!"}
        </p>
        {isTutor && (
          <button onClick={() => setAddOpen(true)} className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 text-white font-bold rounded-xl hover:bg-blue-700 transition-all text-sm mx-auto">
            <Plus size={15} /> Add First Card
          </button>
        )}
        {addOpen && <CardEditor onClose={() => setAddOpen(false)} onSaved={fetchAll} />}
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto py-8 px-4">
      {addOpen && <CardEditor onClose={() => setAddOpen(false)} onSaved={fetchAll} />}

      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="font-black text-slate-900 text-xl">Flashcards</h2>
          <p className="text-slate-400 text-xs mt-0.5">{cards.length} cards · {profile?.year_group || "all years"}</p>
        </div>
        {isTutor && (
          <button onClick={() => setAddOpen(true)} className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white font-bold rounded-xl hover:bg-blue-700 transition-all text-sm">
            <Plus size={14} /> Add Card
          </button>
        )}
      </div>

      {/* Progress bar */}
      <div className="flex gap-2 mb-5 text-xs font-bold">
        <div className="flex-1 bg-emerald-100 text-emerald-700 rounded-xl px-3 py-2 text-center">✓ {confCounts.know} know</div>
        <div className="flex-1 bg-amber-100 text-amber-700 rounded-xl px-3 py-2 text-center">~ {confCounts.almost} almost</div>
        <div className="flex-1 bg-rose-100 text-rose-700 rounded-xl px-3 py-2 text-center">✗ {confCounts.unknown} unsure</div>
      </div>

      {/* Filter tabs */}
      <div className="flex gap-1.5 mb-5">
        {[["all","All"],["unknown","Unsure"],["almost","Almost"],["know","Know"]].map(([v, l]) => (
          <button
            key={v}
            onClick={() => { setFilter(v); setIdx(0); setFlipped(false); }}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${filter === v ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-500 hover:bg-slate-200"}`}
          >
            {l} {v !== "all" && `(${v === "unknown" ? confCounts.unknown : confCounts[v]})`}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="text-center py-12 text-slate-400 text-sm font-medium">
          No cards in this category yet.
        </div>
      ) : (
        <>
          {/* Card */}
          <div
            className="relative bg-white border border-slate-200 rounded-2xl shadow-sm cursor-pointer select-none mb-4"
            style={{ minHeight: 240 }}
            onClick={() => setFlipped(f => !f)}
          >
            {/* Topic badge */}
            <div className="absolute top-4 left-4 flex items-center gap-1.5">
              <span className="text-xs font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-lg">{card.topic}</span>
              {card.subtopic && <span className="text-xs font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-lg">{card.subtopic}</span>}
            </div>

            {/* Delete button (tutor only) */}
            {isTutor && (
              <button
                onClick={e => { e.stopPropagation(); deleteCard(card.id); }}
                disabled={deleting}
                className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-300 hover:text-rose-500 hover:bg-rose-50 transition-all"
              >
                <Trash2 size={14} />
              </button>
            )}

            {/* Flip hint */}
            <div className="absolute bottom-4 right-4 text-[10px] text-slate-300 font-medium">
              {flipped ? "tap to see front" : "tap to reveal"}
            </div>

            <div className="flex items-center justify-center p-8 pt-14 pb-12 min-h-[240px]">
              {!flipped ? (
                <div className="text-center">
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-3">Front</p>
                  <p className="text-xl font-black text-slate-900 leading-snug">{card.front}</p>
                </div>
              ) : (
                <div className="text-center">
                  <p className="text-[10px] font-black text-blue-400 uppercase tracking-widest mb-3">Back</p>
                  <p className="text-base font-bold text-slate-800 leading-relaxed whitespace-pre-wrap font-mono">{card.back}</p>
                </div>
              )}
            </div>
          </div>

          {/* Confidence buttons — only show after flip */}
          {flipped && (
            <div className="grid grid-cols-3 gap-2 mb-4">
              <button onClick={() => rate("unknown")} className="py-3 bg-rose-50 border border-rose-200 text-rose-700 font-black rounded-xl text-sm hover:bg-rose-100 transition-all">
                ✗ Don't know
              </button>
              <button onClick={() => rate("almost")} className="py-3 bg-amber-50 border border-amber-200 text-amber-700 font-black rounded-xl text-sm hover:bg-amber-100 transition-all">
                ~ Almost
              </button>
              <button onClick={() => rate("know")} className="py-3 bg-emerald-50 border border-emerald-200 text-emerald-700 font-black rounded-xl text-sm hover:bg-emerald-100 transition-all">
                ✓ Know it
              </button>
            </div>
          )}

          {/* Navigation */}
          <div className="flex items-center justify-between">
            <button
              onClick={() => { setIdx(i => Math.max(0, i - 1)); setFlipped(false); }}
              disabled={idx === 0}
              className="p-2.5 rounded-xl bg-slate-100 text-slate-500 hover:bg-slate-200 transition-all disabled:opacity-30"
            >
              <ChevronLeft size={18} />
            </button>
            <span className="text-sm font-black text-slate-400">{idx + 1} / {filtered.length}</span>
            <button
              onClick={() => { setIdx(i => Math.min(filtered.length - 1, i + 1)); setFlipped(false); }}
              disabled={idx === filtered.length - 1}
              className="p-2.5 rounded-xl bg-slate-100 text-slate-500 hover:bg-slate-200 transition-all disabled:opacity-30"
            >
              <ChevronRight size={18} />
            </button>
          </div>

          {/* Restart */}
          {idx === filtered.length - 1 && (
            <button
              onClick={() => { setIdx(0); setFlipped(false); }}
              className="mt-4 w-full flex items-center justify-center gap-2 py-2.5 bg-slate-100 text-slate-600 font-bold rounded-xl hover:bg-slate-200 transition-all text-sm"
            >
              <RotateCcw size={14} /> Restart deck
            </button>
          )}
        </>
      )}
    </div>
  );
}
