/** A car number in a solid badge, as on a race broadcast graphic. Nothing when unknown. */
export function CarBadge({ n, tone = "dark", size = "sm" }: { n: string | null | undefined; tone?: "dark" | "red" | "light"; size?: "sm" | "lg" }) {
  if (!n) return null;
  const tones = { dark: "bg-ink text-paper", red: "bg-red text-paper", light: "bg-paper text-ink" };
  const sizes = { sm: "min-w-[1.9rem] h-6 text-sm px-1", lg: "min-w-[3.2rem] h-11 text-2xl px-2" };
  return (
    <span className={`display inline-flex items-center justify-center font-bold rounded-sm num ${tones[tone]} ${sizes[size]}`} aria-label={`Car ${n}`}>
      {n}
    </span>
  );
}
