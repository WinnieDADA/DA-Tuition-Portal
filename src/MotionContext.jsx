import { createContext, useContext, useEffect, useMemo, useState } from "react";

export const MOTION_PROFILES = {
  off: {
    id: "off",
    label: "Off",
    shortLabel: "Off",
    description: "No page movement.",
    page: {
      initial: { opacity: 1, y: 0, scale: 1 },
      animate: { opacity: 1, y: 0, scale: 1 },
      exit: { opacity: 1, y: 0, scale: 1 },
      transition: { duration: 0 },
    },
    content: {
      initial: { opacity: 1, y: 0 },
      animate: { opacity: 1, y: 0 },
      transition: { duration: 0 },
    },
  },
  minimal: {
    id: "minimal",
    label: "Minimal",
    shortLabel: "Min",
    description: "Gentle fades only.",
    page: {
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      exit: { opacity: 0 },
      transition: { duration: 0.16, ease: "easeOut" },
    },
    content: {
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      transition: { duration: 0.18, ease: "easeOut" },
    },
  },
  smooth: {
    id: "smooth",
    label: "Smooth",
    shortLabel: "Smooth",
    description: "Fade with a small lift.",
    page: {
      initial: { opacity: 0, y: 10 },
      animate: { opacity: 1, y: 0 },
      exit: { opacity: 0, y: -4 },
      transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] },
    },
    content: {
      initial: { opacity: 0, y: 8 },
      animate: { opacity: 1, y: 0 },
      transition: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
    },
  },
  expressive: {
    id: "expressive",
    label: "Expressive",
    shortLabel: "Fun",
    description: "Softer slide and scale.",
    page: {
      initial: { opacity: 0, y: 18, scale: 0.985 },
      animate: { opacity: 1, y: 0, scale: 1 },
      exit: { opacity: 0, y: -8, scale: 0.995 },
      transition: { type: "spring", stiffness: 260, damping: 28, mass: 0.8 },
    },
    content: {
      initial: { opacity: 0, y: 14, scale: 0.99 },
      animate: { opacity: 1, y: 0, scale: 1 },
      transition: { type: "spring", stiffness: 280, damping: 30, mass: 0.8 },
    },
  },
};

const ORDER = ["minimal", "smooth", "expressive", "off"];
const MotionContext = createContext({
  profileId: "smooth",
  profile: MOTION_PROFILES.smooth,
  setProfileId: () => {},
  cycleProfile: () => {},
  profiles: MOTION_PROFILES,
});

function getSystemReducedMotion() {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export function MotionProvider({ children }) {
  const [profileId, setProfileIdState] = useState(() => {
    const saved = localStorage.getItem("motionProfile");
    if (saved && MOTION_PROFILES[saved]) return saved;
    return getSystemReducedMotion() ? "off" : "smooth";
  });

  useEffect(() => {
    localStorage.setItem("motionProfile", profileId);
    document.documentElement.dataset.motionProfile = profileId;
  }, [profileId]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handler = (e) => {
      if (!localStorage.getItem("motionProfile")) {
        setProfileIdState(e.matches ? "off" : "smooth");
      }
    };
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  const value = useMemo(() => {
    const setProfileId = (next) => {
      if (MOTION_PROFILES[next]) setProfileIdState(next);
    };
    const cycleProfile = () => {
      setProfileIdState((current) => {
        const idx = ORDER.indexOf(current);
        return ORDER[(idx + 1) % ORDER.length] || "smooth";
      });
    };
    return {
      profileId,
      profile: MOTION_PROFILES[profileId] || MOTION_PROFILES.smooth,
      setProfileId,
      cycleProfile,
      profiles: MOTION_PROFILES,
    };
  }, [profileId]);

  return (
    <MotionContext.Provider value={value}>
      {children}
    </MotionContext.Provider>
  );
}

export function useMotionProfile() {
  return useContext(MotionContext);
}
