/**
 * Track classification used for schedule balance (the Grand National Series
 * must be mostly short tracks). The project had no classification before the
 * 1987–1991 expansion; this one goes by layout length and shape:
 *   short track    under 1 mile
 *   intermediate   1 mile to under 2 miles
 *   superspeedway  2 miles or more
 *   road course    any road, street or beach-road layout
 * A layout with no recorded length is UNKNOWN, never guessed.
 * Mirrored by scripts/research/expansion-1987-1991/build-schedules.py.
 */
export type TrackClass = "SHORT_TRACK" | "INTERMEDIATE" | "SUPERSPEEDWAY" | "ROAD_COURSE" | "UNKNOWN";

export const TRACK_CLASS_LABEL: Record<TrackClass, string> = {
  SHORT_TRACK: "Short track",
  INTERMEDIATE: "Intermediate",
  SUPERSPEEDWAY: "Superspeedway",
  ROAD_COURSE: "Road course",
  UNKNOWN: "Unclassified",
};

export function classifyTrack(layout: { lengthMiles: number | null; shape: string | null }): TrackClass {
  if (layout.shape && /ROAD_COURSE|STREET_COURSE/.test(layout.shape)) return "ROAD_COURSE";
  const m = layout.lengthMiles;
  if (m == null) return "UNKNOWN";
  if (m < 1) return "SHORT_TRACK";
  if (m < 2) return "INTERMEDIATE";
  return "SUPERSPEEDWAY";
}
