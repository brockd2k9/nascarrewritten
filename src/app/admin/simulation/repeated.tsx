import "server-only";
import Link from "next/link";
import { Notice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { displayName } from "@/lib/format";
import { describeRepeated, repeatedCarNumbers } from "@/simulation/duplicates";
import { SEASON_REF, seriesTag } from "@/lib/series";

/** Archive races (matching `where`) whose simulated field would repeat a car number. Withdrawn and did-not-start entries are left out, as the simulator does. */
export async function racesWithRepeatedNumbers(where: Prisma.RaceWhereInput) {
  const races = await db.race.findMany({
    where: { ...where, status: { not: "CANCELLED" } },
    orderBy: { sequence: "asc" },
    select: {
      id: true,
      name: true,
      round: true,
      season: SEASON_REF,
      entries: {
        where: { entryOutcome: { notIn: ["WITHDRAWN", "DID_NOT_START"] } },
        select: { carNumber: true, recordedDriverName: true, driver: { select: { firstName: true, lastName: true, suffix: true } } },
      },
    },
  });
  return races
    .map((r) => ({
      id: r.id,
      label: `${[r.season.year, seriesTag(r.season.series)].filter(Boolean).join(" ")} ${r.round ? `R${r.round} ` : ""}${r.name}`,
      repeated: repeatedCarNumbers(r.entries.map((e) => ({ carNumber: e.carNumber, driverName: e.driver ? displayName(e.driver) : (e.recordedDriverName ?? "Unknown driver") }))),
    }))
    .filter((r) => r.repeated.length);
}

function List({ races }: { races: Awaited<ReturnType<typeof racesWithRepeatedNumbers>> }) {
  return (
    <ul className="list-disc pl-5 my-1">
      {races.map((r) => (
        <li key={r.id}>
          <Link className="link" href={`/admin/races/${r.id}/results`}>{r.label}</Link>: {describeRepeated(r.repeated)}
        </li>
      ))}
    </ul>
  );
}

export function RepeatedNumbersNotice({ races }: { races: Awaited<ReturnType<typeof racesWithRepeatedNumbers>> }) {
  if (!races.length) return null;
  return (
    <Notice tone="warn">
      <p className="font-semibold">Repeated car numbers in {races.length === 1 ? "one race's entry list" : `${races.length} races' entry lists`}</p>
      {races.length > 5 ? (
        <details className="my-1">
          <summary className="link cursor-pointer">Show the races</summary>
          <List races={races} />
        </details>
      ) : (
        <List races={races} />
      )}
      <p className="text-xs">
        The simulation still treats each as a separate car. If a number is a typo, correct it on the race&apos;s entry list before simulating; if two cars
        really carried the same number, leave it.
      </p>
    </Notice>
  );
}
