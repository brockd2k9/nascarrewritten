"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const GROUPS: { label: string; items: { href: string; label: string }[] }[] = [
  { label: "Overview", items: [{ href: "/admin", label: "Dashboard" }] },
  {
    label: "Competition",
    items: [
      { href: "/admin/seasons", label: "Seasons" },
      { href: "/admin/races", label: "Races" },
      { href: "/admin/import", label: "Import Data" },
      { href: "/admin/points-systems", label: "Points Systems" },
      { href: "/admin/series", label: "Series" },
    ],
  },
  {
    label: "Register",
    items: [
      { href: "/admin/people", label: "Drivers & People" },
      { href: "/admin/teams", label: "Teams" },
      { href: "/admin/manufacturers", label: "Manufacturers" },
      { href: "/admin/tracks", label: "Tracks" },
    ],
  },
  {
    label: "Editorial",
    items: [
      { href: "/admin/editorial", label: "Editorial Desk" },
      { href: "/admin/content", label: "Recaps, Bios & Articles" },
      { href: "/admin/content/backups", label: "Article Backups" },
      { href: "/admin/media", label: "Media Library" },
      { href: "/admin/timeline", label: "Timeline" },
      { href: "/admin/front-page", label: "Front Page" },
    ],
  },
  {
    label: "Canon",
    items: [
      { href: "/admin/canon", label: "Archive Completion" },
      { href: "/admin/canon/continuity", label: "Continuity Checker" },
      { href: "/admin/divergence", label: "Decisions & Divergence" },
      { href: "/admin/storylines", label: "Storylines & Rivalries" },
      { href: "/admin/research", label: "Research" },
      { href: "/admin/historical", label: "Real-Life Reference Data" },
      { href: "/admin/history", label: "Change History" },
    ],
  },
  {
    label: "Simulation Center",
    items: [
      { href: "/admin/simulation", label: "Overview" },
      { href: "/admin/simulation/race", label: "Race Simulator" },
      { href: "/admin/simulation/season", label: "Season Simulator" },
      { href: "/admin/simulation/ratings/driver", label: "Driver Management" },
      { href: "/admin/simulation/relationships", label: "Driver Relationships" },
      { href: "/admin/simulation/ratings/team", label: "Team Management" },
      { href: "/admin/simulation/ratings/manufacturer", label: "Manufacturer Management" },
      { href: "/admin/simulation/ratings/track", label: "Tracks" },
      { href: "/admin/simulation/eras", label: "Historical Eras" },
      { href: "/admin/simulation/silly-season", label: "Silly Season" },
      { href: "/admin/simulation/safety", label: "Safety" },
      { href: "/admin/simulation/sponsors", label: "Sponsors" },
      { href: "/admin/simulation/factories", label: "Factory Programs" },
      { href: "/admin/simulation/rules", label: "Rules & Schedule" },
      { href: "/admin/simulation/crew-chiefs", label: "Crew Chiefs" },
      { href: "/admin/simulation/ripples", label: "Ripple Effects" },
      { href: "/admin/simulation/consequences", label: "Consequence Review" },
      { href: "/admin/simulation/runs", label: "Simulation History" },
      { href: "/admin/simulation/settings", label: "Simulation Settings" },
    ],
  },
  {
    label: "System",
    items: [
      { href: "/admin/statistics", label: "Statistics Engine" },
      { href: "/admin/settings", label: "Universe Settings" },
    ],
  },
];

export function AdminNav() {
  const path = usePathname();
  // The most specific matching entry is the active one (/admin/canon vs /admin/canon/continuity).
  const all = GROUPS.flatMap((g) => g.items.map((i) => i.href));
  const activeHref = all
    .filter((h) => (h === "/admin" ? path === "/admin" : path === h || path.startsWith(`${h}/`)))
    .sort((a, b) => b.length - a.length)[0];
  return (
    <nav aria-label="Administration" className="space-y-4 text-sm">
      {GROUPS.map((g) => (
        <div key={g.label}>
          <div className="display text-[0.7rem] tracking-[0.2em] text-gold-2 font-semibold px-3 mb-1">{g.label}</div>
          <ul>
            {g.items.map((i) => {
              const active = i.href === activeHref;
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    aria-current={active ? "page" : undefined}
                    className={`block px-3 py-1 border-l-4 ${active ? "border-red bg-paper/10 text-paper" : "border-transparent text-paper/75 hover:text-paper hover:bg-paper/5"}`}
                  >
                    {i.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
