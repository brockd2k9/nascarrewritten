import "server-only";
import type { Db, Tx } from "@/lib/db";
import { displayName } from "@/lib/format";
import { DomainError } from "@/lib/validation/form";
import { normalizeRules, type PointsRules } from "@/stats/rules";
import { NEUTRAL, ratingsForSeries, type RatingRow, type ResolvedRating } from "./attributes";
import { sponsorEquipmentDelta } from "./sponsors";
import { factoryDeltas } from "./factories";
import { chiefPreparationDelta } from "./crew-chiefs";
import { chiefRatings } from "@/domain/crew-chiefs";
import { makeLimitDeltas, parityWeight } from "./rules";
import { parseParticipants, type RaceRunConfig, type RunConfig, type SeasonRunConfig } from "./config";
import { eraForYear, eraSettingsSchema, resolveEra, type EraRow } from "./era";
import { estimatedSpeedMph } from "./lap-time";
import { effectiveRelationships, storylineRivalries, type RelationshipRow, type SnapStoryline } from "./relationships";
import type { SimulationSnapshot } from "./run";
import { MODEL_VERSION, type RaceConditions, type SimCar, type SimRaceConfig, type Surface } from "./types";

/**
 * Builds a simulation's input snapshot from the archive. READ ONLY: this
 * module never writes. Everything the engine will use is copied into the
 * snapshot, so later edits to ratings, eras or the archive cannot change a
 * stored run, and the run can be reproduced from its seed.
 *
 * Knowledge is limited to the season simulated: ratings that begin after
 * it, relationships not yet in force and eras that do not cover it are
 * ignored. Only the configuration (track, distance, entry list) is read from
 * an archive race — never its results.
 */

type Client = Db | Tx;

export interface LoadedRun {
  snapshot: SimulationSnapshot;
  title: string;
  raceId: string | null;
  seasonId: string | null;
}

const UNKNOWN_CONDITIONS: RaceConditions = { temperatureF: null, precipitation: null, trackCondition: null, visibility: null, wind: null };

export async function loadRun(client: Client, config: RunConfig, seed: string, universe: { currentDate: Date; currentYear: number }): Promise<LoadedRun> {
  return config.type === "RACE" ? loadRace(client, config, seed, universe) : loadSeason(client, config, seed, universe);
}

function checkYear(year: number, universe: { currentYear: number }) {
  if (year < 1948) throw new DomainError("The universe begins in 1948.");
  if (year > universe.currentYear) {
    throw new DomainError(`The universe stands at ${universe.currentYear}. Seasons after it cannot be simulated until the universe clock reaches them.`);
  }
}

const SEASON_SELECT = { id: true, year: true, seriesId: true, series: { select: { isPremier: true } }, driverPointsSystem: true, ownerPointsSystem: true } as const;

const raceInclude = {
  track: { select: { name: true } },
  layout: { select: { id: true, name: true, lengthMiles: true, surface: true } },
  season: { select: SEASON_SELECT },
  entries: {
    orderBy: { sortOrder: "asc" as const },
    select: {
      id: true,
      driverId: true,
      recordedDriverName: true,
      teamId: true,
      carNumber: true,
      manufacturerId: true,
      entryOutcome: true,
      driver: { select: { firstName: true, lastName: true, suffix: true, deathDate: true } },
      team: { select: { name: true } },
      manufacturer: { select: { name: true } },
    },
  },
};

async function loadRace(client: Client, cfg: RaceRunConfig, seed: string, universe: { currentDate: Date; currentYear: number }): Promise<LoadedRun> {
  let race = null as Awaited<ReturnType<typeof findRace>> | null;
  async function findRace(id: string) {
    return client.race.findUnique({ where: { id }, include: raceInclude });
  }
  if (cfg.raceId) {
    race = await findRace(cfg.raceId);
    if (!race) throw new DomainError("That race does not exist.");
  }
  const year = race?.season.year ?? cfg.year!;
  checkYear(year, universe);
  const layoutId = cfg.layoutId ?? race?.layoutId ?? null;
  const layout = layoutId ? await client.trackLayout.findUnique({ where: { id: layoutId }, include: { track: { select: { name: true } } } }) : null;
  if (cfg.layoutId && !layout) throw new DomainError("That track layout does not exist.");
  const laps = cfg.scheduledLaps ?? race?.scheduledLaps ?? null;
  if (!laps) throw new DomainError("The race's scheduled laps are not recorded. Give the laps to simulate (recorded as a simulation assumption).");

  const assumptionNotes: string[] = [];
  const cars = cfg.participants ? await carsFromText(client, cfg.participants) : race ? carsFromEntries(race.entries, race.date, assumptionNotes) : [];
  if (cars.length < 2) throw new DomainError("A race needs at least two participants.");
  const conditions = { ...documentedConditions(race), ...pickKnown(cfg.conditions) };
  if (race && !race.scheduledLaps && cfg.scheduledLaps) assumptionNotes.push(`Scheduled laps not recorded for ${race.name}: ${cfg.scheduledLaps} used as given by the administrator.`);
  if (race?.rain === true && !cfg.conditions.precipitation) assumptionNotes.push("Rain is recorded but not its intensity: simulated as light rain.");

  const config: SimRaceConfig = {
    key: "R1",
    index: 0,
    name: cfg.name ?? race?.name ?? `${layout?.track.name ?? "Race"} (simulated)`,
    year,
    round: cfg.round ?? race?.round ?? (race ? null : 1),
    trackName: layout?.track.name ?? race?.track.name ?? "Unknown track",
    layoutName: layout?.name ?? null,
    surface: surfaceOf(layout?.surface),
    lengthMiles: layout?.lengthMiles != null ? Number(layout.lengthMiles) : null,
    track: {},
    scheduledLaps: laps,
    maxStarters: cfg.maxStarters,
    conditions,
    archiveRaceId: race?.id ?? null,
    referenceSpeed:
      cfg.referenceSpeedMph != null
        ? { mph: cfg.referenceSpeedMph, source: "given by the administrator" }
        : await referenceSpeed(client, { raceId: race?.id ?? null, date: race?.date ?? universe.currentDate, layoutId: layout?.id ?? null, trackId: race?.trackId ?? layout?.trackId ?? null, seriesId: race?.season.seriesId ?? null }),
  };
  const snapshot = await assemble(client, {
    type: "RACE",
    year,
    seed,
    races: [{ config, cars, layoutId: layout?.id ?? null }],
    pointsSystemId: cfg.pointsSystemId,
    season: race?.season ?? (await client.season.findFirst({ where: { year, series: { isPremier: true } }, select: SEASON_SELECT })),
    universe,
    notes: assumptionNotes,
  });
  return { snapshot, title: `${config.name}, ${year}${race && !race.season.series.isPremier ? " Grand National" : ""} (race simulation)`, raceId: race?.id ?? null, seasonId: race?.season.id ?? null };
}

async function loadSeason(client: Client, cfg: SeasonRunConfig, seed: string, universe: { currentDate: Date; currentYear: number }): Promise<LoadedRun> {
  const season = await client.season.findUnique({ where: { id: cfg.seasonId }, select: SEASON_SELECT });
  if (!season) throw new DomainError("That season does not exist.");
  checkYear(season.year, universe);
  let races = await client.race.findMany({ where: { seasonId: season.id, status: { not: "CANCELLED" } }, orderBy: [{ sequence: "asc" }], include: raceInclude });
  if (cfg.raceLimit) races = races.slice(0, cfg.raceLimit);
  if (!races.length) throw new DomainError(`${season.year} has no scheduled races to simulate.`);
  const missing = races.filter((r) => !r.scheduledLaps);
  if (missing.length) throw new DomainError(`Scheduled laps are not recorded for: ${missing.map((r) => r.name).join(", ")}. Record them on the race (or simulate those races individually with an assumed distance).`);
  const fixed = cfg.participants ? await carsFromText(client, cfg.participants) : null;
  const references = new Map<string, Awaited<ReturnType<typeof referenceSpeed>>>();
  for (const race of races) references.set(race.id, await referenceSpeed(client, { raceId: race.id, date: race.date ?? universe.currentDate, layoutId: race.layout?.id ?? null, trackId: race.trackId, seriesId: season.seriesId }));
  const seasonNotes: string[] = [];
  const list = races.map((race, i) => {
    const cars = fixed ?? carsFromEntries(race.entries, race.date, seasonNotes);
    if (cars.length < 2) throw new DomainError(`${race.name} has fewer than two entries. Give a participant list for the whole season instead.`);
    const config: SimRaceConfig = {
      key: `R${i + 1}`,
      index: i,
      name: race.name,
      year: season.year,
      round: race.round,
      trackName: race.track.name,
      layoutName: race.layout?.name ?? null,
      surface: surfaceOf(race.layout?.surface),
      lengthMiles: race.layout?.lengthMiles != null ? Number(race.layout.lengthMiles) : null,
      track: {},
      scheduledLaps: race.scheduledLaps!,
      maxStarters: cfg.maxStarters,
      conditions: documentedConditions(race),
      archiveRaceId: race.id,
      referenceSpeed: references.get(race.id) ?? null,
    };
    return { config, cars, layoutId: race.layout?.id ?? null };
  });
  const snapshot = await assemble(client, { type: "SEASON", year: season.year, seed, races: list, pointsSystemId: cfg.pointsSystemId, season, universe, notes: seasonNotes });
  return { snapshot, title: `${season.year} ${season.series.isPremier ? "" : "Grand National "}season (${list.length} races)`, raceId: null, seasonId: season.id };
}

/**
 * The reference pole speed for simulated time trials: the fastest published
 * qualifying speed of this race, else of the most recent earlier race at the
 * same layout (or track). Only that speed level is used; who qualifies where,
 * and every other car's speed, are simulated. null when the archive has none.
 */
async function referenceSpeed(
  client: Client,
  at: { raceId: string | null; date: Date; layoutId: string | null; trackId: string | null; seriesId: string | null },
): Promise<{ mph: number; source: string } | null> {
  const speedsOf = async (raceId: string) =>
    (await client.raceEntry.findMany({ where: { raceId, qualifyingSpeedMph: { not: null } }, select: { qualifyingSpeedMph: true } })).map((e) => Number(e.qualifyingSpeedMph));
  if (at.raceId) {
    const own = await client.race.findFirst({ where: { id: at.raceId, resultsState: "PUBLISHED" }, select: { id: true } });
    const speeds = own ? await speedsOf(own.id) : [];
    if (speeds.length) return { mph: Number(Math.max(...speeds).toFixed(3)), source: "the fastest qualifying speed recorded for this race" };
  }
  if (!at.layoutId && !at.trackId) return null;
  const earlier = (own: boolean) => client.race.findMany({
    where: {
      ...(own ? { season: { seriesId: at.seriesId! } } : {}),
      id: at.raceId ? { not: at.raceId } : undefined,
      resultsState: "PUBLISHED",
      date: { lt: at.date },
      ...(at.layoutId ? { layoutId: at.layoutId } : { trackId: at.trackId! }),
      entries: { some: { qualifyingSpeedMph: { not: null } } },
    },
    orderBy: { date: "desc" },
    take: 1,
    select: { id: true, name: true, date: true },
  });
  // A race of the same series says most about its cars; another series' is the next best.
  const prev = (at.seriesId ? (await earlier(true))[0] : undefined) ?? (await earlier(false))[0];
  if (!prev) return null;
  const speeds = await speedsOf(prev.id);
  if (!speeds.length) return null;
  return { mph: Number(Math.max(...speeds).toFixed(3)), source: `the fastest qualifying speed recorded at ${prev.name}${prev.date ? `, ${prev.date.toISOString().slice(0, 10)}` : ""}` };
}

/**
 * Give every race without a known lap time (a length and a reference speed)
 * an estimated one, so lead-lap gaps can be printed in seconds. A missing
 * length comes from the race's recorded distance, else another layout of the
 * same track, else half a mile; the archive's own records are not changed.
 */
export async function estimateLaps(client: Client, races: SimRaceConfig[]) {
  const need = races.filter((r) => !(r.referenceSpeed && r.lengthMiles));
  const ids = need.map((r) => r.archiveRaceId).filter((x): x is string => !!x);
  const rows = ids.length
    ? await client.race.findMany({
        where: { id: { in: ids } },
        select: { id: true, scheduledLaps: true, scheduledDistanceMiles: true, layout: { select: { shape: true } }, track: { select: { layouts: { where: { lengthMiles: { not: null } }, orderBy: [{ validFrom: { sort: "asc", nulls: "last" } }, { id: "asc" }], select: { lengthMiles: true, validFrom: true } } } } },
      })
    : [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const r of need) {
    const row = r.archiveRaceId ? byId.get(r.archiveRaceId) : undefined;
    let miles = r.lengthMiles;
    let from = "";
    if (!miles && row?.scheduledDistanceMiles && row.scheduledLaps) {
      miles = Number(row.scheduledDistanceMiles) / row.scheduledLaps;
      from = "from the race's recorded distance";
    }
    if (!miles && row) {
      const far = (l: { validFrom: number | null }) => Math.abs((l.validFrom ?? r.year) - r.year);
      const near = [...row.track.layouts].sort((a, b) => far(a) - far(b))[0];
      if (near) miles = Number(near.lengthMiles);
      from = "the track's length in another year; not recorded for this race";
    }
    if (!miles) {
      miles = 0.5;
      from = "assumed; the track's length is not recorded";
    }
    const mph = r.referenceSpeed?.mph ?? estimatedSpeedMph({ lengthMiles: miles, surface: r.surface, roadCourse: row?.layout?.shape === "ROAD_COURSE", year: r.year });
    r.estimatedLap = {
      seconds: Number(((miles / mph) * 3600).toFixed(3)),
      basis: `${Number(miles.toFixed(3))} miles${from ? `, ${from}` : ""}, at ${mph} mph, ${r.referenceSpeed ? "the reference pole speed" : "a rough speed for this kind of track in this era"}`,
    };
  }
}

function surfaceOf(s: string | null | undefined): Surface {
  return s === "DIRT" || s === "PAVED" || s === "MIXED" || s === "SAND" ? s : "UNKNOWN";
}

/** Conditions the archive documents for a race (temperature, rain yes/no). Everything else stays unknown. */
function documentedConditions(race: { temperatureF: number | null; rain: boolean | null } | null): RaceConditions {
  if (!race) return { ...UNKNOWN_CONDITIONS };
  return { ...UNKNOWN_CONDITIONS, temperatureF: race.temperatureF, precipitation: race.rain === false ? "NONE" : race.rain === true ? "LIGHT" : null };
}

function pickKnown(c: RaceConditions): Partial<RaceConditions> {
  return Object.fromEntries(Object.entries(c).filter(([, v]) => v !== null)) as Partial<RaceConditions>;
}

interface EntryRow {
  id: string;
  driverId: string | null;
  recordedDriverName: string | null;
  teamId: string | null;
  carNumber: string | null;
  manufacturerId: string | null;
  entryOutcome: string;
  driver: { firstName: string; lastName: string; suffix: string | null; deathDate?: Date | null } | null;
  team: { name: string } | null;
  manufacturer: { name: string } | null;
}

const died = (e: EntryRow, raceDate: Date | null) => !!(raceDate && e.driver?.deathDate && e.driver.deathDate < raceDate);

/** An archive entry list (withdrawn and did-not-start entries, and drivers who died before the race, excluded). Results are never read. */
function carsFromEntries(entries: EntryRow[], raceDate: Date | null = null, notes: string[] = []): SimCar[] {
  for (const e of entries) {
    if (died(e, raceDate) && e.entryOutcome !== "WITHDRAWN" && e.entryOutcome !== "DID_NOT_START") notes.push(`${displayName(e.driver!)} died on ${e.driver!.deathDate!.toISOString().slice(0, 10)}, before this race: the entry is left out (it is entered as did not start).`);
  }
  return entries
    .filter((e) => e.entryOutcome !== "WITHDRAWN" && e.entryOutcome !== "DID_NOT_START" && !died(e, raceDate))
    .map((e) => ({
      key: `e${e.id}`,
      personId: e.driverId,
      driverName: e.driver ? displayName(e.driver) : (e.recordedDriverName ?? "Unknown driver"),
      teamId: e.teamId,
      teamName: e.team?.name ?? null,
      carNumber: e.carNumber,
      manufacturerId: e.manufacturerId,
      manufacturerName: e.manufacturer?.name ?? null,
      driver: {},
      team: {},
      make: {},
    }));
}

async function carsFromText(client: Client, text: string): Promise<SimCar[]> {
  const { rows, errors } = parseParticipants(text);
  const people = await client.person.findMany({ where: { slug: { in: rows.map((r) => r.driver) } }, select: { id: true, slug: true, firstName: true, lastName: true, suffix: true } });
  const teams = await client.team.findMany({ where: { slug: { in: rows.map((r) => r.team).filter((x): x is string => !!x) } }, select: { id: true, slug: true, name: true } });
  const makes = await client.manufacturer.findMany({ where: { slug: { in: rows.map((r) => r.make).filter((x): x is string => !!x) } }, select: { id: true, slug: true, name: true } });
  const cars: SimCar[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    const p = people.find((x) => x.slug === r.driver);
    if (!p) errors.push(`Line ${r.line}: no driver with slug "${r.driver}". Only drivers in the register can be simulated.`);
    const t = r.team ? teams.find((x) => x.slug === r.team) : null;
    if (r.team && !t) errors.push(`Line ${r.line}: no team with slug "${r.team}".`);
    const m = r.make ? makes.find((x) => x.slug === r.make) : null;
    if (r.make && !m) errors.push(`Line ${r.line}: no manufacturer with slug "${r.make}".`);
    if (!p) continue;
    if (seen.has(p.id)) errors.push(`Line ${r.line}: ${displayName(p)} is listed twice.`);
    seen.add(p.id);
    cars.push({
      key: `l${r.line}`,
      personId: p.id,
      driverName: displayName(p),
      teamId: t?.id ?? null,
      teamName: t?.name ?? null,
      carNumber: r.car,
      manufacturerId: m?.id ?? null,
      manufacturerName: m?.name ?? null,
      driver: {},
      team: {},
      make: {},
    });
  }
  if (errors.length) throw new DomainError(`Participants: ${errors.join(" ")}`, { participants: errors });
  return cars;
}

async function assemble(
  client: Client,
  a: {
    type: "RACE" | "SEASON";
    year: number;
    seed: string;
    races: { config: SimRaceConfig; cars: SimCar[]; layoutId: string | null }[];
    pointsSystemId: string | null;
    season: { id: string; year: number; seriesId: string; series: { isPremier: boolean }; driverPointsSystem: { name: string; kind: string; rules: unknown } | null; ownerPointsSystem: { name: string; kind: string; rules: unknown } | null } | null;
    universe: { currentDate: Date };
    notes: string[];
  },
): Promise<SimulationSnapshot> {
  await estimateLaps(client, a.races.map((r) => r.config));
  const personIds = [...new Set(a.races.flatMap((r) => r.cars.map((c) => c.personId)).filter((x): x is string => !!x))];
  const teamIds = [...new Set(a.races.flatMap((r) => r.cars.map((c) => c.teamId)).filter((x): x is string => !!x))];
  const makeIds = [...new Set(a.races.flatMap((r) => r.cars.map((c) => c.manufacturerId)).filter((x): x is string => !!x))];
  const layoutIds = [...new Set(a.races.map((r) => r.layoutId).filter((x): x is string => !!x))];
  const ratingRows = await client.simRating.findMany({
    where: {
      OR: [
        { subjectType: "DRIVER", subjectId: { in: personIds } },
        { subjectType: "TEAM", subjectId: { in: teamIds } },
        { subjectType: "MANUFACTURER", subjectId: { in: makeIds } },
        { subjectType: "TRACK_LAYOUT", subjectId: { in: layoutIds } },
      ],
    },
    select: { subjectType: true, subjectId: true, attribute: true, value: true, seasonFrom: true, seasonTo: true, basis: true, seriesId: true },
  });
  const bySubject = new Map<string, (RatingRow & { seriesId: string })[]>();
  const series = { id: a.season?.seriesId ?? "", premier: a.season?.series.isPremier ?? true };
  const movedUp = new Set<string>();
  for (const r of ratingRows) {
    const k = `${r.subjectType}:${r.subjectId}`;
    bySubject.set(k, [...(bySubject.get(k) ?? []), r]);
  }
  const resolved = (type: string, id: string | null): Record<string, ResolvedRating> => {
    if (!id) return {};
    const { ratings, fromFeeder } = ratingsForSeries(bySubject.get(`${type}:${id}`) ?? [], a.year, series);
    if (fromFeeder && type === "DRIVER") movedUp.add(id);
    return ratings;
  };
  for (const r of a.races) {
    r.config.track = resolved("TRACK_LAYOUT", r.layoutId);
    for (const c of r.cars) {
      c.driver = resolved("DRIVER", c.personId);
      c.team = resolved("TEAM", c.teamId);
      c.make = resolved("MANUFACTURER", c.manufacturerId);
    }
  }

  if (movedUp.size) {
    const names = new Map(a.races.flatMap((r) => r.cars).map((c) => [c.personId, c.driverName]));
    a.notes.push(`Rated from the Grand National series, having no rating of their own yet: ${[...movedUp].map((id) => names.get(id)).join(", ")}.`);
  }

  // Sponsors that joined or left a team in this universe move its equipment
  // a little (real sponsorships are already in the ratings).
  const sponsorTeams = [...new Set(a.races.flatMap((r) => r.cars.map((c) => c.teamId)).filter((x): x is string => !!x))];
  const universeSponsors = sponsorTeams.length
    ? await client.teamSponsorship.findMany({ where: { teamId: { in: sponsorTeams }, OR: [{ proposalId: { not: null } }, { endedByProposalId: { not: null } }, { endYear: null }, { endYear: { gte: a.year - 2 } }] }, select: { teamId: true, startYear: true, endYear: true, proposalId: true, endedByProposalId: true, sponsor: { select: { name: true } } } })
    : [];
  const sponsorDelta = new Map<string, number>();
  for (const id of sponsorTeams) {
    const rows = universeSponsors.filter((x) => x.teamId === id);
    const d = sponsorEquipmentDelta(rows.map((x) => ({ startYear: x.startYear, endYear: x.endYear, joinedInUniverse: !!x.proposalId, endedInUniverse: !!x.endedByProposalId })), a.year);
    if (d) sponsorDelta.set(id, d);
  }
  for (const r of a.races) {
    for (const c of r.cars) {
      const d = c.teamId ? sponsorDelta.get(c.teamId) : undefined;
      if (!d) continue;
      const base = c.team.equipment?.value ?? NEUTRAL;
      c.team = { ...c.team, equipment: { value: Math.max(1, Math.min(100, base + d)), basis: "ALTERNATE_HISTORY", seasonFrom: a.year } };
    }
  }
  // Crew chiefs who joined or left a team in this universe move its preparation
  // by their rating.
  const chiefRows = sponsorTeams.length
    ? await client.crewChiefTenure.findMany({ where: { teamId: { in: sponsorTeams }, status: "APPROVED", personId: { not: null }, OR: [{ hired: true }, { proposalId: { not: null } }, { endedByProposalId: { not: null } }] }, select: { hired: true, teamId: true, personId: true, startYear: true, endYear: true, realEndYear: true, proposalId: true, endedByProposalId: true } })
    : [];
  const chiefDelta = new Map<string, number>();
  if (chiefRows.length) {
    for (const id of new Set(chiefRows.map((r) => r.teamId))) {
      const rows = chiefRows.filter((r) => r.teamId === id && r.startYear <= a.year);
      const joined = (r: (typeof rows)[number]) => r.hired || !!r.proposalId;
      // He brings what he did elsewhere; what he did here is in the team's own results.
      const brought = await chiefRatings(client, rows.filter(joined).map((r) => r.personId!), a.year, id);
      const lost = await chiefRatings(client, rows.filter((r) => !joined(r)).map((r) => r.personId!), a.year);
      const d = chiefPreparationDelta(rows.map((r) => ({ personId: r.personId!, startYear: r.startYear, endYear: r.endYear, realEndYear: r.realEndYear, joinedInUniverse: joined(r), endedInUniverse: !!r.endedByProposalId })), new Map([...lost, ...brought]), a.year);
      if (d) chiefDelta.set(id, d);
    }
    for (const r of a.races) {
      for (const c of r.cars) {
        const d = c.teamId ? chiefDelta.get(c.teamId) : undefined;
        if (!d) continue;
        const base = c.team.preparation?.value ?? NEUTRAL;
        c.team = { ...c.team, preparation: { value: Math.max(1, Math.min(100, base + d)), basis: "ALTERNATE_HISTORY", seasonFrom: a.year } };
      }
    }
  }
  // Factory programs that entered or withdrew in this universe move the make's ratings.
  const factoryMakes = [...new Set(a.races.flatMap((r) => r.cars.map((c) => c.manufacturerId)).filter((x): x is string => !!x))];
  const factoryRows = factoryMakes.length ? await client.manufacturerChange.findMany({ where: { manufacturerId: { in: factoryMakes }, year: { lte: a.year } }, select: { manufacturerId: true, year: true, move: true } }) : [];
  const makeDelta = new Map<string, Record<string, number>>();
  for (const id of factoryMakes) {
    const d = factoryDeltas(factoryRows.filter((x) => x.manufacturerId === id), a.year);
    if (Object.keys(d).length) makeDelta.set(id, d);
  }
  for (const r of a.races) {
    for (const c of r.cars) {
      const d = c.manufacturerId ? makeDelta.get(c.manufacturerId) : undefined;
      if (!d) continue;
      const make = { ...c.make };
      for (const [k, v] of Object.entries(d)) make[k] = { value: Math.max(1, Math.min(100, (make[k]?.value ?? NEUTRAL) + v)), basis: "ALTERNATE_HISTORY", seasonFrom: a.year };
      c.make = make;
    }
  }
  // Rules in force: engine limits on makes.
  const ruleRows = await client.ruleChange.findMany({ where: { year: { lte: a.year }, OR: [{ endYear: null }, { endYear: { gte: a.year } }] }, select: { kind: true, year: true, endYear: true, manufacturerId: true, title: true } });
  const limited = new Set<string>();
  for (const r of a.races) {
    for (const c of r.cars) {
      if (!c.manufacturerId) continue;
      const d = makeLimitDeltas(ruleRows, c.manufacturerId, a.year);
      if (!Object.keys(d).length) continue;
      const make = { ...c.make };
      for (const [k, v] of Object.entries(d)) make[k] = { value: Math.max(1, Math.min(100, (make[k]?.value ?? NEUTRAL) + v)), basis: "ALTERNATE_HISTORY", seasonFrom: a.year };
      c.make = make;
      limited.add(c.manufacturerId);
    }
  }
  const ruleNotes = ruleRows.filter((r) => r.kind !== "MAKE_LIMIT" || (r.manufacturerId && limited.has(r.manufacturerId))).map((r) => r.title);
  if (ruleNotes.length) a.notes.push(`Rule changes in force in this universe: ${ruleNotes.join("; ")}.`);
  if (makeDelta.size) {
    const names = new Map(a.races.flatMap((r) => r.cars).filter((c) => c.manufacturerId).map((c) => [c.manufacturerId!, c.manufacturerName ?? "a make"]));
    a.notes.push(`Factory programs in this universe: ${[...makeDelta].map(([id, d]) => `${names.get(id)} ${d.strength! > 0 ? "backed by its factory" : "without factory support"}`).join("; ")}.`);
  }
  if (chiefDelta.size) {
    const names = new Map(a.races.flatMap((r) => r.cars).filter((c) => c.teamId).map((c) => [c.teamId!, c.teamName ?? "a team"]));
    a.notes.push(`Crew chief changes in this universe: ${[...chiefDelta].map(([id, d]) => `${names.get(id)} preparation ${d > 0 ? "+" : ""}${d}`).join("; ")}.`);
  }
  if (sponsorDelta.size) {
    const names = new Map(a.races.flatMap((r) => r.cars).filter((c) => c.teamId).map((c) => [c.teamId!, c.teamName ?? "a team"]));
    a.notes.push(`Sponsor changes in this universe: ${[...sponsorDelta].map(([id, d]) => `${names.get(id)} equipment ${d > 0 ? "+" : ""}${d}`).join("; ")}.`);
  }

  const eraRows = await client.simEra.findMany();
  const eras: EraRow[] = eraRows.map((e) => ({ id: e.id, name: e.name, startYear: e.startYear, endYear: e.endYear, settings: eraSettingsSchema.parse(e.settings) }));
  const era = resolveEra(eraForYear(eras, a.year));
  // Parity rules in this universe make equipment count for less.
  const parity = await client.ruleChange.findMany({ where: { kind: "PARITY", year: { lte: a.year } }, select: { kind: true, year: true, endYear: true, manufacturerId: true } });
  if (parity.length) era.equipmentWeight = parityWeight(era.equipmentWeight, parity, a.year);

  const relRows = await client.driverRelationship.findMany({
    where: { decision: "APPROVED", driverAId: { in: personIds }, driverBId: { in: personIds } },
    include: { events: { select: { year: true, tensionDelta: true, respectDelta: true } } },
  });
  const recorded = effectiveRelationships(relRows as unknown as RelationshipRow[], a.year);
  // Approved storylines open in the season, with the drivers of the run they link.
  const storyRows = await client.storyline.findMany({
    where: { decision: "APPROVED", startYear: { lte: a.year }, OR: [{ endYear: null }, { endYear: { gte: a.year } }], links: { some: { personId: { in: personIds } } } },
    select: { id: true, title: true, kind: true, startYear: true, endYear: true, links: { where: { personId: { not: null } }, select: { personId: true } } },
    orderBy: [{ startYear: "asc" }, { title: "asc" }],
  });
  const storylines: SnapStoryline[] = storyRows.map((s) => ({ id: s.id, title: s.title, kind: s.kind, startYear: s.startYear, endYear: s.endYear, personIds: [...new Set(s.links.map((l) => l.personId!).filter((p) => personIds.includes(p)))] }));
  const fromStories = storylineRivalries(storylines, recorded, a.year);
  const relationships = [...recorded, ...fromStories];
  for (const s of storylines) {
    const pairs = fromStories.filter((r) => r.storylineId === s.id && r.fromId < r.toId);
    if (pairs.length) a.notes.push(`Rivalry storyline "${s.title}" has no relationship record for ${pairs.length === 1 ? "one pair" : `${pairs.length} pairs`} of its drivers: simulated as a rivalry with unknown intensity, tension and respect (the model's middle values). Add a relationship record to set them.`);
  }

  // Points: the chosen system, else the season's, else the approved plan's.
  let points: SimulationSnapshot["points"] = { driver: null, owner: null, systemName: null };
  // Season plans are for the premier series.
  const plan = !series.premier ? null : await client.seasonPlan.findUnique({ where: { year: a.year }, include: { pointsSystem: true, standings: { where: { position: 1 }, select: { personId: true } } } });
  const toRules = (p: { kind: string; rules: unknown } | null): PointsRules | null => (p ? normalizeRules(p.kind, p.rules) : null);
  if (a.pointsSystemId) {
    const ps = await client.pointsSystem.findUnique({ where: { id: a.pointsSystemId } });
    if (!ps) throw new DomainError("That points system does not exist.");
    points = { driver: toRules(ps), owner: toRules(ps), systemName: ps.name };
  } else if (a.season?.driverPointsSystem) {
    points = { driver: toRules(a.season.driverPointsSystem), owner: toRules(a.season.ownerPointsSystem ?? a.season.driverPointsSystem), systemName: a.season.driverPointsSystem.name };
  } else if (plan?.pointsSystem) {
    points = { driver: toRules(plan.pointsSystem), owner: toRules(plan.pointsSystem), systemName: plan.pointsSystem.name };
  }

  // Safety: the measures this universe has adopted, and those awaiting a decision.
  const measures = await client.safetyMeasure.findMany({ orderBy: [{ year: "asc" }, { key: "asc" }], select: { key: true, name: true, year: true, factor: true } });
  const pendingSafety = await client.consequenceProposal.findMany({ where: { kind: "SAFETY_MEASURE", status: { in: ["PROPOSED", "DEFERRED", "RESEARCH_REQUESTED"] } }, select: { payload: true } });
  const inForce = measures.filter((m) => m.year <= a.year);
  if (inForce.length) a.notes.push(`Safety measures in force: ${inForce.map((m) => `${m.name} (${m.year})`).join("; ")}.`);

  const people: SimulationSnapshot["people"] = {};
  const ps = await client.person.findMany({ where: { id: { in: personIds } }, select: { id: true, slug: true, firstName: true, lastName: true, suffix: true } });
  for (const p of ps) people[p.id] = { name: displayName(p), slug: p.slug };

  return {
    type: a.type,
    year: a.year,
    seed: a.seed,
    modelVersion: MODEL_VERSION,
    era,
    points,
    races: a.races.map((r) => ({ config: r.config, cars: r.cars })),
    relationships,
    plannedChampionId: plan?.status === "APPROVED" ? (plan.standings[0]?.personId ?? null) : null,
    people,
    universeDate: a.universe.currentDate.toISOString().slice(0, 10),
    notes: a.notes,
    storylines,
    safety: measures,
    safetyPending: pendingSafety.map((p) => (p.payload as { key?: string } | null)?.key).filter((k): k is string => !!k),
  };
}
