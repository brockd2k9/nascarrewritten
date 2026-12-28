import Link from "next/link";
import { SectionHeading } from "@/components/ui/SectionHeading";

export const metadata = { title: "Compare" };

export default function ComparePage() {
  return (
    <>
      <SectionHeading as="h1" kicker="Side by side">Compare</SectionHeading>
      <div className="grid max-w-4xl gap-6 md:grid-cols-2">
        <section className="border-t-4 border-red bg-paper p-4">
          <h2 className="display text-2xl font-bold"><Link className="hover:text-red" href="/compare/drivers">Driver vs. Driver</Link></h2>
          <p className="mt-1 text-sm text-ink-2">
            Two drivers&apos; careers, seasons, tracks, teams and head-to-head record, in the Cup Series, the Grand National Series or both side by side.
          </p>
        </section>
        <section className="border-t-4 border-navy bg-paper p-4">
          <h2 className="display text-2xl font-bold"><Link className="hover:text-red" href="/compare/real-life">Rewritten vs. Real Life</Link></h2>
          <p className="mt-1 text-sm text-ink-2">A driver&apos;s figures in this archive beside verified real-world figures, with their sources.</p>
        </section>
      </div>
    </>
  );
}
