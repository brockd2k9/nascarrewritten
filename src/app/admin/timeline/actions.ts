"use server";

import { z } from "zod";
import { createTimelineEvent, deleteTimelineEvent, eventFromDivergence, TIMELINE_CATEGORIES, updateTimelineEvent, type TimelineEventInput } from "@/domain/timeline";
import { resolveRef } from "@/editorial/refs";
import { handleCommand, handleForm } from "@/lib/admin-actions";
import { checkbox, DomainError, enumField, optDate, optText, reqInt, reqText, type ActionState } from "@/lib/validation/form";

const schema = z.object({
  year: reqInt(1900, 2100),
  date: optDate(),
  category: enumField(TIMELINE_CATEGORIES),
  title: reqText(200),
  description: optText(4000),
  importance: reqInt(1, 3),
  isPublic: checkbox(),
  person: optText(200),
  person2: optText(200),
  links: optText(1000),
});

/** Turn the form's references into the event's link fields. */
async function toInput(d: z.infer<typeof schema>): Promise<TimelineEventInput> {
  const out: TimelineEventInput = {
    year: d.year,
    date: d.date,
    category: d.category,
    title: d.title,
    description: d.description,
    importance: d.importance,
    isPublic: d.isPublic,
    personId: null,
    person2Id: null,
    teamId: null,
    trackId: null,
    manufacturerId: null,
    raceId: null,
    seasonId: null,
    documentId: null,
  };
  for (const [ref, key] of [[d.person, "personId"], [d.person2, "person2Id"]] as const) {
    if (!ref) continue;
    const r = await resolveRef(ref.includes(":") ? ref : `driver:${ref}`);
    if (r.field !== "personId") throw new DomainError("The person fields take driver:slug.");
    out[key] = r.id;
  }
  for (const ref of (d.links ?? "").split(/[,\n]/).map((s) => s.trim()).filter(Boolean)) {
    const r = await resolveRef(ref);
    if (r.field === "personId") throw new DomainError("Put people in the person fields.");
    if (out[r.field]) throw new DomainError(`Only one ${r.field.replace("Id", "")} can be linked.`);
    out[r.field] = r.id;
  }
  return out;
}

export async function createTimelineEventAction(_p: ActionState, fd: FormData) {
  return handleForm(fd, schema, async (d, actor) => {
    const row = await createTimelineEvent(actor, await toInput(d));
    return `/admin/timeline/${row.id}?saved=1`;
  });
}

export async function updateTimelineEventAction(id: string, _p: ActionState, fd: FormData) {
  return handleForm(fd, schema, async (d, actor) => {
    await updateTimelineEvent(actor, id, await toInput(d));
    return `/admin/timeline/${id}?saved=1`;
  });
}

export async function deleteTimelineEventAction(id: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    await deleteTimelineEvent(actor, id);
    return "/admin/timeline";
  });
}

export async function eventFromDivergenceAction(noteId: string, _p: ActionState, _fd: FormData) {
  return handleCommand(async (actor) => {
    const row = await eventFromDivergence(actor, noteId);
    return `/admin/timeline/${row.id}?saved=1`;
  });
}
