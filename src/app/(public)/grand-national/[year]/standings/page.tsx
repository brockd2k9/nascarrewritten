import { StandingsView, standingsMetadata } from "@/components/public/views/StandingsView";
import { GRAND_NATIONAL_SLUG } from "@/lib/series";

// The NASCAR Grand National Series; the page itself lives in the shared view.
type Props = { params: Promise<{ year: string }>; searchParams: Promise<{ round?: string; owners?: string }> };

export async function generateMetadata(p: Props) {
  return standingsMetadata({ ...p, seriesSlug: GRAND_NATIONAL_SLUG });
}

export default async function Page(p: Props) {
  return StandingsView({ ...p, seriesSlug: GRAND_NATIONAL_SLUG });
}
