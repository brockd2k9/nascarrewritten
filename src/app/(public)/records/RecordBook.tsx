"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

interface Ref {
  name: string;
  href: string | null;
}
export interface BookRecord {
  key: string;
  title: string;
  group: string;
  unit: string;
  minimum: string | null;
  lowerIsBetter: boolean;
  rows: { id: string; rank: number; value: number; display: string; holder: Ref; context: Ref | null; subjectType: string; series: string | null }[];
}

const R = ({ r }: { r: Ref }) => (r.href ? <Link className="link" href={r.href}>{r.name}</Link> : <span>{r.name}</span>);
type Sort = "rank" | "holder" | "context";

function RecordTable({ rec, limit, showSeries }: { rec: BookRecord; limit: number; showSeries: boolean }) {
  const [sort, setSort] = useState<Sort>("rank");
  const [dir, setDir] = useState<1 | -1>(1);
  const rows = useMemo(() => {
    const r = [...rec.rows];
    r.sort((a, b) => {
      const v = sort === "rank" ? a.rank - b.rank : sort === "holder" ? a.holder.name.localeCompare(b.holder.name) : (a.context?.name ?? "").localeCompare(b.context?.name ?? "");
      return v * dir || a.rank - b.rank;
    });
    return r.slice(0, limit);
  }, [rec.rows, sort, dir, limit]);
  const head = (s: Sort, label: string, cls = "") => (
    <th className={cls} aria-sort={sort === s ? (dir === 1 ? "ascending" : "descending") : "none"}>
      <button type="button" className="uppercase" onClick={() => (sort === s ? setDir((d) => (d === 1 ? -1 : 1)) : (setSort(s), setDir(1)))}>
        {label}
        {sort === s ? (dir === 1 ? " ▲" : " ▼") : ""}
      </button>
    </th>
  );
  const hasContext = rec.rows.some((r) => r.context);
  return (
    <table className="agate">
      <thead>
        <tr>
          {head("rank", "Rank", "r w-12")}
          {head("holder", rec.rows[0]?.subjectType === "SEASON" ? "Season" : "Holder")}
          {hasContext && head("context", "When")}
          {showSeries && <th>Series</th>}
          <th className="r">{rec.unit}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td className="r">{r.rank}{rec.rows.filter((x) => x.rank === r.rank).length > 1 ? "T" : ""}</td>
            <td><R r={r.holder} /></td>
            {hasContext && <td>{r.context ? <R r={r.context} /> : ""}</td>}
            {showSeries && <td className="text-xs whitespace-nowrap">{r.series}</td>}
            <td className="r font-semibold">{r.display}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Searchable record book. All figures arrive pre-calculated from the server. */
export function RecordBook({ records, showSeries = false }: { records: BookRecord[]; showSeries?: boolean }) {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("");
  const [limit, setLimit] = useState(10);
  const groups = [...new Set(records.map((r) => r.group))];
  const needle = q.trim().toLowerCase();
  const shown = records.filter(
    (r) =>
      (!group || r.group === group) &&
      (!needle || r.title.toLowerCase().includes(needle) || r.rows.some((x) => x.holder.name.toLowerCase().includes(needle) || x.context?.name.toLowerCase().includes(needle))),
  );
  return (
    <>
      <div className="flex flex-wrap gap-3 items-end mb-6 border border-ink bg-paper-2/40 p-3">
        <label className="text-sm">
          <span className="display tracking-wider block text-xs text-ink-2">Search records or holders</span>
          <input className="field-input w-64" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. laps led, Petty, 1967" />
        </label>
        <label className="text-sm">
          <span className="display tracking-wider block text-xs text-ink-2">Category</span>
          <select className="field-input w-auto" value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">All categories</option>
            {groups.map((g) => <option key={g}>{g}</option>)}
          </select>
        </label>
        <label className="text-sm">
          <span className="display tracking-wider block text-xs text-ink-2">Show</span>
          <select className="field-input w-auto" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
            <option value={3}>Top 3</option>
            <option value={10}>Top 10</option>
            <option value={25}>Top 25</option>
          </select>
        </label>
        <span className="text-xs text-ink-3 ml-auto">{shown.length} of {records.length} records</span>
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-ink-3">No records match.</p>
      ) : (
        groups
          .filter((g) => shown.some((r) => r.group === g))
          .map((g) => (
            <section key={g} className="mb-8">
              <h2 className="display text-2xl font-bold border-b-2 border-ink mb-3">{g}</h2>
              <div className="grid lg:grid-cols-2 gap-x-8 gap-y-6">
                {shown.filter((r) => r.group === g).map((r) => (
                  <div key={r.key} id={r.key}>
                    <h3 className="display font-semibold tracking-wider mb-1">
                      {r.title}
                      {r.minimum && <span className="text-xs text-ink-3 normal-case"> (min. {r.minimum})</span>}
                    </h3>
                    <RecordTable rec={r} limit={limit} showSeries={showSeries} />
                  </div>
                ))}
              </div>
            </section>
          ))
      )}
    </>
  );
}
