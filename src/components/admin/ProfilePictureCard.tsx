import Link from "next/link";
import { ActionButton } from "@/components/admin/ActionButton";
import { AdminForm } from "@/components/admin/AdminForm";
import { FieldRow, NumberField, TextField } from "@/components/admin/fields";
import { Card } from "@/components/admin/ui";
import { mediaUrl, photoCredit, UNKNOWN_CREDIT } from "@/editorial/media-format";
import { db } from "@/lib/db";
import { removeProfilePictureAction, setProfilePictureAction } from "@/app/admin/media/actions";

type Field = "personId" | "teamId" | "trackId" | "manufacturerId";
const TITLE: Record<Field, string> = { personId: "Profile Picture", teamId: "Team Logo", trackId: "Track Picture", manufacturerId: "Manufacturer Logo" };
const LOGO: Record<Field, boolean> = { personId: false, teamId: true, trackId: false, manufacturerId: true };

/**
 * The page's profile picture (its PRIMARY image) with a quick upload. Shown on
 * the public profile and next to the name in the public lists.
 */
export async function ProfilePictureCard({ field, id, name, back }: { field: Field; id: string; name: string; back: string }) {
  const link = await db.mediaLink.findFirst({ where: { [field]: id, role: "PRIMARY" }, include: { media: true } });
  const noun = TITLE[field].toLowerCase();
  return (
    <Card title={TITLE[field]}>
      {link ? (
        <div className="flex gap-3 items-start text-sm mb-3">
          <img
            src={mediaUrl(link.media)}
            alt=""
            className={`w-28 aspect-[4/3] border border-rule ${LOGO[field] ? "object-contain bg-white" : "object-cover bg-paper-2"}`}
          />
          <div className="min-w-0 space-y-1">
            <Link className="link block truncate" href={`/admin/media/${link.media.id}`}>{link.media.title}</Link>
            <div className="text-xs text-ink-3 italic">{photoCredit(link.media) ?? UNKNOWN_CREDIT}</div>
            {!link.media.isPublic && <div className="text-xs text-warn">Private in the Media Library: not shown publicly.</div>}
            <ActionButton action={removeProfilePictureAction.bind(null, link.id, back)} label="Remove" variant="secondary" confirm={`Take this ${noun} off the page? The image stays in the Media Library.`} />
          </div>
        </div>
      ) : (
        <p className="text-sm text-ink-3 mb-3">None yet. The public site shows a plain placeholder with initials.</p>
      )}
      <AdminForm action={setProfilePictureAction.bind(null, field, id, name, back)} submitLabel={link ? "Replace" : "Upload"}>
        <label className="block">
          <span className="display text-xs font-semibold tracking-wider text-ink-2">Image <span className="text-red">*</span></span>
          <input type="file" name="file" accept="image/jpeg,image/png,image/gif,image/webp" className="mt-1 block text-sm" />
          <span className="block text-xs text-ink-3 mt-0.5">JPEG, PNG, GIF or WebP, up to 15 MB.{LOGO[field] ? " A PNG with a transparent background works best for a logo." : ""}</span>
        </label>
        <FieldRow>
          <NumberField name="year" label="Year" />
          <TextField name="photographer" label={LOGO[field] ? "Designer" : "Photographer"} />
        </FieldRow>
        <FieldRow>
          <TextField name="source" label="Source" />
          <TextField name="rights" label="Rights" />
        </FieldRow>
        <p className="text-xs text-ink-3">Credits are optional and stored exactly as entered; blank shows as unknown. The previous {noun} stays on the page as a gallery photo.</p>
      </AdminForm>
    </Card>
  );
}
