import ReactMarkdown from "react-markdown";

/** Render editorial markdown. Raw HTML is not rendered (react-markdown default). */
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
          img: () => null,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
