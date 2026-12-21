"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PUBLIC_NAV } from "@/lib/nav";

export function SiteNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="bg-red text-paper sticky top-0 z-30 shadow-md">
      <ul className="mx-auto max-w-7xl px-4 flex flex-wrap">
        {PUBLIC_NAV.map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`display block px-3 py-2 text-[0.95rem] font-semibold tracking-wider border-b-4 ${
                  active ? "border-paper bg-red-2 text-paper" : "border-transparent text-paper/90 hover:text-paper hover:bg-red-2"
                }`}
              >
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
