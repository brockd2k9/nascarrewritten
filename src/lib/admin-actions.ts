import "server-only";
import { redirect } from "next/navigation";
import type { z } from "zod";
import type { Actor } from "@/domain/audit";
import { requireAdmin } from "@/lib/auth/guard";
import { DomainError, errorState, formToObject, zodErrorState, type ActionState } from "@/lib/validation/form";

/**
 * Standard admin form pipeline: authorize → validate → run the domain
 * service → redirect (or return errors to the form). Every admin server
 * action goes through here, so none can skip the authorization check.
 */
export async function handleForm<S extends z.ZodType>(
  fd: FormData,
  schema: S,
  fn: (data: z.output<S>, actor: Actor, reason: string | null) => Promise<string | void>,
): Promise<ActionState> {
  const user = await requireAdmin();
  const parsed = schema.safeParse(formToObject(fd));
  if (!parsed.success) return zodErrorState(parsed.error, fd);
  const reason = String(fd.get("_reason") ?? "").trim() || null;
  let destination: string | void;
  try {
    destination = await fn(parsed.data, { id: user.id }, reason);
  } catch (e) {
    if (e instanceof DomainError) return errorState(e.message, fd, e.fieldErrors);
    console.error(e);
    return errorState(`Something went wrong while saving. Nothing was changed. (${technicalDetail(e)})`, fd);
  }
  if (destination) redirect(destination);
  return { ok: true, message: "Saved.", submission: Date.now() };
}

/** For actions without a schema (delete, publish…). */
export async function handleCommand(fn: (actor: Actor) => Promise<string | void>): Promise<ActionState> {
  const user = await requireAdmin();
  let destination: string | void;
  try {
    destination = await fn({ id: user.id });
  } catch (e) {
    if (e instanceof DomainError) return { ok: false, message: e.message, submission: Date.now() };
    console.error(e);
    return { ok: false, message: `Something went wrong. Nothing was changed. (${technicalDetail(e)})`, submission: Date.now() };
  }
  if (destination) redirect(destination);
  return { ok: true, message: "Done.", submission: Date.now() };
}

/**
 * A short, admin-only description of an unexpected error (its kind and the
 * first line of its message), so a failure can be reported and traced
 * without the server log.
 */
export function technicalDetail(e: unknown): string {
  const name = e instanceof Error ? e.name : "Error";
  const code = typeof e === "object" && e && "code" in e && typeof (e as { code: unknown }).code === "string" ? ` ${(e as { code: string }).code}` : "";
  const first = (e instanceof Error ? e.message : String(e)).split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return `${name}${code}: ${first.length > 160 ? `${first.slice(0, 157)}...` : first}`;
}

/** Options for <Select> from enum values. */
export function enumOptions(values: readonly string[]) {
  return values.map((v) => ({ value: v, label: v.charAt(0) + v.slice(1).toLowerCase().replace(/_/g, " ") }));
}
