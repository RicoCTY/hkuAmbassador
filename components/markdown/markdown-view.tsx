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
          a: (props) => (
            <a {...props} className="text-primary underline underline-offset-2" target="_blank" rel="noreferrer" />
          ),
          code: ({ children, className }) => {
            const text = String(children).replace(/\n$/, "");
            if (!className) return <code className="rounded bg-primary/10 px-1 text-foreground">{text}</code>;
            return <pre className="overflow-x-auto rounded-lg bg-muted p-3 text-xs text-foreground">{text}</pre>;
          },
        }}
      >
        {clean}
      </ReactMarkdown>
    </div>
  );
}
