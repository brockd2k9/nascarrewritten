import Link from "next/link";
import type { EntityRef } from "@/lib/queries/stats";
import { UNKNOWN_MARK } from "@/lib/format";

/** An entity name, linked when it has a public page. */
export function Ref({ r, className }: { r: EntityRef; className?: string }) {
  return r.href ? (
    <Link className={`link ${className ?? ""}`} href={r.href}>
      {r.name}
    </Link>
  ) : (
    <span className={className}>{r.name}</span>
  );
}

/**
 * A count that may be incomplete: `known` of `total` inputs were known. When
 * some inputs are unknown the number is marked as a minimum (e.g. "12+").
 */
export function Count({ v, known, total, unknownWhenNone = true }: { v: number | null | undefined; known?: number; total?: number; unknownWhenNone?: boolean }) {
  if (v === null || v === undefined || (unknownWhenNone && known === 0 && (total ?? 0) > 0)) {
    return (
      <span className="text-ink-3 cursor-help" title="Unknown">
        {UNKNOWN_MARK}
      </span>
    );
  }
  const partial = known !== undefined && total !== undefined && known < total;
  return (
    <span title={partial ? `Known for ${known} of ${total}; the true figure may be higher` : undefined} className={partial ? "cursor-help" : undefined}>
      {v.toLocaleString("en-US")}
      {partial && <sup className="text-ink-3">+</sup>}
    </span>
  );
}

const STATUS_STYLE: Record<string, string> = {
  VERIFIED: "border-ok text-ok",
  PROVISIONAL: "border-ink-3 text-ink-2",
  INCOMPLETE: "border-gold text-warn",
  UNKNOWN: "border-rule text-ink-3",
};
const STATUS_LABEL: Record<string, string> = { VERIFIED: "Verified", PROVISIONAL: "Provisional", INCOMPLETE: "Incomplete", UNKNOWN: "Unknown" };

export function DataBadge({ status, title }: { status: string; title?: string }) {
  return (
    <span title={title} className={`inline-block border px-1 text-[0.65rem] display font-semibold tracking-wider ${STATUS_STYLE[status] ?? STATUS_STYLE.UNKNOWN}`}>
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}

/** Small "position change" indicator for standings. */
export function Change({ v }: { v: number | null }) {
  if (v === null) return <span className="text-ink-3 text-xs">new</span>;
  if (v === 0) return <span className="text-ink-3">–</span>;
  return v > 0 ? <span className="text-ok">▲{v}</span> : <span className="text-red">▼{-v}</span>;
}

export const pct = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? null : `${Number(v.toString()).toFixed(1)}%`);
export const dec = (v: { toString(): string } | null | undefined, d = 2) => (v === null || v === undefined ? null : Number(v.toString()).toFixed(d));
export const pts = (v: { toString(): string } | null | undefined) => {
  if (v === null || v === undefined) return null;
  const n = Number(v.toString());
  return Number.isInteger(n) ? n.toLocaleString("en-US") : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};
