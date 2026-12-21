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
  if (Tag === "h1") {
    // Page title: a dark band with racing stripes, as on a team or event page.
    return (
      <div className="hero-band relative overflow-hidden rounded-md text-paper px-5 py-6 md:px-7 md:py-8 mb-6 flex items-end justify-between gap-4">
        <div className="hero-stripes" aria-hidden />
        <div className="relative">
          {kicker && <div className="display text-gold-2 text-sm font-bold tracking-[0.2em] mb-1">{kicker}</div>}
          <h1 className="display font-extrabold text-4xl md:text-6xl leading-[0.9]">{children}</h1>
        </div>
        {action && <div className="relative">{action}</div>}
      </div>
    );
  }
  const size = Tag === "h2" ? "text-2xl" : "text-lg";
  return (
    <div className="mb-3 flex items-end justify-between gap-4">
      <div>
        {kicker && <div className="display text-red text-sm font-semibold tracking-wider mb-0.5">{kicker}</div>}
        <Tag className={`display font-extrabold ${size} flex items-center gap-2 leading-none`}>
          <span aria-hidden className="inline-block w-1.5 self-stretch bg-red -skew-x-12" />
          {children}
        </Tag>
      </div>
      {action}
    </div>
  );
}
