import ReactMarkdown from "react-markdown";
import { UNKNOWN_CREDIT } from "@/editorial/media-format";

/**
 * Render editorial markdown. Raw HTML is not rendered (react-markdown
 * default). Images are shown only from the archive's own media library
 * (photo tokens render as `![caption](/media/… "credit")`), as a captioned
 * figure; any other image reference is dropped.
 */
export function Markdown({ children, className = "prose-archive" }: { children: string; className?: string }) {
  return (
    <div className={className}>
      <ReactMarkdown
        components={{
          a: ({ href, children: c }) => (
            <a href={href} rel={href?.startsWith("/") ? undefined : "noopener noreferrer"}>
              {c}
            </a>
          ),
          // Spans, not <figure>: the image sits inside a paragraph.
          img: ({ src, alt, title }) =>
            typeof src === "string" && src.startsWith("/media/") ? (
              <span className="photo-inline">
                <img src={src} alt={alt ?? ""} loading="lazy" />
                <span className="photo-caption">
                  {alt && <span>{alt} </span>}
                  <span className="photo-credit">{title || UNKNOWN_CREDIT}</span>
                </span>
              </span>
            ) : null,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
