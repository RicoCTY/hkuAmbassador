import type { Passage } from "@/lib/prompt";
import type { CampusFaq } from "@/lib/rag/faq-utils";

const stopwords = new Set([
  "the",
  "and",
  "for",
  "are",
  "was",
  "with",
  "this",
  "that",
  "from",
  "where",
  "what",
  "when",
  "how",
  "who",
  "is",
  "of",
  "to",
  "in",
  "on",
  "do",
  "can",
  "i",
  "a",
  "an",
]);

/**
 * CJK-bigram + Latin word tokenizer suitable for English, Traditional/Simplified Chinese, and Cantonese.
 */
export function tokenize(input: string): string[] {
  const lower = input.toLowerCase();
  const words = lower
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1 && !stopwords.has(word) && !/^\p{Script=Han}+$/u.test(word));

  const han = [...lower.matchAll(/\p{Script=Han}/gu)].map((match) => match[0]);
  const bigrams: string[] = [];
  for (let index = 0; index < han.length - 1; index += 1) {
    bigrams.push(han[index] + han[index + 1]);
  }
  return [...words, ...han, ...bigrams];
}

type IndexedDoc<T> = {
  item: T;
  tokens: string[];
  tf: Map<string, number>;
  length: number;
};

/**
 * Pure TypeScript BM25 ranker — runs identically on mobile browsers (Tier 0) and serverless functions.
 */
export function bm25Rank<T>(
  query: string,
  items: T[],
  getText: (item: T) => string,
  options: { k1?: number; b?: number; limit?: number } = {},
): { item: T; score: number }[] {
  const queryTerms = tokenize(query);
  if (queryTerms.length === 0 || items.length === 0) return [];

  const k1 = options.k1 ?? 1.5;
  const b = options.b ?? 0.75;
  const limit = options.limit ?? 5;

  const docs: IndexedDoc<T>[] = items.map((item) => {
    const tokens = tokenize(getText(item));
    const tf = new Map<string, number>();
    for (const token of tokens) {
      tf.set(token, (tf.get(token) ?? 0) + 1);
    }
    return { item, tokens, tf, length: Math.max(1, tokens.length) };
  });

  const avgdl = docs.reduce((sum, doc) => sum + doc.length, 0) / docs.length;
  const uniqueQuery = [...new Set(queryTerms)];
  const df = new Map<string, number>();
  for (const term of uniqueQuery) {
    let count = 0;
    for (const doc of docs) {
      if (doc.tf.has(term)) count += 1;
    }
    df.set(term, count);
  }

  const N = docs.length;
  return docs
    .map((doc) => {
      let score = 0;
      for (const term of uniqueQuery) {
        const freq = doc.tf.get(term) ?? 0;
        if (freq === 0) continue;
        const docFreq = df.get(term) ?? 0;
        const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
        const numerator = freq * (k1 + 1);
        const denominator = freq + k1 * (1 - b + b * (doc.length / avgdl));
        score += idf * (numerator / denominator);
      }
      return { item: doc.item, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, bItem) => bItem.score - a.score)
    .slice(0, limit);
}

export function keywordRetrieve(query: string, passages: Passage[], limit = 4): Passage[] {
  return bm25Rank(query, passages, (passage) => `${passage.title}\n${passage.content}`, { limit }).map(
    (entry) => entry.item,
  );
}

export type ClientFaqMatch = {
  faq: CampusFaq;
  confidence: number;
};

/** Short labels that show up inside unrelated questions. They must not win on their own. */
const genericAliases = new Set([
  "library",
  "libraries",
  "opening hours",
  "hours",
  "mtr",
  "exit",
  "圖書館",
  "图书馆",
  "幾點開",
  "几点开",
  "開放時間",
  "开放时间",
  "餐廳",
  "餐厅",
  "飯堂",
  "饭堂",
  "出口",
]);

function contentTokens(input: string) {
  return tokenize(input).filter((token) => token.length >= 2);
}

const gluePhrases = [
  "where can i find",
  "where can i",
  "where is the",
  "where is",
  "where are",
  "how's",
  "how do i get to the",
  "how do i get to",
  "how can i get to the",
  "how can i get to",
  "how to get to the",
  "how to get to",
  "how do i go to",
  "which way to the",
  "which way to",
  "what is the",
  "what is",
  "what's the",
  "tell me about the",
  "tell me about",
  "can you tell me",
  "咁我要",
  "咁要",
  "我想",
  "我要",
  "可唔可以",
  "可不可以",
  "幫我",
  "帮我",
  "咁",
  "呀",
  "啊",
  "呢",
  "嗎",
  "吗",
  "啦",
  "香港大學入面",
  "香港大学里面",
  "港大入面",
  "港大里面",
  "港大裡面",
  "喺邊度",
  "喺边度",
  "喺邊",
  "喺边",
  "在哪裡",
  "在哪里",
  "在哪兒",
  "在哪儿",
  "在什麼地方",
  "在什么地方",
  "在哪",
  "點樣去",
  "点样去",
  "怎樣去",
  "怎样去",
  "怎麼走",
  "怎么走",
  "怎麼去",
  "怎么去",
  "如何去",
  "點去",
  "点去",
  "點行",
  "点行",
  "係咩",
  "是什么",
  "是什麼",
  "有什麼吃",
  "有什么吃",
  "有咩食",
  "可以食",
  "可以吃",
  "幾點開",
  "几点开",
  "開放時間",
  "开放时间",
  "香港大學",
  "香港大学",
  "university of hong kong",
  "港大",
  "hku",
  "please",
  "there",
  "about",
  "the",
  "can",
  "are",
  "for",
  "and",
  "to",
  "at",
  "in",
  "on",
  "of",
  "me",
  "my",
  "do",
  "is",
  "a",
  "an",
  "i",
].sort((a, b) => b.length - a.length);

function leftoverTopic(query: string, alias: string) {
  let rest = query.toLowerCase().replace(alias.toLowerCase(), " ");
  for (const phrase of gluePhrases) {
    const bit = phrase.toLowerCase();
    if (/\p{Script=Han}/u.test(bit)) rest = rest.replaceAll(bit, " ");
    else rest = rest.replace(new RegExp(`\\b${bit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), " ");
  }
  return rest.replace(/[^\p{L}\p{N}]+/gu, "");
}

function asksOnlyWhere(query: string, alias: string) {
  return leftoverTopic(query, alias).length === 0;
}

function bestAliasScore(query: string, faq: CampusFaq) {
  const questions = [faq.question_en, faq.question_zh_hk, faq.question_zh_cn].map((item) => item.toLowerCase());
  if (questions.some((item) => item === query)) return 1;
  let best = 0;
  for (const alias of faq.aliases) {
    const candidate = alias.trim().toLowerCase();
    if (!candidate) continue;
    if (query === candidate) return 1;
    if (candidate.length < 2 || !query.includes(candidate)) continue;
    const coverage = candidate.length / Math.max(query.length, 1);
    const score = genericAliases.has(candidate) ? coverage * 0.45 : Math.min(0.97, 0.42 + coverage * 0.55);
    const located =
      !genericAliases.has(candidate) && candidate.length >= 2 && asksOnlyWhere(query, candidate) ? 0.93 : 0;
    best = Math.max(best, score, located);
  }
  return best;
}

/**
 * How safely this one FAQ can answer the query.
 * A generic alias such as "圖書館" or "幾點開" cannot carry a question that also names something else.
 */
export function scoreFaqCandidate(query: string, faq: CampusFaq) {
  const normalized = query.trim().toLowerCase();
  if (!normalized || normalized.length > 160) return 0;

  const alias = bestAliasScore(normalized, faq);
  const faqText = [faq.question_en, faq.question_zh_hk, faq.question_zh_cn, faq.aliases.join(" ")].join("\n");
  const queryTokens = contentTokens(normalized);
  const faqTokens = new Set(contentTokens(faqText));
  const faqPlain = faqText.toLowerCase();
  const extra = queryTokens.filter((token) => {
    if (faqTokens.has(token)) return false;
    // A Chinese bigram sitting between two known words is glue, not a new topic.
    if (/^\p{Script=Han}{2}$/u.test(token)) {
      return !faqPlain.includes(token[0]!) || !faqPlain.includes(token[1]!);
    }
    return true;
  });
  const overlap = queryTokens.length === 0 ? 0 : (queryTokens.length - extra.length) / queryTokens.length;
  let score = Math.max(alias, Math.min(0.99, alias * 0.35 + overlap * 0.8));
  // "文學院喺邊" already names the place. The bigrams in 喺邊 are not a second topic.
  if (extra.length > 0 && alias < 0.9) score *= 0.5 ** extra.length;
  return score;
}

/**
 * Tier 0 matcher. Returns a match only when one FAQ clearly covers the question.
 */
const generalFoodList =
  /有咩食|有什麼吃|有什么吃|有啲咩餐廳|有什麼餐廳|有什么餐厅|有哪些餐廳|有哪些餐厅|可以食|可以吃|where (?:can i |to )?eat|what (?:to |can i )?eat|what restaurants|邊度食|哪里吃|哪里吃饭/i;
const specificFoodOutlet =
  /譚仔|聚英|starbucks|subway|cym|香江|grove|kebab|bijas|urban coffee|union restaurant|wholesome|sandwich club|1887|so330|vending|ebeneezer|ebeneezers/i;

export function matchFaqClient(query: string, faqs: CampusFaq[]): ClientFaqMatch | null {
  if (!query.trim() || faqs.length === 0) return null;

  if (generalFoodList.test(query) && !specificFoodOutlet.test(query)) {
    const menu = faqs.find((faq) => faq.slug === "campus-eateries");
    if (menu) return { faq: menu, confidence: 0.95 };
  }

  const combined = faqs
    .map((faq) => ({ faq, confidence: scoreFaqCandidate(query, faq) }))
    .sort((a, bItem) => bItem.confidence - a.confidence);

  return pickConfidentMatch(combined);
}

export function pickConfidentMatch<T extends { confidence: number }>(ranked: T[]): T | null {
  const top = ranked[0];
  const second = ranked[1];
  if (!top) return null;
  const gap = second ? top.confidence - second.confidence : 1;
  if (top.confidence >= 0.9) return top;
  if (top.confidence >= 0.72 && gap >= 0.12) return top;
  return null;
}
