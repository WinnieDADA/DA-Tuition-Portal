import { useEffect, useMemo, useState } from "react";
import { Check, Lock, Palette, Shield, Sparkles, Tag, Zap } from "lucide-react";
import { supabase } from "../supabaseClient";
import { THEME_SETS } from "../lib/pastelTheme.js";
import { useInventory } from "../lib/useInventory.js";
import { RANK_LEVELS } from "../lib/mmr.js";

const CATEGORY_META = {
  palette: {
    label: "Palettes",
    icon: Palette,
    slot: "palette_id",
    emptyItemId: "palette_0",
  },
  avatar_frame: {
    label: "Frames",
    icon: Shield,
    slot: "avatar_frame_id",
    emptyItemId: "frame_default",
  },
  title: {
    label: "Titles",
    icon: Tag,
    slot: "title_id",
    emptyItemId: null,
  },
  icon: {
    label: "Icons",
    icon: Sparkles,
    slot: "icon_id",
    emptyItemId: null,
  },
  consumable: {
    label: "Consumables",
    icon: Zap,
    slot: null,
    emptyItemId: null,
  },
};

function unlockRequirement(item) {
  switch (item.unlock_type) {
    case "default":
      return "Unlocked by default";
    case "mmr":
      return `${item.unlock_value}+ MMR`;
    case "rank":
      return `Reach ${item.unlock_value}`;
    case "achievement":
      return item.description || "Earn the linked achievement";
    case "tutor_grant":
      return "Tutor grant";
    case "event":
      return "Event reward";
    default:
      return "Locked";
  }
}

function paletteIndexFromId(id) {
  if (!id || id === "palette_0") return 0;
  const match = /^palette_(\d+)$/.exec(id);
  if (!match) return 0;
  const index = Number.parseInt(match[1], 10);
  return Number.isFinite(index) && index < THEME_SETS.length ? index : 0;
}

function palettePreview(item) {
  const theme = THEME_SETS[paletteIndexFromId(item.id)] || THEME_SETS[0];
  return {
    background: `linear-gradient(135deg, ${theme.strongBlue} 0%, ${theme.coral} 48%, ${theme.accentStrong} 100%)`,
  };
}

function rankLevelForTitle(title) {
  return RANK_LEVELS.find(rank => rank.title === title)?.level ?? 0;
}

function qualifiesForItem(item, { mmr, currentRank, earnedAchievementIds }) {
  switch (item.unlock_type) {
    case "default":
      return true;
    case "mmr": {
      const required = Number.parseInt(item.unlock_value, 10);
      return Number.isFinite(required) && Number(mmr || 0) >= required;
    }
    case "rank": {
      const requiredLevel = rankLevelForTitle(item.unlock_value);
      const currentLevel = Number.isFinite(currentRank?.level)
        ? currentRank.level
        : rankLevelForTitle(currentRank?.title);
      return requiredLevel > 0 && currentLevel >= requiredLevel;
    }
    case "achievement":
      return (earnedAchievementIds || []).includes(item.unlock_value);
    default:
      return false;
  }
}

function unlockSortValue(item) {
  switch (item.unlock_type) {
    case "default":
      return 0;
    case "mmr": {
      const required = Number.parseInt(item.unlock_value, 10);
      return Number.isFinite(required) ? required : 999000;
    }
    case "rank": {
      const rank = RANK_LEVELS.find(level => level.title === item.unlock_value);
      return rank?.minMMR ?? 999100;
    }
    case "achievement":
      return 999200 + (item.sort_order || 0);
    case "tutor_grant":
      return 999300 + (item.sort_order || 0);
    case "event":
      return 999400 + (item.sort_order || 0);
    default:
      return 999900 + (item.sort_order || 0);
  }
}

function sortCategoryItems(category, items) {
  if (category !== "palette") return items;
  return [...items].sort((a, b) => {
    const byUnlock = unlockSortValue(a) - unlockSortValue(b);
    if (byUnlock !== 0) return byUnlock;
    return (a.sort_order || 0) - (b.sort_order || 0);
  });
}

function FramePreview({ selected, locked }) {
  return (
    <div className={`relative h-14 w-14 rounded-full border-2 bg-slate-100 ${selected ? "border-da-gold" : "border-slate-200"} ${locked ? "opacity-40" : ""}`}>
      <div className="absolute inset-1.5 rounded-full bg-gradient-to-br from-slate-200 to-slate-50" />
      <div className="absolute inset-0 rounded-full ring-2 ring-inset ring-white/70" />
    </div>
  );
}

export default function InventoryPanel({
  studentId,
  mmr = 0,
  currentRank = null,
  earnedAchievementIds = [],
  equippedPaletteId = null,
  onEquipChange,
  refreshToken,
}) {
  const [ownedCounts, setOwnedCounts] = useState({});
  const [localEquipped, setLocalEquipped] = useState(null);
  const {
    catalogue,
    equipped,
    isOwned,
    loading,
    error,
    refresh,
  } = useInventory(studentId);

  // When the parent grants new items (refreshToken bumps), re-fetch so the
  // panel shows newly-unlocked items immediately.
  useEffect(() => {
    if (refreshToken !== undefined) refresh();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshToken]);

  useEffect(() => {
    if (!studentId) {
      return;
    }

    let cancelled = false;

    async function loadOwnedCounts() {
      const { data, error: countError } = await supabase
        .from("student_inventory")
        .select("item_id")
        .eq("student_id", studentId);

      if (cancelled || countError) return;

      setOwnedCounts(
        (data || []).reduce((counts, row) => {
          counts[row.item_id] = (counts[row.item_id] || 0) + 1;
          return counts;
        }, {}),
      );
    }

    loadOwnedCounts();
    return () => { cancelled = true; };
  }, [studentId, isOwned]);

  const sections = useMemo(() => Object.entries(CATEGORY_META), []);

  useEffect(() => {
    setLocalEquipped(null);
  }, [studentId]);

  function isUnlocked(item) {
    return isOwned(item.id) || qualifiesForItem(item, { mmr, currentRank, earnedAchievementIds });
  }

  async function handleEquip(item) {
    if (!studentId || !isUnlocked(item)) return;

    const meta = CATEGORY_META[item.category];
    if (!meta) return;
    if (!meta.slot) return;

    if (!isOwned(item.id)) {
      const { error: grantError } = await supabase.rpc("grant_student_inventory_items", {
        p_student_id: studentId,
        p_item_ids: [item.id],
      });

      if (grantError) {
        console.warn("Could not grant cosmetic before equip:", grantError.message);
        return;
      }

      refresh();
    }

    const currentValue = localEquipped?.[meta.slot] ?? equipped?.[meta.slot] ?? null;
    const defaultValue = meta.emptyItemId === item.id ? null : item.id;
    const nextValue = currentValue === item.id || currentValue === defaultValue ? null : item.id;

    const { error: equipError } = await supabase.rpc("set_student_equipped_item", {
      p_student_id: studentId,
      p_category: item.category,
      p_item_id: nextValue,
    });

    if (equipError) {
      console.warn("Could not equip cosmetic item:", equipError.message);
      return;
    }

    setLocalEquipped(previous => ({
      ...(equipped || {}),
      ...(previous || {}),
      student_id: studentId,
      [meta.slot]: nextValue,
    }));
    onEquipChange?.(item.category, nextValue);
    refresh();
  }

  function isEquipped(item) {
    const slot = CATEGORY_META[item.category]?.slot;
    if (!slot) return false;
    if (item.category === "palette" && equippedPaletteId) {
      return equippedPaletteId === item.id || (equippedPaletteId === "palette_0" && item.id === "palette_0");
    }
    const current = localEquipped?.[slot] ?? equipped?.[slot] ?? null;
    if (!current && CATEGORY_META[item.category]?.emptyItemId === item.id) return true;
    return current === item.id;
  }

  function renderItem(item, index = 0) {
    const owned = isUnlocked(item);
    const count = ownedCounts[item.id] || 0;
    const selected = isEquipped(item);
    const requirement = unlockRequirement(item);

    if (item.category === "palette") {
      const tooltipText = owned
        ? `${unlockRequirement(item)}. Click to ${selected ? "unequip" : "equip"}.`
        : unlockRequirement(item);
      return (
        <div key={item.id} className="group relative">
          <button
            type="button"
            onClick={() => handleEquip(item)}
            aria-disabled={!owned}
            className={`relative flex h-20 w-full flex-col items-center justify-end overflow-hidden rounded-xl border p-2 text-xs font-black transition-all ${
              selected
                ? "border-da-gold shadow-md ring-2 ring-da-gold/30"
                : owned
                ? "border-slate-200 hover:border-da-gold/60 hover:shadow-md"
                : "border-slate-200"
            } ${owned ? "bg-transparent text-slate-800 cursor-pointer" : "bg-transparent text-slate-400 cursor-not-allowed"}`}
          >
            <span
              className="absolute inset-0"
              style={{
                ...palettePreview(item),
                filter: owned ? "none" : "saturate(0.35) brightness(1.08) opacity(0.42)",
              }}
            />
            <span className={`theme-light-chip relative z-10 rounded-lg px-2 py-1 shadow-sm ${
              owned ? "bg-white/95 text-slate-800" : "bg-white/80 text-slate-500"
            }`}>
              {item.display_name}
            </span>
            {selected && <Check className="theme-light-chip absolute right-2 top-2 z-10 h-4 w-4 text-da-navy" />}
            {!owned && <Lock className="absolute right-2 top-2 z-10 h-4 w-4 text-slate-500" />}
          </button>
          <span className={`theme-light-chip pointer-events-none absolute top-1/2 z-30 hidden w-48 -translate-y-1/2 rounded-xl border border-white/60 bg-white/95 px-3 py-2 text-left text-[11px] font-black leading-snug text-slate-700 opacity-0 shadow-xl transition-all duration-150 group-hover:block group-hover:opacity-100 group-focus-within:block group-focus-within:opacity-100 ${
            index % 2 === 0
              ? "right-full mr-2 translate-x-1 group-hover:translate-x-0 group-focus-within:translate-x-0"
              : "left-full ml-2 -translate-x-1 group-hover:translate-x-0 group-focus-within:translate-x-0"
          }`}>
            <span className="block text-[10px] uppercase tracking-wide text-da-gold">
              {owned ? "Unlocked" : "Locked"}
            </span>
            {tooltipText}
          </span>
        </div>
      );
    }

    if (item.category === "avatar_frame") {
      return (
        <button
          key={item.id}
          type="button"
          title={owned ? item.display_name : requirement}
          onClick={() => handleEquip(item)}
          disabled={!owned}
          className={`flex min-h-[104px] flex-col items-center justify-center gap-2 rounded-xl border p-3 text-xs font-black transition-all ${
            selected
              ? "border-da-gold bg-amber-50 text-da-navy ring-2 ring-da-gold/30"
              : "border-slate-200 bg-white text-slate-700 hover:border-da-gold/60"
          } ${!owned ? "bg-slate-50 text-slate-400 opacity-60" : ""}`}
        >
          <FramePreview selected={selected} locked={!owned} />
          <span className="max-w-full truncate">{item.display_name}</span>
          {!owned && <span className="flex items-center gap-1 text-[10px] font-bold text-slate-400"><Lock size={11} />{requirement}</span>}
        </button>
      );
    }

    return (
      <button
        key={item.id}
        type="button"
        title={owned ? item.display_name : requirement}
        onClick={() => handleEquip(item)}
        disabled={!owned}
        className={`flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-black transition-all ${
          selected
            ? "border-da-gold bg-amber-50 text-da-navy ring-2 ring-da-gold/30"
            : "border-slate-200 bg-white text-slate-700 hover:border-da-gold/60"
        } ${!owned ? "bg-slate-50 text-slate-400 opacity-60" : ""}`}
      >
        <span className="min-w-0 truncate">{item.display_name}</span>
        <span className="flex shrink-0 items-center gap-2">
          {owned && count > 1 && (
            <span className="rounded-full bg-da-gold/20 px-2 py-0.5 text-[10px] font-black text-da-navy">
              x{count}
            </span>
          )}
          {selected && <Check size={15} className="text-da-gold" />}
          {!owned && <Lock size={13} className="text-slate-400" />}
        </span>
      </button>
    );
  }

  if (!studentId) return null;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-black text-slate-900">Customisation</h3>
          <p className="mt-1 text-xs font-medium text-slate-400">Equip unlocked looks and display titles.</p>
        </div>
        <Sparkles className="h-5 w-5 shrink-0 text-da-gold" />
      </div>

      {loading && <p className="text-sm font-medium text-slate-400">Loading cosmetics...</p>}
      {error && <p className="text-sm font-bold text-rose-600">Could not load cosmetics.</p>}

      {!loading && !error && (
        <div className="space-y-5">
          {sections.map(([category, meta]) => {
            const items = sortCategoryItems(category, catalogue[category] || []);
            const Icon = meta.icon;
            return (
              <div key={category}>
                <div className="mb-2 flex items-center gap-2">
                  <Icon size={15} className="text-slate-400" />
                  <h4 className="text-xs font-black uppercase tracking-wide text-slate-500">{meta.label}</h4>
                </div>
                {items.length > 0 ? (
                  <div className={category === "palette" || category === "avatar_frame" ? "grid grid-cols-2 gap-2" : "grid grid-cols-1 gap-2"}>
                    {items.map((item, index) => renderItem(item, index))}
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-slate-200 px-3 py-2 text-xs font-medium text-slate-400">
                    No {meta.label.toLowerCase()} available yet.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
