"use client";

import DOMPurify from "isomorphic-dompurify";
import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";

function CodeBlock({ code, language }: { code: string; language: string }) {
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void import("shiki").then(async ({ codeToHtml }) => {
      const highlighted = await codeToHtml(code, { lang: language || "text", theme: "github-dark" });
      if (!cancelled) setHtml(highlighted);
    });
    return () => {
      cancelled = true;
    };
  }, [code, language]);
  if (!html) return <pre className="overflow-x-auto rounded-lg bg-black/40 p-3 text-xs">{code}</pre>;
  return <div className="overflow-x-auto text-xs" dangerouslySetInnerHTML={{ __html: html }} />;
}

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
            const language = /language-([\w-]+)/.exec(className || "")?.[1] ?? "";
            if (!className) return <code className="rounded bg-black/30 px-1">{text}</code>;
            return <CodeBlock code={text} language={language} />;
          },
        }}
      >
        {clean}
      </ReactMarkdown>
    </div>
  );
}
