/**
 * A finishing interval behind the winner, as results print it: "-.035" and
 * "-1.204" (seconds) on the lead lap, "-1 lap" / "-3 laps" otherwise. The
 * winner gets "—"; a lead-lap car with neither a known nor an estimated lap time gets "Lead lap";
 * a car that did not start gets "".
 */
export function formatInterval(r: { finishPosition: number | null; behindLaps?: number | null; behindSeconds?: number | null }): string {
  if (r.finishPosition == null || r.behindLaps == null) return "";
  if (r.finishPosition === 1) return "—";
  if (r.behindLaps > 0) return `-${r.behindLaps} lap${r.behindLaps === 1 ? "" : "s"}`;
  if (r.behindSeconds == null) return "Lead lap";
  // Nobody but the winner is level with the winner: .001 is the smallest gap printed.
  const s = Math.max(0.001, r.behindSeconds).toFixed(3);
  return `-${s.startsWith("0.") ? s.slice(1) : s}`;
}
