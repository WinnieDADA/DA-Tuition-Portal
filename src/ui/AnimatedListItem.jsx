import { motion } from "framer-motion";

/**
 * Wrap a filterable list item with this to get smooth enter/exit/layout animations.
 *
 * variant="card"     - slides left on exit, right on enter (large cards/rows)
 * variant="dropdown" - fades vertically (compact dropdowns with overflow:hidden)
 *
 * Always provide a stable `key` on this component (not on children) so
 * AnimatePresence can track identity.
 */

const CARD = {
  initial: { opacity: 0, x: 14, scale: 0.97 },
  animate: { opacity: 1, x: 0, scale: 1,     transition: { duration: 0.18, ease: [0.4, 0, 0.2, 1] } },
  exit:    { opacity: 0, x: -22, scale: 0.97, transition: { duration: 0.15, ease: [0.4, 0, 1,   1] } },
};

const DROPDOWN = {
  initial: { opacity: 0, y: 5,  scale: 0.99 },
  animate: { opacity: 1, y: 0,  scale: 1,    transition: { duration: 0.12, ease: [0.4, 0, 0.2, 1] } },
  exit:    { opacity: 0, y: -4, scale: 0.99, transition: { duration: 0.10, ease: [0.4, 0, 1,   1] } },
};

const VARIANTS = { card: CARD, dropdown: DROPDOWN };

export default function AnimatedListItem({ children, variant = "card", className }) {
  const v = VARIANTS[variant] ?? CARD;
  return (
    <motion.div
      layout
      variants={v}
      initial="initial"
      animate="animate"
      exit="exit"
      transition={{ layout: { duration: 0.22, ease: [0.4, 0, 0.2, 1] } }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
