import { Markdown } from "@/components/ui/Markdown";
import { UNKNOWN_CREDIT } from "@/editorial/media-format";
import { formatPartialDate } from "@/lib/dates";
import type { Photo, RenderedDocument } from "@/lib/queries/editorial";
import { listItems } from "@/editorial/sections";

/** A captioned photograph with its recorded credit (never an invented one). */
export function PhotoFigure({ p, size = "full" }: { p: Photo; size?: "full" | "thumb" }) {
  return (
    <figure className={size === "thumb" ? "" : "border-t-4 border-ink pt-1"}>
      <img
        src={p.url}
        alt={p.fallback === "builtin" ? "" : (p.caption ?? p.title)}
        loading="lazy"
        width={p.width ?? undefined}
        height={p.height ?? undefined}
        className={size === "thumb" ? "w-full aspect-[4/3] object-cover bg-paper-2" : "w-full h-auto bg-paper-2"}
      />
      {p.fallback !== "builtin" && (
        <figcaption className="photo-caption">
          {p.caption ?? p.title}
          {p.year && !p.caption?.includes(String(p.year)) ? ` (${p.year})` : ""} <span className="photo-credit">{p.credit ?? UNKNOWN_CREDIT}</span>
        </figcaption>
      )}
    </figure>
  );
}

export function PhotoGallery({ photos, title = "Photographs" }: { photos: Photo[]; title?: string }) {
  if (!photos.length) return null;
  return (
    <section className="mt-6">
      <h3 className="display font-bold text-lg uppercase border-b-2 border-ink mb-3">{title}</h3>
      <div className="grid gap-4 grid-cols-2 md:grid-cols-3">
        {photos.map((p) => (
          <PhotoFigure key={p.id} p={p} size="thumb" />
        ))}
      </div>
    </section>
  );
}

/**
 * A published biography, recap, summary or history, laid out like a press
 * guide: lede in larger type, sections under ruled headings, list sections
 * as tight columns, sources in small print at the foot.
 */
export function EditorialDoc({ doc, showHeader = false, headline = false }: { doc: RenderedDocument; showHeader?: boolean; headline?: boolean }) {
  const lede = doc.sections.find((s) => s.style === "lede");
  const asides = doc.sections.filter((s) => s.style === "aside");
  const main = doc.sections.filter((s) => s.style !== "lede" && s.style !== "aside");
  const single = main.length === 1 && !lede;
  return (
    <article>
      {showHeader && (
        <header className="mb-4">
          {headline && <h2 className="font-sans font-bold text-3xl leading-tight">{doc.title}</h2>}
          {doc.subtitle && <p className="text-lg text-ink-2 font-sans">{doc.subtitle}</p>}
          {(doc.byline || doc.date) && (
            <p className="display text-xs tracking-[0.15em] text-ink-3 mt-1">
              {doc.byline}
              {doc.byline && doc.date ? " · " : ""}
              {doc.date && formatPartialDate(doc.date, "DAY")}
            </p>
          )}
        </header>
      )}
      {doc.lead && <div className="mb-4"><PhotoFigure p={doc.lead} /></div>}
      <div className="prose-archive">
        {lede && <div className="lede"><Markdown className="">{lede.markdown}</Markdown></div>}
        {main.map((s) =>
          single ? (
            <Markdown key={s.key} className="">{s.markdown}</Markdown>
          ) : s.style === "list" ? (
            <section key={s.key}>
              <h3>{s.label}</h3>
              <ul className="md:columns-2 gap-8">
                {listItems(s.markdown).map((item, n) => (
                  <li key={n} className="break-inside-avoid"><Markdown className="inline">{item}</Markdown></li>
                ))}
              </ul>
            </section>
          ) : (
            <section key={s.key}>
              <h3>{s.label}</h3>
              <Markdown className="">{s.markdown}</Markdown>
            </section>
          ),
        )}
      </div>
      <PhotoGallery photos={doc.gallery} />
      {asides.map((s) => (
        <aside key={s.key} className="mt-6 border-t border-rule pt-2 text-xs text-ink-3">
          <div className="display tracking-wider font-semibold mb-1">{s.label}</div>
          <Markdown className="[&_p]:mb-1">{s.markdown}</Markdown>
        </aside>
      ))}
    </article>
  );
}
