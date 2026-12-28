import { SeasonView, seasonMetadata } from "@/components/public/views/SeasonView";

// The premier (Cup) series; the page itself lives in the shared view.
type Props = { params: Promise<{ year: string }> };

export async function generateMetadata(p: Props) {
  return seasonMetadata({ ...p });
}

export default async function Page(p: Props) {
  return SeasonView({ ...p });
}
