import Link from "next/link";
import { AdminForm } from "@/components/admin/AdminForm";
import { Hidden, Select, TextField, type Option } from "@/components/admin/fields";
import { PageHeader } from "@/components/admin/ui";
import type { ContentKind } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { displayName, humanize, sortName } from "@/lib/format";
import { ENUMS } from "@/lib/validation/entities";
import { createDocumentAction } from "../actions";
import { raceLabel, SEASON_REF, seasonLabel, SERIES_REF, seriesTag } from "@/lib/series";

export const metadata = { title: "New document" };

async function targets(kind: ContentKind): Promise<{ label: string; options: Option[]; titles: Record<string, string> } | null> {
  switch (kind) {
    case "RACE_RECAP": {
      const rows = await db.race.findMany({ orderBy: [{ season: { year: "desc" } }, { season: { series: { isPremier: "desc" } } }, { sequence: "asc" }], select: { id: true, name: true, season: SEASON_REF } });
      return { label: "Race", options: rows.map((r) => ({ value: r.id, label: `${[r.season.year, seriesTag(r.season.series)].filter(Boolean).join(" ")} — ${r.name}` })), titles: Object.fromEntries(rows.map((r) => [r.id, raceLabel(r)])) };
    }
    case "SEASON_SUMMARY": {
      const rows = await db.season.findMany({ orderBy: [{ year: "desc" }, { series: { isPremier: "desc" } }], select: { id: true, year: true, series: SERIES_REF } });
      return { label: "Season", options: rows.map((s) => ({ value: s.id, label: [s.year, seriesTag(s.series)].filter(Boolean).join(" ") })), titles: Object.fromEntries(rows.map((s) => [s.id, `The ${seasonLabel(s).replace(/season$/, "Season")}`])) };
    }
    case "BIOGRAPHY": {
      const rows = await db.person.findMany({ orderBy: [{ lastName: "asc" }, { firstName: "asc" }] });
      return { label: "Person", options: rows.map((p) => ({ value: p.id, label: sortName(p) })), titles: Object.fromEntries(rows.map((p) => [p.id, displayName(p)])) };
    }
    case "TEAM_HISTORY": {
      const rows = await db.team.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
      return { label: "Team", options: rows.map((t) => ({ value: t.id, label: t.name })), titles: Object.fromEntries(rows.map((t) => [t.id, t.name])) };
    }
    case "TRACK_HISTORY": {
      const rows = await db.track.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
      return { label: "Track", options: rows.map((t) => ({ value: t.id, label: t.name })), titles: Object.fromEntries(rows.map((t) => [t.id, t.name])) };
    }
    case "MANUFACTURER_HISTORY": {
      const rows = await db.manufacturer.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
      return { label: "Manufacturer", options: rows.map((m) => ({ value: m.id, label: m.name })), titles: Object.fromEntries(rows.map((m) => [m.id, m.name])) };
    }
    case "ARTICLE":
      return null;
  }
}

export default async function NewDocumentPage({ searchParams }: { searchParams: Promise<{ kind?: string; target?: string }> }) {
  const { kind: rawKind, target } = await searchParams;
  const kind = (ENUMS.contentKind as string[]).includes(rawKind ?? "") ? (rawKind as ContentKind) : null;

  if (!kind) {
    return (
      <>
        <PageHeader title="New Document" back={{ href: "/admin/content", label: "Content" }} />
        <p className="text-sm mb-3">What are you writing?</p>
        <ul className="grid gap-2 sm:grid-cols-2 max-w-2xl">
          {ENUMS.contentKind.map((k) => (
            <li key={k}>
              <Link href={`/admin/content/new?kind=${k}`} className="block border border-ink px-3 py-2 hover:bg-paper-2 display font-semibold tracking-wider">
                {humanize(k)}
              </Link>
            </li>
          ))}
        </ul>
      </>
    );
  }

  const t = await targets(kind);
  const suggested = target && t ? t.titles[target] : undefined;
  return (
    <>
      <PageHeader title={`New ${humanize(kind)}`} back={{ href: "/admin/content/new", label: "Choose another kind" }} />
      <div className="max-w-2xl">
        {t && t.options.length === 0 ? (
          <p className="text-sm">There is nothing to attach this to yet. Add a {t.label.toLowerCase()} first.</p>
        ) : (
          <AdminForm action={createDocumentAction} submitLabel="Create and open editor">
            <Hidden name="kind" value={kind} />
            {t && <Select name="targetId" label={t.label} required options={t.options} placeholder="— Choose —" defaultValue={target} />}
            <TextField name="title" label="Title" required defaultValue={suggested} />
            {kind === "ARTICLE" && (
              <>
                <TextField name="slug" label="URL slug" hint="Blank = generated from the title." />
                <TextField name="inUniverseDate" label="Dateline (in-universe)" type="date" hint="Hidden from the public until the universe date reaches it." />
              </>
            )}
          </AdminForm>
        )}
      </div>
    </>
  );
}
