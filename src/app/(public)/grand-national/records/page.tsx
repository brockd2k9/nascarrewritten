import { RecordsView } from "@/components/public/RecordsView";

export const metadata = { title: "Grand National Record Book" };

export default function RecordsPage() {
  return <RecordsView kind="grand-national" />;
}
