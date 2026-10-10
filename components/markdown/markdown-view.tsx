"use client";

import DOMPurify from "isomorphic-dompurify";
import ReactMarkdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";

export function MarkdownView({ markdown }: { markdown: string }) {
  const clean = DOMPurify.sanitize(markdown);
  return (
    <div className="space-y-3 text-sm leading-6">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        components={{
          a: (props) => <a {...props} className="text-[var(--gold)] underline" target="_blank" rel="noreferrer" />,
          code: ({ children, className }) => {
            const text = String(children).replace(/\n$/, "");
            if (!className) return <code className="rounded bg-black/30 px-1">{text}</code>;
            return <pre className="overflow-x-auto rounded-lg bg-black/40 p-3 text-xs">{text}</pre>;
          },
        }}
      >
        {clean}
      </ReactMarkdown>
    </div>
  );
}
