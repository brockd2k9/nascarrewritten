/**
 * The instructions an AI model drafts under, and the parsing of its answer
 * (pure). The model sees only the fact sheet; the rules forbid anything
 * beyond it, ask for live tokens instead of typed numbers, and require gaps
 * to be acknowledged. Whatever comes back is fact-checked like any other
 * draft and saved unpublished.
 */
import { cleanSections, sectionDefs } from "../sections";
import { renderFactSheet, type FactSheet } from "./sheet";

const KIND_LABEL: Record<string, string> = {
  BIOGRAPHY: "driver biography",
  RACE_RECAP: "race recap",
  SEASON_SUMMARY: "season summary",
  TEAM_HISTORY: "team history",
  TRACK_HISTORY: "track history",
  MANUFACTURER_HISTORY: "manufacturer history",
  ARTICLE: "news article",
};

export interface PromptInput {
  kind: string;
  title: string;
  sheet: FactSheet;
  /** Optional editor's brief ("focus on the final-lap battle"). */
  brief?: string | null;
  /** The present day of the publication (the universe clock). */
  presentDate: string;
}

export function buildSystemPrompt(): string {
  return [
    "You are a staff writer for a motorsports yearbook and press guide. You write historical sports journalism in the plain, confident style of an early-1990s racing publication: clear declarative sentences, specific facts, no hype, no modern slang, no lists of adjectives.",
    "",
    "Hard rules, in order of importance:",
    "1. Use ONLY the facts in the fact sheet you are given. Do not add results, finishing positions, statistics, championships, dates, quotes, crashes, injuries, feuds, sponsors, family details or events that the sheet does not state. You know nothing about these people, teams or races beyond the sheet — even if a name looks familiar from real history, this is a separate record and real-world knowledge must not be used.",
    "2. Where the sheet says something is not in the archive, do not fill it in. Either leave that section empty or state plainly, in period voice, that the record does not show it (for example: \"The record does not show how the lead changed hands in the closing laps.\"). Never guess, and never hedge an invention with \"reportedly\" or \"it is said\".",
    "3. Prefer the live tokens printed in the sheet (for example {{wins driver:some-slug}}) to typing numbers; they always render the current figure from the statistics engine. Copy tokens exactly as printed. Do not make up token names or slugs. Names may be written plainly or with a {{name …}} token.",
    "4. Never mention anything after the 'FACTS AS OF' date, and never refer to the future of anyone or anything in the sheet.",
    "5. Write about the world as historical fact. Do not mention databases, archives as software, fact sheets, tokens, AI, or that this is fiction.",
    "6. Leave the 'sources' section empty unless the sheet names a source; an editor adds real documentation.",
    "",
    "Answer with a single JSON object and nothing else. Its keys are the section keys you are given; each value is that section's text in Markdown (paragraphs separated by blank lines; bulleted '- ' lines for list sections). Use an empty string for a section you cannot write from the facts. Add a key \"limitations\" whose value is an array of short strings naming what you could not write for lack of facts.",
  ].join("\n");
}

export function buildUserPrompt(p: PromptInput): string {
  const defs = sectionDefs(p.kind);
  return [
    `Write a ${KIND_LABEL[p.kind] ?? "piece"} titled "${p.title}" for a publication whose present day is ${p.presentDate}.`,
    p.brief ? `Editor's brief: ${p.brief}` : null,
    "",
    "Sections (key — label: guidance):",
    ...defs.map((d) => `- ${d.key} — ${d.label}: ${d.hint}`),
    "",
    renderFactSheet(p.sheet),
  ]
    .filter((l) => l !== null)
    .join("\n");
}

/** A JSON schema for the answer (for providers that support structured output). */
export function answerSchema(kind: string) {
  const keys = sectionDefs(kind).map((d) => d.key);
  return {
    type: "object",
    properties: {
      ...Object.fromEntries(keys.map((k) => [k, { type: "string" }])),
      limitations: { type: "array", items: { type: "string" } },
    },
    required: [...keys, "limitations"],
    additionalProperties: false,
  } as const;
}

export interface ParsedDraft {
  sections: Record<string, string>;
  limitations: string[];
}

/** Parse the model's answer. Unknown keys are dropped; non-JSON is refused. */
export function parseDraft(kind: string, text: string): ParsedDraft {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The model did not return a JSON object.");
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error("The model's answer was not valid JSON.");
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("The model's answer was not a JSON object.");
  const obj = raw as Record<string, unknown>;
  const limitations = Array.isArray(obj.limitations) ? obj.limitations.filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
  const sections = cleanSections(kind, obj);
  if (!Object.keys(sections).length) throw new Error("The model returned no text for any section.");
  return { sections, limitations };
}
