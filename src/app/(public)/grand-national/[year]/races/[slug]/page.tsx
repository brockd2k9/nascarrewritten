import { RaceView, raceMetadata } from "@/components/public/views/RaceView";
import { GRAND_NATIONAL_SLUG } from "@/lib/series";

// The NASCAR Grand National Series; the page itself lives in the shared view.
type Props = { params: Promise<{ year: string; slug: string }> };

export async function generateMetadata(p: Props) {
  return raceMetadata({ ...p, seriesSlug: GRAND_NATIONAL_SLUG });
}

export default async function Page(p: Props) {
  return RaceView({ ...p, seriesSlug: GRAND_NATIONAL_SLUG });
}
