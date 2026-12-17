import "server-only";
import { db } from "@/lib/db";
import { displayName } from "@/lib/format";

/**
 * Dropdown / type-ahead options for the results grid and race-day editors.
 * Labels are unique: people sharing a name are told apart by their slug.
 */
export async function personOptions() {
  const people = await db.person.findMany({
    select: { id: true, firstName: true, lastName: true, suffix: true, nickname: true, slug: true, middleName: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  const count = new Map<string, number>();
  for (const p of people) count.set(displayName(p), (count.get(displayName(p)) ?? 0) + 1);
  return people.map((p) => ({ id: p.id, label: count.get(displayName(p))! > 1 ? `${displayName(p)} (${p.slug})` : displayName(p) }));
}

export async function teamOptions() {
  const teams = await db.team.findMany({ select: { id: true, name: true, slug: true }, orderBy: { name: "asc" } });
  const count = new Map<string, number>();
  for (const t of teams) count.set(t.name, (count.get(t.name) ?? 0) + 1);
  return teams.map((t) => ({ id: t.id, label: count.get(t.name)! > 1 ? `${t.name} (${t.slug})` : t.name }));
}

export async function manufacturerOptions() {
  return (await db.manufacturer.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } })).map((m) => ({ id: m.id, label: m.name }));
}

export async function carModelOptions() {
  return (await db.carModel.findMany({ select: { id: true, name: true, manufacturerId: true, firstYear: true }, orderBy: { name: "asc" } })).map((m) => ({
    id: m.id,
    label: m.name,
    manufacturerId: m.manufacturerId,
  }));
}
