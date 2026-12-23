import type { Photo } from "@/lib/queries/editorial";
import { UNKNOWN_CREDIT } from "@/editorial/media-format";

export type ProfileKind = "driver" | "team" | "track" | "make";

/** Logos are shown whole on white; portraits and track pictures fill their frame. */
const LOGO: Record<ProfileKind, boolean> = { driver: false, team: true, track: false, make: true };
const NOUN: Record<ProfileKind, string> = { driver: "Portrait", team: "Logo", track: "Picture", make: "Logo" };

/** Initials for the placeholder: "Lee Petty" → "LP", "Daytona Beach Road Course" → "DB". */
function initials(name: string) {
  const words = name.replace(/[“”"'(),]/g, " ").split(/\s+/).filter((w) => /^[A-Za-z0-9]/.test(w) && !/^(the|of|and|&|jr\.?|sr\.?|ii|iii)$/i.test(w));
  return (words.slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?").slice(0, 2);
}

/**
 * A driver's portrait, a team's or manufacturer's logo, or a track's picture.
 * Without one, a neutral placeholder with initials (no invented image).
 */
export function ProfilePicture({ photo, name, kind, size = "sm" }: { photo: Photo | null | undefined; name: string; kind: ProfileKind; size?: "xs" | "sm" | "lg" }) {
  const logo = LOGO[kind];
  const box =
    size === "lg"
      ? "w-full aspect-[4/3]"
      : size === "sm"
        ? `${kind === "driver" ? "rounded-full" : ""} w-10 h-10 shrink-0`
        : `${kind === "driver" ? "rounded-full" : ""} w-7 h-7 shrink-0`;
  if (!photo) {
    return (
      <span
        aria-hidden="true"
        className={`${box} inline-flex items-center justify-center overflow-hidden bg-chrome text-paper display font-bold ${size === "lg" ? "text-6xl" : size === "sm" ? "text-sm" : "text-[0.65rem]"} tracking-wider`}
        title={`No ${NOUN[kind].toLowerCase()} yet`}
      >
        {initials(name)}
      </span>
    );
  }
  const img = (
    <img
      src={photo.url}
      alt={size === "lg" ? `${name}: ${NOUN[kind].toLowerCase()}` : ""}
      loading="lazy"
      width={photo.width ?? undefined}
      height={photo.height ?? undefined}
      className={`${box} ${logo ? "object-contain bg-white p-0.5" : "object-cover bg-paper-2"} ${size !== "lg" ? "border border-rule" : ""}`}
    />
  );
  if (size !== "lg") return img;
  return (
    <figure className="border-t-4 border-ink pt-1">
      {img}
      <figcaption className="photo-caption">
        {photo.caption ?? photo.title}
        {photo.year && !photo.caption?.includes(String(photo.year)) ? ` (${photo.year})` : ""} <span className="photo-credit">{photo.credit ?? UNKNOWN_CREDIT}</span>
      </figcaption>
    </figure>
  );
}
