import { StandingsView } from "@/components/public/StandingsView";

type Props = { params: Promise<{ year: string }>; searchParams: Promise<{ round?: string; owners?: string }> };

export async function generateMetadata({ params }: Props) {
  const { year } = await params;
  return { title: `${year} Grand National Point Standings` };
}

export default async function StandingsPage({ params, searchParams }: Props) {
  return <StandingsView kind="grand-national" year={(await params).year} query={await searchParams} />;
}
