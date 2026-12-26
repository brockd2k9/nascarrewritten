import { RaceView, raceMetadata } from "@/components/public/views/RaceView";

// The premier (Cup) series; the page itself lives in the shared view.
type Props = { params: Promise<{ year: string; slug: string }> };

export async function generateMetadata(p: Props) {
  return raceMetadata({ ...p });
}

export default async function Page(p: Props) {
  return RaceView({ ...p });
}
