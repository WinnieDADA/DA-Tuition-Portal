import { useEffect, useState } from "react";
import { supabase } from "../supabaseClient";
import { RANK_LEVELS } from "./mmr.js";

function rankLevelForTitle(title) {
  return RANK_LEVELS.find(rank => rank.title === title)?.level ?? 0;
}

function studentRankLevel(currentRank) {
  if (Number.isFinite(currentRank?.level)) return currentRank.level;
  return rankLevelForTitle(currentRank?.title);
}

function qualifiesForItem(item, { mmr, rankLevel, earnedAchievementIds }) {
  switch (item.unlock_type) {
    case "default":
      return true;
    case "mmr": {
      const required = Number.parseInt(item.unlock_value, 10);
      return Number.isFinite(required) && mmr >= required;
    }
    case "rank": {
      const requiredLevel = rankLevelForTitle(item.unlock_value);
      return requiredLevel > 0 && rankLevel >= requiredLevel;
    }
    case "achievement":
      return earnedAchievementIds.includes(item.unlock_value);
    case "tutor_grant":
    case "event":
    default:
      return false;
  }
}

export function useGrantInventory(studentId, mmr = 0, currentRank = null, earnedAchievementIds = []) {
  const [newlyGranted, setNewlyGranted] = useState([]);
  const [grantVersion, setGrantVersion] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const achievementKey = (earnedAchievementIds || []).join("|");
  const currentRankLevel = currentRank?.level;
  const currentRankTitle = currentRank?.title;

  useEffect(() => {
    if (!studentId) return;

    let cancelled = false;

    async function grantInventory() {
      setLoading(true);
      setError(null);
      setNewlyGranted([]);

      const [catalogueRes, inventoryRes] = await Promise.all([
        supabase
          .from("cosmetic_items")
          .select("*")
          .eq("is_active", true),
        supabase
          .from("student_inventory")
          .select("item_id")
          .eq("student_id", studentId),
      ]);

      if (cancelled) return;

      const nextError = catalogueRes.error || inventoryRes.error;
      if (nextError) {
        setError(nextError);
        setLoading(false);
        return;
      }

      const owned = new Set((inventoryRes.data || []).map(row => row.item_id));
      const rankLevel = studentRankLevel({ level: currentRankLevel, title: currentRankTitle });
      const earnedIds = achievementKey ? achievementKey.split("|") : [];
      const context = { mmr, rankLevel, earnedAchievementIds: earnedIds };
      const grants = (catalogueRes.data || [])
        .filter(item => !owned.has(item.id))
        .filter(item => qualifiesForItem(item, context));

      if (grants.length === 0) {
        setGrantVersion(version => version + 1);
        setLoading(false);
        return;
      }

      const { data: grantedRows, error: insertError } = await supabase
        .rpc("grant_student_inventory_items", {
          p_student_id: studentId,
          p_item_ids: grants.map(item => item.id),
        });

      if (cancelled) return;

      if (insertError) {
        setError(insertError);
      } else {
        const grantedIds = new Set((grantedRows || []).map(row => row.item_id));
        setNewlyGranted(grants.filter(item => grantedIds.has(item.id)));
        setGrantVersion(version => version + 1);
      }
      setLoading(false);
    }

    grantInventory();
    return () => { cancelled = true; };
  }, [studentId, mmr, currentRankLevel, currentRankTitle, achievementKey]);

  return { newlyGranted, grantVersion, loading, error };
}
