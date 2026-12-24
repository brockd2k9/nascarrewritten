import { RaceView, raceTitle } from "@/components/public/RaceView";

type Props = { params: Promise<{ year: string; slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { year, slug } = await params;
  return { title: await raceTitle("grand-national", year, slug) };
}

export default async function RacePage({ params }: Props) {
  const { year, slug } = await params;
  return <RaceView kind="grand-national" year={year} slug={slug} />;
}
