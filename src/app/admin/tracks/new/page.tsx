import { PageHeader } from "@/components/admin/ui";
import { createTrackAction } from "../actions";
import { TrackForm } from "../TrackForm";

export const metadata = { title: "New track" };

export default function NewTrackPage() {
  return (
    <>
      <PageHeader title="New Track" back={{ href: "/admin/tracks", label: "Tracks" }} />
      <div className="max-w-3xl"><TrackForm action={createTrackAction} /></div>
    </>
  );
}
