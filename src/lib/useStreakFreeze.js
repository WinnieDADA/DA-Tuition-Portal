import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../supabaseClient";

const MAX_FREEZES = 3;
const FREEZE_ITEM_ID = "streak_freeze";

export function useStreakFreeze(studentId) {
  const [inventoryCount, setInventoryCount] = useState(0);
  const [usedDates, setUsedDates] = useState([]);
  const [loading, setLoading] = useState(Boolean(studentId));
  const [error, setError] = useState(null);

  const loadFreezeState = useCallback(async () => {
    if (!studentId) {
      setInventoryCount(0);
      setUsedDates([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    const [inventoryRes, usesRes] = await Promise.all([
      supabase
        .from("student_inventory")
        .select("item_id")
        .eq("student_id", studentId)
        .eq("item_id", FREEZE_ITEM_ID),
      supabase
        .from("streak_freeze_uses")
        .select("used_on")
        .eq("student_id", studentId)
        .order("used_on", { ascending: true }),
    ]);

    const nextError = inventoryRes.error || usesRes.error;
    if (nextError) {
      setError(nextError);
    } else {
      setInventoryCount((inventoryRes.data || []).length);
      setUsedDates((usesRes.data || []).map(row => row.used_on));
    }

    setLoading(false);
  }, [studentId]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      await loadFreezeState();
      if (cancelled) return;
    }

    load();
    return () => { cancelled = true; };
  }, [loadFreezeState]);

  const freezeCount = useMemo(() => {
    return Math.max(0, Math.min(inventoryCount, MAX_FREEZES) - usedDates.length);
  }, [inventoryCount, usedDates.length]);

  const useFreeze = useCallback(async (dateStr) => {
    if (!studentId || !dateStr || freezeCount <= 0) {
      return { error: new Error("No streak freeze available") };
    }

    const { error: insertError } = await supabase
      .from("streak_freeze_uses")
      .insert({
        student_id: studentId,
        used_on: dateStr,
      });

    if (insertError) {
      setError(insertError);
      return { error: insertError };
    }

    setUsedDates(prev => Array.from(new Set([...prev, dateStr])).sort());
    return { error: null };
  }, [freezeCount, studentId]);

  return {
    freezeCount,
    usedDates,
    useFreeze,
    loading,
    error,
  };
}
