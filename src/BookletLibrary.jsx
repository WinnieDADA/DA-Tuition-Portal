import { useState, useEffect, useRef } from "react";
import { supabase } from "./supabaseClient";
import { AnimatePresence } from "framer-motion";
import AnimatedListItem from "./ui/AnimatedListItem";
import {
  BookOpen, Plus, Trash2, ExternalLink, Upload,
  X, Star, Save, RefreshCw, Layers, ChevronDown, AlertTriangle, Wand2,
  GraduationCap, FlaskConical,
} from "lucide-react";
import Button from "./ui/Button";
import { useToast } from "./ui/Toast";
import {
  getLevels as getSyllabusLevels,
  getTopics as getSyllabusTopics,
} from "./syllabusData";

const YEAR_GROUPS = ["Year 7", "Year 8", "Year 9", "Year 10", "Year 11", "Year 12", "Any"];

const isSeniorYear = (yg) => yg === "Year 11" || yg === "Year 12";
const seniorLevelsForYear = (yg) => {
  if (!isSeniorYear(yg)) return [];
  const levels = getSyllabusLevels(yg);
  return yg === "Year 12" ? ["Standard", ...levels] : levels;
};

/**
 * Scan a booklet title/filename and attempt to extract year group, level (for Y11/12), and topics.
 * Returns { year_group: string|null, level: string|null, topics: string[] }
 */
function parseBookletTitle(name) {
  let text = name.replace(/[-_]+/g, " ").replace(/\.pdf$/i, "").trim();

  // ── Detect year group ──────────────────────────────────────────────────────
  let year_group = null;
  const yearRx = [
    /\b(?:Year|Yr\.?)\s*(7|8|9|10|11|12)\b/i,
    /\bY(7|8|9|10|11|12)\b/i,
    /\b(7|8|9|10|11|12)\s*(?:Year|Yr)\b/i,
  ];
  for (const rx of yearRx) {
    const m = text.match(rx);
    if (m) {
      year_group = "Year " + m[1];
      text = text.replace(m[0], " ").trim();
      break;
    }
  }

  // ── Detect senior level (only meaningful for Year 11/12) ──────────────────
  let level = null;
  const levelPatterns = [
    [/\bExtension\s*2\b|\bExt\.?\s*2\b|\bEXT2\b/i, "Extension 2"],
    [/\bExtension\s*1\b|\bExt\.?\s*1\b|\bEXT1\b/i, "Extension 1"],
    [/\bStandard\s*2\b|\bSTD\s*2\b|\bSTD2\b/i,     "Standard 2"],
    [/\bStandard\s*1\b|\bSTD\s*1\b|\bSTD1\b/i,     "Standard 1"],
    [/\bAdvanced\b|\bADV\b/i,                        "Advanced"],
    [/\bStandard\b|\bSTD\b/i,                        "Standard"],
  ];
  for (const [rx, label] of levelPatterns) {
    const m = text.match(rx);
    if (m) {
      level = label;
      text = text.replace(m[0], " ").trim();
      break;
    }
  }

  // ── Strip noise words ──────────────────────────────────────────────────────
  const noise = /\b(booklet|pack|worksheet|workbook|practice|exercises?|test|exam|revision|sheet|questions?|problems?|hw|homework|topic|topics|maths?|mathematics|unit|chapter|module|part|set|series|vol|volume|no\.?|number|#|NC|MS|with\s+ANSWERS?|ANSWERS?)\b/gi;
  text = text.replace(noise, " ").replace(/\s{2,}/g, " ").trim();

  // ── Build topics list ─────────────────────────────────────────────────────
  const rawTopics = text.split(/[,;/&|+]+/).map(t => t.trim()).filter(t => t.length > 2);
  const topics = rawTopics.length > 0 ? rawTopics : [];

  return { year_group, level, topics };
}

function expandTopicText(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/pythag(?:oras)?/g, "pythagoras pythagorean")
    .replace(/\btrig\b|trigonometric/g, "trigonometry trigonometric trig")
    .replace(/indices/g, "index indices powers")
    .replace(/surds/g, "surd irrational")
    .replace(/quadratics?/g, "quadratic parabola")
    .replace(/simultaneous/g, "simultaneous systems")
    .replace(/linear equations?/g, "linear equations algebra")
    .replace(/[^a-z0-9\s]/g, " ");
}

function topicTokens(text) {
  const stop = new Set(["and", "the", "with", "for", "from", "into", "using", "booklet", "pack", "worksheet", "questions"]);
  return expandTopicText(text).split(/\s+/).filter(w => w.length >= 4 && !stop.has(w));
}

function bookletTopicOptions(year, level = "") {
  const levels = level
    ? [level]
    : getSyllabusLevels(year).filter(l => l !== "Path").concat(getSyllabusLevels(year).filter(l => l === "Path"));
  return [...new Set(levels.flatMap(l => getSyllabusTopics(year, l)))];
}

function topicScoreForName(name, topic) {
  const source = new Set(topicTokens(name));
  const words = topicTokens(topic);
  return words.filter(w => source.has(w)).length;
}

function suggestSyllabusPlacement(name, preferredYear = "", preferredLevel = "") {
  const candidates = [];

  for (const year of YEAR_GROUPS.filter(y => y !== "Any")) {
    const levels = preferredYear === year && preferredLevel
      ? [preferredLevel]
      : getSyllabusLevels(year);

    for (const level of levels) {
      for (const topic of getSyllabusTopics(year, level)) {
        const score = topicScoreForName(name, topic);
        if (score > 0) candidates.push({ year, level, topic, score });
      }
    }
  }

  if (!candidates.length) return { year: preferredYear, level: preferredLevel, topic: "" };

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (preferredYear && a.year !== b.year) return a.year === preferredYear ? -1 : 1;
    return YEAR_GROUPS.indexOf(a.year) - YEAR_GROUPS.indexOf(b.year);
  });

  return candidates[0];
}

function suggestSyllabusTopic(name, year, level = "") {
  const options = bookletTopicOptions(year, level);
  if (!options.length) return "";
  let best = { topic: "", score: 0 };

  for (const topic of options) {
    const score = topicScoreForName(name, topic);
    if (score > best.score) best = { topic, score };
  }

  return best.score > 0 ? best.topic : "";
}

// ── Duplicate detection helpers ───────────────────────────────────────────────

/** Compute SHA-256 of a File and return as a lowercase hex string. */
async function hashFile(file) {
  const buf  = await file.arrayBuffer();
  const hash = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(hash))
    .map(b => b.toString(16).padStart(2, "0")).join("");
}

/** Strip noise words so "Year 7 NC Algebra with ANSWERS" → ["algebra"] */
const DUPE_NOISE = /\b(booklet|pack|worksheet|workbook|practice|exercises?|tests?|exam|revision|sheet|questions?|hw|homework|maths?|mathematics|unit|chapter|module|part|set|series|vol|volume|with|answers?|nc|ms|year|yr|no|number)\b/gi;
function tokenize(str) {
  return str.toLowerCase()
    .replace(DUPE_NOISE, " ")
    .replace(/[^a-z0-9\s]/gi, " ")
    .split(/\s+/)
    .filter(t => t.length > 2);
}

/**
 * Jaccard similarity on meaningful tokens.
 * 0 = nothing in common, 1 = identical token sets.
 * ≥ 0.5 is treated as a likely duplicate.
 */
function nameSimilarity(a, b) {
  const ta = new Set(tokenize(a));
  const tb = new Set(tokenize(b));
  if (ta.size === 0 || tb.size === 0) return 0;
  const overlap = [...ta].filter(t => tb.has(t)).length;
  return overlap / Math.max(ta.size, tb.size);
}

/**
 * Extract the primary display topic from a booklet object.
 * Prefers the first entry in bk.topics; falls back to title parsing.
 */
function extractLibraryTopic(bk) {
  if (bk.topics && bk.topics.length > 0) return bk.topics[0];
  // Strip year/level/noise from the name and use whatever is left
  const cleaned = bk.name
    .replace(/\bYear\s*\d+\b/gi, "")
    .replace(/\b(Vol|Volume|Part)\s*\d+\b/gi, "")
    .replace(/\b(MS|NC|Student|Teacher|with\s+ANSWERS?|ANSWERS?|Exercises?|Pack|Booklet|Worksheet|Revision|Test|Exam|Assessment)\b/gi, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned || "Other";
}

// ─────────────────────────────────────────────────────────────────────────────

function DiffStars({ n, onChange }) {
  return (
    <div className="flex gap-1">
      {[1, 2, 3, 4, 5].map(i => (
        <button
          key={i}
          type="button"
          onClick={() => onChange && onChange(i)}
          className="transition-transform hover:scale-110"
        >
          <Star
            size={20}
            className={i <= n ? "text-amber-400 fill-amber-400" : "text-slate-200 fill-slate-200"}
          />
        </button>
      ))}
    </div>
  );
}

function DiffLabel(n) {
  return ["", "Foundational", "Basic", "Intermediate", "Advanced", "Extension"][n] || "";
}

function isMissingOptionalBookletColumn(error) {
  const msg = String(error?.message || "").toLowerCase();
  return (
    msg.includes("category") ||
    msg.includes("file_hash") ||
    msg.includes("file_size") ||
    msg.includes("could not find") ||
    msg.includes("schema cache")
  );
}

function withoutOptionalBookletColumns(payload) {
  const rest = { ...payload };
  delete rest.category;
  delete rest.file_hash;
  delete rest.file_size;
  return rest;
}

export default function BookletLibrary() {
  const toast = useToast();
  const [booklets,    setBooklets]    = useState([]);
  const [loading,     setLoading]     = useState(true);
  const [activeCategory, setActiveCategory] = useState("teaching"); // "teaching" | "exam_prep"
  const [showModal,   setShowModal]   = useState(false);
  const [editTarget,  setEditTarget]  = useState(null); // booklet object when editing
  const [saving,      setSaving]      = useState(false);
  const [deleting,    setDeleting]    = useState(null);
  const [uploadProgress, setUploadProgress] = useState(null); // null | "uploading" | "done"
  const [filterYear,     setFilterYear]     = useState("All");
  const [filterTopic,    setFilterTopic]    = useState("All");
  const [search,         setSearch]         = useState("");
  const [showAddMenu,    setShowAddMenu]    = useState(false);
  const addMenuRef = useRef(null);

  // Bulk import state
  const [showBulkModal,   setShowBulkModal]   = useState(false);
  const [bulkSummary,     setBulkSummary]     = useState("");
  const [bulkFiles,       setBulkFiles]       = useState([]); // [{ file, name, year_group, topics, difficulty }]
  const [bulkSaving,      setBulkSaving]      = useState(false);
  const [bulkProgress,    setBulkProgress]    = useState(null); // "0/3" etc.
  const bulkFileRef = useRef(null);

  // Duplicate detection state (single-upload modal)
  const [singleDupe,    setSingleDupe]    = useState(null);  // null | { exact: bk|null, similar: bk[] }
  const [singleHashing, setSingleHashing] = useState(false); // true while SHA-256 is computing

  // Review section — inline edit state for booklets needing review
  const [reviewEdits,   setReviewEdits]   = useState({}); // { [id]: { year_group, topics } }
  const [reviewSaving,  setReviewSaving]  = useState(null); // id currently saving

  // Collapsible topic groups — keys are "YearGroup::TopicName"
  const [collapsedTopics, setCollapsedTopics] = useState(new Set());

  // Form state
  const [form, setForm] = useState(blankForm());
  const fileRef = useRef(null);

  function blankForm() {
    return { name: "", year_group: "Year 9", level: "", difficulty: 3, topic_summary: "", topics: "", file: null, file_url: "", _guessedYear: false, category: activeCategory };
  }

  useEffect(() => { fetchBooklets(); }, []);

  useEffect(() => {
    function handleClick(e) {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target)) setShowAddMenu(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  async function fetchBooklets() {
    const { data } = await supabase.from("booklets").select("*").order("difficulty").order("created_at");
    setBooklets(data || []);
    setLoading(false);
  }

  function openAdd() {
    setForm(blankForm());
    setEditTarget(null);
    setSingleDupe(null);
    setSingleHashing(false);
    setShowModal(true);
  }

  function openEdit(bk) {
    setSingleDupe(null);
    setSingleHashing(false);
    setForm({
      name:          bk.name,
      year_group:    bk.year_group || "Any",
      level:         bk.level || "",
      difficulty:    bk.difficulty,
      topic_summary: bk.topic_summary,
      topics:        (bk.topics || []).join(", "),
      file:          null,
      file_url:      bk.file_url || "",
      _guessedYear:  false,
      category:      bk.category || "teaching",
    });
    setEditTarget(bk);
    setShowModal(true);
  }

  /** Called when the user picks a file in the single-upload modal. */
  async function onSingleFilePick(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";

    const rawName = file.name.replace(/\.[^.]+$/, "").replace(/[-_]/g, " ");
    const parsed = parseBookletTitle(rawName);

    // Put the file in form immediately so the UI shows the filename
    setForm(prev => {
      const placement = suggestSyllabusPlacement(rawName, parsed.year_group || prev.year_group, parsed.level || prev.level);
      const nextYear = parsed.year_group || placement.year || prev.year_group;
      const nextLevel = parsed.level || placement.level || prev.level;
      const suggestedTopic = placement.topic || suggestSyllabusTopic(rawName, nextYear, nextLevel);
      return {
        ...prev,
        file,
        name: prev.name || rawName,
        year_group: nextYear,
        level: nextLevel,
        topics: prev.topics || suggestedTopic || parsed.topics.join(", "),
        _guessedYear: !parsed.year_group && Boolean(placement.year),
        _hash: null,
        _size: file.size,
      };
    });
    setSingleDupe(null);
    setSingleHashing(true);

    const hash = await hashFile(file);
    setForm(prev => ({ ...prev, _hash: hash }));

    // Check against loaded booklets (already in memory — no extra query needed)
    const excludeId = editTarget?.id;
    const exact   = booklets.find(b => b.id !== excludeId && b.file_hash && b.file_hash === hash) ?? null;
    const similar = exact
      ? []
      : booklets.filter(b =>
          b.id !== excludeId &&
          nameSimilarity(b.name, file.name.replace(/\.[^.]+$/, "").replace(/[-_]/g, " ")) >= 0.5
        );

    setSingleDupe({ exact, similar });
    setSingleHashing(false);
  }

  async function saveBooklet() {
    if (!form.name.trim()) return;
    setSaving(true);

    let fileUrl = form.file_url;

    // Upload PDF if a new file was chosen
    if (form.file) {
      setUploadProgress("uploading");
      const ext  = form.file.name.split(".").pop();
      const path = `${Date.now()}_${form.name.replace(/\s+/g, "_").slice(0, 40)}.${ext}`;
      const { data: uploadData, error: uploadError } = await supabase.storage
        .from("booklets")
        .upload(path, form.file, { contentType: form.file.type || "application/pdf", upsert: false });

      if (uploadError) {
        toast.error("Upload failed", { description: uploadError.message });
        setSaving(false);
        setUploadProgress(null);
        return;
      }
      fileUrl = uploadData.path;
      setUploadProgress("done");
    }

    const payload = {
      name:          form.name.trim(),
      year_group:    form.year_group,
      level:         (isSeniorYear(form.year_group) && form.level) ? form.level : null,
      difficulty:    form.difficulty,
      topic_summary: form.topic_summary.trim(),
      topics:        form.topics.split(",").map(t => t.trim()).filter(Boolean),
      file_url:      fileUrl || null,
      category:      form.category || "teaching",
      // Store hash + size when a new file was uploaded so future dupes can be caught
      ...(form._hash ? { file_hash: form._hash, file_size: form._size ?? null } : {}),
    };

    let result;
    let usedOptionalColumnFallback = false;
    if (editTarget) {
      result = await supabase.from("booklets").update(payload).eq("id", editTarget.id).select().single();
      if (result.error && isMissingOptionalBookletColumn(result.error)) {
        usedOptionalColumnFallback = true;
        result = await supabase.from("booklets").update(withoutOptionalBookletColumns(payload)).eq("id", editTarget.id).select().single();
      }
    } else {
      result = await supabase.from("booklets").insert(payload).select().single();
      if (result.error && isMissingOptionalBookletColumn(result.error)) {
        usedOptionalColumnFallback = true;
        result = await supabase.from("booklets").insert(withoutOptionalBookletColumns(payload)).select().single();
      }
    }

    if (result.error) {
      toast.error("Booklet save failed", { description: result.error.message });
      setSaving(false);
      setUploadProgress(null);
      return;
    }

    if (result.data) {
      const savedBooklet = usedOptionalColumnFallback
        ? { ...result.data, category: payload.category || "teaching" }
        : result.data;
      if (usedOptionalColumnFallback && form.category === "exam_prep") {
        toast.info("Saved, but category support is not in the database yet", {
          description: "Run add_booklet_category.sql so Exam Prep booklets stay in the Exam Prep tab.",
        });
      }
      if (editTarget) {
        setBooklets(prev => prev.map(b => b.id === editTarget.id ? savedBooklet : b));
      } else {
        setBooklets(prev => [...prev, savedBooklet].sort((a, b) => a.difficulty - b.difficulty));
      }
    }

    setSaving(false);
    setUploadProgress(null);
    setShowModal(false);
  }

  async function openPdf(path) {
    if (!path) return;
    const { data, error } = await supabase.storage.from("booklets").createSignedUrl(path, 3600);
    if (error) { toast.error("Could not open PDF", { description: error.message }); return; }
    window.open(data.signedUrl, "_blank", "noreferrer");
  }

  async function deleteBooklet(id) {
    setDeleting(id);
    await supabase.from("booklets").delete().eq("id", id);
    setBooklets(prev => prev.filter(b => b.id !== id));
    setDeleting(null);
  }

  function openBulk() {
    setBulkSummary("");
    setBulkFiles([]);
    setBulkProgress(null);
    setShowBulkModal(true);
  }

  async function onBulkFilePick(e) {
    const picked = Array.from(e.target.files || []);
    if (picked.length === 0) return;
    e.target.value = "";

    // Compute all hashes in parallel before touching state
    const hashes = await Promise.all(picked.map(hashFile));

    const entries = picked.map((f, i) => {
      const rawName = f.name.replace(/\.[^.]+$/, "").replace(/[-_]/g, " ");
      const parsed  = parseBookletTitle(rawName);
      const hash    = hashes[i];
      const placement = suggestSyllabusPlacement(rawName, parsed.year_group || "", parsed.level || "");
      const suggestedTopic = placement.topic || suggestSyllabusTopic(rawName, parsed.year_group || placement.year || "Year 9", parsed.level || placement.level || "");

      // Check against the already-loaded booklets list
      const exact   = booklets.find(b => b.file_hash && b.file_hash === hash) ?? null;
      const similar = exact
        ? []
        : booklets.filter(b => nameSimilarity(b.name, rawName) >= 0.5);

      return {
        file:       f,
        name:       rawName,
        year_group: parsed.year_group || placement.year || "",
        level:      parsed.level || placement.level || "",
        topics:     suggestedTopic || parsed.topics.join(", "),
        difficulty: 3,
        category:   activeCategory,
        parsed:     { year_group: parsed.year_group, level: parsed.level, topics: parsed.topics, suggestedTopic },
        guessedYear: !parsed.year_group && Boolean(placement.year),
        _hash:      hash,
        _size:      f.size,
        dupe:       { exact, similar },
      };
    });

    setBulkFiles(prev => [...prev, ...entries]);
  }

  function updateBulkEntry(idx, key, val) {
    setBulkFiles(prev => prev.map((e, i) => i === idx ? { ...e, [key]: val } : e));
  }

  function removeBulkEntry(idx) {
    setBulkFiles(prev => prev.filter((_, i) => i !== idx));
  }

  async function saveBulk() {
    if (bulkFiles.length === 0) return;
    setBulkSaving(true);
    const inserted = [];
    for (let i = 0; i < bulkFiles.length; i++) {
      const entry = bulkFiles[i];
      setBulkProgress(`${i + 1} / ${bulkFiles.length}`);

      let fileUrl = null;
      const ext  = entry.file.name.split(".").pop();
      const path = `${Date.now()}_${entry.name.replace(/\s+/g, "_").slice(0, 40)}.${ext}`;
      const { data: uploadData, error: uploadError } = await supabase.storage
        .from("booklets")
        .upload(path, entry.file, { contentType: entry.file.type || "application/pdf", upsert: false });

      if (uploadError) {
        toast.error("Booklet upload failed", { description: `${entry.name}: ${uploadError.message}` });
        setBulkSaving(false);
        setBulkProgress(null);
        return;
      }
      fileUrl = uploadData.path;

      const payload = {
        name:          entry.name.trim() || entry.file.name,
        year_group:    entry.year_group || null,
        level:         (isSeniorYear(entry.year_group) && entry.level) ? entry.level : null,
        topics:        entry.topics.split(",").map(t => t.trim()).filter(Boolean),
        topic_summary: bulkSummary.trim(),
        difficulty:    entry.difficulty,
        file_url:      fileUrl,
        file_hash:     entry._hash  ?? null,
        file_size:     entry._size  ?? null,
        category:      entry.category || "teaching",
      };

      let result = await supabase.from("booklets").insert(payload).select().single();
      let usedOptionalColumnFallback = false;
      if (result.error && isMissingOptionalBookletColumn(result.error)) {
        usedOptionalColumnFallback = true;
        result = await supabase.from("booklets").insert(withoutOptionalBookletColumns(payload)).select().single();
      }

      if (result.error) {
        toast.error("Booklet save failed", { description: `${entry.name}: ${result.error.message}` });
        setBulkSaving(false);
        setBulkProgress(null);
        return;
      }

      if (result.data) {
        inserted.push(usedOptionalColumnFallback
          ? { ...result.data, category: payload.category || "teaching" }
          : result.data
        );
      }
    }

    setBooklets(prev => [...prev, ...inserted].sort((a, b) => a.difficulty - b.difficulty));
    setBulkSaving(false);
    setBulkProgress(null);
    setShowBulkModal(false);
  }

  async function saveReviewEdit(id) {
    const edit = reviewEdits[id];
    if (!edit) return;
    setReviewSaving(id);
    const payload = {
      year_group: edit.year_group || null,
      level:      (isSeniorYear(edit.year_group) && edit.level) ? edit.level : null,
      topics:     (edit.topics || "").split(",").map(t => t.trim()).filter(Boolean),
    };
    const { data } = await supabase.from("booklets").update(payload).eq("id", id).select().single();
    if (data) setBooklets(prev => prev.map(b => b.id === id ? data : b));
    setReviewEdits(prev => { const n = { ...prev }; delete n[id]; return n; });
    setReviewSaving(null);
  }

  function initReviewEdit(bk) {
    setReviewEdits(prev => ({
      ...prev,
      [bk.id]: {
        year_group: bk.year_group || "",
        level:      bk.level || "",
        topics:     (bk.topics || []).join(", "),
      },
    }));
  }

  // Only work with booklets in the active category tab
  const categoryBooklets = booklets.filter(b => (b.category || "teaching") === activeCategory);

  // Booklets needing review = missing topics, missing year, or Year 11/12 without a level
  const needsReview = categoryBooklets.filter(b => {
    const hasYear   = b.year_group && b.year_group !== "Any";
    const hasTopics = b.topics && b.topics.length > 0;
    const needsLevel = isSeniorYear(b.year_group) && !b.level;
    return !hasTopics || !hasYear || needsLevel;
  });
  const needsReviewIds = new Set(needsReview.map(b => b.id));

  // Group the rest by year group, then sort by difficulty
  const YEAR_ORDER = ["Year 7","Year 8","Year 9","Year 10","Year 11","Year 12","Any"];
  const byYear = {};
  categoryBooklets.forEach(b => {
    if (needsReviewIds.has(b.id)) return; // shown in Review section instead
    const yg = b.year_group || "Any";
    if (!byYear[yg]) byYear[yg] = [];
    byYear[yg].push(b);
  });
  YEAR_ORDER.forEach(y => { if (byYear[y]) byYear[y].sort((a,b) => a.difficulty - b.difficulty); });
  const yearGroupsPresent = YEAR_ORDER.filter(y => byYear[y]);

  // Collect all unique topics across active category for filter
  const allTopics = [...new Set(categoryBooklets.flatMap(b => b.topics || []))].sort();

  const visibleYears = yearGroupsPresent.filter(y => filterYear === "All" || y === filterYear);
  function visibleBooklets(yg) {
    return (byYear[yg] || []).filter(b => {
      if (filterTopic !== "All" && !(b.topics || []).includes(filterTopic)) return false;
      if (search && !b.name.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });
  }

  const teachingCount  = booklets.filter(b => (b.category || "teaching") === "teaching").length;
  const examPrepCount  = booklets.filter(b => b.category === "exam_prep").length;

  return (
    <div className="bg-slate-50 min-h-screen p-6">
      <div className="max-w-5xl mx-auto">

        {/* Header */}
        <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
          <div>
            <h1 className="font-cinzel font-semibold text-da-navy text-2xl md:text-3xl tracking-wide">Booklet Library</h1>
            <p className="text-sm text-slate-500 mt-1 font-medium">
              Manage your printed worksheets and booklets.
            </p>
          </div>
          <div className="relative" ref={addMenuRef}>
            <Button
              icon={Plus}
              onClick={() => setShowAddMenu(v => !v)}
            >
              Add Booklet <ChevronDown size={14} className={`transition-transform ${showAddMenu ? "rotate-180" : ""}`} />
            </Button>
            {showAddMenu && (
              <div className="absolute right-0 mt-2 w-44 bg-white border border-slate-200 rounded-2xl shadow-lg z-30 overflow-hidden">
                <button
                  onClick={() => { setShowAddMenu(false); openAdd(); }}
                  className="w-full flex items-center gap-2.5 px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  <Plus size={15} className="text-blue-500" /> Single booklet
                </button>
                <div className="h-px bg-slate-100" />
                <button
                  onClick={() => { setShowAddMenu(false); openBulk(); }}
                  className="w-full flex items-center gap-2.5 px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  <Layers size={15} className="text-violet-500" /> Bulk import
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Category tabs */}
        <div className="flex gap-2 bg-slate-100 p-1 rounded-2xl mb-6 w-fit">
          <button
            onClick={() => { setActiveCategory("teaching"); setFilterYear("All"); setFilterTopic("All"); setSearch(""); }}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-black text-sm transition-all ${
              activeCategory === "teaching"
                ? "bg-white shadow-sm text-da-navy"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            <GraduationCap size={15} />
            Teaching Resources
            <span className={`text-xs px-1.5 py-0.5 rounded-full font-black ${
              activeCategory === "teaching" ? "bg-da-navy/10 text-da-navy" : "bg-slate-200 text-slate-500"
            }`}>{teachingCount}</span>
          </button>
          <button
            onClick={() => { setActiveCategory("exam_prep"); setFilterYear("All"); setFilterTopic("All"); setSearch(""); }}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl font-black text-sm transition-all ${
              activeCategory === "exam_prep"
                ? "bg-white shadow-sm text-violet-700"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            <FlaskConical size={15} />
            Exam Prep
            <span className={`text-xs px-1.5 py-0.5 rounded-full font-black ${
              activeCategory === "exam_prep" ? "bg-violet-100 text-violet-700" : "bg-slate-200 text-slate-500"
            }`}>{examPrepCount}</span>
          </button>
        </div>

        {/* Summary + filters */}
        {categoryBooklets.length > 0 && (
          <>
            <div className="grid grid-cols-4 gap-4 mb-5">
              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm text-center">
                <p className="text-3xl font-black text-slate-900">{categoryBooklets.length}</p>
                <p className="text-xs font-black text-slate-400 uppercase tracking-widest mt-1">
                  {activeCategory === "teaching" ? "Teaching" : "Exam Prep"} Booklets
                </p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm text-center">
                <p className="text-3xl font-black text-slate-900">{categoryBooklets.filter(b => b.file_url).length}</p>
                <p className="text-xs font-black text-slate-400 uppercase tracking-widest mt-1">With PDF</p>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm text-center">
                <p className="text-3xl font-black text-slate-900">{yearGroupsPresent.length}</p>
                <p className="text-xs font-black text-slate-400 uppercase tracking-widest mt-1">Year Groups</p>
              </div>
              <div className={`rounded-2xl border p-4 shadow-sm text-center ${needsReview.length > 0 ? "bg-amber-50 border-amber-200" : "bg-white border-slate-200"}`}>
                <p className={`text-3xl font-black ${needsReview.length > 0 ? "text-amber-600" : "text-emerald-600"}`}>{needsReview.length}</p>
                <p className={`text-xs font-black uppercase tracking-widest mt-1 ${needsReview.length > 0 ? "text-amber-500" : "text-slate-400"}`}>Needs Review</p>
              </div>
            </div>

            {/* Filters */}
            <div className="flex flex-wrap gap-2 mb-6">
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search booklets…"
                className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl font-medium focus:outline-none focus:border-blue-400 transition-all w-48"
              />
              <select
                value={filterYear}
                onChange={e => setFilterYear(e.target.value)}
                className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl font-medium focus:outline-none focus:border-blue-400 transition-all"
              >
                <option value="All">All Year Groups</option>
                {yearGroupsPresent.map(y => <option key={y}>{y}</option>)}
              </select>
              {allTopics.length > 0 && (
                <select
                  value={filterTopic}
                  onChange={e => setFilterTopic(e.target.value)}
                  className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-xl font-medium focus:outline-none focus:border-blue-400 transition-all"
                >
                  <option value="All">All Topics</option>
                  {allTopics.map(t => <option key={t}>{t}</option>)}
                </select>
              )}
            </div>
          </>
        )}

        {loading ? (
          <div className="text-center py-20 text-slate-400 font-medium">Loading…</div>
        ) : categoryBooklets.length === 0 ? (
          <div className="text-center py-20 bg-white rounded-3xl border border-dashed border-slate-200">
            {activeCategory === "exam_prep"
              ? <FlaskConical size={40} className="mx-auto text-slate-200 mb-4" />
              : <BookOpen size={40} className="mx-auto text-slate-200 mb-4" />
            }
            <p className="font-black text-slate-400 text-lg">
              {activeCategory === "teaching" ? "No teaching resources yet" : "No exam prep resources yet"}
            </p>
            <p className="text-sm text-slate-400 font-medium mt-1 mb-6">
              {activeCategory === "teaching"
                ? "Add booklets, worksheets, and theory packs here."
                : "Past papers, practice exams, and AI-generated papers will appear here."}
            </p>
            <button onClick={openAdd}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-black text-sm rounded-xl transition-all shadow-sm">
              <Plus size={14} /> Add First Booklet
            </button>
          </div>
        ) : (
          <div className="space-y-8">

            {/* ── Needs Review section ── */}
            {needsReview.length > 0 && (filterYear === "All") && (
              <div>
                <div className="flex items-center gap-3 mb-3">
                  <AlertTriangle size={16} className="text-amber-500 shrink-0" />
                  <h2 className="font-black text-amber-800 text-lg">Needs Review</h2>
                  <span className="text-xs text-amber-600 font-bold bg-amber-100 px-2.5 py-0.5 rounded-full">
                    {needsReview.length} booklet{needsReview.length !== 1 ? "s" : ""}
                  </span>
                  <div className="flex-1 h-px bg-amber-100" />
                </div>
                <p className="text-xs text-amber-600 font-medium mb-4">
                  These booklets are missing a year group or topic. Fill them in so they appear in the right section.
                </p>
                <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {needsReview.map(bk => {
                    const edit = reviewEdits[bk.id];
                    const isEditing = !!edit;
                    return (
                      <div key={bk.id} className="bg-white rounded-2xl border border-amber-200 p-4 shadow-sm flex flex-col gap-3">
                        {/* Title row */}
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-black text-slate-900 text-sm leading-snug flex-1">{bk.name}</p>
                          <div className="flex items-center gap-1 shrink-0">
                            <button onClick={() => openEdit(bk)}
                              className="px-2 py-1 bg-slate-100 hover:bg-blue-50 hover:text-blue-600 text-slate-600 rounded-lg text-[10px] font-bold transition-all">
                              Full Edit
                            </button>
                            <button onClick={() => deleteBooklet(bk.id)} disabled={deleting === bk.id}
                              className="p-1 bg-slate-100 hover:bg-rose-50 hover:text-rose-600 text-slate-400 rounded-lg transition-all">
                              {deleting === bk.id ? <RefreshCw size={11} className="animate-spin" /> : <Trash2 size={11} />}
                            </button>
                          </div>
                        </div>

                        {/* Missing field badges */}
                        <div className="flex gap-1.5 flex-wrap">
                          {(!bk.year_group || bk.year_group === "Any") && (
                            <span className="text-[10px] font-bold bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full">No year group</span>
                          )}
                          {(!bk.topics || bk.topics.length === 0) && (
                            <span className="text-[10px] font-bold bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full">No topics</span>
                          )}
                          {isSeniorYear(bk.year_group) && !bk.level && (
                            <span className="text-[10px] font-bold bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full">No level</span>
                          )}
                        </div>

                        {/* Inline edit form */}
                        {isEditing ? (
                          <div className="space-y-2">
                            <div>
                              <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">Year Group</label>
                              <select
                                value={edit.year_group}
                                onChange={e => setReviewEdits(prev => ({ ...prev, [bk.id]: { ...prev[bk.id], year_group: e.target.value } }))}
                                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-medium text-sm focus:outline-none focus:border-blue-400 transition-all"
                              >
                                <option value="">— Select —</option>
                                {YEAR_GROUPS.map(y => <option key={y}>{y}</option>)}
                              </select>
                            </div>
                            {isSeniorYear(edit.year_group) && (
                              <div>
                                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">Level / Course</label>
                                <select
                                  value={edit.level || ""}
                                  onChange={e => setReviewEdits(prev => ({ ...prev, [bk.id]: { ...prev[bk.id], level: e.target.value } }))}
                                  className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-medium text-sm focus:outline-none focus:border-blue-400 transition-all"
                                >
                                  <option value="">— Any level —</option>
                                  {seniorLevelsForYear(edit.year_group).map(l => <option key={l}>{l}</option>)}
                                </select>
                              </div>
                            )}
                            <div>
                              <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1">Topics (comma separated)</label>
                              <input
                                value={edit.topics}
                                onChange={e => setReviewEdits(prev => ({ ...prev, [bk.id]: { ...prev[bk.id], topics: e.target.value } }))}
                                placeholder="e.g. Algebra, Quadratics"
                                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-medium text-sm focus:outline-none focus:border-blue-400 transition-all"
                              />
                            </div>
                            <div className="flex gap-2 pt-1">
                              <button
                                onClick={() => saveReviewEdit(bk.id)}
                                disabled={reviewSaving === bk.id}
                                className="flex-1 flex items-center justify-center gap-1.5 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-black text-xs rounded-lg transition-all"
                              >
                                {reviewSaving === bk.id
                                  ? <><RefreshCw size={11} className="animate-spin" /> Saving…</>
                                  : <><Save size={11} /> Save</>
                                }
                              </button>
                              <button
                                onClick={() => setReviewEdits(prev => { const n = { ...prev }; delete n[bk.id]; return n; })}
                                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 font-black text-xs rounded-lg transition-all"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            onClick={() => initReviewEdit(bk)}
                            className="flex items-center justify-center gap-1.5 w-full py-2 bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-700 font-black text-xs rounded-xl transition-all"
                          >
                            <Wand2 size={12} /> Fill in details
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {visibleYears.map(yg => {
              const bks = visibleBooklets(yg);
              if (bks.length === 0) return null;

              // Group by topic within this year, sorted alphabetically by topic
              const topicMap = new Map();
              [...bks].sort((a, b) => (a.difficulty || 3) - (b.difficulty || 3)).forEach(bk => {
                const topic = extractLibraryTopic(bk);
                if (!topicMap.has(topic)) topicMap.set(topic, []);
                topicMap.get(topic).push(bk);
              });
              const topicGroups = [...topicMap.entries()].sort(([a], [b]) => a.localeCompare(b));

              return (
                <div key={yg}>
                  {/* Year group header */}
                  <div className="flex items-center gap-3 mb-4">
                    <h2 className="font-black text-slate-900 text-lg">{yg}</h2>
                    <span className="text-xs text-slate-400 font-bold bg-slate-100 px-2.5 py-0.5 rounded-full">
                      {bks.length} booklet{bks.length !== 1 ? "s" : ""}
                    </span>
                    <div className="flex-1 h-px bg-slate-200" />
                  </div>

                  {/* Topic sub-groups */}
                  <div className="space-y-3">
                    {topicGroups.map(([topic, topicBks]) => {
                      const colKey = `${yg}::${topic}`;
                      const isCollapsed = collapsedTopics.has(colKey);
                      const toggleCollapse = () => setCollapsedTopics(prev => {
                        const next = new Set(prev);
                        next.has(colKey) ? next.delete(colKey) : next.add(colKey);
                        return next;
                      });

                      return (
                        <div key={topic} className="border border-slate-200 rounded-2xl overflow-hidden bg-white shadow-sm">
                          {/* Topic sub-header */}
                          <button
                            onClick={toggleCollapse}
                            className="w-full flex items-center gap-2 px-4 py-2.5 bg-slate-50 hover:bg-slate-100 transition-colors border-b border-slate-100"
                          >
                            <ChevronDown
                              size={13}
                              className={`text-slate-400 transition-transform shrink-0 ${isCollapsed ? "-rotate-90" : ""}`}
                            />
                            <span className="font-black text-sm text-slate-700">{topic}</span>
                            <span className="text-[10px] text-slate-400 font-bold bg-slate-200 px-1.5 py-0.5 rounded-full ml-1">
                              {topicBks.length}
                            </span>
                          </button>

                          {/* Booklet cards grid */}
                          {!isCollapsed && (
                            <div className="p-3 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                              <AnimatePresence mode="popLayout">
                              {topicBks.map(bk => (
                                <AnimatedListItem key={bk.id}>
                                <div
                                  className="bg-white rounded-xl border border-slate-100 p-3 hover:shadow-md transition-all group flex flex-col h-full"
                                >
                                  {/* Title + actions */}
                                  <div className="flex items-start justify-between gap-2 mb-2">
                                    <p className="font-black text-slate-900 text-sm leading-snug flex-1">{bk.name}</p>
                                    <div className="flex items-center gap-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                                      <button onClick={() => openEdit(bk)}
                                        className="px-2 py-1 bg-slate-100 hover:bg-blue-50 hover:text-blue-600 text-slate-600 rounded-lg text-[10px] font-bold transition-all">
                                        Edit
                                      </button>
                                      <button onClick={() => deleteBooklet(bk.id)} disabled={deleting === bk.id}
                                        className="p-1 bg-slate-100 hover:bg-rose-50 hover:text-rose-600 text-slate-400 rounded-lg transition-all">
                                        {deleting === bk.id ? <RefreshCw size={11} className="animate-spin" /> : <Trash2 size={11} />}
                                      </button>
                                    </div>
                                  </div>

                                  {/* Difficulty stars */}
                                  <div className="flex gap-0.5 mb-2">
                                    {[1,2,3,4,5].map(i => (
                                      <Star key={i} size={11} className={i <= bk.difficulty ? "text-amber-400 fill-amber-400" : "text-slate-200 fill-slate-200"} />
                                    ))}
                                    <span className="text-[10px] text-slate-400 font-bold ml-1">{DiffLabel(bk.difficulty)}</span>
                                  </div>

                                  {/* Summary */}
                                  {bk.topic_summary && (
                                    <p className="text-[11px] text-slate-500 font-medium mb-2 leading-relaxed flex-1">{bk.topic_summary}</p>
                                  )}

                                  {/* Topic tags (secondary topics only, skip the primary one already shown as group header) */}
                                  {bk.topics?.length > 1 && (
                                    <div className="flex gap-1 flex-wrap mb-2">
                                      {bk.topics.slice(1).map(t => (
                                        <span key={t} className="text-[10px] font-bold bg-blue-50 text-blue-600 px-2 py-0.5 rounded-full">
                                          {t}
                                        </span>
                                      ))}
                                    </div>
                                  )}

                                  {/* PDF link */}
                                  <div className="mt-auto pt-2 border-t border-slate-100">
                                    {bk.file_url ? (
                                      <button onClick={() => openPdf(bk.file_url)}
                                        className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-600 hover:text-blue-700 transition-colors">
                                        <ExternalLink size={11} /> Open PDF
                                      </button>
                                    ) : (
                                      <span className="text-[10px] text-slate-300 font-medium">No PDF uploaded</span>
                                    )}
                                  </div>
                                </div>
                                </AnimatedListItem>
                              ))}
                              </AnimatePresence>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Bulk Import Modal ── */}
      {showBulkModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between p-6 border-b border-slate-100">
              <div>
                <h3 className="font-black text-slate-900 text-lg flex items-center gap-2">
                  <Layers size={18} className="text-blue-500" /> Bulk Import Booklets
                </h3>
                <p className="text-xs text-slate-400 font-medium mt-0.5">Upload multiple PDFs — set shared details now, adjust difficulty per booklet.</p>
              </div>
              <button onClick={() => setShowBulkModal(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all">
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {/* Shared settings */}
              <div className="bg-slate-50 rounded-2xl p-4 space-y-3">
                <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Shared across all booklets in this batch</p>

                {/* Bulk category toggle */}
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">Category</label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setBulkFiles(prev => prev.map(e => ({ ...e, category: "teaching" })))}
                      className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-xl border font-black text-xs transition-all ${
                        !bulkFiles.length || bulkFiles.every(e => (e.category || "teaching") === "teaching")
                          ? "bg-da-navy text-da-gold border-da-navy"
                          : "bg-white text-slate-500 border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      <GraduationCap size={12} /> Teaching
                    </button>
                    <button
                      type="button"
                      onClick={() => setBulkFiles(prev => prev.map(e => ({ ...e, category: "exam_prep" })))}
                      className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-xl border font-black text-xs transition-all ${
                        bulkFiles.length && bulkFiles.every(e => e.category === "exam_prep")
                          ? "bg-violet-600 text-white border-violet-600"
                          : "bg-white text-slate-500 border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      <FlaskConical size={12} /> Exam Prep
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">Topic Summary (optional)</label>
                  <input
                    value={bulkSummary}
                    onChange={e => setBulkSummary(e.target.value)}
                    placeholder="Brief description shared across this batch…"
                    className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl font-medium text-sm focus:outline-none focus:border-blue-500 transition-all"
                  />
                </div>
              </div>

              {/* File picker */}
              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">PDF Files</label>
                <div
                  className="border-2 border-dashed border-slate-200 rounded-xl p-4 text-center cursor-pointer hover:border-blue-300 hover:bg-blue-50/30 transition-all"
                  onClick={() => bulkFileRef.current?.click()}
                >
                  <Upload size={20} className="mx-auto text-slate-300 mb-1" />
                  <p className="text-xs font-bold text-slate-400">Click to pick PDFs (select multiple)</p>
                  <p className="text-[10px] text-slate-300 font-medium mt-0.5">Each PDF becomes one booklet</p>
                </div>
                <input
                  ref={bulkFileRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  multiple
                  className="hidden"
                  onChange={onBulkFilePick}
                />
              </div>

              {/* Per-file rows */}
              {bulkFiles.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                      {bulkFiles.length} booklet{bulkFiles.length !== 1 ? "s" : ""}
                    </p>
                    {bulkFiles.some(e => !e.year_group || !e.topics) && (
                      <span className="text-[10px] font-bold text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full flex items-center gap-1">
                        <AlertTriangle size={10} /> Some need year/topic
                      </span>
                    )}
                  </div>
                  {bulkFiles.map((entry, idx) => {
                    const missingYear   = !entry.year_group;
                    const missingTopics = !entry.topics.trim();
                    const showLevel     = isSeniorYear(entry.year_group) || !entry.year_group;
                    const missingLevel  = isSeniorYear(entry.year_group) && !entry.level;
                    const hasIssue = missingYear || missingTopics || missingLevel;
                    return (
                      <div key={idx} className={`rounded-xl border px-3 py-3 space-y-2 ${hasIssue ? "bg-amber-50 border-amber-200" : "bg-slate-50 border-slate-200"}`}>
                        {/* Row 1: icon + name + difficulty + delete */}
                        <div className="flex items-center gap-2">
                          <BookOpen size={14} className={`shrink-0 ${hasIssue ? "text-amber-400" : "text-blue-400"}`} />
                          <input
                            value={entry.name}
                            onChange={e => updateBulkEntry(idx, "name", e.target.value)}
                            className="flex-1 min-w-0 px-2 py-1 bg-white border border-slate-200 rounded-lg text-sm font-medium text-slate-800 focus:outline-none focus:border-blue-400 transition-all"
                            placeholder="Booklet name…"
                          />
                          <div className="flex gap-0.5 shrink-0">
                            {[1,2,3,4,5].map(i => (
                              <button key={i} type="button" onClick={() => updateBulkEntry(idx, "difficulty", i)} className="transition-transform hover:scale-110">
                                <Star size={15} className={i <= entry.difficulty ? "text-amber-400 fill-amber-400" : "text-slate-200 fill-slate-200"} />
                              </button>
                            ))}
                          </div>
                          <button onClick={() => removeBulkEntry(idx)} className="p-1 text-slate-300 hover:text-rose-500 transition-colors shrink-0">
                            <X size={14} />
                          </button>
                        </div>
                        {/* Row 2: year + (level if senior/unknown) + topics */}
                        <div className="flex gap-2 flex-wrap">
                          <div className="w-28 shrink-0">
                            <select
                              value={entry.year_group}
                              onChange={e => {
                                const year = e.target.value;
                                const suggestedTopic = suggestSyllabusTopic(entry.name, year, entry.level || "");
                                setBulkFiles(prev => prev.map((item, i) => i === idx
                                  ? { ...item, year_group: year, level: isSeniorYear(year) ? item.level : "", topics: item.topics || suggestedTopic, guessedYear: false }
                                  : item
                                ));
                              }}
                              className={`w-full px-2 py-1.5 border rounded-lg text-xs font-bold focus:outline-none focus:border-blue-400 transition-all ${missingYear ? "bg-amber-100 border-amber-300 text-amber-700" : "bg-white border-slate-200 text-slate-700"}`}
                            >
                              <option value="">Year…</option>
                              {YEAR_GROUPS.map(y => <option key={y}>{y}</option>)}
                            </select>
                          </div>
                          {showLevel && (
                            <div className="w-32 shrink-0">
                              <select
                                value={entry.level || ""}
                                onChange={e => {
                                  const level = e.target.value;
                                  const suggestedTopic = suggestSyllabusTopic(entry.name, entry.year_group || "Year 9", level);
                                  setBulkFiles(prev => prev.map((item, i) => i === idx
                                    ? { ...item, level, topics: item.topics || suggestedTopic }
                                    : item
                                  ));
                                }}
                                className={`w-full px-2 py-1.5 border rounded-lg text-xs font-bold focus:outline-none focus:border-blue-400 transition-all ${missingLevel ? "bg-amber-100 border-amber-300 text-amber-700" : "bg-white border-slate-200 text-slate-500"}`}
                              >
                                <option value="">{isSeniorYear(entry.year_group) ? "Level…" : "Level (if Y11/12)"}</option>
                                {seniorLevelsForYear(entry.year_group).map(l => <option key={l}>{l}</option>)}
                              </select>
                            </div>
                          )}
                          <select
                            value={bookletTopicOptions(entry.year_group || "Year 9", entry.level || "").includes(entry.topics) ? entry.topics : ""}
                            onChange={e => {
                              if (e.target.value) updateBulkEntry(idx, "topics", e.target.value);
                            }}
                            className="w-64 max-w-full px-2 py-1.5 bg-white border border-blue-100 rounded-lg text-xs font-bold text-slate-700 focus:outline-none focus:border-blue-400 transition-all"
                          >
                            <option value="">Suggested syllabus topic...</option>
                            {bookletTopicOptions(entry.year_group || "Year 9", entry.level || "").map(t => <option key={t}>{t}</option>)}
                          </select>
                          <input
                            value={entry.topics}
                            onChange={e => updateBulkEntry(idx, "topics", e.target.value)}
                            placeholder="Topics (comma separated)…"
                            className={`flex-1 min-w-0 px-2 py-1.5 border rounded-lg text-xs font-medium focus:outline-none focus:border-blue-400 transition-all ${missingTopics ? "bg-amber-100 border-amber-300 placeholder-amber-400" : "bg-white border-slate-200 placeholder-slate-300"}`}
                          />
                        </div>
                        {/* Auto-detected badge */}
                        {(entry.parsed?.year_group || entry.parsed?.suggestedTopic || entry.parsed?.topics?.length > 0) && (
                          <p className="text-[10px] text-slate-400 font-medium flex items-center gap-1">
                            <Wand2 size={9} className="text-violet-400" />
                            Auto-detected from filename
                            {entry.parsed.year_group && <span className="font-bold text-violet-500">{entry.parsed.year_group}</span>}
                            {(entry.parsed.suggestedTopic || entry.parsed.topics?.length > 0) && (
                              <span className="font-bold text-violet-500">
                                {entry.parsed.suggestedTopic || entry.parsed.topics.join(", ")}
                              </span>
                            )}
                          </p>
                        )}
                        {entry.guessedYear && (
                          <p className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                            Year guessed from the detected topic. Please check before importing.
                          </p>
                        )}

                        {/* Duplicate warning for this file */}
                        {entry.dupe?.exact && (
                          <div className="flex items-start gap-1.5 p-2 bg-red-50 border border-red-200 rounded-lg">
                            <AlertTriangle size={11} className="text-red-500 shrink-0 mt-px" />
                            <p className="text-[10px] font-bold text-red-700">
                              Exact duplicate of "{entry.dupe.exact.name}" already in library
                            </p>
                          </div>
                        )}
                        {!entry.dupe?.exact && entry.dupe?.similar?.length > 0 && (
                          <div className="flex items-start gap-1.5 p-2 bg-amber-50 border border-amber-200 rounded-lg">
                            <AlertTriangle size={11} className="text-amber-500 shrink-0 mt-px" />
                            <p className="text-[10px] font-bold text-amber-700">
                              Similar to: {entry.dupe.similar.map(b => b.name).join(" · ")}
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex gap-3 p-6 pt-0">
              <button
                onClick={saveBulk}
                disabled={bulkSaving || bulkFiles.length === 0}
                className="flex-1 flex items-center justify-center gap-2 py-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-black rounded-2xl transition-all"
              >
                {bulkSaving
                  ? <><RefreshCw size={15} className="animate-spin" /> Importing {bulkProgress}…</>
                  : <><Layers size={15} /> Import {bulkFiles.length > 0 ? `${bulkFiles.length} ` : ""}Booklet{bulkFiles.length !== 1 ? "s" : ""}</>
                }
              </button>
              <button onClick={() => setShowBulkModal(false)}
                className="px-6 py-3 bg-slate-100 hover:bg-slate-200 text-slate-600 font-black rounded-2xl transition-all">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Add / Edit Modal ── */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-6 border-b border-slate-100">
              <h3 className="font-black text-slate-900 text-lg">
                {editTarget ? "Edit Booklet" : "Add New Booklet"}
              </h3>
              <button onClick={() => setShowModal(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-all">
                <X size={18} />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {/* Name */}
              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">Booklet Name *</label>
                <input
                  value={form.name}
                  onChange={e => {
                    const name = e.target.value;
                    const parsed = parseBookletTitle(name);
                    const placement = suggestSyllabusPlacement(name, parsed.year_group || "", parsed.level || "");
                    const nextYear = parsed.year_group || placement.year || form.year_group;
                    const nextLevel = parsed.level || placement.level || form.level;
                    const suggestedTopic = placement.topic || suggestSyllabusTopic(name, nextYear, nextLevel);
                    setForm(f => ({
                      ...f,
                      name,
                      year_group: nextYear,
                      level: nextLevel,
                      topics: !f.topics
                        ? suggestedTopic || parsed.topics.join(", ")
                        : f.topics,
                      _guessedYear: !parsed.year_group && Boolean(placement.year),
                    }));
                  }}
                  placeholder="e.g. Year 9 Algebra Pack"
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium text-sm focus:outline-none focus:border-blue-500 transition-all"
                />
              </div>

              {/* Year group + difficulty row */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">Year Group</label>
                  <select
                    value={form.year_group}
                    onChange={e => setForm(f => {
                      const year = e.target.value;
                      const topicOptions = bookletTopicOptions(year, "");
                      return {
                        ...f,
                        year_group: year,
                        level: "",
                        _guessedYear: false,
                        topics: topicOptions.includes(f.topics) ? f.topics : (f.topics || suggestSyllabusTopic(f.name, year, "")),
                      };
                    })}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium text-sm focus:outline-none focus:border-blue-500 transition-all"
                  >
                    {YEAR_GROUPS.map(y => <option key={y}>{y}</option>)}
                  </select>
                  {form._guessedYear && (
                    <p className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 mt-2">
                      Year guessed from the detected topic. Please check it before saving.
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">
                    Difficulty — {DiffLabel(form.difficulty)}
                  </label>
                  <DiffStars n={form.difficulty} onChange={n => setForm(f => ({ ...f, difficulty: n }))} />
                </div>
              </div>

              {/* Category */}
              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2">Category</label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setForm(f => ({ ...f, category: "teaching" }))}
                    className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl border font-black text-sm transition-all ${
                      form.category !== "exam_prep"
                        ? "bg-da-navy text-da-gold border-da-navy shadow-sm"
                        : "bg-white text-slate-500 border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <GraduationCap size={14} /> Teaching
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm(f => ({ ...f, category: "exam_prep" }))}
                    className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl border font-black text-sm transition-all ${
                      form.category === "exam_prep"
                        ? "bg-violet-600 text-white border-violet-600 shadow-sm"
                        : "bg-white text-slate-500 border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <FlaskConical size={14} /> Exam Prep
                  </button>
                </div>
              </div>

              {/* Level — only for Year 11/12 */}
              {isSeniorYear(form.year_group) && (
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">Level / Course</label>
                  <select
                    value={form.level || ""}
                    onChange={e => setForm(f => {
                      const level = e.target.value;
                      const topicOptions = bookletTopicOptions(f.year_group, level);
                      return {
                        ...f,
                        level,
                        topics: topicOptions.includes(f.topics) ? f.topics : (f.topics || suggestSyllabusTopic(f.name, f.year_group, level)),
                      };
                    })}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium text-sm focus:outline-none focus:border-blue-500 transition-all"
                  >
                    <option value="">-- Any level (show to all Year {form.year_group.replace("Year ", "")} students) --</option>
                    {seniorLevelsForYear(form.year_group).map(l => <option key={l}>{l}</option>)}
                  </select>
                </div>
              )}

              {/* Topics */}
              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">Topics (comma separated)</label>
                <select
                  value={bookletTopicOptions(form.year_group, form.level).includes(form.topics) ? form.topics : ""}
                  onChange={e => {
                    if (e.target.value) setForm(f => ({ ...f, topics: e.target.value }));
                  }}
                  className="w-full mb-2 px-3 py-2.5 bg-white border border-blue-100 rounded-xl font-bold text-sm text-slate-700 focus:outline-none focus:border-blue-500 transition-all"
                >
                  <option value="">Choose suggested syllabus topic...</option>
                  {bookletTopicOptions(form.year_group, form.level).map(t => <option key={t}>{t}</option>)}
                </select>
                <input
                  value={form.topics}
                  onChange={e => setForm(f => ({ ...f, topics: e.target.value }))}
                  placeholder="e.g. Pythagoras and Trigonometry"
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium text-sm focus:outline-none focus:border-blue-500 transition-all"
                />
                <p className="text-[10px] text-slate-400 font-medium mt-1">
                  Pick a syllabus topic when possible. This is what the AI generator uses to find matching source booklets.
                </p>
              </div>

              {/* Topic summary */}
              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">Topic Summary</label>
                <textarea
                  value={form.topic_summary}
                  onChange={e => setForm(f => ({ ...f, topic_summary: e.target.value }))}
                  rows={2}
                  placeholder="Brief description of what this booklet covers..."
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-medium text-sm focus:outline-none focus:border-blue-500 transition-all resize-none"
                />
              </div>

              {/* PDF upload */}
              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1.5">PDF File</label>
                {form.file_url && !form.file && (
                  <div className="flex items-center gap-2 p-3 bg-emerald-50 border border-emerald-200 rounded-xl mb-2">
                    <ExternalLink size={13} className="text-emerald-600 shrink-0" />
                    <button onClick={() => openPdf(form.file_url)}
                      className="text-xs font-bold text-emerald-700 hover:underline truncate flex-1 text-left">
                      View current PDF
                    </button>
                    <button onClick={() => setForm(f => ({ ...f, file_url: "" }))}
                      className="text-slate-400 hover:text-rose-500 transition-colors">
                      <X size={13} />
                    </button>
                  </div>
                )}
                <div
                  className="border-2 border-dashed border-slate-200 rounded-xl p-4 text-center cursor-pointer hover:border-blue-300 hover:bg-blue-50/30 transition-all"
                  onClick={() => fileRef.current?.click()}
                >
                  {form.file ? (
                    <div className="flex items-center justify-center gap-2">
                      <BookOpen size={16} className="text-blue-500" />
                      <p className="text-sm font-bold text-slate-700 truncate max-w-[240px]">{form.file.name}</p>
                      <button onClick={e => { e.stopPropagation(); setForm(f => ({ ...f, file: null })); setSingleDupe(null); }}
                        className="text-slate-400 hover:text-rose-500 transition-colors ml-1">
                        <X size={14} />
                      </button>
                    </div>
                  ) : (
                    <>
                      <Upload size={20} className="mx-auto text-slate-300 mb-1" />
                      <p className="text-xs font-bold text-slate-400">Click to upload PDF</p>
                      <p className="text-[10px] text-slate-300 font-medium mt-0.5">PDF, up to 50MB</p>
                    </>
                  )}
                </div>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  className="hidden"
                  onChange={onSingleFilePick}
                />

                {/* Duplicate detection feedback */}
                {singleHashing && (
                  <p className="text-xs text-slate-400 font-medium mt-2 flex items-center gap-1.5">
                    <RefreshCw size={11} className="animate-spin text-blue-400" /> Checking for duplicates...
                  </p>
                )}
                {singleDupe?.exact && (
                  <div className="mt-2 p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-2">
                    <AlertTriangle size={14} className="text-rose-500 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-black text-rose-700">Exact duplicate detected</p>
                      <p className="text-[11px] text-rose-600 font-medium mt-0.5">
                        This PDF already exists as <span className="font-black">"{singleDupe.exact.name}"</span>. Uploading again will be rejected.
                      </p>
                    </div>
                  </div>
                )}
                {singleDupe && !singleDupe.exact && singleDupe.similar.length > 0 && (
                  <div className="mt-2 p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2">
                    <AlertTriangle size={14} className="text-amber-500 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-black text-amber-700">Possible duplicate</p>
                      <p className="text-[11px] text-amber-600 font-medium mt-0.5">
                        Similar booklet{singleDupe.similar.length > 1 ? "s" : ""} already exist:{" "}
                        {singleDupe.similar.map(b => `"${b.name}"`).join(", ")}. Check before saving.
                      </p>
                    </div>
                  </div>
                )}

                {uploadProgress === "uploading" && (
                  <p className="text-xs text-blue-600 font-bold mt-1 flex items-center gap-1">
                    <RefreshCw size={11} className="animate-spin" /> Uploading PDF...
                  </p>
                )}
              </div>
            </div>

            <div className="flex gap-3 p-6 pt-0">
              <div className="flex-1">
                <Button
                  size="lg"
                  block
                  icon={saving ? null : Save}
                  loading={saving}
                  disabled={!form.name.trim()}
                  onClick={saveBooklet}
                >
                  {saving ? "Saving..." : (editTarget ? "Save Changes" : "Add Booklet")}
                </Button>
              </div>
              <button onClick={() => setShowModal(false)}
                className="px-6 py-3 bg-slate-100 hover:bg-slate-200 text-slate-600 font-black rounded-2xl transition-all">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
