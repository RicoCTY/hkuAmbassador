export type TextChunk = {
  content: string;
  index: number;
};

export function chunkText(input: string, size = 800, overlap = 120): TextChunk[] {
  const normalized = input.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const blocks = normalized
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean);

  const chunks: TextChunk[] = [];
  let current = "";

  const push = (value: string) => {
    const content = value.trim();
    if (!content) return;
    chunks.push({ content, index: chunks.length });
  };

  for (const block of blocks) {
    if (`${current}\n\n${block}`.trim().length <= size) {
      current = current ? `${current}\n\n${block}` : block;
      continue;
    }

    if (current) push(current);

    if (block.length <= size) {
      current = block;
      continue;
    }

    let start = 0;
    while (start < block.length) {
      const end = Math.min(block.length, start + size);
      push(block.slice(start, end));
      if (end === block.length) break;
      start = Math.max(start + 1, end - overlap);
    }
    current = "";
  }

  if (current) push(current);
  return chunks;
}
