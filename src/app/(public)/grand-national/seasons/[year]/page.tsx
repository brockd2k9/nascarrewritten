import { SeasonView } from "@/components/public/SeasonView";

type Props = { params: Promise<{ year: string }> };

export async function generateMetadata({ params }: Props) {
  const { year } = await params;
  return { title: `${year} Grand National Season` };
}

export default async function SeasonPage({ params }: Props) {
  return <SeasonView kind="grand-national" year={(await params).year} />;
}
