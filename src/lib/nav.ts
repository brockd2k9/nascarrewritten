/**
 * Public navigation. Only sections that are built and backed by data appear
 * here — the archive never links to a placeholder. Search is still to come.
 */
export const PUBLIC_NAV = [
  { href: "/", label: "Home" },
  { href: "/seasons", label: "Seasons" },
  { href: "/grand-national", label: "Grand National" },
  { href: "/drivers", label: "Drivers" },
  { href: "/teams", label: "Teams" },
  { href: "/manufacturers", label: "Manufacturers" },
  { href: "/tracks", label: "Tracks" },
  { href: "/crown-jewels", label: "Crown Jewels" },
  { href: "/records", label: "Record Book" },
  { href: "/compare", label: "Compare" },
  { href: "/timeline", label: "Timeline" },
  { href: "/news", label: "News Archive" },
] as const;
