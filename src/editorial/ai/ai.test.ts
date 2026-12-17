import { describe, expect, it } from "vitest";
import { mediaUrl, photoCredit } from "@/editorial/media-format";
import { sniffImage } from "@/media/image";
import { answerSchema, buildSystemPrompt, buildUserPrompt, parseDraft } from "./prompt";
import { factCount, renderFactSheet, type FactSheet } from "./sheet";
import { templateDraft } from "./template";

const sheet: FactSheet = {
  kind: "BIOGRAPHY",
  subject: "Alton Brisco",
  asOf: "1992-02-01",
  groups: [
    {
      heading: "Alton Brisco — career record",
      facts: [
        { label: "Name", value: "Alton Brisco", token: "{{name driver:alton-brisco}}" },
        { label: "Career starts", value: "3", token: "{{starts driver:alton-brisco}}" },
        { label: "Career wins", value: "1", token: "{{wins driver:alton-brisco}}" },
        { label: "Championships", value: "1", token: "{{championships driver:alton-brisco}}" },
        { label: "1987 season", value: "3 starts, 1 win, champion" },
      ],
    },
    { heading: "Alton Brisco — milestones", facts: [{ label: "Championship seasons", value: "1987" }] },
  ],
  gaps: ["Date of birth is not recorded.", "There is no lap-by-lap record."],
};

describe("fact sheets", () => {
  it("prints the facts, their tokens and what the archive does not hold", () => {
    const text = renderFactSheet(sheet);
    expect(text.split("\n")[0]).toBe("FACTS AS OF 1992-02-01");
    expect(text).toContain("- Career wins: 1   [token: {{wins driver:alton-brisco}}]");
    expect(text).toContain("NOT IN THE ARCHIVE (unknown — do not invent)");
    expect(text).toContain("- Date of birth is not recorded.");
    expect(factCount(sheet)).toBe(6);
  });
});

describe("prompting", () => {
  it("forbids invention and real-world knowledge, and asks for limitations", () => {
    const sys = buildSystemPrompt();
    expect(sys).toMatch(/only/i);
    expect(sys).toMatch(/invent/i);
    expect(sys).toMatch(/limitations/);
    const user = buildUserPrompt({ kind: "BIOGRAPHY", title: "Alton Brisco", sheet, brief: "Keep it short.", presentDate: "1992-02-01" });
    expect(user).toContain("FACTS AS OF 1992-02-01");
    expect(user).toContain("Keep it short.");
  });

  it("describes the answer as one string per section plus limitations", () => {
    const schema = answerSchema("RACE_RECAP");
    expect(schema.required).toContain("recap");
    expect(schema.required).toContain("limitations");
    expect(schema.additionalProperties).toBe(false);
  });

  it("parses an answer, dropping unknown keys and refusing non-JSON", () => {
    const d = parseDraft("ARTICLE", 'Here you go: {"body": "Text.", "extra": "x", "limitations": ["No crowd figure.", 3]}');
    expect(d.sections).toEqual({ body: "Text." });
    expect(d.limitations).toEqual(["No crowd figure."]);
    expect(() => parseDraft("ARTICLE", "I cannot help with that.")).toThrow(/JSON/);
    expect(() => parseDraft("ARTICLE", '{"body": ""}')).toThrow(/no text/);
  });
});

describe("template drafter", () => {
  it("writes figures as live tokens and passes on the gaps as limitations", () => {
    const d = templateDraft("BIOGRAPHY", sheet);
    expect(d.sections.summary).toContain("{{starts driver:alton-brisco}}");
    expect(d.sections.summary).toContain("{{wins driver:alton-brisco}}");
    expect(d.sections.firstChampionship).toContain("1987");
    expect(d.limitations).toEqual(sheet.gaps);
    // Nothing the sheet does not hold: no birthplace, no early career.
    expect(d.sections.earlyCareer ?? "").toBe("");
  });

  it("leaves a draft empty rather than inventing when there are no facts", () => {
    const d = templateDraft("BIOGRAPHY", { ...sheet, groups: [] });
    const text = Object.entries(d.sections).filter(([k]) => k !== "sources").map(([, v]) => v).join("");
    expect(text).toBe("");
  });
});

describe("media", () => {
  it("identifies images by their bytes, never by name", () => {
    const pngHead = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 2, 128, 0, 0, 1, 224]);
    expect(sniffImage(pngHead)).toEqual({ mime: "image/png", width: 640, height: 480 });
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 10, 0, 20, 0]);
    expect(sniffImage(gif)).toEqual({ mime: "image/gif", width: 10, height: 20 });
    expect(sniffImage(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(sniffImage(new Uint8Array(0))).toBeNull();
  });

  it("builds credits only from what was recorded", () => {
    expect(photoCredit({ photographer: null, source: null, rights: null })).toBeNull();
    expect(photoCredit({ photographer: "J. Doe", source: "Track archive", rights: null })).toBe("Photo: J. Doe · Track archive");
    expect(mediaUrl({ id: "m1", slug: "victory-lane", mimeType: "image/jpeg" })).toBe("/media/m1/victory-lane.jpg");
  });
});
