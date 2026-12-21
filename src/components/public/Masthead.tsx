import Image from "next/image";
import Link from "next/link";
import { formatPartialDate } from "@/lib/dates";
import type { Universe } from "@/lib/universe";

export function Masthead({ universe }: { universe: Universe }) {
  return (
    <header className="bg-chrome text-paper relative overflow-hidden">
      <div className="relative mx-auto max-w-7xl px-4 py-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <Link href="/" className="block shrink-0">
          <Image
            src="/nascar-rewritten-logo.png"
            alt={universe.siteTitle}
            width={758}
            height={240}
            priority
            unoptimized
            className="h-14 md:h-20 w-auto"
          />
        </Link>
        <div className="text-right display text-sm tracking-wider leading-tight">
          <div className="text-paper/90">{formatPartialDate(universe.currentDate, "DAY")}</div>
          <div className="text-paper/60">Records complete through the {universe.lastCompletedYear} season</div>
        </div>
      </div>
    </header>
  );
}
