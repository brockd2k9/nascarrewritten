import "server-only";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { displayName } from "@/lib/format";
import { analyzeDocument, checksJson } from "@/editorial/analyze";
import type { GeneratedDoc, RelationInput } from "@/editorial/sim-news";
import type { Actor } from "./audit";
import { docInput, writeDocument } from "./sim-news";

/**
 * News for approved universe developments that are not race results: a
 * safety rule adopted after a fatal accident, and a driver's retirement.
 * Written by the built-in writer from the approved proposal and the archive,
 * published when it passes the fact check (else kept as a draft). Never
 * motives or feelings.
 */
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const SMALL = new Set(["a", "an", "and", "at", "for", "of", "on", "the", "to"]);
const headline = (s: string) => s.split(" ").map((w, i) => (i > 0 && SMALL.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");

async function lastRaceOf(year: number) {
  return db.race.findFirst({ where: { season: { year, series: { isPremier: true } }, date: { not: null } }, orderBy: { date: "desc" }, select: { date: true } });
}

export async function proposalArticle(proposalId: string): Promise<GeneratedDoc | null> {
  const p = await db.consequenceProposal.findUnique({ where: { id: proposalId } });
  if (!p || p.status !== "APPROVED") return null;
  const payload = (p.payload ?? {}) as Record<string, unknown>;

  if (p.kind === "SAFETY_MEASURE") {
    const m = await db.safetyMeasure.findUnique({ where: { proposalId: p.id } });
    if (!m) return null;
    const [person, race] = await Promise.all([
      m.personId ? db.person.findUnique({ where: { id: m.personId }, select: { id: true, firstName: true, lastName: true, suffix: true } }) : null,
      m.raceId ? db.race.findUnique({ where: { id: m.raceId }, select: { id: true, name: true, date: true, datePrecision: true, seasonId: true, trackId: true, track: { select: { name: true } } } }) : null,
    ]);
    const where = race ? `${race.name === race.track.name ? `at ${race.track.name}` : `in the ${race.name} at ${race.track.name}`}${race.date ? `${race.datePrecision === "DAY" ? " on" : " in"} ${formatPartialDate(race.date, race.datePrecision)}` : ""}` : null;
    const relations: RelationInput[] = [...(person ? [{ personId: person.id }] : []), ...(race ? [{ raceId: race.id }, { seasonId: race.seasonId }, { trackId: race.trackId }] : [])];
    // Dated at the start of the season it takes effect (the article speaks of that season).
    const date = `${m.year}-01-01`;
    const season = await db.season.findFirst({ where: { year: m.year, series: { isPremier: true } }, select: { id: true } });
    if (season) relations.push({ seasonId: season.id });
    return {
      key: `rule:${m.key}`,
      kind: "ARTICLE",
      title: `${headline(m.name)} From ${m.year}`,
      subtitle: "Safety rules",
      category: "RULE_CHANGE",
      tags: ["safety"],
      date,
      slugHint: `${m.year}-${m.key}`,
      raceId: null,
      seasonId: null,
      relations,
      sections: {
        body: [
          `${m.description.replace(/\.$/, "")}, from the start of the ${m.year} season.`,
          person ? `The rule follows the death of ${displayName(person)}, who was fatally injured in a crash${where ? ` ${where}` : ""}.` : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    };
  }

  if (p.kind === "DRIVER_RETIREMENT" && payload.lineup === "RETIRE" && typeof payload.driverId === "string") {
    const person = await db.person.findUnique({ where: { id: payload.driverId }, select: { id: true, slug: true, firstName: true, lastName: true, suffix: true, retiredAfterYear: true } });
    if (!person?.retiredAfterYear) return null;
    const year = person.retiredAfterYear;
    const name = displayName(person);
    const last = await lastRaceOf(year);
    const complete = (await db.season.findMany({ where: { status: "COMPLETE" }, select: { id: true } })).map((x) => x.id);
    const champs = await db.standingsRow.count({ where: { driverId: person.id, championship: "DRIVER", isFinal: true, position: 1, seasonId: { in: complete } } });
    return {
      key: `retire:${person.id}`,
      kind: "ARTICLE",
      title: `${name} Retires`,
      subtitle: `After the ${year} season`,
      category: "DRIVER_NEWS",
      tags: ["retirement"],
      date: last?.date ? isoDay(last.date) : null,
      slugHint: `${year}-${person.slug}-retires`,
      raceId: null,
      seasonId: null,
      relations: [{ personId: person.id }],
      sections: {
        body: [
          `${name} has retired from premier-series racing after the ${year} season.`,
          `${name} made {{starts driver:${person.slug}}} premier-series starts and won {{wins driver:${person.slug}}} races${champs ? `, with ${champs === 1 ? "a championship" : `${champs} championships`}` : ""}.`,
        ].join("\n\n"),
      },
    };
  }
  if (p.kind === "RULE_CHANGE" && typeof payload.lineup === "string" && payload.lineup.startsWith("RULE_")) {
    const season = Number(payload.season);
    if (!Number.isInteger(season)) return null;
    const seasonRow = await db.season.findFirst({ where: { year: season, series: { isPremier: true } }, select: { id: true } });
    const base = { kind: "ARTICLE" as const, subtitle: `For the ${season} season`, category: "RULE_CHANGE" as const, date: `${season}-01-01`, raceId: null, seasonId: null, tags: ["rules"] };
    if (payload.lineup === "RULE_MAKE_LIMIT") {
      const make = await db.manufacturer.findUnique({ where: { id: String(payload.manufacturerId) }, select: { id: true, slug: true, name: true } });
      if (!make) return null;
      return { ...base, key: `rule:limit:${make.id}:${season}`, title: `New Engine Rules Rein In ${make.name}`, slugHint: `${season}-engine-rules-${make.slug}`, relations: [{ manufacturerId: make.id }, ...(seasonRow ? [{ seasonId: seasonRow.id }] : [])], sections: { body: ((won) => `New engine rules for the ${season} season limit ${make.name}'s cars${won ? ` after the make won ${won} in ${season - 1}` : ""}.`)(p.whatHappened.match(/won (\d+ of \d+ races)/)?.[1]) } };
    }
    if (payload.lineup === "RULE_PARITY") {
      return { ...base, key: `rule:parity:${season}`, title: "New Rules Aim To Close The Field", slugHint: `${season}-parity-rules`, relations: seasonRow ? [{ seasonId: seasonRow.id }] : [], sections: { body: `New rules from the ${season} season limit what teams may change on their cars, to bring the field closer together.` } };
    }
    const ps = await db.pointsSystem.findUnique({ where: { id: String(payload.pointsSystemId) }, select: { name: true } });
    if (!ps) return null;
    return { ...base, key: `rule:points:${season}`, title: "A New Points System", slugHint: `${season}-points-system`, relations: seasonRow ? [{ seasonId: seasonRow.id }] : [], sections: { body: `From the ${season} season, the championship is scored under the ${ps.name}.` } };
  }
  if (p.kind === "CREW_CHIEF_CHANGE" && payload.lineup === "CREW_CHIEF_MOVE") {
    const season = Number(payload.season);
    const [person, from, to] = await Promise.all([
      db.person.findUnique({ where: { id: String(payload.personId) }, select: { id: true, slug: true, firstName: true, lastName: true, suffix: true } }),
      payload.fromTeamId ? db.team.findUnique({ where: { id: String(payload.fromTeamId) }, select: { id: true, name: true } }) : null,
      payload.toTeamId ? db.team.findUnique({ where: { id: String(payload.toTeamId) }, select: { id: true, name: true } }) : null,
    ]);
    if (!person || !Number.isInteger(season) || (!from && !to)) return null;
    const name = displayName(person);
    const title = from && to ? `${name} Moves To ${to.name}` : to ? `${name} Joins ${to.name}` : `${name} Leaves ${from!.name}`;
    const body = from && to
      ? `${name} leaves ${from.name} after the ${season - 1} season and will be ${to.name}'s crew chief in ${season}.`
      : to
        ? `${name} will be ${to.name}'s crew chief in the ${season} season.`
        : `${name} is no longer ${from!.name}'s crew chief after the ${season - 1} season.`;
    return {
      kind: "ARTICLE" as const,
      subtitle: `Crew chiefs for ${season}`,
      category: "TEAM_NEWS" as const,
      date: `${season}-01-01`,
      raceId: null,
      seasonId: null,
      key: `chief:${person.id}:${season}`,
      title,
      tags: ["crew-chief"],
      slugHint: `${season}-${person.slug}-crew-chief`,
      relations: [{ personId: person.id }, ...[from, to].filter((t): t is { id: string; name: string } => !!t).map((t) => ({ teamId: t.id }))],
      sections: { body },
    };
  }
  if (p.kind === "TRACK_CHANGE" && (payload.lineup === "TRACK_JOIN" || payload.lineup === "TRACK_LEAVE")) {
    const season = Number(payload.season);
    const track = await db.track.findUnique({ where: { id: String(payload.trackId) }, select: { id: true, slug: true, name: true } });
    if (!track || !Number.isInteger(season)) return null;
    const seasonRow = await db.season.findFirst({ where: { year: season, series: { isPremier: true } }, select: { id: true } });
    const joins = payload.lineup === "TRACK_JOIN";
    return {
      kind: "ARTICLE" as const,
      subtitle: `The ${season} schedule`,
      category: "TRACK_NEWS" as const,
      date: `${season}-01-01`,
      raceId: null,
      seasonId: null,
      key: `track:${track.id}:${season}:${joins ? "join" : "leave"}`,
      title: joins ? `${track.name} Joins The Schedule` : `${track.name} Off The Schedule`,
      tags: ["schedule"],
      slugHint: `${season}-${track.slug}-${joins ? "joins" : "leaves"}`,
      relations: [{ trackId: track.id }, ...(seasonRow ? [{ seasonId: seasonRow.id }] : [])],
      sections: {
        body: joins
          ? `${track.name} will hold a race in the ${season} season: the ${String(payload.name)}${payload.laps ? `, ${payload.laps} laps` : ""}.`
          : `${track.name} will not hold a race in the ${season} season.`,
      },
    };
  }
  if (p.kind === "MANUFACTURER_CHANGE" && payload.lineup === "TEAM_MAKE_SWITCH") {
    const season = Number(payload.season);
    const [team, to, from] = await Promise.all([
      db.team.findUnique({ where: { id: String(payload.teamId) }, select: { id: true, slug: true, name: true } }),
      db.manufacturer.findUnique({ where: { id: String(payload.toManufacturerId) }, select: { id: true, name: true } }),
      payload.fromManufacturerId ? db.manufacturer.findUnique({ where: { id: String(payload.fromManufacturerId) }, select: { id: true, name: true } }) : null,
    ]);
    if (!team || !to || !Number.isInteger(season)) return null;
    return {
      kind: "ARTICLE" as const,
      subtitle: `Makes for ${season}`,
      category: "MANUFACTURER_NEWS" as const,
      date: `${season}-01-01`,
      raceId: null,
      seasonId: null,
      key: `switch:${team.id}:${season}`,
      title: `${team.name} Switches To ${to.name}`,
      tags: ["manufacturers"],
      slugHint: `${season}-${team.slug}-switches-make`,
      relations: [{ teamId: team.id }, { manufacturerId: to.id }, ...(from ? [{ manufacturerId: from.id }] : [])],
      sections: { body: `${team.name} will run ${to.name}s in the ${season} season${from ? `, after racing ${from.name}s` : ""}.` },
    };
  }
  if (p.kind === "MANUFACTURER_CHANGE" && (payload.lineup === "MAKE_ENTER" || payload.lineup === "MAKE_WITHDRAW")) {
    const season = Number(payload.season);
    const make = await db.manufacturer.findUnique({ where: { id: String(payload.manufacturerId) }, select: { id: true, slug: true, name: true } });
    const team = payload.teamId ? await db.team.findUnique({ where: { id: String(payload.teamId) }, select: { id: true, name: true } }) : null;
    if (!make || !Number.isInteger(season)) return null;
    const seasonRow = await db.season.findFirst({ where: { year: season - 1, series: { isPremier: true } }, select: { id: true } });
    const enters = payload.lineup === "MAKE_ENTER";
    return {
      kind: "ARTICLE" as const,
      subtitle: `After the ${season - 1} season`,
      category: "MANUFACTURER_NEWS" as const,
      date: `${season}-01-01`,
      raceId: null,
      seasonId: null,
      key: `factory:${make.id}:${season}:${enters ? "enter" : "withdraw"}`,
      title: enters ? (team ? `${make.name} Enters With ${team.name}` : `${make.name} Backs Its Racers`) : `${make.name} Withdraws Factory Support`,
      tags: ["manufacturers"],
      slugHint: `${season}-${make.slug}-${enters ? "enters" : "withdraws"}`,
      relations: [{ manufacturerId: make.id }, ...(team ? [{ teamId: team.id }] : []), ...(seasonRow ? [{ seasonId: seasonRow.id }] : [])],
      sections: {
        body: enters
          ? team
            ? `${make.name} will back ${team.name} from the ${season} season, and the team's cars will be ${make.name}s.`
            : `${make.name} will give factory backing to its racers from the ${season} season.`
          : `${make.name} has ended its factory support after the ${season - 1} season. Its cars may still be raced by their owners.`,
      },
    };
  }
  if (p.kind === "SPONSORSHIP" && (payload.lineup === "SPONSOR_JOIN" || payload.lineup === "SPONSOR_LEAVE")) {
    const season = Number(payload.season);
    const [team, sp] = await Promise.all([
      db.team.findUnique({ where: { id: String(payload.teamId) }, select: { id: true, name: true } }),
      db.sponsor.findUnique({ where: { id: String(payload.sponsorId) }, select: { name: true, slug: true } }),
    ]);
    if (!team || !sp || !Number.isInteger(season)) return null;
    const seasonRow = await db.season.findFirst({ where: { year: season - 1, series: { isPremier: true } }, select: { id: true } });
    const joins = payload.lineup === "SPONSOR_JOIN";
    return {
      kind: "ARTICLE" as const,
      subtitle: `After the ${season - 1} season`,
      category: "TEAM_NEWS" as const,
      date: `${season}-01-01`,
      raceId: null,
      seasonId: null,
      key: `sponsor:${team.id}:${sp.slug}:${season}:${joins ? "join" : "leave"}`,
      title: joins ? `${sp.name} To Sponsor ${team.name}` : `${sp.name} Leaves ${team.name}`,
      tags: ["sponsorship"],
      slugHint: `${season}-${sp.slug}-${joins ? "joins" : "leaves"}-${team.name}`,
      relations: [{ teamId: team.id }, ...(seasonRow ? [{ seasonId: seasonRow.id }] : [])],
      sections: {
        body: joins
          ? `${sp.name} will sponsor ${team.name} from the ${season} season.`
          : `${sp.name} will no longer sponsor ${team.name}. Its backing of the team ended with the ${season - 1} season.`,
      },
    };
  }
  if ((p.kind === "TEAM_SALE" && payload.lineup === "SELL") || (p.kind === "TEAM_CLOSURE" && payload.lineup === "CLOSE")) {
    const team = await db.team.findUnique({ where: { id: String(payload.teamId) }, select: { id: true, name: true, closedAfterYear: true } });
    const season = Number(payload.season);
    if (!team || !Number.isInteger(season)) return null;
    const owners = await db.teamOwnership.findMany({
      where: { teamId: team.id, endDate: new Date(Date.UTC(season - 1, 11, 31)) },
      select: { person: { select: { id: true, firstName: true, lastName: true, suffix: true } } },
    });
    const sellers = owners.map((o) => displayName(o.person));
    const who = sellers.length ? sellers.join(" and ") : null;
    const seasonRow = await db.season.findFirst({ where: { year: season - 1, series: { isPremier: true } }, select: { id: true } });
    const base = { kind: "ARTICLE" as const, subtitle: `After the ${season - 1} season`, category: "TEAM_NEWS" as const, date: `${season}-01-01`, raceId: null, seasonId: null };
    if (p.kind === "TEAM_SALE") {
      const buyer = await db.person.findUnique({ where: { id: String(payload.buyerId) }, select: { id: true, slug: true, firstName: true, lastName: true, suffix: true } });
      if (!buyer) return null;
      return {
        ...base,
        key: `sale:${team.id}:${season}`,
        title: `${displayName(buyer)} Buys ${team.name}`,
        tags: ["ownership"],
        slugHint: `${season - 1}-${buyer.slug}-buys-${team.name}`,
        relations: [{ teamId: team.id }, { personId: buyer.id }, ...owners.map((o) => ({ personId: o.person.id })), ...(seasonRow ? [{ seasonId: seasonRow.id }] : [])],
        sections: { body: [`${displayName(buyer)} has bought ${team.name}${who ? ` from ${who}` : ""}, and will run the team from the ${season} season.`].join("\n\n") },
      };
    }
    return {
      ...base,
      key: `close:${team.id}:${season}`,
      title: `${team.name} Closes`,
      tags: ["ownership"],
      slugHint: `${season - 1}-${team.name}-closes`,
      relations: [{ teamId: team.id }, ...owners.map((o) => ({ personId: o.person.id })), ...(seasonRow ? [{ seasonId: seasonRow.id }] : [])],
      sections: { body: [`${team.name}${who ? `, owned by ${who},` : ""} has closed after the ${season - 1} season and will not enter the ${season} season.`].join("\n\n") },
    };
  }
  return null;
}

/** Write and publish the article an approved proposal calls for, if any; never fails the approval. */
export async function publishProposalNewsSafely(actor: Actor, proposalId: string) {
  try {
    const d = await proposalArticle(proposalId);
    if (!d) return null;
    const a = await analyzeDocument(db, docInput(d));
    const ok = !a.check.issues.some((i) => i.level === "error");
    await writeDocument(actor, { proposalId }, d, ok, checksJson(a.check), a.snapshot);
    return ok ? "published" : "draft";
  } catch (e) {
    console.error("Proposal article", proposalId, e);
    return null;
  }
}
