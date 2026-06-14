import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { applyPastelTheme, THEME_SETS } from "./lib/pastelTheme.js";

const ThemeContext = createContext({
  dark: false,
  toggle: () => {},
  equippedPaletteId: null,
  setEquippedPaletteId: () => {},
  activePaletteId: "palette_0",
  paletteMode: "manual",
  setPaletteMode: () => {},
  randomPaletteIds: [],
  setRandomPaletteIds: () => {},
  themeScope: "global",
  setThemeScope: () => {},
});

function paletteIndexFromId(paletteId) {
  if (!paletteId || paletteId === "palette_0") return 0;
  const match = /^palette_(\d+)$/.exec(paletteId);
  if (!match) return 0;
  const index = Number.parseInt(match[1], 10);
  return Number.isFinite(index) ? index : 0;
}

function paletteIdFromIndex(index) {
  return `palette_${index}`;
}

function normalizePaletteIds(ids) {
  const validIds = new Set(THEME_SETS.map((_, index) => paletteIdFromIndex(index)));
  const nextIds = (ids || []).filter(id => validIds.has(id));
  return nextIds.length > 0 ? Array.from(new Set(nextIds)) : ["palette_0"];
}

function scopeKey(scope, name) {
  return `theme:${scope || "global"}:${name}`;
}

function readPalettePrefs(scope) {
  const scopedPalette = localStorage.getItem(scopeKey(scope, "equippedPaletteId"));
  const scopedMode = localStorage.getItem(scopeKey(scope, "paletteMode"));
  const scopedRandomIds = localStorage.getItem(scopeKey(scope, "randomPaletteIds"));

  let randomIds = ["palette_0"];
  try {
    randomIds = normalizePaletteIds(JSON.parse(scopedRandomIds || "[]"));
  } catch {
    randomIds = ["palette_0"];
  }

  return {
    equippedPaletteId: scopedPalette || null,
    paletteMode: scopedMode === "random" ? "random" : "manual",
    randomPaletteIds: randomIds,
  };
}

export function ThemeProvider({ children }) {
  const [themeScope, setThemeScopeState] = useState(() => {
    return localStorage.getItem("themeScope") || "global";
  });
  const [equippedPaletteId, setEquippedPaletteId] = useState(() => {
    const scope = localStorage.getItem("themeScope") || "global";
    return localStorage.getItem(scopeKey(scope, "equippedPaletteId")) || localStorage.getItem("equippedPaletteId") || null;
  });
  const [paletteMode, setPaletteMode] = useState(() => {
    const scope = localStorage.getItem("themeScope") || "global";
    const saved = localStorage.getItem(scopeKey(scope, "paletteMode")) || localStorage.getItem("paletteMode");
    return saved === "random" ? "random" : "manual";
  });
  const [randomPaletteIds, setRandomPaletteIdsState] = useState(() => {
    const scope = localStorage.getItem("themeScope") || "global";
    try {
      const saved = localStorage.getItem(scopeKey(scope, "randomPaletteIds")) || localStorage.getItem("randomPaletteIds") || "[]";
      return normalizePaletteIds(JSON.parse(saved));
    } catch {
      return ["palette_0"];
    }
  });
  const [randomIndex, setRandomIndex] = useState(0);
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem("theme");
    if (saved) return saved === "dark";
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  const setRandomPaletteIds = useCallback((ids) => {
    setRandomPaletteIdsState(normalizePaletteIds(ids));
    setRandomIndex(0);
  }, []);

  const setThemeScope = useCallback((nextScope) => {
    const safeScope = nextScope || "global";
    const prefs = readPalettePrefs(safeScope);
    setThemeScopeState(safeScope);
    setEquippedPaletteId(prefs.equippedPaletteId);
    setPaletteMode(prefs.paletteMode);
    setRandomPaletteIdsState(prefs.randomPaletteIds);
    setRandomIndex(0);
  }, []);

  const activePaletteId = paletteMode === "random"
    ? randomPaletteIds[randomIndex % randomPaletteIds.length]
    : (equippedPaletteId || "palette_0");

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("theme-colour-transition");
    if (dark) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    applyPastelTheme(paletteIndexFromId(activePaletteId));
    localStorage.setItem("theme", dark ? "dark" : "light");
    localStorage.setItem("themeScope", themeScope);
    localStorage.setItem(scopeKey(themeScope, "paletteMode"), paletteMode);
    localStorage.setItem(scopeKey(themeScope, "randomPaletteIds"), JSON.stringify(randomPaletteIds));
    if (equippedPaletteId) {
      localStorage.setItem(scopeKey(themeScope, "equippedPaletteId"), equippedPaletteId);
    } else {
      localStorage.removeItem(scopeKey(themeScope, "equippedPaletteId"));
    }
  }, [dark, equippedPaletteId, activePaletteId, paletteMode, randomPaletteIds, themeScope]);

  useEffect(() => {
    if (paletteMode !== "random" || randomPaletteIds.length <= 1) return undefined;
    const timer = setInterval(() => {
      setRandomIndex(index => (index + 1) % randomPaletteIds.length);
    }, 15000);
    return () => clearInterval(timer);
  }, [paletteMode, randomPaletteIds]);

  // Also listen for system preference changes
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = (e) => {
      if (!localStorage.getItem("theme")) setDark(e.matches);
    };
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  return (
    <ThemeContext.Provider value={{
      dark,
      toggle: () => setDark(d => !d),
      equippedPaletteId,
      setEquippedPaletteId,
      activePaletteId,
      paletteMode,
      setPaletteMode,
      randomPaletteIds,
      setRandomPaletteIds,
      themeScope,
      setThemeScope,
    }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
