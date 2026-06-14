import { useState } from "react";
import { useTheme } from "./ThemeContext";
import { useMotionProfile } from "./MotionContext";
import { useToast } from "./ui/Toast";
import { supabase } from "./supabaseClient";
import { PALETTE_LABELS, THEME_SETS } from "./lib/pastelTheme.js";
import { Lock, Pencil, Check, X as XIcon, Bell, BellOff } from "lucide-react";
import { useNotifications } from "./hooks/useNotifications";

const ALL_PALETTE_IDS = THEME_SETS.map((_, index) => `palette_${index}`);

function paletteGradient(theme) {
  return `linear-gradient(135deg, ${theme.strongBlue}, ${theme.coral}, ${theme.accentStrong})`;
}

const MOTION_ORDER = ["minimal", "smooth", "expressive", "off"];

export default function SettingsView({ onChangePassword, userName, onChangeName, userId, userRole }) {
  const {
    dark,
    toggle: toggleTheme,
    equippedPaletteId,
    setEquippedPaletteId,
    activePaletteId,
    paletteMode,
    setPaletteMode,
    setRandomPaletteIds,
  } = useTheme();
  const { profileId, setProfileId, profiles } = useMotionProfile();
  const toast = useToast();
  const { isSupported, permission, isSubscribed, isLoading, subscribe, unsubscribe } =
    useNotifications({ userId, role: userRole });

  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput]     = useState("");
  const [nameSaving, setNameSaving]   = useState(false);

  async function handleSaveName() {
    const trimmed = nameInput.trim();
    if (!trimmed) return;
    setNameSaving(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase
        .from("staff_roles")
        .update({ full_name: trimmed })
        .eq("id", user.id);
      if (error) throw error;
      onChangeName?.(trimmed);
      setEditingName(false);
      toast.success("Display name updated", { duration: 2000 });
    } catch (err) {
      toast.error("Failed to update name", { description: err.message });
    } finally {
      setNameSaving(false);
    }
  }

  function startEditName() {
    setNameInput(userName || "");
    setEditingName(true);
  }

  const selectedPaletteId = paletteMode === "random" ? activePaletteId : (equippedPaletteId || "palette_0");

  function handleToggleTheme() {
    toggleTheme();
    toast.success(dark ? "Switched to light mode" : "Switched to dark mode", { duration: 2000 });
  }

  function choosePalette(index) {
    setPaletteMode("manual");
    setEquippedPaletteId(`palette_${index}`);
    toast.success(`Palette set to ${PALETTE_LABELS[index]}`, { duration: 2000 });
  }

  function useRandomPalettes() {
    setRandomPaletteIds(ALL_PALETTE_IDS);
    setPaletteMode("random");
    toast.success("Shuffling all palettes", { duration: 2000 });
  }

  function handleSetMotion(id) {
    setProfileId(id);
    toast.success(`Motion set to ${profiles[id].label}`, { duration: 2000 });
  }

  const card = "rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 p-5";
  const sectionTitle = "text-sm font-bold text-slate-950 dark:text-slate-100 mb-1";
  const sectionDesc = "text-xs font-medium text-slate-700 dark:text-slate-300 mb-4";

  return (
    <div className="p-6 max-w-2xl mx-auto w-full space-y-6 min-h-full">
      <h2 className="font-cinzel font-semibold text-da-navy dark:text-slate-100 text-2xl md:text-3xl tracking-wide">Settings</h2>

      {/* Appearance */}
      <section className={card}>
        <h3 className={sectionTitle}>Appearance</h3>
        <p className={sectionDesc}>Choose how the dashboard looks.</p>
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">Dark mode</p>
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">{dark ? "On" : "Off"}</p>
          </div>
          <button
            onClick={handleToggleTheme}
            aria-label="Toggle dark mode"
            className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${
              dark ? "bg-slate-700 ring-1 ring-white/70" : "bg-slate-300"
            }`}
          >
            <span className={`inline-block h-5 w-5 transform rounded-full shadow-sm transition-transform ${
              dark ? "translate-x-6 bg-white" : "translate-x-1 bg-white"
            }`} />
          </button>
        </div>
        <div className="mt-5 border-t border-slate-100 dark:border-slate-700 pt-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">Palette presets</p>
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {paletteMode === "random" ? "Cycling all palettes randomly" : "Choose a fixed palette"}
              </p>
            </div>
            <button
              type="button"
              onClick={useRandomPalettes}
              className={`rounded-xl border px-3 py-2 text-xs font-bold transition-all ${
                paletteMode === "random"
                  ? "border-da-gold bg-amber-50 text-da-navy ring-1 ring-da-gold/40"
                  : "border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-800 dark:text-slate-200 hover:border-da-gold/60"
              }`}
            >
              Shuffle
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {THEME_SETS.map((theme, index) => {
              const id = `palette_${index}`;
              const active = selectedPaletteId === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => choosePalette(index)}
                  className={`relative min-h-16 overflow-hidden rounded-xl border p-2 text-left transition-all ${
                    active
                      ? "border-da-gold ring-2 ring-da-gold/30 opacity-100"
                      : "border-slate-200 dark:border-slate-600 hover:border-da-gold/60"
                  }`}
                >
                  <span className="absolute inset-0" style={{ background: paletteGradient(theme) }} />
                  <span className="theme-light-chip relative inline-flex rounded-lg bg-white/95 px-2 py-1 text-[11px] font-bold text-slate-900 shadow-sm ring-1 ring-slate-900/5">
                    {PALETTE_LABELS[index]}
                  </span>
                  {active && (
                    <span className="theme-light-chip absolute bottom-1.5 right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-white/90 shadow-sm">
                      <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                        <path d="M1.5 4L3.5 6L6.5 2" stroke="#1e293b" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Motion */}
      <section className={card}>
        <h3 className={sectionTitle}>Motion & Transitions</h3>
        <p className={sectionDesc}>Control how pages and content animate.</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {MOTION_ORDER.map(id => {
            const p = profiles[id];
            const active = profileId === id;
            return (
              <button
                key={id}
                onClick={() => handleSetMotion(id)}
                className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all ${
                  active
                    ? "border-da-gold bg-amber-50 text-da-navy ring-2 ring-da-gold/30"
                    : "border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-300 hover:border-da-gold/60"
                }`}
              >
                <span className="text-xs font-bold">{p.label}</span>
                <span className="text-[11px] font-medium text-slate-700 dark:text-slate-400 leading-tight">{p.description}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Account */}
      <section className={card}>
        <h3 className={sectionTitle}>Account</h3>
        <p className={sectionDesc}>Manage your display name and login credentials.</p>

        {/* Display name */}
        <div className="mb-4">
          <p className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">Display name</p>
          {editingName ? (
            <div className="flex items-center gap-2">
              <input
                autoFocus
                value={nameInput}
                onChange={e => setNameInput(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") handleSaveName(); if (e.key === "Escape") setEditingName(false); }}
                placeholder="Your name"
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-da-gold/60"
              />
              <button
                onClick={handleSaveName}
                disabled={nameSaving || !nameInput.trim()}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-da-gold text-da-navy text-sm font-bold disabled:opacity-50 transition-all"
              >
                <Check size={14} /> Save
              </button>
              <button
                onClick={() => setEditingName(false)}
                className="p-2 rounded-xl border border-slate-200 dark:border-slate-600 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-all"
              >
                <XIcon size={14} />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-sm text-slate-700 dark:text-slate-300">
                {userName || <span className="text-slate-400 dark:text-slate-500 italic">Not set</span>}
              </span>
              <button
                onClick={startEditName}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-600 text-xs font-bold text-slate-600 dark:text-slate-300 hover:border-da-gold/60 transition-all"
              >
                <Pencil size={11} /> Edit
              </button>
            </div>
          )}
        </div>

        <button
          onClick={onChangePassword}
          className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 px-4 py-2.5 text-sm font-bold text-slate-700 dark:text-slate-200 hover:border-da-gold/60 transition-all"
        >
          <Lock size={15} className="text-slate-500 dark:text-slate-400" />
          Change Password
        </button>
      </section>

      {/* Push Notifications */}
      {isSupported && (
        <section className={card}>
          <h3 className={sectionTitle}>Push Notifications</h3>
          <p className={sectionDesc}>
            Get notified on this device for homework, cover changes, and pay updates.
          </p>
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {isSubscribed ? "Notifications on" : "Notifications off"}
              </p>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {permission === "denied"
                  ? "Blocked by browser — change in browser settings"
                  : isSubscribed
                  ? "You'll receive push notifications on this device"
                  : "Enable to receive alerts without opening the portal"}
              </p>
            </div>
            <button
              onClick={isSubscribed ? unsubscribe : subscribe}
              disabled={isLoading || permission === "denied"}
              aria-label={isSubscribed ? "Disable push notifications" : "Enable push notifications"}
              className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 px-4 py-2.5 text-sm font-bold text-slate-700 dark:text-slate-200 hover:border-da-gold/60 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubscribed
                ? <><BellOff size={15} className="text-slate-500 dark:text-slate-400" /> Turn off</>
                : <><Bell    size={15} className="text-slate-500 dark:text-slate-400" /> Turn on</>}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
