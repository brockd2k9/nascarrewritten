import { SeasonView, seasonMetadata } from "@/components/public/views/SeasonView";
import { GRAND_NATIONAL_SLUG } from "@/lib/series";

// The NASCAR Grand National Series; the page itself lives in the shared view.
type Props = { params: Promise<{ year: string }> };

export async function generateMetadata(p: Props) {
  return seasonMetadata({ ...p, seriesSlug: GRAND_NATIONAL_SLUG });
}

export default async function Page(p: Props) {
  return SeasonView({ ...p, seriesSlug: GRAND_NATIONAL_SLUG });
}
