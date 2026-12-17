/**
 * The template drafter (pure): a deterministic first draft built straight
 * from the fact sheet, with live tokens for every figure. It needs no model
 * and invents nothing — it is plain on purpose, a scaffold for the writer.
 * Sections the facts cannot support are left empty, and the sheet's gaps are
 * returned as limitations.
 */
import type { ParsedDraft } from "./prompt";
import type { Fact, FactSheet } from "./sheet";

export function templateDraft(kind: string, sheet: FactSheet): ParsedDraft {
  const all = sheet.groups.flatMap((g) => g.facts.map((f) => ({ ...f, group: g.heading })));
  const get = (label: string, groupIncludes?: string): (Fact & { group: string }) | undefined =>
    all.find((f) => f.label === label && (!groupIncludes || f.group.includes(groupIncludes)));
  /** Token if there is one, else the plain value. */
  const tv = (f?: Fact) => (f ? (f.token ?? f.value) : null);
  const group = (suffix: string) => sheet.groups.find((g) => g.heading.endsWith(suffix));
  const list = (facts: Fact[] | undefined, fmt: (f: Fact) => string = (f) => `${f.label} — ${f.value}`) => (facts?.length ? facts.map((f) => `- ${fmt(f)}`).join("\n") : "");
  const s: Record<string, string> = {};

  switch (kind) {
    case "BIOGRAPHY": {
      const name = tv(get("Name"));
      const starts = get("Career starts");
      if (name && starts) {
        s.summary = `${name} made ${tv(starts)} starts in the premier series, winning ${tv(get("Career wins"))} races and ${tv(get("Championships"))} championships.`;
      }
      const debut = get("First start");
      if (debut) s.debut = `${name} made a first premier-series start in the ${debut.token ?? debut.value}.`;
      const win = get("First victory");
      if (win) s.firstVictory = `The first victory came in the ${win.token ?? win.value}.`;
      const titles = get("Championship seasons");
      if (titles) s.firstChampionship = `${name} won the championship in ${titles.value.split(", ")[0]}.`;
      const teams = group("— teams");
      if (teams) s.teamChanges = list(teams.facts, (f) => `${f.token ?? f.label}, ${f.value}`);
      const seasons = group("— career record")?.facts.filter((f) => /^\d{4} season$/.test(f.label));
      if (seasons?.length) s.highlights = list(seasons, (f) => `${f.label}: ${f.value}`);
      if (titles) s.accomplishments = titles.value.split(", ").map((y) => `- ${y} champion`).join("\n");
      break;
    }
    case "RACE_RECAP": {
      const race = tv(get("Race"));
      const winner = get("Winner");
      const date = get("Date");
      if (winner) s.preview = `${tv(winner)} won the ${race} at ${tv(get("Track"))}${date && date.value !== "unknown" ? ` on ${date.value}` : ""}.`;
      const bits = [
        get("Pole") ? `${tv(get("Pole"))} started from the pole.` : null,
        get("Laps") ? `The race ran ${tv(get("Laps"))} laps.` : null,
        get("Cautions") ? `There were ${tv(get("Cautions"))} cautions${get("Caution laps") ? ` for ${tv(get("Caution laps"))} laps` : ""}.` : null,
        get("Lead changes") ? `The lead changed hands ${tv(get("Lead changes"))} times${get("Different leaders") ? ` among ${tv(get("Different leaders"))} drivers` : ""}.` : null,
        get("Margin of victory") ? `The margin of victory was ${get("Margin of victory")!.value}.` : null,
      ].filter(Boolean);
      if (bits.length) s.recap = bits.join(" ");
      const order = group("— finishing order")?.facts.slice(0, 5);
      if (order?.length) s.keyMoments = list(order, (f) => `${f.label} ${f.value}`);
      const pts = sheet.groups.find((g) => g.heading.startsWith("Championship standings"));
      if (pts) s.championship = list(pts.facts, (f) => `${f.label} ${f.value}`);
      break;
    }
    case "SEASON_SUMMARY": {
      const races = get("Races run");
      const champ = get("Champion");
      s.overview = [races ? `The season ran ${tv(races)} races.` : null, champ ? `${tv(champ)} won the championship.` : null].filter(Boolean).join(" ");
      if (champ) s.champion = `${tv(champ)} won the championship.`;
      const ru = get("Runner-up");
      if (ru) s.runnerUp = `${tv(ru)} finished second in the standings.`;
      const wins = get("Wins by driver");
      if (wins && wins.value !== "none") s.raceWinners = wins.value.split("; ").map((w) => `- ${w}`).join("\n");
      const fin = group("final standings");
      if (fin) s.statHighlights = list(fin.facts, (f) => `${f.label} ${f.value}`);
      break;
    }
    case "TEAM_HISTORY": {
      const team = tv(get("Team"));
      const founded = get("Founded");
      if (founded) s.founding = `${team} was founded in ${founded.value}.`;
      const own = get("Ownership");
      if (own) s.ownership = own.value.split("; ").map((o) => `- ${o}`).join("\n");
      const hq = get("Headquarters");
      if (hq) s.headquarters = `${team} was based in ${hq.value}.`;
      const seasons = group("— season by season");
      if (seasons) s.drivers = list(seasons.facts, (f) => `${f.label}: ${f.value}`);
      const titles = get("Owner championships");
      if (titles) s.championships = `Owner championships: ${titles.value}.`;
      const wins = get("All-time wins");
      if (wins) s.accomplishments = `${team} has won ${tv(wins)} premier-series races from ${tv(get("All-time starts"))} starts.`;
      break;
    }
    case "TRACK_HISTORY": {
      const track = tv(get("Track"));
      const opened = get("Opened");
      const loc = get("Location");
      if (opened || loc) s.opening = `${track}${loc ? `, in ${loc.value},` : ""}${opened ? ` opened in ${opened.value}` : " is a premier-series venue"}.`;
      const layouts = group("— configurations")?.facts;
      if (layouts?.[0]) s.originalConfiguration = `${layouts[0].label}: ${layouts[0].value}.`;
      if (layouts && layouts.length > 1) s.changes = list(layouts.slice(1), (f) => `${f.label}: ${f.value}`);
      const first = get("First premier-series race");
      if (first) s.importantRaces = `The first premier-series race at the track was the ${first.value}.`;
      const winners = group("— winners");
      if (winners) s.historicVictories = list(winners.facts, (f) => `${f.label}, ${f.value}`);
      break;
    }
    case "MANUFACTURER_HISTORY": {
      const m = tv(get("Manufacturer"));
      const w = get("All-time wins");
      if (w) s.overview = `${m} has won ${tv(w)} premier-series races.`;
      const models = get("Models raced");
      if (models) s.models = models.value.split("; ").map((x) => `- ${x}`).join("\n");
      const seasons = group("— wins by season");
      if (seasons) s.highlights = list(seasons.facts, (f) => `${f.label}: ${f.token ?? f.value}`);
      break;
    }
    default: {
      const parts = sheet.groups.filter((g) => g.facts.length).map((g) => `**${g.heading}**\n\n${list(g.facts.slice(0, 12), (f) => `${f.label}: ${f.value}`)}`);
      if (parts.length) s.body = parts.join("\n\n");
    }
  }
  if (kind !== "ARTICLE") s.sources = "Statistics from the official premier-series results.";
  for (const k of Object.keys(s)) if (!s[k]?.trim()) delete s[k];
  return { sections: s, limitations: sheet.gaps };
}
