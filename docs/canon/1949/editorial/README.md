# 1949 editorial drafts

**Status:** drafts, December 21, 2026. Saved in the archive as unpublished
drafts by `scripts/canon-1949-editorial.ts`. **Nothing is published.**

| File | Archive document | Kind |
|---|---|---|
| `news-1-charlotte.md` … `news-8-north-wilkesboro.md` | the 8 proposed news items (`research-final.md` §12) | article, dated the race day |
| `recap-1-charlotte.md` … `recap-8-north-wilkesboro.md` | one recap per race | race recap |
| `season-summary.md` | the 1949 season summary | season summary |

## How each file is built

- **Front matter:** kind, target record, title, dateline, category, related
  records.
- **Sections** (`<!-- section: key -->`): the text that goes into the
  archive.
- **Review notes** (after `<!-- review -->`), never loaded:
  - *Documented facts and their sources*, claim by claim, with the package's
    tags ([A] race article, [N] season-page narrative, [S]/[T] standings and
    top-ten tables, [D] DriverAverages, [R] Racing-Reference leader tables,
    [E] the Encyclopedia, [B] the blog), the decision (Q1–Q7, D1) or
    "archive" for figures computed by the engine;
  - *Narrative*: sentences written for the archive that are framing or
    inference rather than a sourced statement;
  - what was deliberately left out, and which open conflicts are untouched.

## Rules followed

- No quotation is used, including the Petty quotation on the season page.
- No newspaper report, witness or interview is cited or implied. News items
  are archive news entries, not reproductions of 1949 reports.
- Single-source colour (attendance, nicknames, "celebrated") is left out.
- Open conflicts are not resolved: Langhorne's most-laps leader and Byron's
  laps 1–15, Turner's opening laps at Martinsville, Bonnell's Heidelberg
  lead, Westmoreland's lawsuit, the NSCRA's end.
- Real-world points and later careers (D1, rule C-2) are not used.
- Points and margins come from the archive's standings.
- Status claims follow the documented narrative, not the archive's
  "Running" labels (see `../start-count.md`, P-1 and P-2). If P-1/P-2 are
  approved, no draft needs changing.

## Fact check

Run on save. All 17 drafts: **0 errors, 0 warnings.** The checker first
reported 10 errors, all fixed in the text:
- three sentences in the North Wilkesboro recap it read as claims that
  Raymond Parks finished 16th or won, and that Blair led 145 laps there:
  rephrased;
- six citations with publication years after the archive's present
  (*The Stock Car Racing Encyclopedia*, 1997; the blog post, 2008): the
  years were removed from the public citation lines. The full references,
  with years, are in the package's source list (`../README.md`, Sources).

**Decision for you before publishing:** the public "Sources &
Documentation" sections cite the real modern sources (Wikipedia, a results
database, the Encyclopedia), although the site presents itself as of
February 1992. Options: keep them (transparent sourcing), or keep public
pages source-free and leave sourcing in these review notes. The drafts keep
them for now.

## Reloading

Edit a file, then:

```bash
npx tsx --conditions=react-server scripts/canon-1949-editorial.ts --commit
```

It updates the open draft of each document (audited) and prints the fact
check. It refuses to touch a document that has been published.
