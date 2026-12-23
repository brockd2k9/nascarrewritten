import { ResearchPanel } from "@/components/admin/ResearchPanel";
import { ProfilePictureCard } from "@/components/admin/ProfilePictureCard";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, Hidden, NumberField, PartialDateField, Select, TextField } from "@/components/admin/fields";
import { Card, EmptyRow, PageHeader, SavedNotice } from "@/components/admin/ui";
import { enumOptions } from "@/lib/admin-actions";
import { db } from "@/lib/db";
import { formatPartialDate } from "@/lib/dates";
import { displayName, humanize, sortName, yearRange } from "@/lib/format";
import { ENUMS } from "@/lib/validation/entities";
import { addOwnershipAction, addTeamNameAction, deleteOwnershipAction, deleteTeamAction, deleteTeamNameAction, updateTeamAction } from "../actions";
import { TeamForm } from "../TeamForm";

export default async function EditTeamPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string }> }) {
  const { id } = await params;
  const { saved } = await searchParams;
  const [team, owners] = await Promise.all([
    db.team.findUnique({
      where: { id },
      include: {
        names: { orderBy: { startYear: "asc" } },
        ownerships: { include: { person: true }, orderBy: { startDate: "asc" } },
      },
    }),
    db.person.findMany({ orderBy: [{ lastName: "asc" }, { firstName: "asc" }], select: { id: true, firstName: true, lastName: true, suffix: true, roles: true } }),
  ]);
  if (!team) notFound();
  const history = await db.contentDocument.findFirst({ where: { kind: "TEAM_HISTORY", teamId: id }, select: { id: true } });
  const ownerOptions = owners
    .sort((a, b) => Number(b.roles.includes("OWNER")) - Number(a.roles.includes("OWNER")))
    .map((p) => ({ value: p.id, label: `${sortName(p)}${p.roles.includes("OWNER") ? "" : " (not marked owner)"}` }));

  return (
    <>
      <PageHeader
        title={team.name}
        kicker="Team"
        back={{ href: "/admin/teams", label: "Teams" }}
        actions={
          <>
            <Link className="btn btn-secondary" href={`/teams/${team.slug}`} target="_blank">Public page ↗</Link>
            <Link className="btn btn-secondary" href={history ? `/admin/content/${history.id}` : `/admin/content/new?kind=TEAM_HISTORY&target=${id}`}>
              {history ? "Edit history" : "Write history"}
            </Link>
            <ActionButton action={deleteTeamAction.bind(null, id)} label="Delete" confirm="Delete this team?" />
          </>
        }
      />
      <SavedNotice saved={saved} />
      <div className="grid gap-6 xl:grid-cols-2">
        <TeamForm action={updateTeamAction.bind(null, id)} team={team} />
        <div className="space-y-6">
          <ProfilePictureCard field="teamId" id={id} name={team.name} back={`/admin/teams/${id}`} />
          <Card title="Ownership">
            <table className="agate mb-4">
              <thead><tr><th>Owner</th><th>Role</th><th>From</th><th>To</th><th></th></tr></thead>
              <tbody>
                {team.ownerships.length === 0 && <EmptyRow cols={5}>No owners recorded.</EmptyRow>}
                {team.ownerships.map((o) => (
                  <tr key={o.id}>
                    <td><Link className="link" href={`/admin/people/${o.personId}`}>{displayName(o.person)}</Link></td>
                    <td className="text-xs">{humanize(o.role)}{o.sharePercent ? ` (${o.sharePercent.toString()}%)` : ""}</td>
                    <td className="text-xs">{formatPartialDate(o.startDate, o.startPrecision, "short") ?? "—"}</td>
                    <td className="text-xs">{formatPartialDate(o.endDate, o.endPrecision, "short") ?? "—"}</td>
                    <td className="r"><ActionButton action={deleteOwnershipAction.bind(null, o.id, id)} label="Remove" confirm="Remove this ownership record?" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {ownerOptions.length === 0 ? (
              <p className="text-sm text-ink-3">Add the owner under <Link className="link" href="/admin/people/new">Drivers &amp; People</Link> first.</p>
            ) : (
              <AdminForm action={addOwnershipAction} submitLabel="Add owner" compact>
                <Hidden name="teamId" value={id} />
                <FieldRow>
                  <Select name="personId" label="Person" required options={ownerOptions} placeholder="— Choose —" />
                  <Select name="role" label="Role" options={enumOptions(ENUMS.ownershipRole)} defaultValue="PRINCIPAL" />
                </FieldRow>
                <FieldRow cols={3}>
                  <PartialDateField name="start" label="From" hint="YYYY[-MM[-DD]]" />
                  <PartialDateField name="end" label="To" hint="Blank = ongoing/unknown" />
                  <NumberField name="sharePercent" label="Share %" decimal />
                </FieldRow>
              </AdminForm>
            )}
          </Card>
          <Card title="Name History">
            <table className="agate mb-4">
              <tbody>
                {team.names.length === 0 && <EmptyRow cols={3}>No other names recorded.</EmptyRow>}
                {team.names.map((n) => (
                  <tr key={n.id}>
                    <td>{n.name}</td>
                    <td className="num">{yearRange(n.startYear, n.endYear) ?? "—"}</td>
                    <td className="r"><ActionButton action={deleteTeamNameAction.bind(null, n.id, id)} label="Remove" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <AdminForm action={addTeamNameAction} submitLabel="Add name" compact>
              <Hidden name="teamId" value={id} />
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
        <ResearchPanel field="teamId" id={id} />
      </div>
    </>
  );
}
