import Link from "next/link";
import { PUBLIC_NAV } from "@/lib/nav";
import type { Universe } from "@/lib/universe";

export function SiteFooter({ universe }: { universe: Universe }) {
  return (
    <footer className="mt-16 bg-chrome text-paper/80">
      <div className="h-1 bg-red" />
      <div className="mx-auto max-w-7xl px-4 py-8 grid gap-6 md:grid-cols-[2fr_1fr] text-sm">
        <div>
          <div className="display text-paper text-xl font-bold">{universe.siteTitle}</div>
          <p className="mt-2 max-w-prose">
            Results, statistics and history of stock car racing&apos;s premier series and, from 1984, the Grand National series, compiled race by race from the official
            record. Figures marked <span className="text-paper">—</span> are not known; figures marked{" "}
            <span className="text-paper">†</span> are compiled from incomplete records.
          </p>
        </div>
        <ul className="grid grid-cols-2 gap-1 display tracking-wider">
          {PUBLIC_NAV.map((n) => (
            <li key={n.href}>
              <Link href={n.href} className="hover:text-paper">
                {n.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <div className="border-t border-paper/15 py-3 text-center text-xs display tracking-widest text-paper/50">
        © {universe.currentYear} {universe.siteTitle}
        <span className="mx-2" aria-hidden="true">·</span>
        {/* /login goes straight on to /admin when already signed in. */}
        <Link href="/login" rel="nofollow" className="hover:text-gold-2">
          Admin
        </Link>
      </div>
    </footer>
  );
}
