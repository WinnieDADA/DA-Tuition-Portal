/**
 * AnimatedCard
 * Drop-in replacement for any plain <div> that acts as a card.
 * Gives a subtle lift + shadow deepening on hover without pulling animation
 * libraries into the main bundle.
 *
 * Usage:
 *   <AnimatedCard className="bg-white rounded-2xl p-4">...</AnimatedCard>
 *
 * Extra props:
 *   onClick - if provided, the card gets pointer cursor
 *   noHover - disable hover lift
 */
export default function AnimatedCard({
  children,
  className = "",
  onClick,
  noHover = false,
  ...rest
}) {
  const hoverClass = noHover
    ? ""
    : " transition-[transform,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:shadow-lg";

  return (
    <div
      className={`${className}${hoverClass}`}
      onClick={onClick}
      style={onClick ? { cursor: "pointer" } : {}}
      {...rest}
    >
      {children}
    </div>
  );
}
