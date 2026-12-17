import { Ref } from "@/components/ui/StatBits";
import type { EntityRef } from "@/lib/queries/stats";
import { RECORD_BY_KEY, RECORD_DEFS } from "@/stats/records";

export interface RecordRow {
  id: string;
  recordKey: string;
  rank: number;
  display: string;
  subjectType: string;
  subjectId: string;
  seasonId: string | null;
  raceId: string | null;
}

type Resolve = (type: string, id: string | null | undefined) => EntityRef;

/** Context shown after the holder: the race, or the season for season records. */
export function RecordContext({ r, resolve: ref }: { r: RecordRow; resolve: Resolve }) {
  if (r.raceId && r.subjectType !== "RACE") return <span className="text-ink-3"> · <Ref r={ref("RACE", r.raceId)} /></span>;
  if (r.seasonId && r.subjectType !== "SEASON") return <span className="text-ink-3"> · <Ref r={ref("SEASON", r.seasonId)} /></span>;
  return null;
}

/** Records grouped as the record book groups them, each with its top `top` ranks (ties included). */
export function RecordGroups({ rows, resolve: ref, top = 3, emptyText }: { rows: RecordRow[]; resolve: Resolve; top?: number; emptyText?: string }) {
  const byKey = new Map<string, RecordRow[]>();
  for (const r of rows) if (r.rank <= top) (byKey.get(r.recordKey) ?? byKey.set(r.recordKey, []).get(r.recordKey)!).push(r);
  const groups = new Map<string, string[]>();
  for (const d of RECORD_DEFS) if (byKey.has(d.key)) (groups.get(d.group) ?? groups.set(d.group, []).get(d.group)!).push(d.key);
  if (groups.size === 0) return emptyText ? <p className="text-sm text-ink-3">{emptyText}</p> : null;
  return (
    <div className="grid md:grid-cols-2 gap-x-8 gap-y-6">
      {[...groups].map(([group, keys]) => (
        <div key={group}>
          <h3 className="display font-semibold tracking-wider border-b-2 border-ink mb-2">{group}</h3>
          <dl className="space-y-2 text-sm">
            {keys.map((k) => {
              const def = RECORD_BY_KEY.get(k)!;
              return (
                <div key={k}>
                  <dt className="text-ink-2 display tracking-wide text-xs">
                    {def.title}
                    {def.minimum && <span className="text-ink-3 normal-case"> (min. {def.minimum})</span>}
                  </dt>
                  <dd>
                    <ol>
                      {byKey.get(k)!.map((r) => (
                        <li key={r.id} className="flex gap-2">
                          <span className="num w-6 text-right text-ink-3">{r.rank}.</span>
                          <span className="flex-1">
                            <Ref r={ref(r.subjectType, r.subjectId)} />
                            <RecordContext r={r} resolve={ref} />
                          </span>
                          <span className="num font-semibold">{r.display}</span>
                        </li>
                      ))}
                    </ol>
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>
      ))}
    </div>
  );
}
