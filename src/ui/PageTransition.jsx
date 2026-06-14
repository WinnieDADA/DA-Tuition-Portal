import { AnimatePresence, motion as Motion } from "framer-motion";
import { useMotionProfile } from "../MotionContext";

export default function PageTransition({ motionKey, children, className = "h-full" }) {
  const { profile } = useMotionProfile();
  const variants = profile.page;

  return (
    <AnimatePresence mode="wait" initial={false}>
      <Motion.div
        key={motionKey}
        className={className}
        initial={variants.initial}
        animate={variants.animate}
        exit={variants.exit}
        transition={variants.transition}
      >
        {children}
      </Motion.div>
    </AnimatePresence>
  );
}

export function ContentReveal({ children, className = "", delay = 0 }) {
  const { profile } = useMotionProfile();
  const variants = profile.content;

  return (
    <Motion.div
      className={className}
      initial={variants.initial}
      animate={variants.animate}
      transition={{ ...variants.transition, delay }}
    >
      {children}
    </Motion.div>
  );
}

export function StaggerGroup({ children, className = "", delay = 0 }) {
  const { profileId } = useMotionProfile();
  const disabled = profileId === "off";

  return (
    <Motion.div
      className={className}
      initial="hidden"
      animate="show"
      variants={{
        hidden: {},
        show: {
          transition: {
            delayChildren: disabled ? 0 : delay,
            staggerChildren: disabled ? 0 : 0.035,
          },
        },
      }}
    >
      {children}
    </Motion.div>
  );
}

export function StaggerItem({ children, className = "" }) {
  const { profile } = useMotionProfile();

  return (
    <Motion.div
      className={className}
      variants={{
        hidden: profile.content.initial,
        show: {
          ...profile.content.animate,
          transition: profile.content.transition,
        },
      }}
    >
      {children}
    </Motion.div>
  );
}
