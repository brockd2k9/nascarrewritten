import "server-only";
import type { z } from "zod";
import type { divergenceSchema } from "@/lib/validation/entities";
import type { Actor } from "./audit";
import { createRow, deleteRow, updateRow } from "./crud";

type Input = z.infer<typeof divergenceSchema>;

export const createDivergence = (actor: Actor, input: Input) =>
  createRow(actor, "DivergenceNote", "divergenceNote", input, `Divergence note: ${input.title}`);
export const updateDivergence = (actor: Actor, id: string, input: Input, reason?: string | null) =>
  updateRow(actor, "DivergenceNote", "divergenceNote", id, input, `Updated divergence note: ${input.title}`, reason);
export const deleteDivergence = (actor: Actor, id: string) => deleteRow(actor, "DivergenceNote", "divergenceNote", id, "Deleted divergence note");
