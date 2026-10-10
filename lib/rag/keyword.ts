import type { Passage } from "@/lib/prompt";

const stopwords = new Set(["the", "and", "for", "are", "was", "with", "this", "that", "from", "where", "what", "when", "how", "who", "is", "of", "to", "in", "on"]);

export function tokenize(input: string) {
  const lower = input.toLowerCase();
  const words = lower
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 2 && !stopwords.has(word));
  const han = [...lower.matchAll(/\p{Script=Han}/gu)].map((match) => match[0]);
  const bigrams: string[] = [];
  for (let index = 0; index < han.length - 1; index += 1) {
    bigrams.push(han[index] + han[index + 1]);
  }
  return [...words, ...han, ...bigrams];
}

export function keywordRetrieve(query: string, passages: Passage[], limit = 4): Passage[] {
  const terms = tokenize(query);
  if (terms.length === 0) return [];

  return passages
    .map((passage) => {
      const haystack = `${passage.title}\n${passage.content}`.toLowerCase();
      const score = terms.reduce((total, term) => total + (haystack.includes(term) ? 1 : 0), 0);
      return { passage, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((item) => item.passage);
}
