/**
 * Public navigation. Only sections that are built and backed by data appear
 * here — the archive never links to a placeholder. Later phases add Record
 * Book, Compare and Search when they exist.
 */
export const PUBLIC_NAV = [
  { href: "/", label: "Home" },
  { href: "/seasons", label: "Seasons" },
  { href: "/drivers", label: "Drivers" },
  { href: "/teams", label: "Teams" },
  { href: "/manufacturers", label: "Manufacturers" },
  { href: "/tracks", label: "Tracks" },
] as const;
