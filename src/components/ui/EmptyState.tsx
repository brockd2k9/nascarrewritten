/** An honest statement that a part of the archive has no data yet. */
export function EmptyState({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="border border-dashed border-rule bg-paper-2/40 px-4 py-5 text-sm">
      <p className="display font-semibold text-ink-2 tracking-wide">{title}</p>
      {children && <div className="mt-1 text-ink-3">{children}</div>}
    </div>
  );
}
