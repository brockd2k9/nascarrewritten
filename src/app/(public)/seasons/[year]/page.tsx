import { SeasonView } from "@/components/public/SeasonView";

type Props = { params: Promise<{ year: string }> };

export async function generateMetadata({ params }: Props) {
  const { year } = await params;
  return { title: `${year} Season` };
}

export default async function SeasonPage({ params }: Props) {
  return <SeasonView kind="premier" year={(await params).year} />;
}
