import { ResearchPanel } from "@/components/admin/ResearchPanel";
import { ProfilePictureCard } from "@/components/admin/ProfilePictureCard";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, Hidden, NumberField, TextField } from "@/components/admin/fields";
import { Card, EmptyRow, PageHeader, SavedNotice } from "@/components/admin/ui";
import { db } from "@/lib/db";
import { fmtMiles, humanize, yearRange } from "@/lib/format";
import { addLayoutAction, addTrackNameAction, deleteLayoutAction, deleteTrackAction, deleteTrackNameAction, updateTrackAction } from "../actions";
import { LayoutForm } from "../LayoutForm";
import { TrackForm } from "../TrackForm";

export default async function EditTrackPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const track = await db.track.findUnique({
    where: { id },
    include: {
      names: { orderBy: { startYear: "asc" } },
      layouts: { orderBy: { validFrom: "asc" }, include: { _count: { select: { races: true } } } },
    },
  });
  if (!track) notFound();
  const history = await db.contentDocument.findFirst({ where: { kind: "TRACK_HISTORY", trackId: id }, select: { id: true } });
  return (
    <>
      <PageHeader
        title={track.name}
        kicker="Track"
        back={{ href: "/admin/tracks", label: "Tracks" }}
        actions={
          <>
            <Link className="btn btn-secondary" href={`/tracks/${track.slug}`} target="_blank">Public page ↗</Link>
            <Link className="btn btn-secondary" href={history ? `/admin/content/${history.id}` : `/admin/content/new?kind=TRACK_HISTORY&target=${id}`}>
              {history ? "Edit history" : "Write history"}
            </Link>
            <ActionButton action={deleteTrackAction.bind(null, id)} label="Delete" confirm="Delete this track?" />
          </>
        }
      />
      <SavedNotice saved={saved} />
      <div className="grid gap-6 xl:grid-cols-2">
        <TrackForm action={updateTrackAction.bind(null, id)} track={track} />
        <div className="space-y-6">
          <ProfilePictureCard field="trackId" id={id} name={track.name} back={`/admin/tracks/${id}`} />
          <Card title="Configurations">
            <table className="agate mb-4">
              <thead><tr><th>Layout</th><th className="r">Length</th><th>Surface</th><th>Years</th><th className="r">Races</th><th></th></tr></thead>
              <tbody>
                {track.layouts.length === 0 && <EmptyRow cols={6}>No layouts yet.</EmptyRow>}
                {track.layouts.map((l) => (
                  <tr key={l.id}>
                    <td><Link className="link" href={`/admin/tracks/${id}/layouts/${l.id}`}>{l.name}</Link></td>
                    <td className="r">{fmtMiles(l.lengthMiles) ?? "—"}</td>
                    <td>{humanize(l.surface)}</td>
                    <td className="num">{yearRange(l.validFrom, l.validTo) ?? "—"}</td>
                    <td className="r">{l._count.races}</td>
                    <td className="r"><ActionButton action={deleteLayoutAction.bind(null, l.id, id)} label="Remove" confirm="Remove this layout?" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <LayoutForm action={addLayoutAction} trackId={id} />
          </Card>
          <Card title="Name History">
            <table className="agate mb-4">
              <thead><tr><th>Name</th><th>Years</th><th></th></tr></thead>
              <tbody>
                {track.names.length === 0 && <EmptyRow cols={3}>No earlier names recorded.</EmptyRow>}
                {track.names.map((n) => (
                  <tr key={n.id}>
                    <td>{n.name}</td>
                    <td className="num">{yearRange(n.startYear, n.endYear) ?? "—"}</td>
                    <td className="r"><ActionButton action={deleteTrackNameAction.bind(null, n.id, id)} label="Remove" confirm="Remove this name?" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <AdminForm action={addTrackNameAction} submitLabel="Add name" compact>
              <Hidden name="trackId" value={id} />
              <TextField name="name" label="Name" required />
              <FieldRow>
                <NumberField name="startYear" label="From" />
                <NumberField name="endYear" label="Until" />
              </FieldRow>
            </AdminForm>
          </Card>
        </div>
      </div>
      <div className="mt-6 max-w-3xl">
        <ResearchPanel field="trackId" id={id} />
      </div>
    </>
  );
}
