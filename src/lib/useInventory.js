import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../supabaseClient";

function emptyCatalogue() {
  return {
    palette: [],
    avatar_frame: [],
    title: [],
    icon: [],
    consumable: [],
  };
}

function groupCatalogue(items = []) {
  const uniqueItems = Array.from(
    items.reduce((byId, item) => {
      if (!byId.has(item.id)) byId.set(item.id, item);
      return byId;
    }, new Map()).values(),
  );

  return uniqueItems.reduce(
    (groups, item) => {
      if (!groups[item.category]) groups[item.category] = [];
      groups[item.category].push(item);
      return groups;
    },
    emptyCatalogue(),
  );
}

export function useInventory(studentId) {
  const [items, setItems] = useState([]);
  const [ownedIds, setOwnedIds] = useState([]);
  const [equipped, setEquipped] = useState(null);
  const [loading, setLoading] = useState(Boolean(studentId));
  const [error, setError] = useState(null);
  const [refreshToken, setRefreshToken] = useState(0);
  // Track whether we've completed at least one successful load so that
  // subsequent refresh() calls update silently (no loading spinner/flash).
  const hasLoadedOnce = useRef(false);

  const refresh = useCallback(() => {
    setRefreshToken(token => token + 1);
  }, []);

  useEffect(() => {
    if (!studentId) return;

    let cancelled = false;

    // Reset the "has loaded" flag whenever the student changes so a new
    // student still shows the initial loading skeleton.
    if (refreshToken === 0) hasLoadedOnce.current = false;

    async function loadInventory() {
      // Only show the loading state on the very first fetch for this student.
      // Background refreshes (e.g. after equipping a palette) update silently.
      if (!hasLoadedOnce.current) setLoading(true);
      setError(null);

      const [catalogueRes, inventoryRes, equippedRes] = await Promise.all([
        supabase
          .from("cosmetic_items")
          .select("*")
          .eq("is_active", true)
          .order("category", { ascending: true })
          .order("sort_order", { ascending: true }),
        supabase
          .from("student_inventory")
          .select("item_id")
          .eq("student_id", studentId),
        supabase
          .from("student_equipped")
          .select("*")
          .eq("student_id", studentId)
          .maybeSingle(),
      ]);

      if (cancelled) return;

      const nextError = catalogueRes.error || inventoryRes.error || equippedRes.error;
      if (nextError) {
        setError(nextError);
      } else {
        setItems(catalogueRes.data || []);
        setOwnedIds((inventoryRes.data || []).map(row => row.item_id));
        setEquipped(equippedRes.data || null);
        hasLoadedOnce.current = true;
      }

      setLoading(false);
    }

    loadInventory();
    return () => { cancelled = true; };
  }, [studentId, refreshToken]);

  const owned = useMemo(() => new Set(ownedIds), [ownedIds]);
  const catalogue = useMemo(() => groupCatalogue(items), [items]);
  const isOwned = useCallback(itemId => owned.has(itemId), [owned]);

  if (!studentId) {
    const emptyOwned = new Set();
    return {
      catalogue: emptyCatalogue(),
      items: [],
      owned: emptyOwned,
      equipped: null,
      isOwned: () => false,
      loading: false,
      error: null,
      refresh,
    };
  }

  return {
    catalogue,
    items,
    owned,
    equipped,
    isOwned,
    loading,
    error,
    refresh,
  };
}
