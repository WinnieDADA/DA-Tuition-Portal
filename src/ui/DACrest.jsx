/**
 * DAMonogram — The DA Tuition lettermark.
 *
 * Props:
 *   size  — width in px
 *   dark  — true when rendered on a dark/navy background (D becomes white)
 *   mono  — use currentColor for both letters (e.g. all-white or all-navy)
 *   className — extra CSS classes
 */
export default function DACrest({ size = 32, dark = false, mono = false, className = "" }) {
  const dColor = mono ? "currentColor" : dark ? "rgba(255,255,255,0.92)" : "#0A1B34";
  const aColor = mono ? "currentColor" : "#D4AF37";

  // Aspect ratio of the viewBox: 100 × 88
  const height = Math.round(size * 0.88);

  return (
    <svg
      width={size}
      height={height}
      viewBox="0 0 100 88"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="DA Tuition"
    >
      {/* D letterform */}
      <text
        x="2"
        y="78"
        fontFamily="Cinzel, Georgia, 'Times New Roman', serif"
        fontSize="82"
        fontWeight="700"
        fill={dColor}
        letterSpacing="-2"
      >D</text>

      {/* A letterform — overlapping, in gold */}
      <text
        x="44"
        y="78"
        fontFamily="Cinzel, Georgia, 'Times New Roman', serif"
        fontSize="82"
        fontWeight="700"
        fill={aColor}
        letterSpacing="-2"
      >A</text>

      {/* Subtle gold underline accent on the A */}
      <line x1="44" y1="83" x2="98" y2="83" stroke={aColor} strokeWidth="2" opacity="0.45" />
    </svg>
  );
}
