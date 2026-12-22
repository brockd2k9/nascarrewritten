import type { Surface } from "./types";

/**
 * A rough lap time for tracks with no recorded speed, used only to turn
 * simulated lead-lap gaps into seconds. The speeds are the model's own round
 * numbers for the kind of track and the year: estimates, never historical
 * facts, and never shown as anyone's speed.
 */
const YEARS = [1950, 1960, 1970, 1990];
/** [track length in miles, mph in each of YEARS]. */
const PAVED: [number, number[]][] = [
  [0.25, [44, 49, 55, 62]],
  [0.5, [58, 68, 84, 95]],
  [1, [82, 104, 130, 142]],
  [1.5, [100, 130, 157, 172]],
  [2.5, [125, 150, 190, 200]],
];
const DIRT: [number, number[]][] = [
  [0.25, [40, 45, 50, 50]],
  [0.5, [56, 66, 78, 78]],
  [1, [82, 92, 100, 100]],
  [1.5, [88, 98, 105, 105]],
];
const SAND: [number, number[]][] = [[4, [99, 140, 140, 140]]];
const ROAD: [number, number[]][] = [[2, [65, 90, 111, 118]]];

function interpolate(xs: number[], ys: number[], x: number) {
  if (x <= xs[0]!) return ys[0]!;
  for (let i = 1; i < xs.length; i++) {
    if (x <= xs[i]!) return ys[i - 1]! + ((ys[i]! - ys[i - 1]!) * (x - xs[i - 1]!)) / (xs[i]! - xs[i - 1]!);
  }
  return ys[ys.length - 1]!;
}

export function estimatedSpeedMph(t: { lengthMiles: number; surface: Surface; roadCourse: boolean; year: number }): number {
  const table = t.surface === "SAND" ? SAND : t.roadCourse ? ROAD : t.surface === "DIRT" || t.surface === "MIXED" ? DIRT : PAVED;
  return Math.round(interpolate(table.map(([miles]) => miles), table.map(([, mph]) => interpolate(YEARS, mph, t.year)), t.lengthMiles));
}
