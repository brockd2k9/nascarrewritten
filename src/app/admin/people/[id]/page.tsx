import { ResearchPanel } from "@/components/admin/ResearchPanel";
import { ProfilePictureCard } from "@/components/admin/ProfilePictureCard";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { Checkbox, FieldRow, Hidden, PartialDateField, Select, TextArea, TextField } from "@/components/admin/fields";
import { Card, EmptyRow, PageHeader, Pill, SavedNotice } from "@/components/admin/ui";
import { enumOptions } from "@/lib/admin-actions";
import { db } from "@/lib/db";
import { mediaUrl } from "@/editorial/media-format";
import { formatPartialDate } from "@/lib/dates";
import { displayName, humanize } from "@/lib/format";
import { ENUMS } from "@/lib/validation/entities";
import { addAliasAction, addTimelineAction, deleteAliasAction, deletePersonAction, deleteTimelineAction, updatePersonAction } from "../actions";
import { PersonForm } from "../PersonForm";

export default async function EditPersonPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const person = await db.person.findUnique({
    where: { id },
    include: {
      aliases: { orderBy: { alias: "asc" } },
      timeline: { orderBy: [{ date: "asc" }, { createdAt: "asc" }] },
      ownerships: { include: { team: { select: { id: true, name: true } } } },
      _count: { select: { entriesAsDriver: true, entriesAsCrewChief: true, reliefStints: true } },
    },
  });
  if (!person) notFound();
  const articlePicture = await db.mediaLink.findFirst({ where: { personId: id, role: "ARTICLE" }, include: { media: true } });
  const bio = await db.contentDocument.findFirst({ where: { kind: "BIOGRAPHY", personId: id }, select: { id: true, publishedRevisionId: true } });

  return (
    <>
      <PageHeader
        title={displayName(person)}
        kicker="Person"
        back={{ href: "/admin/people", label: "Drivers & people" }}
        actions={
          <>
            <Link className="btn btn-secondary" href={`/drivers/${person.slug}`} target="_blank">Public page ↗</Link>
            <ActionButton action={deletePersonAction.bind(null, id)} label="Delete" confirm="Delete this person? People with race entries cannot be deleted." />
          </>
        }
      />
      <SavedNotice saved={saved} />
      <div className="grid gap-6 xl:grid-cols-[1fr_26rem]">
        <PersonForm action={updatePersonAction.bind(null, id)} person={person} />
        <div className="space-y-6">
          <Card title="Biography">
            {bio ? (
              <p className="text-sm">
                {bio.publishedRevisionId ? <Pill tone="ok">published</Pill> : <Pill>draft</Pill>}{" "}
                <Link className="link" href={`/admin/content/${bio.id}`}>Open in editor</Link>
              </p>
            ) : (
              <Link className="link text-sm" href={`/admin/content/new?kind=BIOGRAPHY&target=${id}`}>Start a biography</Link>
            )}
          </Card>

          <ProfilePictureCard field="personId" id={id} name={displayName(person)} back={`/admin/people/${id}`} />

          <Card title="Article picture">
            {articlePicture ? (
              <Link href={`/admin/media/${articlePicture.media.id}`} className="flex gap-3 items-center text-sm">
                <img src={mediaUrl(articlePicture.media)} alt="" className="w-24 aspect-[4/3] object-cover border border-rule bg-paper-2" />
                <span className="link">{articlePicture.media.title}</span>
              </Link>
            ) : (
              <p className="text-sm text-ink-3">None: articles about this driver with no photo show the site&apos;s default picture.</p>
            )}
            <p className="text-xs text-ink-3 mt-2">
              Set it in the <Link className="link" href="/admin/media">Media Library</Link>: open an image and place it on <span className="font-mono">driver:{person.slug}</span> as the driver&apos;s article picture.
            </p>
          </Card>

          <Card title="Record">
            <ul className="text-sm space-y-0.5">
              <li>{person._count.entriesAsDriver} race entries as driver</li>
              <li>{person._count.reliefStints} relief stints</li>
              <li>{person._count.entriesAsCrewChief} entries as crew chief</li>
              {person.ownerships.map((o) => (
                <li key={o.id}>Owner: <Link className="link" href={`/admin/teams/${o.team.id}`}>{o.team.name}</Link></li>
              ))}
            </ul>
            <p className="text-xs text-ink-3 mt-2">Career statistics are compiled from results by the statistics engine (Phase 2).</p>
          </Card>

          <Card title="Aliases & Name Variants">
            <table className="agate mb-3">
              <tbody>
                {person.aliases.length === 0 && <EmptyRow cols={3}>None recorded.</EmptyRow>}
                {person.aliases.map((a) => (
                  <tr key={a.id}>
                    <td>{a.alias}</td>
                    <td className="text-xs">{humanize(a.type)}</td>
                    <td className="r"><ActionButton action={deleteAliasAction.bind(null, a.id, id)} label="Remove" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-ink-3 mb-2">Used to match names during imports (e.g. a legal name or a newspaper misspelling).</p>
            <AdminForm action={addAliasAction} submitLabel="Add alias" compact>
              <Hidden name="personId" value={id} />
              <FieldRow>
                <TextField name="alias" label="Alias" required />
                <Select name="type" label="Type" options={enumOptions(ENUMS.aliasType)} defaultValue="VARIANT" />
              </FieldRow>
            </AdminForm>
          </Card>

          <div id="timeline">
            <Card title="Career Timeline">
              <ol className="text-sm space-y-2 mb-4">
                {person.timeline.length === 0 && <li className="text-ink-3 italic">No events yet. Record pre-NASCAR history, team moves, injuries, awards and retirements here.</li>}
                {person.timeline.map((e) => (
                  <li key={e.id} className="flex justify-between gap-2 border-b border-rule pb-1">
                    <div>
                      <div className="display text-xs text-red tracking-wider">
                        {formatPartialDate(e.date, e.datePrecision) ?? "Date unknown"} · {humanize(e.type)} {!e.isPublic && <Pill>admin only</Pill>}
                      </div>
                      <div className="font-semibold">{e.title}</div>
                      {e.description && <div className="text-ink-2">{e.description}</div>}
                    </div>
                    <ActionButton action={deleteTimelineAction.bind(null, e.id, id)} label="Remove" confirm="Remove this event?" />
                  </li>
                ))}
              </ol>
              <AdminForm action={addTimelineAction} submitLabel="Add event" compact>
                <Hidden name="personId" value={id} />
                <FieldRow>
                  <PartialDateField name="when" label="When" hint="YYYY, YYYY-MM or YYYY-MM-DD" />
                  <Select name="type" label="Type" options={enumOptions(ENUMS.timelineType)} defaultValue="OTHER" />
                </FieldRow>
                <TextField name="title" label="Title" required />
                <TextArea name="description" label="Description" rows={2} />
                <Checkbox name="isPublic" label="Show on public profile" defaultChecked />
              </AdminForm>
            </Card>
          </div>
        </div>
      </div>
      <div className="mt-6 max-w-3xl">
        <ResearchPanel field="personId" id={id} />
      </div>
    </>
  );
}
