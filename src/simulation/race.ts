import { NEUTRAL, type ResolvedRating } from "./attributes";
import { relationshipFactor, type EffectiveRelationship } from "./relationships";
import { createRng, type Rng } from "./rng";
import type { CarResult, EventClass, RaceSimInput, RaceSimResult, SimCar, SimEvent } from "./types";

/**
 * The individual-race simulator (model sim-1). Pure and deterministic: the
 * same seed, model version and inputs give the same race.
 *
 * Stages: qualifying → starting grid → lap-by-lap progression (pace, tire
 * wear, pit stops, passing, mechanical failures, driver errors, contact,
 * cautions and restarts, weather) → laps completed, lap leaders, finishing
 * order and statuses. Points are added afterwards by the archive's own
 * points engine (points.ts); this file never scores anything.
 *
 * Time is measured in "laps": an ordinary lap takes 1.0. Race times are an
 * internal device, never reported as speeds or historical lap times. Time
 * trials report a simulated speed only when the race has a reference pole
 * speed (race.referenceSpeed): the fastest car runs it, and every other car
 * is slower by its simulated qualifying gap.
 */

/** Qualifying speed lost per unit of qualifying score behind the fastest car (score ≈ −1…+1 around an average car). */
const QUALIFYING_SPEED_SPREAD = 0.05;

/** Day-form gaps (era.fieldGaps): weight of rated pace against luck, how unevenly cars fall back, and the most a car can lose per lap. */
const GAP_PACE = 40;
/** Most the rated pace may vary (standard deviation) against luck's 1, so widely spread ratings still leave gaps at the front. */
const GAP_PACE_SD = 1.5;
const GAP_CURVE = 0.6;
const GAP_MAX = 0.4;

/** Rating → −1…+1 around the neutral value. */
const f = (v: number) => (v - NEUTRAL) / NEUTRAL;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

interface CarState {
  car: SimCar;
  /** Fatally injured in a crash (simulated). */
  fatal?: boolean;
  r: (group: "driver" | "team" | "make", key: string) => number;
  pace: number;
  sd: number;
  reliability: number;
  conservation: number;
  aggression: number;
  passing: number;
  defense: number;
  composure: number;
  consistency: number;
  risk: number;
  sportsmanship: number;
  unknown: string[];
  // race state
  T: number;
  tireLaps: number;
  running: boolean;
  retiredLap: number | null;
  lapsAtRetirement: number | null;
  status: string;
  statusCategory: CarResult["statusCategory"];
  lapsLed: number;
  gridIndex: number | null;
  qualifyingPosition: number | null;
  qualifyingSpeedMph: number | null;
  damage: number;
  /** Share of a lap lost every lap on the day (era.fieldGaps; 0 = off). */
  dayLoss: number;
}

const MECHANICAL: readonly { item: { type: string; status: string }; weight: number }[] = [
  { item: { type: "ENGINE_FAILURE", status: "Engine" }, weight: 34 },
  { item: { type: "OVERHEATING", status: "Overheating" }, weight: 10 },
  { item: { type: "TRANSMISSION", status: "Transmission" }, weight: 9 },
  { item: { type: "REAR_END", status: "Rear end" }, weight: 9 },
  { item: { type: "SUSPENSION", status: "Suspension" }, weight: 9 },
  { item: { type: "IGNITION", status: "Ignition" }, weight: 6 },
  { item: { type: "FUEL_SYSTEM", status: "Fuel system" }, weight: 6 },
  { item: { type: "OIL_LEAK", status: "Oil leak" }, weight: 6 },
  { item: { type: "BRAKES", status: "Brakes" }, weight: 5 },
  { item: { type: "WHEEL", status: "Wheel" }, weight: 6 },
];

export function simulateRace(input: RaceSimInput): RaceSimResult {
  const { race, era } = input;
  const rng = createRng(`${input.seed}|${input.modelVersion}|${race.key}`);
  const assumptions: string[] = [];
  const events: SimEvent[] = [];
  let seq = 0;
  const addEvent = (lap: number, type: string, classification: EventClass, cars: CarState[], description: string, context: Record<string, unknown> = {}, effects: Record<string, unknown> = {}) => {
    events.push({
      seq: seq++,
      lap,
      type,
      classification,
      carKeys: cars.map((c) => c.car.key),
      personIds: cars.map((c) => c.car.personId).filter((x): x is string => !!x),
      description,
      context,
      effects,
      confidence: "SIMULATED",
    });
  };

  // ── Track and conditions ────────────────────────────────────────────
  const trackVal = (key: string) => {
    const v = race.track[key];
    if (!v) {
      assumptions.push(`Track ${key} unknown for ${race.trackName}${race.layoutName ? ` (${race.layoutName})` : ""}: neutral value ${NEUTRAL} used.`);
      return NEUTRAL;
    }
    return v.value;
  };
  const passDiff = trackVal("passingDifficulty") / 100;
  const roughness = trackVal("roughness") / 100;
  const stress = trackVal("mechanicalStress") / 100;
  const width = trackVal("width") / 100;
  const weatherSens = trackVal("weatherSensitivity") / 100;
  if (race.surface === "UNKNOWN") assumptions.push("Track surface unknown: no surface-experience adjustment applied.");
  if (race.lengthMiles == null) assumptions.push("Layout length unknown: mechanical wear is applied per lap at the rate of a one-mile track.");
  const length = race.lengthMiles ?? 1;
  const c = race.conditions;
  if (c.precipitation == null) assumptions.push("Precipitation unknown: the race is simulated dry. This is a simulation assumption, not a weather record.");
  if (c.temperatureF == null) assumptions.push("Temperature unknown: no heat effect on reliability.");
  if (c.trackCondition == null) assumptions.push("Track condition unknown: treated as ordinary for the surface.");
  if (c.visibility == null) assumptions.push("Visibility unknown: treated as good.");
  for (const k of era.assumed) assumptions.push(`Era setting "${k}" not established for ${race.year}${era.eraName ? ` (${era.eraName})` : " (no era configured)"}: model default used.`);
  const wet = c.precipitation === "HEAVY" ? 3 : c.precipitation === "LIGHT" ? 1.8 : c.trackCondition === "WET" ? 1.8 : c.trackCondition === "DAMP" ? 1.3 : 1;
  const wetFactor = 1 + (wet - 1) * (0.5 + weatherSens);
  const visFactor = c.visibility === "POOR" ? 1.4 : c.visibility === "REDUCED" ? 1.15 : c.trackCondition === "DUSTY" ? 1.15 : 1;
  const heat = c.temperatureF != null && c.temperatureF >= 90 ? 1 + (c.temperatureF - 85) / 50 : 1;

  // ── Car factors ─────────────────────────────────────────────────────
  const w = era.equipmentWeight / 100;
  const spread = 0.006 + 0.03 * (era.fieldSpread / 100);
  const carry = input.carry;
  const states: CarState[] = input.cars.map((car) => {
    const unknown: string[] = [];
    const r = (group: "driver" | "team" | "make", key: string) => {
      const src: Record<string, ResolvedRating> = group === "driver" ? car.driver : group === "team" ? car.team : car.make;
      const v = src[key];
      if (!v) {
        unknown.push(`${group}.${key}`);
        return NEUTRAL;
      }
      return v.value;
    };
    const conf = clamp((r("driver", "confidence") + (car.personId ? (carry?.confidence[car.personId] ?? 0) : 0)), 1, 100);
    let surfaceExp = 0;
    if (race.surface === "DIRT" || race.surface === "SAND") surfaceExp = f(r("driver", "dirtExperience"));
    else if (race.surface === "PAVED" || race.surface === "ROAD") surfaceExp = f(r("driver", "pavedExperience"));
    const driverPace =
      0.55 * f(r("driver", "rawSpeed")) +
      0.2 * f(r("driver", "racecraft")) +
      0.08 * f(r("driver", "adaptability")) +
      0.07 * f(r("driver", "careerExperience")) +
      0.05 * surfaceExp +
      0.05 * f(conf);
    const carPace = 0.55 * f(r("team", "equipment")) + 0.15 * f(r("team", "preparation")) + 0.2 * f(r("make", "enginePerformance")) + 0.1 * f(r("make", "strength"));
    const pace = (1 - w) * driverPace + w * carPace;
    const consistency = r("driver", "consistency") / 100;
    const reliability = (r("team", "reliability") * 0.5 + r("team", "preparation") * 0.2 + r("make", "reliability") * 0.3) / 100;
    const pressure = car.personId ? (carry?.pressure[car.personId] ?? 0) : 0;
    return {
      car,
      r,
      pace,
      sd: 0.0015 + 0.004 * (1 - consistency) + 0.001 * (1 - r("driver", "adaptability") / 100) * (wet - 1),
      reliability,
      conservation: r("driver", "conservation") / 100,
      aggression: clamp(r("driver", "aggression") / 100 + 0.08 * pressure, 0.01, 1),
      passing: r("driver", "passing") / 100,
      defense: r("driver", "defense") / 100,
      composure: clamp(r("driver", "composure") / 100 - 0.05 * pressure, 0.01, 1),
      consistency,
      risk: r("driver", "riskTolerance") / 100,
      sportsmanship: r("driver", "sportsmanship") / 100,
      unknown,
      T: 0,
      tireLaps: 0,
      running: true,
      retiredLap: null,
      lapsAtRetirement: null,
      status: "Running",
      statusCategory: "RUNNING",
      lapsLed: 0,
      gridIndex: null,
      qualifyingPosition: null,
      qualifyingSpeedMph: null,
      damage: 0,
      dayLoss: 0,
    };
  });
  const totalUnknown = states.reduce((s, st) => s + st.unknown.length, 0);
  if (totalUnknown) {
    const carsWith = states.filter((s) => s.unknown.length).length;
    assumptions.push(`${totalUnknown} driver, team or make ratings unknown across ${carsWith} of ${states.length} cars: neutral value ${NEUTRAL} used for each (listed per car in the report).`);
  }

  // ── Relationships in force ──────────────────────────────────────────
  const relBy = new Map<string, EffectiveRelationship>();
  for (const rel of input.relationships) relBy.set(`${rel.fromId}>${rel.toId}`, rel);
  const relOf = (a: CarState, b: CarState) => (a.car.personId && b.car.personId ? relBy.get(`${a.car.personId}>${b.car.personId}`) : undefined);

  // ── Qualifying and the starting grid ───────────────────────────────
  const qrng = rng.fork("qualifying");
  let order: CarState[];
  let poleMethod: RaceSimResult["poleMethod"] = "QUALIFYING";
  if (era.qualifyingFormat === "TIME_TRIAL") {
    const scored = states.map((s) => ({ s, q: s.pace + 0.35 * f(s.r("driver", "qualifying")) + qrng.normal() * (0.12 + 0.2 * (1 - s.consistency)) }));
    scored.sort((a, b) => b.q - a.q || a.s.car.key.localeCompare(b.s.car.key));
    order = scored.map((x) => x.s);
    order.forEach((s, i) => (s.qualifyingPosition = i + 1));
    const ref = race.referenceSpeed ?? null;
    if (ref) {
      const best = scored[0]!.q;
      for (const { s, q } of scored) s.qualifyingSpeedMph = Number((ref.mph * (1 - QUALIFYING_SPEED_SPREAD * (best - q))).toFixed(3));
      assumptions.push(`Qualifying speeds are simulated: the fastest car runs the reference pole speed of ${ref.mph.toFixed(3)} mph (${ref.source}), and each other car is slower by its simulated time-trial gap.`);
    } else {
      assumptions.push("No reference speed for this track: qualifying speeds are not shown (give one on the race form).");
    }
  } else if (era.qualifyingFormat === "DRAW") {
    poleMethod = "DRAW";
    order = [...states];
    for (let i = order.length - 1; i > 0; i--) {
      const j = qrng.int(0, i);
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
  } else if (era.qualifyingFormat === "POINTS" && carry?.pointsOrder.length) {
    poleMethod = "POINTS";
    const rank = new Map(carry.pointsOrder.map((k, i) => [k, i]));
    order = [...states].sort((a, b) => (rank.get(a.car.personId ?? "") ?? 1e6) - (rank.get(b.car.personId ?? "") ?? 1e6) || input.cars.indexOf(a.car) - input.cars.indexOf(b.car));
  } else {
    if (era.qualifyingFormat === "POINTS") assumptions.push("Field set by points, but no points order exists yet: entry order used.");
    poleMethod = "OTHER";
    order = [...states];
  }
  const starters = race.maxStarters != null ? order.slice(0, race.maxStarters) : order;
  const dnq = race.maxStarters != null ? order.slice(race.maxStarters) : [];
  for (const s of dnq) {
    s.running = false;
    s.status = "Did not qualify";
    s.statusCategory = null;
  }
  starters.forEach((s, i) => {
    s.gridIndex = i;
    s.T = i * 0.004;
  });

  // ── How far off the pace each car is on the day ─────────────────────
  // Handling, long stops and small troubles, on top of the ratings: a car in
  // the middle of the field loses fieldGaps % of a lap every lap, the best
  // much less, the worst much more. Its own random stream, so it changes
  // nothing when the era does not set it.
  if (era.fieldGaps) {
    const grng = rng.fork("gaps");
    const mean = starters.reduce((sum, s) => sum + s.pace, 0) / Math.max(1, starters.length);
    const sd = Math.sqrt(starters.reduce((sum, s) => sum + (s.pace - mean) ** 2, 0) / Math.max(1, starters.length));
    const weight = Math.min(GAP_PACE, GAP_PACE_SD / Math.max(sd, 1e-9));
    for (const s of starters) s.dayLoss = Math.min(GAP_MAX, (era.fieldGaps / 100) * Math.exp(-GAP_CURVE * (weight * (s.pace - mean) + grng.normal())));
  }

  // ── Race ────────────────────────────────────────────────────────────
  const lrng = rng.fork("race");
  const laps = race.scheduledLaps;
  let stopLap = laps;
  let shortenedReason: string | null = null;
  if (c.precipitation === "HEAVY" && lrng.chance(0.55 + 0.3 * weatherSens)) {
    stopLap = Math.max(1, Math.floor(laps * (0.5 + 0.45 * lrng.next())));
    shortenedReason = "Rain (simulated)";
  }
  const cautionsOn = era.cautionsUsed;
  let cautionLeft = 0;
  let restartLap = false;
  let cautions = 0;
  let cautionLaps = 0;
  const leaderByLap: string[] = [];
  const wearRate = 0.00003 * (era.tireWear / 50) * (0.6 + 0.8 * roughness);
  const pitThreshold = Math.round(40 + 120 * (1 - era.tireWear / 100));
  const h0 = (0.0009 * (era.mechanicalFailureRate / 50) * length * (0.6 + 0.8 * stress) * heat);
  const pitLoss = era.pitStopLapFraction;

  const running = () => starters.filter((s) => s.running);
  const posOrder = () => running().sort((a, b) => a.T - b.T || a.gridIndex! - b.gridIndex!);
  const lapsDown = (s: CarState, leaderT: number) => Math.max(0, Math.floor(s.T - leaderT + 1e-9));

  const retire = (s: CarState, lap: number, status: string, category: CarResult["statusCategory"]) => {
    const lead = posOrder()[0];
    // Never fewer laps than the car led (a long repair can put a leader many laps down).
    s.lapsAtRetirement = Math.max(s.lapsLed, 0, lap - 1 - (lead ? lapsDown(s, lead.T) : 0));
    s.running = false;
    s.retiredLap = lap;
    s.status = status;
    s.statusCategory = category;
  };
  // A crash that ends a driver's day is, very rarely, fatal. A separate random
  // stream, so the rest of the race is the same with or without it.
  const frng = rng.fork("injury");
  const safety = input.safetyFactor ?? 1;
  const fatalP = fatalAccidentChance(race.year, era.crashSeverity, race.lengthMiles, safety);
  const fatalCheck = (lap: number, victims: CarState[], cause: string) => {
    for (const v of victims) {
      if (!frng.chance(fatalP)) continue;
      v.fatal = true;
      v.status = "Fatal accident";
      addEvent(lap, "FATALITY", "SAFETY", [v], `${v.car.driverName} was fatally injured in the ${cause} on lap ${lap}.`, { chance: Number(fatalP.toFixed(5)), safetyFactor: Number(safety.toFixed(4)), note: "Simulated. More likely in earlier eras, at faster tracks, and before safety measures were adopted." }, { fatal: v.car.key });
    }
  };
  const throwCaution = (lap: number, reason: string, cars: CarState[]) => {
    if (!cautionsOn || cautionLeft > 0) return false;
    cautions++;
    cautionLeft = Math.max(1, era.cautionLaps + lrng.int(-1, 1));
    // The field closes up behind the leader; laps down are kept.
    const ord = posOrder();
    const leadT = ord[0]?.T ?? 0;
    let k = 0;
    for (const s of ord) {
      const down = lapsDown(s, leadT);
      s.T = leadT + down + 0.002 * k++;
      s.tireLaps = 0; // everyone may pit under caution
    }
    addEvent(lap, "CAUTION", "CAUTION", cars, `Caution: ${reason}.`, { reason }, { laps: cautionLeft, fieldClosedUp: true });
    return true;
  };

  for (let lap = 1; lap <= stopLap; lap++) {
    const ord = posOrder();
    if (!ord.length) break;
    const prevPos = new Map(ord.map((s, i) => [s, i]));
    const prevT = new Map(ord.map((s) => [s, s.T]));
    const late = lap > laps * 0.85;

    if (cautionLeft > 0) {
      for (const s of ord) s.T += 1.25;
      cautionLeft--;
      cautionLaps++;
      if (cautionLeft === 0) {
        restartLap = true;
        addEvent(lap, "RESTART", "RESTART", [], "The field is restarted.", {}, {});
      }
    } else {
      // Green-flag lap.
      for (const s of ord) {
        const wear = wearRate * s.tireLaps * (1.3 - 0.6 * s.conservation);
        let t = 1 - spread * s.pace + wear + s.damage + s.dayLoss + lrng.normal() * s.sd;
        if (restartLap) t += 0.002 * (prevPos.get(s) ?? 0);
        s.tireLaps++;
        if (s.tireLaps > pitThreshold && lap < stopLap - 5) {
          t += pitLoss * (1.15 - 0.3 * (s.r("team", "preparation") / 100));
          s.tireLaps = 0;
        }
        s.T += t;
      }
      // Passing: adjacent battles on the same lap.
      for (let i = 1; i < ord.length; i++) {
        if (cautionLeft > 0) break;
        const ahead = ord[i - 1]!;
        const behind = ord[i]!;
        if (!ahead.running || !behind.running) continue;
        const wasClose = prevT.get(behind)! - prevT.get(ahead)! < 0.02;
        if (!wasClose || behind.T >= ahead.T) continue;
        const rel = relOf(behind, ahead);
        const rf = relationshipFactor(rel);
        const press = behind.aggression * rf.aggression;
        const p = clamp(0.35 + 0.45 * (behind.passing - ahead.defense) - 0.45 * (passDiff - 0.5) + 0.25 * (press - 0.5) + 0.1 * (width - 0.5), 0.04, 0.95);
        const success = lrng.chance(p);
        if (!success) behind.T = ahead.T + 0.0015;
        // Contact risk in a close battle (more on restarts, narrow, rough or wet tracks).
        const pContact =
          0.0035 *
          (0.4 + press) *
          (1.4 - 0.6 * behind.sportsmanship) *
          (0.7 + 0.6 * behind.risk) *
          (1.3 - 0.5 * ahead.defense) *
          (0.8 + 0.4 * (1 - width)) *
          (0.85 + 0.3 * roughness) *
          wetFactor *
          (restartLap ? 2.5 : 1) *
          rf.contact;
        if (lrng.chance(pContact)) contact(lap, behind, ahead, rel, i);
      }
      restartLap = false;
      // Mechanical failures, driver errors.
      for (const s of posOrder()) {
        const hz = h0 * (1.6 - 1.2 * s.reliability) * (1.2 - 0.4 * s.conservation) * (1 + s.damage * 20);
        if (lrng.chance(hz)) {
          const m = lrng.weighted(MECHANICAL);
          const repairable = lrng.chance(0.18);
          const pos = posOrder().indexOf(s) + 1;
          if (repairable) {
            // No more laps in the pits than the race has left.
            const lost = Math.min(2 + lrng.int(0, 12), Math.max(1, laps - lap));
            s.T += lost;
            addEvent(lap, m.type, "MECHANICAL_FAILURE", [s], `${s.car.driverName}: ${m.status.toLowerCase()} trouble, repaired in the pits.`, { position: pos }, { lapsLost: lost, retired: false });
          } else {
            retire(s, lap, m.status, "MECHANICAL");
            addEvent(lap, m.type, "MECHANICAL_FAILURE", [s], `${s.car.driverName} out: ${m.status.toLowerCase()}.`, { position: pos, lapsRun: s.lapsAtRetirement }, { retired: true });
            if (lrng.chance(0.25)) throwCaution(lap, `${m.status.toLowerCase()} failure, car ${s.car.carNumber ?? s.car.driverName}`, [s]);
          }
          continue;
        }
        if (cautionLeft > 0) continue;
        const pErr = 0.00035 * (1.7 - s.consistency) * (0.75 + 0.5 * s.risk) * (0.8 + 0.6 * roughness) * wetFactor * visFactor * (late ? 1.5 - s.composure : 1);
        if (lrng.chance(pErr)) {
          const pos = posOrder().indexOf(s) + 1;
          const crash = lrng.chance(0.25 + 0.3 * (era.crashSeverity / 100));
          if (crash) {
            retire(s, lap, "Accident", "ACCIDENT");
            addEvent(lap, "ACCIDENT", "DRIVER_ERROR", [s], `${s.car.driverName} crashed out (single-car).`, { position: pos, late }, { retired: true });
            fatalCheck(lap, [s], "accident");
            throwCaution(lap, `accident, car ${s.car.carNumber ?? s.car.driverName}`, [s]);
          } else {
            const lost = 0.3 + 0.6 * lrng.next();
            s.T += lost;
            addEvent(lap, "SPIN", "DRIVER_ERROR", [s], `${s.car.driverName} spun and continued.`, { position: pos, late }, { timeLostLaps: Number(lost.toFixed(2)) });
            if (lrng.chance(0.45)) throwCaution(lap, `spin, car ${s.car.carNumber ?? s.car.driverName}`, [s]);
          }
        }
      }
    }
    const lead = posOrder()[0];
    if (lead) {
      lead.lapsLed++;
      leaderByLap.push(lead.car.key);
    }
  }

  function contact(lap: number, attacker: CarState, defender: CarState, rel: EffectiveRelationship | undefined, position: number) {
    const roll = lrng.next();
    const crashP = 0.1 + 0.15 * (era.crashSeverity / 100);
    const context: Record<string, unknown> = {
      position,
      battle: `${attacker.car.driverName} challenging ${defender.car.driverName}`,
      restart: restartLap,
      relationship: rel ? { id: rel.id, type: rel.type, tension: rel.tension, respect: rel.respect } : null,
      note: "Simulated racing incident. The simulator never infers intent.",
    };
    if (roll < crashP) {
      const both = lrng.chance(0.4);
      const victims = both ? [attacker, defender] : [lrng.chance(0.5) ? attacker : defender];
      for (const v of victims) retire(v, lap, "Accident", "ACCIDENT");
      addEvent(lap, "COLLISION", "CONTACT", [attacker, defender], `${attacker.car.driverName} and ${defender.car.driverName} made contact; ${victims.map((v) => v.car.driverName).join(" and ")} out.`, context, { retired: victims.map((v) => v.car.key) });
      fatalCheck(lap, victims, "collision");
      throwCaution(lap, "accident", [attacker, defender]);
    } else if (roll < crashP + 0.35) {
      const spun = lrng.chance(0.6) ? defender : attacker;
      const lost = 0.4 + 0.6 * lrng.next();
      spun.T += lost;
      spun.damage += 0.002 * lrng.next();
      addEvent(lap, "CONTACT_SPIN", "CONTACT", [attacker, defender], `Contact between ${attacker.car.driverName} and ${defender.car.driverName}; ${spun.car.driverName} spun.`, context, { spun: spun.car.key, timeLostLaps: Number(lost.toFixed(2)) });
      if (lrng.chance(0.55)) throwCaution(lap, "spin after contact", [attacker, defender]);
    } else {
      const lost = 0.02 + 0.1 * lrng.next();
      defender.T += lost;
      attacker.T += lost / 2;
      addEvent(lap, "CONTACT", "RACING_INCIDENT", [attacker, defender], `${attacker.car.driverName} and ${defender.car.driverName} touched while racing; both continued.`, context, { timeLostLaps: Number(lost.toFixed(2)) });
    }
  }

  // ── Classification ─────────────────────────────────────────────────
  const actualLaps = Math.min(stopLap, laps);
  if (shortenedReason) addEvent(actualLaps, "RAIN_STOP", "WEATHER", [], `Race stopped by rain after ${actualLaps} of ${laps} laps (simulated).`, { precipitation: c.precipitation }, { actualLaps });
  const leadT = posOrder()[0]?.T ?? 0;
  // Classified by laps completed (a car that retired late can rank ahead of a
  // running car many laps down); then running cars before retired ones, then
  // order on the road or the later retirement.
  const lapsOf = (s: CarState) => Math.max(s.lapsLed, s.running ? actualLaps - lapsDown(s, leadT) : (s.lapsAtRetirement ?? 0));
  const classified: CarState[] = [...starters].sort(
    (a, b) =>
      lapsOf(b) - lapsOf(a) ||
      Number(b.running) - Number(a.running) ||
      (a.running ? a.T - b.T : (b.retiredLap ?? 0) - (a.retiredLap ?? 0)) ||
      a.gridIndex! - b.gridIndex!,
  );
  const resultOf = (s: CarState, finish: number | null): CarResult => ({
    key: s.car.key,
    personId: s.car.personId,
    driverName: s.car.driverName,
    teamId: s.car.teamId,
    teamName: s.car.teamName,
    carNumber: s.car.carNumber,
    manufacturerId: s.car.manufacturerId,
    manufacturerName: s.car.manufacturerName,
    qualifyingPosition: s.qualifyingPosition,
    qualifyingSpeedMph: s.qualifyingSpeedMph,
    startPosition: s.gridIndex != null ? s.gridIndex + 1 : null,
    finishPosition: finish,
    outcome: s.gridIndex == null ? "DID_NOT_QUALIFY" : s.running ? "FINISHED" : "DNF",
    status: s.status,
    statusCategory: s.statusCategory,
    lapsCompleted: s.gridIndex == null ? null : lapsOf(s),
    behindLaps: null,
    behindSeconds: null,
    lapsLed: s.lapsLed,
    retiredLap: s.retiredLap,
    ...(s.fatal ? { fatal: true } : {}),
    driverPoints: null,
    ownerPoints: null,
  });
  const results: CarResult[] = classified.map((s, i) => resultOf(s, i + 1));
  // Laps completed never increase down the order.
  for (let i = 1; i < results.length; i++) {
    const cur = results[i]!;
    const prev = results[i - 1]!;
    if ((cur.lapsCompleted ?? 0) > (prev.lapsCompleted ?? 0)) cur.lapsCompleted = prev.lapsCompleted;
  }
  // Intervals behind the winner: laps down, and seconds on the lead lap when a
  // lap time is known (track length at the reference pole speed) or estimated.
  const knownLap = race.referenceSpeed && race.lengthMiles ? (race.lengthMiles / race.referenceSpeed.mph) * 3600 : null;
  const lapSeconds = knownLap ?? race.estimatedLap?.seconds ?? null;
  const winnerLaps = results[0]?.lapsCompleted ?? actualLaps;
  const winnerT = classified[0]?.T ?? 0;
  classified.forEach((s, i) => {
    const r = results[i]!;
    r.behindLaps = Math.max(0, winnerLaps - (r.lapsCompleted ?? 0));
    if (i === 0) r.behindSeconds = 0;
    else if (r.behindLaps === 0 && s.running && lapSeconds != null) r.behindSeconds = Number((Math.max(0, s.T - winnerT) * lapSeconds).toFixed(3));
  });
  if (knownLap == null && lapSeconds != null) {
    assumptions.push(`Intervals in seconds are simulated from an estimated lap of ${lapSeconds.toFixed(1)} s (${race.estimatedLap!.basis}). Not a historical lap time.`);
  } else if (lapSeconds != null) {
    assumptions.push(`Intervals in seconds are simulated: an ordinary lap of ${lapSeconds.toFixed(3)} s (${race.lengthMiles} miles at the reference pole speed of ${race.referenceSpeed!.mph.toFixed(3)} mph).`);
  } else {
    assumptions.push("No lap time for this track (it needs a track length and a reference pole speed): lead-lap intervals are shown without seconds.");
  }
  results.push(...dnq.map((s) => resultOf(s, null)));

  // ── Lap leaders ─────────────────────────────────────────────────────
  const lapLeaders: RaceSimResult["lapLeaders"] = [];
  leaderByLap.forEach((key, i) => {
    const last = lapLeaders[lapLeaders.length - 1];
    if (last && last.key === key) last.toLap = i + 1;
    else lapLeaders.push({ key, fromLap: i + 1, toLap: i + 1 });
  });
  const leaders = new Set(leaderByLap).size;

  return {
    key: race.key,
    index: race.index,
    name: race.name,
    modelVersion: input.modelVersion,
    seed: input.seed,
    scheduledLaps: laps,
    actualLaps,
    shortened: actualLaps < laps,
    shortenedReason,
    results,
    lapLeaders,
    leadChanges: Math.max(0, lapLeaders.length - 1),
    leaders,
    cautions,
    cautionLaps,
    poleKey: starters[0]?.car.key ?? null,
    poleMethod,
    winnerKey: results[0]?.outcome === "DID_NOT_QUALIFY" ? null : (results[0]?.key ?? null),
    events,
    assumptions,
    factors: states.map((s) => ({ key: s.car.key, pace: Number(s.pace.toFixed(4)), reliability: Number(s.reliability.toFixed(3)), unknownRatings: s.unknown })),
  };
}

export type { Rng };

/**
 * The chance that a crash which ends a driver's day is fatal. The base is the
 * era's cars and tracks with no safety measures: on the real 1949 entry lists
 * that is about one fatal race accident in every 16 races (two or three in a
 * 1950s season of 40 races), and one in about 30 once roll bars and belts are
 * adopted. Cars and tracks alone improve slowly; most of the fall
 * comes from the safety measures this universe adopts (`safetyFactor`, the
 * product of the approved measures in force: src/simulation/safety.ts).
 * Faster tracks and a harsher era (accident severity) raise it.
 */
export function fatalAccidentChance(year: number, crashSeverity: number, lengthMiles: number | null, safetyFactor = 1): number {
  const base = year < 1955 ? 0.035 : year < 1960 ? 0.032 : year < 1970 ? 0.026 : year < 1980 ? 0.02 : year < 1990 ? 0.015 : year < 2001 ? 0.011 : 0.008;
  const speed = lengthMiles == null ? 1 : lengthMiles >= 2 ? 1.8 : lengthMiles >= 1.3 ? 1.3 : lengthMiles >= 0.9 ? 1 : 0.7;
  return base * speed * Math.max(0.25, crashSeverity / 50) * Math.max(0, Math.min(1, safetyFactor));
}
