import { SectionHeading } from "@/components/ui/SectionHeading";

/** An index page in two parts: the active ones now, then those who raced before but are not active. */
export function ActiveSections({
  year,
  noun,
  active,
  former,
  formerVerb = "raced",
}: {
  year: number | null;
  noun: string;
  active: React.ReactNode;
  former: React.ReactNode;
  formerVerb?: string;
}) {
  return (
    <>
      <section className="mb-10" data-testid="active">
        <SectionHeading kicker={year ? `The ${year} season` : undefined}>Active</SectionHeading>
        {active ?? (
          <p className="text-sm text-ink-3">
            No active {noun}
            {year ? ` in ${year}` : ""}.
          </p>
        )}
      </section>
      <section data-testid="former">
        <SectionHeading kicker={`${formerVerb[0]!.toUpperCase()}${formerVerb.slice(1)} before`}>Not active</SectionHeading>
        {former ?? <p className="text-sm text-ink-3">None.</p>}
      </section>
    </>
  );
}
