export function SectionHeading({
  children,
  kicker,
  as: Tag = "h2",
  action,
}: {
  children: React.ReactNode;
  kicker?: string;
  as?: "h1" | "h2" | "h3";
  action?: React.ReactNode;
}) {
  const size = Tag === "h1" ? "text-4xl md:text-5xl" : Tag === "h2" ? "text-2xl" : "text-lg";
  return (
    <div className="mb-3 border-b-2 border-ink pb-1 flex items-end justify-between gap-4">
      <div>
        {kicker && <div className="display text-red text-sm font-semibold tracking-wider mb-0.5">{kicker}</div>}
        <Tag className={`display font-bold ${size} flex items-center gap-2`}>
          <span aria-hidden className="inline-block w-2 self-stretch bg-red" />
          {children}
        </Tag>
      </div>
      {action}
    </div>
  );
}
