/**
 * Enter the APPROVED 1949 storylines (docs/canon/1949/README.md §10.1–10.11)
 * in the archive through the storyline services: create, link, beats, then
 * record the administrator's approval. Every step is an audited change set.
 *
 *   npx tsx --conditions=react-server scripts/canon-1949-storylines.ts            # check only
 *   npx tsx --conditions=react-server scripts/canon-1949-storylines.ts --commit   # enter
 *
 * Approved with the 1949 canon on December 20, 2026; the refinements to 10.3,
 * 10.6 and 10.9 and the new 10.11 through decision Q7. Entry authorized on
 * December 21, 2026.
 *
 * Rules kept here:
 * - Links go only to records that exist in the archive. People named in the
 *   storylines but not in the archive (Bill France Sr., Bruton Smith, Weyman
 *   Milam, Ed Samples, Sam Nunis, Al Crisler, Red Vogt) are named in the text
 *   only; no record is created for them.
 * - Every beat is tied to the race that documents it and states only what
 *   the approved package documents. No motive, conversation, relationship or
 *   1950 event is written. Conflicts keep their [C] label in the notes.
 * - Parks vs. Christian is an organizational rivalry in results and points
 *   only (Q7). No personal feud is written.
 * - Every thread is left open (no end year): whether and how it continues is
 *   a 1950 decision, proposed for review, never assumed.
 */
import "dotenv/config";
import { db } from "@/lib/db";
import { resolveRef } from "@/editorial/refs";
import { addStorylineBeat, addStorylineLink, createStoryline, decideStoryline, linkStorylineDecision } from "@/domain/storylines";

const commit = process.argv.includes("--commit");
const D1_TITLE = "1949 is scored under the NASCAR Rewritten points system";
const APPROVAL =
  "Approved by the administrator with the 1949 canon on December 20, 2026 (docs/canon/1949/README.md §10). Entered December 21, 2026 on the administrator's instruction.";

type Kind = "RIVALRY" | "STORYLINE" | "DEVELOPMENT";
interface Beat {
  race: string;
  title: string;
  description: string;
}
interface Spec {
  section: string;
  kind: Kind;
  title: string;
  summary: string;
  notes: string;
  links: [ref: string, role: string][];
  beats: Beat[];
  d1?: boolean;
  q7?: boolean;
}

const R = (slug: string) => `race:1949/${slug}`;
const CLT = "charlotte-speedway";
const DAB = "daytona-beach-and-road-course";
const OCC = "occoneechee-speedway";
const LAN = "langhorne-speedway";
const HAM = "hamburg-speedway";
const MAR = "martinsville-speedway";
const HEI = "heidelberg-raceway";
const NWS = "wilkes-200";

const OPEN = "Left open: whether and how this continues is a 1950 decision, to be proposed for review.";

export const STORYLINES: Spec[] = [
  {
    section: "10.1",
    kind: "DEVELOPMENT",
    title: "NASCAR and the NSCRA",
    summary:
      "Two bodies ran Strictly Stock racing in 1949. The NSCRA, led from 1948 by Bruton Smith, announced its own Strictly Stock championship; Bill France Sr. scheduled NASCAR's Charlotte race on the day of an NSCRA race in Atlanta, with a $5,000 purse ($2,000 to win). Ed Samples won the 1949 NSCRA title.",
    notes: [
      "Source: approved package §10.1 [F]. Organizational conflict between two sanctioning bodies; no personal conflict is recorded.",
      "Named in the text but not archive records (no record created): Bill France Sr., Bruton Smith, Weyman Milam (NSCRA promoter), Ed Samples, Sam Nunis, Lakewood Speedway.",
      "Conflict [C]: who presented Samples's NSCRA title (Sam Nunis is named in one account).",
      "Conflict [C]: one note says a merger was agreed in principle in late 1950; another account has the NSCRA collapsing in 1951 after Smith was drafted (January 1951). Both are later real history: research reference only, not canon (rule C-2).",
      OPEN,
    ].join("\n"),
    links: [
      ["season:1949", "season"],
      ["track:charlotte-speedway", "the race scheduled against the NSCRA"],
    ],
    beats: [
      {
        race: CLT,
        title: "Charlotte run on the day of the NSCRA's Atlanta race",
        description: "NASCAR's first Strictly Stock race was scheduled on the same day as an NSCRA race in Atlanta, with a $5,000 purse ($2,000 to the winner) to draw drivers.",
      },
    ],
  },
  {
    section: "10.2",
    kind: "DEVELOPMENT",
    title: "\"Stock means stock\": the Charlotte disqualification",
    summary:
      "Glenn Dunaway finished first at Charlotte in Hubert Westmoreland's 1947 Ford. Hours later, inspectors found spread rear springs and disqualified him; Jim Roper, in R. B. McIntosh's Lincoln, was declared the winner. Westmoreland sued NASCAR and lost. The first precedent for NASCAR's technical authority.",
    notes: [
      "Source: approved package §10.2 [F].",
      "Named in the text but not archive records: Al Crisler (inspector; search summaries), Bill France Sr.",
      "Conflict [C]: how the lawsuit ended is told differently in different accounts.",
      "Continues as a rules precedent and through the Westmoreland storyline (10.3). " + OPEN,
    ].join("\n"),
    links: [
      ["driver:glenn-dunaway", "disqualified driver"],
      ["driver:hubert-westmoreland", "owner of the disqualified car"],
      ["team:hubert-westmoreland", "owner of the disqualified car"],
      ["driver:jim-roper", "declared winner"],
      ["driver:r-b-mcintosh", "owner of the winning car"],
      ["team:r-b-mcintosh", "owner of the winning car"],
    ],
    beats: [
      {
        race: CLT,
        title: "Dunaway disqualified; Roper declared the winner",
        description: "Glenn Dunaway crossed the line first in Hubert Westmoreland's #25 Ford and was disqualified after post-race inspection found spread rear springs. Jim Roper (#34 Lincoln, R. B. McIntosh) was declared the winner.",
      },
    ],
  },
  {
    section: "10.3",
    kind: "STORYLINE",
    title: "Hubert Westmoreland and Curtis Turner",
    summary:
      "Less than three months after the Charlotte disqualification, Westmoreland's #41 Oldsmobile won Langhorne with Curtis Turner. Turner drove three different #41s in 1949: his own Buick (Charlotte, Daytona), Westmoreland's Oldsmobile (the Langhorne win) and Frank Christian's Oldsmobile (Martinsville pole, North Wilkesboro).",
    notes: [
      "Source: approved package §10.3 [F]; the three #41s [R], approved through Q4 and Q7.",
      "The Westmoreland pairing is documented for one race. The move to Christian is documented from September 25. Why Turner moved is not documented and is not inferred.",
      "Where Turner and Westmoreland go in 1950 is a 1950 decision. " + OPEN,
    ].join("\n"),
    links: [
      ["driver:curtis-turner", "driver"],
      ["driver:hubert-westmoreland", "owner"],
      ["team:hubert-westmoreland", "owner of the Langhorne winner"],
      ["team:curtis-turner", "Turner's own #41 Buick"],
      ["team:frank-christian", "owner of the #41 from Martinsville"],
    ],
    beats: [
      { race: LAN, title: "Turner wins Langhorne in Westmoreland's #41", description: "Curtis Turner won Langhorne in Hubert Westmoreland's #41 Oldsmobile, the only race in which the pairing is documented." },
      { race: MAR, title: "Turner on the pole in Christian's #41", description: "Curtis Turner took the pole at Martinsville in Frank Christian's #41 Oldsmobile and finished ninth. This is the first documented race of Turner in Christian's car." },
    ],
  },
  {
    section: "10.4",
    kind: "STORYLINE",
    title: "Parks, Byron and Vogt",
    summary:
      "The 1948 Modified champions won two races and both 1949 titles under the NASCAR Rewritten points: Red Byron the drivers' championship (368) and Raymond Parks's #22 Oldsmobile the owners' championship (368). Parks's second car went to Bob Flock at Daytona and to Roy Hall at North Wilkesboro.",
    notes: [
      "Source: approved package §10.4 [F]; titles under decision D1 (scoring S1–S10).",
      "Named in the text but not an archive record: Red Vogt (prepared Parks's cars).",
      "Real history after 1949 (Byron raced little after 1951; Parks withdrew around then) is reference only, not canon (rule C-2).",
      "The champion team's 1950 is a key early decision. " + OPEN,
    ].join("\n"),
    links: [
      ["driver:red-byron", "drivers' champion"],
      ["driver:raymond-parks", "owner"],
      ["team:raymond-parks", "owners' champion (#22)"],
      ["manufacturer:oldsmobile", "make"],
      ["driver:bob-flock", "Parks's second car at Daytona"],
      ["driver:roy-hall", "Parks's second car at North Wilkesboro"],
    ],
    beats: [
      { race: DAB, title: "Byron wins Daytona", description: "Red Byron won on the Daytona Beach course in Parks's #22 Oldsmobile. Bob Flock drove Parks's second car, the #14 Ford." },
      { race: MAR, title: "Byron wins Martinsville", description: "Red Byron led from lap 104 to the finish and won his second race of the season." },
      { race: NWS, title: "Both titles to Parks's #22", description: "Byron's 368 points won the drivers' championship and the #22 won the owners' championship with 368, under the NASCAR Rewritten points (D1). Roy Hall drove Parks's #14 Oldsmobile." },
    ],
    d1: true,
  },
  {
    section: "10.5",
    kind: "STORYLINE",
    title: "The Flock family",
    summary:
      "Three brothers and a sister started 1949 races: Bob, Fonty and Tim Flock and Ethel Flock Mobley. Between them they drove for at least eight owners. Bob won twice and was 3rd in points, Fonty 5th, Tim 7th; Ethel finished 11th at Daytona.",
    notes: [
      "Source: approved package §10.5 [F].",
      "Owners (at least eight): Davis Brothers, Raymond Parks, Frank Christian, Buddy Elliott, Grady Cole / Bruce Griffin, Gene Horne, Ed Lawrence and Charles Mobley.",
      "Conflict [C]: Fonty Flock's Charlotte owner (Grady Cole / Bruce Griffin in the race article; Grady Cole in the database). Bob Flock's Charlotte #7 Hudson owner (Davis Brothers in the race article; none in the database).",
      "Each Flock's 1950 ride is a 1950 decision. " + OPEN,
    ].join("\n"),
    links: [
      ["driver:bob-flock", "family"],
      ["driver:fonty-flock", "family"],
      ["driver:tim-flock", "family"],
      ["driver:ethel-flock-mobley", "family"],
      ["team:davis-brothers", "owner"],
      ["team:raymond-parks", "owner"],
      ["team:frank-christian", "owner"],
      ["team:buddy-elliott", "owner"],
      ["team:grady-cole-bruce-griffin", "owner [C]"],
      ["team:gene-horne", "owner"],
      ["team:ed-lawrence", "owner"],
      ["team:charles-mobley", "owner"],
    ],
    beats: [
      { race: DAB, title: "Four Flocks start at Daytona", description: "Tim Flock finished 2nd, Ethel Flock Mobley 11th, Fonty Flock 19th and Bob Flock 22nd." },
      { race: OCC, title: "Bob Flock's first win", description: "Bob Flock won Occoneechee in Frank Christian's #7 Oldsmobile." },
      { race: NWS, title: "Bob Flock wins the finale", description: "Bob Flock won North Wilkesboro, his second win, and finished 3rd in points. Fonty finished 5th in points, Tim 7th." },
    ],
  },
  {
    section: "10.6",
    kind: "RIVALRY",
    title: "Raymond Parks's team vs. Frank Christian's team",
    summary:
      "An organizational contest between two owners, shown in results and points only. Bob Flock drove Parks's #14 Ford at Daytona, then Christian's #7 Oldsmobile from Occoneechee on, and won twice in it. Under the approved rules, Parks's #22 won the owners' title by 4 points over Christian's #7 (368 to 364), with two wins each; Parks's Red Byron also won the drivers' title.",
    notes: [
      "Source: approved package §10.6 [F/R]; scope set by decision Q7.",
      "Scope (Q7): a contest between two owners' organizations. No personal feud, statement or motive is documented, and none is to be written.",
      "The 4-point margin exists under the NASCAR Rewritten points (D1); see docs/canon/1949/scoring-audit.md §3.",
      "§10.6 does not say whether the contest continues. " + OPEN,
    ].join("\n"),
    links: [
      ["team:raymond-parks", "owner organization"],
      ["team:frank-christian", "owner organization"],
      ["driver:raymond-parks", "owner"],
      ["driver:frank-christian", "owner"],
      ["driver:bob-flock", "drove for both"],
    ],
    beats: [
      { race: DAB, title: "Bob Flock in Parks's #14", description: "Bob Flock drove Raymond Parks's #14 Ford at Daytona." },
      { race: OCC, title: "Bob Flock wins in Christian's #7", description: "From Occoneechee on, Bob Flock drove Frank Christian's #7 Oldsmobile, and won." },
      { race: NWS, title: "Owners' title decided by 4 points", description: "Parks's #22 won the owners' championship with 368 points to the 364 of Christian's #7. Each car won twice. The #22's bonuses totalled 8, the #7's 4; both had 360 finishing points." },
    ],
    d1: true,
    q7: true,
  },
  {
    section: "10.7",
    kind: "STORYLINE",
    title: "Lee Petty and Petty Enterprises",
    summary:
      "At Charlotte, Lee Petty rolled Gilmer Goode's borrowed Buick Roadmaster. He then founded his own team, ran a Plymouth he chose for its light weight, won Heidelberg by five laps and finished 2nd in points.",
    notes: [
      "Source: approved package §10.7 [F].",
      "Conflict [C] (§12 #11): Petty's Charlotte owner is Gilmer Goode in the race article; the database credits the car to Petty Enterprises. The owner was narrowed to Gilmer Goode. The archive's owner record is spelled \"Glimer Goode\", the spelling in one table (see docs/canon/1949/start-count.md, proposed correction P-4).",
      "The team's growth, and whether Plymouth stays, are 1950 decisions. " + OPEN,
    ].join("\n"),
    links: [
      ["driver:lee-petty", "driver and owner"],
      ["team:petty-enterprises", "his own team"],
      ["team:glimer-goode", "owner of the Charlotte Buick [C]"],
      ["manufacturer:plymouth", "make"],
    ],
    beats: [
      { race: CLT, title: "Petty rolls a borrowed Buick", description: "Lee Petty rolled Gilmer Goode's #38 Buick Roadmaster just past halfway and was classified 17th." },
      { race: HEI, title: "Petty wins Heidelberg", description: "Lee Petty won by five laps in his own #42 Plymouth." },
      { race: NWS, title: "Petty 2nd in points", description: "Lee Petty finished 2nd in the drivers' championship." },
    ],
  },
  {
    section: "10.8",
    kind: "STORYLINE",
    title: "Bill Blair: the leader without a win",
    summary:
      "Bill Blair led 145 of 200 laps at Charlotte and 180 of 200 at North Wilkesboro and won neither: R. B. McIntosh's Lincoln overheated at Charlotte, and Sam Rice's Cadillac's engine failed with nine laps left at North Wilkesboro. He finished 4th in points.",
    notes: ["Source: approved package §10.8 [F].", "Whether he wins in 1950 is a 1950 decision, not a given. " + OPEN].join("\n"),
    links: [
      ["driver:bill-blair", "driver"],
      ["team:r-b-mcintosh", "Charlotte owner"],
      ["team:sam-rice", "North Wilkesboro owner"],
    ],
    beats: [
      { race: CLT, title: "Blair leads 145 laps", description: "Bill Blair led laps 6–150 in R. B. McIntosh's #44 Lincoln before overheating; he was classified 12th." },
      { race: NWS, title: "Blair leads 180 laps", description: "Bill Blair led the first 180 laps in Sam Rice's Cadillac; the engine failed with nine laps left and he was classified 10th." },
    ],
  },
  {
    section: "10.9",
    kind: "STORYLINE",
    title: "Women of the Strictly Stock",
    summary:
      "Sara Christian started six races, finishing 6th at Langhorne and 5th at Heidelberg, the best finish by a woman in the series. At Daytona she drove Ruby Flock's #17 Ford, a woman-owned car with a woman driver. Ethel Flock Mobley (Charles Mobley's #91 Cadillac) and Louise Smith (her own #94 Ford, her first start) also started at Daytona.",
    notes: [
      "Source: approved package §10.9 [F/R]; Ruby Flock's #17 and Louise Smith's first start approved through Q4 (§12 #17, #19) and Q7.",
      "Whether each one's career continues is a 1950 decision. " + OPEN,
    ].join("\n"),
    links: [
      ["driver:sara-christian", "driver"],
      ["driver:ethel-flock-mobley", "driver"],
      ["driver:louise-smith", "driver and owner"],
      ["driver:ruby-flock", "owner"],
      ["team:ruby-flock", "owner of the #17"],
      ["team:charles-mobley", "owner of the #91"],
      ["team:louise-smith", "owner of the #94"],
    ],
    beats: [
      { race: DAB, title: "Three women start at Daytona", description: "Sara Christian (Ruby Flock's #17 Ford, 18th), Ethel Flock Mobley (#91 Cadillac, 11th) and Louise Smith (her own #94 Ford, 20th, her first start) all started." },
      { race: LAN, title: "Sara Christian 6th at Langhorne", description: "Sara Christian finished 6th." },
      { race: HEI, title: "Sara Christian 5th at Heidelberg", description: "Sara Christian finished 5th, the best finish by a woman in the series." },
    ],
    q7: true,
  },
  {
    section: "10.10",
    kind: "DEVELOPMENT",
    title: "Oldsmobile and the field",
    summary:
      "Oldsmobile won 5 of the 8 races. Lincoln won 2, and Plymouth 1 with Lee Petty's deliberately light car. Chevrolet, Studebaker and Nash were also in the field.",
    notes: [
      "Source: approved package §10.10 [F]; the other makes [D].",
      "No factory involvement is documented, and none is to be invented.",
      "How other makes respond is a later decision. " + OPEN,
    ].join("\n"),
    links: [
      ["manufacturer:oldsmobile", "5 wins"],
      ["manufacturer:lincoln", "2 wins"],
      ["manufacturer:plymouth", "1 win"],
      ["manufacturer:chevrolet", "in the field"],
      ["manufacturer:studebaker", "in the field"],
      ["manufacturer:nash", "in the field"],
    ],
    beats: [
      { race: CLT, title: "Lincoln wins the opener", description: "Jim Roper's Lincoln was declared the winner after the disqualification." },
      { race: HAM, title: "Lincoln wins Hamburg", description: "Jack White won in a Lincoln." },
      { race: HEI, title: "Plymouth wins Heidelberg", description: "Lee Petty won in his Plymouth." },
    ],
  },
  {
    section: "10.11",
    kind: "STORYLINE",
    title: "Frank Christian's team",
    summary:
      "Frank Christian, an Atlanta businessman, ran the largest documented 1949 operation: his wife Sara Christian, Joe Littlejohn (#7, 4th at Daytona), Buckshot Morris (#71 Ford at Daytona), himself once (#37, 6th at Daytona), Bob Flock (#7 from Occoneechee on: two wins) and Curtis Turner (#41 from Martinsville: a pole). The #7 was 2nd in the owners' standings (364).",
    notes: [
      "Source: approved package §10.11 [F/R]; approved through Q7.",
      "Each of his car numbers is a separate owner entry (S7).",
      "Every element is documented. How the drivers were hired, and why, is not documented and is not inferred.",
      "Whether he keeps Bob Flock and Turner is a 1950 decision. " + OPEN,
    ].join("\n"),
    links: [
      ["driver:frank-christian", "owner and driver"],
      ["team:frank-christian", "team"],
      ["driver:sara-christian", "driver"],
      ["driver:joe-littlejohn", "driver"],
      ["driver:buckshot-morris", "driver"],
      ["driver:bob-flock", "driver"],
      ["driver:curtis-turner", "driver"],
    ],
    beats: [
      { race: DAB, title: "Four Christian cars at Daytona", description: "Joe Littlejohn finished 4th in the #7, Frank Christian himself 6th in the #37 and Buckshot Morris 21st in the #71 Ford. Sara Christian drove Ruby Flock's #17." },
      { race: OCC, title: "Bob Flock wins in the #7", description: "Bob Flock won in Christian's #7 Oldsmobile." },
      { race: MAR, title: "Turner on the pole in the #41", description: "Curtis Turner took the pole in Christian's #41 Oldsmobile." },
      { race: NWS, title: "The #7 wins the finale; 2nd in owners' points", description: "Bob Flock won in the #7, which finished 2nd in the owners' standings with 364 points." },
    ],
    q7: true,
  },
];

async function main() {
  const admin = await db.adminUser.findFirst({ where: { role: "ADMIN", isActive: true }, orderBy: { createdAt: "asc" } });
  if (!admin) throw new Error("No active administrator account.");
  const actor = { id: admin.id };

  const existing = await db.storyline.count({ where: { startYear: 1949 } });
  if (existing > 0) throw new Error(`${existing} storylines starting in 1949 already exist; nothing was done.`);
  const d1 = await db.divergenceNote.findFirst({ where: { title: D1_TITLE, decision: "APPROVED" } });
  if (!d1) throw new Error("Approved decision D1 not found.");

  // Check: every reference resolves before anything is written.
  const refs = new Set<string>();
  for (const s of STORYLINES) {
    s.links.forEach(([r]) => refs.add(r));
    s.beats.forEach((b) => refs.add(R(b.race)));
  }
  const bad: string[] = [];
  for (const r of refs) await resolveRef(r).catch((e) => bad.push(`${r}: ${e.message}`));
  if (bad.length) throw new Error(`Unresolvable references:\n${bad.join("\n")}`);
  const nLinks = STORYLINES.reduce((n, s) => n + s.links.length + (s.d1 ? 1 : 0), 0);
  const nBeats = STORYLINES.reduce((n, s) => n + s.beats.length, 0);
  console.log(`${STORYLINES.length} storylines, ${nLinks} links, ${nBeats} beats; all ${refs.size} references resolve.`);
  if (!commit) return console.log("Check only. Run with --commit to enter.");

  for (const s of STORYLINES) {
    const row = await createStoryline(actor, { kind: s.kind, title: s.title, summary: s.summary, notes: s.notes, startYear: 1949, endYear: null });
    for (const [ref, role] of s.links) await addStorylineLink(actor, row.id, ref, role);
    if (s.d1) await linkStorylineDecision(actor, row.id, d1.id);
    for (const b of s.beats) await addStorylineBeat(actor, row.id, { year: 1949, title: b.title, description: b.description, ref: R(b.race), divergenceNoteId: null, timelineEventId: null });
    const note = `${APPROVAL}${s.q7 ? " Scope refined through decision Q7." : ""} Section ${s.section}.`;
    await decideStoryline(actor, row.id, { decision: "APPROVED", decisionNote: note });
    console.log(`  ${s.section} ${s.kind.padEnd(11)} ${s.title}`);
  }
  console.log("Entered and approved. The season is not approved as complete and not locked.");
}

if (process.argv[1]?.endsWith("canon-1949-storylines.ts")) {
  main()
    .catch((e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exitCode = 1;
    })
    .finally(() => db.$disconnect());
}
