export type TextChunk = {
  content: string;
  index: number;
  heading?: string;
};

const HEADING_RE = /^(#{1,4})\s+(.+)$/;

/**
 * Heading-aware Markdown chunker.
 * Preserves section headings as context breadcrumbs when splitting longer documents,
 * while keeping short single-section notes whole and respecting the target chunk size.
 */
export function chunkText(input: string, size = 800, overlap = 120): TextChunk[] {
  const normalized = input.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const blocks = normalized
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  const chunks: TextChunk[] = [];
  const headingStack: { level: number; text: string }[] = [];
  let current = "";
  let currentHeading = "";

  const breadcrumb = () => headingStack.map((h) => h.text).join(" > ");

  const withPrefix = (body: string, heading: string) => {
    const trimmed = body.trim();
    if (!trimmed) return "";
    if (!heading || trimmed.startsWith(`#`) || trimmed.startsWith(`[${heading}]`)) return trimmed;
    const prefixed = `[${heading}]\n${trimmed}`;
    return prefixed.length <= size ? prefixed : trimmed;
  };

  const push = (value: string, heading: string) => {
    const content = withPrefix(value, heading);
    if (!content) return;
    chunks.push({
      content,
      index: chunks.length,
      ...(heading ? { heading } : {}),
    });
  };

  for (const block of blocks) {
    const headingMatch = block.match(HEADING_RE);
    if (headingMatch && !block.includes("\n")) {
      if (current) {
        push(current, currentHeading);
        current = "";
      }
      const level = headingMatch[1]!.length;
      const text = headingMatch[2]!.trim();
      while (headingStack.length > 0 && headingStack[headingStack.length - 1]!.level >= level) {
        headingStack.pop();
      }
      headingStack.push({ level, text });
      currentHeading = breadcrumb();
      continue;
    }

    const activeHeading = breadcrumb();
    const prefixBudget = activeHeading ? activeHeading.length + 3 : 0;
    const effectiveSize = Math.max(200, size - prefixBudget);

    if (`${current}\n\n${block}`.trim().length <= effectiveSize) {
      current = current ? `${current}\n\n${block}` : block;
      currentHeading = activeHeading;
      continue;
    }

    if (current) push(current, currentHeading);

    if (block.length <= effectiveSize) {
      current = block;
      currentHeading = activeHeading;
      continue;
    }

    let start = 0;
    while (start < block.length) {
      const end = Math.min(block.length, start + size);
      push(block.slice(start, end), activeHeading);
      if (end === block.length) break;
      start = Math.max(start + 1, end - overlap);
    }
    current = "";
  }

  if (current) push(current, currentHeading);
  return chunks;
}
