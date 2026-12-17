import { UNKNOWN_MARK } from "@/lib/format";

/**
 * Render a formatted value, or the "unknown" mark when it is null.
 * Never pass 0 for an unknown — format functions return null for null input.
 */
export function Val({ v, unknownLabel = "Unknown" }: { v: string | number | null | undefined; unknownLabel?: string }) {
  if (v === null || v === undefined || v === "") {
    return (
      <span className="text-ink-3 cursor-help" title={unknownLabel} aria-label={unknownLabel}>
        {UNKNOWN_MARK}
      </span>
    );
  }
  return <>{v}</>;
}
