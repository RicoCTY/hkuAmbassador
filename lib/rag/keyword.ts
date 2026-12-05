import { foldToSimplified } from "@/lib/chinese-script";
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
  const lower = foldToSimplified(input).toLowerCase();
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

const topicExpansions: { pattern: RegExp; terms: string }[] = [
  {
    pattern:
      /肚餓|肚饿|好餓|好饿|餓咗|饿了|食飯|吃饭|搵食|揾食|找吃|嘢食|野食|食嘢|吃东西|餐廳|餐厅|飯堂|饭堂|食堂|美食|下午茶|早餐|午餐|晚餐|宵夜|茶餐廳|茶餐厅|冰室|有啲咩食|有咩食|有乜食|食啲咩|食咩|食乜|好食|好吃|吃什么|吃啥|想食|想吃|有冇嘢食|有没有吃|買嘢食|买吃的|醫肚|医肚|開餐|开餐|hungry|starving|food|eat|dining|lunch|dinner|breakfast|snack|restaurant|canteen|eatery|eateries|bite to eat/i,
    terms:
      "Campus eateries dining restaurant canteen TamJai SamGor Subway Starbucks CYM Canteen Hong Kong Daily Union Restaurant JuYing Tai 27 Kebab House BIJAS Vegetarian Asian Gourmet Urban Coffee Roaster so330 Composite Building Centennial Campus Main Campus Sassoon Road",
  },
  {
    pattern: /咖啡|飲嘢|饮嘢|喝咖啡|奶茶|飲茶|喝东西|飲啲咩|喝什么|買嘢飲|买喝的|starbucks|星巴克|cafe|coffee|latte|espresso|drink/i,
    terms:
      "Campus eateries Starbucks Coffee Urban Coffee Roaster so330 Composite Building Library Building Old Wing William M.W. Mong Block",
  },
  {
    pattern: /素食|食素|吃素|齋|斋|vegetarian|vegan|salad|healthy/i,
    terms: "Campus eateries BIJAS Vegetarian Run Run Shaw Tower Centennial Campus Wholesome Hub",
  },
  {
    pattern: /譚仔|谭仔|米線|米线|noodle|asian/i,
    terms: "Campus eateries TamJai SamGor Asian Gourmet Jockey Club Tower Run Run Shaw Tower Centennial Campus Exit C1",
  },
  {
    pattern: /香江|冰室|cym|莊月明|庄月明/i,
    terms: "CYM Canteen Hong Kong Daily Chong Yuet Ming Cultural Centre Amenities Centre Exit A2 footbridge",
  },
  {
    pattern: /聚英|太古|方樹泉|方树泉|kebab|清真|halal/i,
    terms: "Campus eateries JuYing Tai 27 Kebab House Fong Shu Chuen Amenities Centre Swire Building Ebeneezer",
  },
  {
    pattern: /三文治|三明治|subway|sandwich|快餐|輕食|轻食/i,
    terms: "Campus eateries Subway Kiosk Sandwich Club Run Run Shaw Podium Laboratory Block alfafa bistro",
  },
  {
    pattern: /學生會|学生会|union|黃克競|黄克竞/i,
    terms: "Campus eateries Union Restaurant Haking Wong Building podium",
  },
  {
    pattern: /韓|韩|korean|台式|台灣|台湾|tai/i,
    terms: "Campus eateries OORI HANSIK TAI TAI FOODTOPIA Composite Building",
  },
  {
    pattern: /圖書館|图书馆|溫書|温书|自修|自習|自习|借書|借书|睇書|看书|靜|安静|library|libraries|study\s*(?:space|room|area|spot)|where\s+(?:to|can i)\s+study|reading\s*room/i,
    terms:
      "HKU Libraries Main Library Chi Wah Learning Commons Music Library Dental Library Law Library Yu Chun Keung Medical Library Run Run Shaw Tower",
  },
  {
    pattern: /智華|智华|學習共享|学习共享|learning commons|cwlc/i,
    terms: "Chi Wah Learning Commons Centennial Campus study space",
  },
  {
    pattern:
      /博物館|博物馆|展覽|展览|藝術|艺术|參觀|参观|打卡|影相|拍照|行下|行吓|逛逛|景點|景点|好睇|好玩|睇乜|看什么|有咩睇|有啲咩睇|落雨|下雨|室內|室内|第一次|tour|visit|museum|gallery|art|exhibition|sightseeing|walk|rain|indoor/i,
    terms:
      "Visiting HKU Campus places Main Building Loke Yew Hall Red Wall Centennial Campus University Museum and Art Gallery Fung Ping Shan Building Stephen Hui Geological Museum Hong Kong Biodiversity Museum",
  },
  {
    pattern: /紅牆|红墙|紅場|红场|red wall|百周年|百週年/i,
    terms: "Centennial Campus Red Wall Exit C1 Jockey Club Tower Run Run Shaw Tower Chi Wah Learning Commons",
  },
  {
    pattern: /本部|陸佑堂|陆佑堂|鐘樓|钟楼|main building|loke yew/i,
    terms: "Main Building Loke Yew Hall Exit A2 University Street Pokfulam Road",
  },
  {
    pattern: /地質|地质|化石|礦石|矿石|石頭|石头|geolog/i,
    terms: "HKU museums Stephen Hui Geological Museum James Hsioung Lee Science Building",
  },
  {
    pattern: /生物|標本|标本|動物|动物|昆蟲|昆虫|biodivers/i,
    terms: "HKU museums Hong Kong Biodiversity Museum Kadoorie Biological Sciences Building",
  },
  {
    pattern: /美術|美术|文物|陶瓷|書畫|书画|umag|馮平山|冯平山/i,
    terms: "University Museum and Art Gallery UMAG Fung Ping Shan Building Bonham Road",
  },
  {
    pattern: /港鐵|港铁|地鐵|地铁|出口|點去|点去|點樣去|点样去|怎麼去|怎么去|邊度|哪里|在哪|地址|位置|交通|巴士|的士|mtr|exit|station|bus|taxi|direction|address|location|campus/i,
    terms:
      "Where HKU is HKU campuses Pokfulam Road HKU Station Exit A2 Exit C1 Main Campus Centennial Campus Sassoon Road",
  },
  {
    pattern: /沙宣道|瑪麗|玛丽|醫學院|医学院|sassoon|medical|醫院|医院/i,
    terms: "HKU campuses Sassoon Road Campus William M.W. Mong Block Laboratory Block",
  },
  {
    pattern:
      /學院|学院|學系|学系|專業|专业|科目|讀咩|读什么|課程|课程|文學院|理學院|工學院|工程|商學院|經管|法學院|法律|醫學院|醫學|牙醫|牙科|建築|教育|社會科學|計算機|電腦|數據|人工智能|faculty|faculties|school|department|major|programme|program|subject|arts|science|engineering|business|law|medicine|dentistry|architecture|education|computing/i,
    terms:
      "HKU faculties and schools Architecture Arts Business Economics Computing Data Science Dentistry Education Engineering Law Medicine Science Social Sciences",
  },
  {
    pattern:
      /入學|入学|申請|申请|報讀|报读|招生|收生|聯招|联招|成績|成绩|分數|分数|學費|学费|獎學金|奖学金|研究生|碩士|硕士|本科|admiss|apply|application|jupas|non-jupas|dse|ib|tuition|scholarship|undergraduate|postgraduate/i,
    terms: "Undergraduate admissions HKU apply JUPAS Non-JUPAS international",
  },
  {
    pattern:
      /歷史|历史|創校|创校|年份|幾時|什么时候|幾大|多大|幾多學生|多少学生|人數|人数|排名|簡介|简介|咩大學|什么大学|特色|history|founded|size|students|staff|ranking|about|comprehensive|research/i,
    terms: "About HKU HKU history How large HKU is research-led comprehensive university 1911 students",
  },
  {
    pattern:
      /宿舍|舍堂|社團|社团|學會|学会|課外活動|课外活动|運動|运动|輔導|辅导|支援|生活|聯絡|联络|聯繫|联系|電話|电话|電郵|电邮|查詢|查询|hall|dorm|club|society|sport|student life|cedars|contact|phone|email|enquiry/i,
    terms: "CEDARS student life HKU contact halls clubs counselling enquiries",
  },
];

/**
 * Bridges Cantonese / Mandarin / casual English queries to the English campus knowledge corpus
 * so BM25 retrieval finds the right passages even when the query shares zero words with the note.
 */
export function expandQueryForRetrieval(query: string): string {
  const folded = foldToSimplified(query);
  const extras: string[] = [];
  for (const rule of topicExpansions) {
    if (rule.pattern.test(query) || rule.pattern.test(folded)) extras.push(rule.terms);
  }
  return extras.length > 0 ? `${query}\n${extras.join(" ")}` : query;
}

export function keywordRetrieve(query: string, passages: Passage[], limit = 4): Passage[] {
  const expanded = expandQueryForRetrieval(query);
  return bm25Rank(expanded, passages, (passage) => `${passage.title}\n${passage.title}\n${passage.content}`, {
    limit,
  }).map((entry) => entry.item);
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
  let rest = foldToSimplified(query).toLowerCase().replace(foldToSimplified(alias).toLowerCase(), " ");
  for (const phrase of gluePhrases) {
    const bit = foldToSimplified(phrase).toLowerCase();
    if (/\p{Script=Han}/u.test(bit)) rest = rest.replaceAll(bit, " ");
    else rest = rest.replace(new RegExp(`\\b${bit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), " ");
  }
  return rest.replace(/[^\p{L}\p{N}]+/gu, "");
}

function asksOnlyWhere(query: string, alias: string) {
  return leftoverTopic(query, alias).length === 0;
}

function bestAliasScore(query: string, faq: CampusFaq) {
  const foldedQuery = foldToSimplified(query);
  const questions = [faq.question_en, faq.question_zh_hk, faq.question_zh_cn].map((item) =>
    foldToSimplified(item).toLowerCase(),
  );
  if (questions.some((item) => item === foldedQuery)) return 1;
  let best = 0;
  for (const alias of faq.aliases) {
    const candidate = foldToSimplified(alias.trim()).toLowerCase();
    if (!candidate) continue;
    if (foldedQuery === candidate) return 1;
    if (candidate.length < 2 || !foldedQuery.includes(candidate)) continue;
    const coverage = candidate.length / Math.max(foldedQuery.length, 1);
    const isGeneric = genericAliases.has(alias.trim().toLowerCase()) || genericAliases.has(candidate);
    const score = isGeneric ? coverage * 0.45 : Math.min(0.97, 0.42 + coverage * 0.55);
    const located = !isGeneric && candidate.length >= 2 && asksOnlyWhere(foldedQuery, candidate) ? 0.93 : 0;
    best = Math.max(best, score, located);
  }
  return best;
}

/**
 * How safely this one FAQ can answer the query.
 * A generic alias such as "圖書館" or "幾點開" cannot carry a question that also names something else.
 */
export function scoreFaqCandidate(query: string, faq: CampusFaq) {
  const normalized = foldToSimplified(query.trim()).toLowerCase();
  if (!normalized || normalized.length > 160) return 0;

  const alias = bestAliasScore(normalized, faq);
  const faqText = foldToSimplified([faq.question_en, faq.question_zh_hk, faq.question_zh_cn, faq.aliases.join(" ")].join("\n"));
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
  /有啲咩食|有咩食|有乜食|有咩好食|有啲咩好食|食啲咩|有什么吃|有什么好吃|吃啥|有啲咩餐厅|有什么餐厅|有哪些餐厅|可以食|可以吃|where (?:can i |to )?eat|what (?:to |can i )?eat|what restaurants|边度食|哪里吃|哪里吃饭/i;
const specificFoodOutlet =
  /谭仔|聚英|starbucks|subway|cym|香江|grove|kebab|bijas|urban coffee|union restaurant|wholesome|sandwich club|1887|so330|vending|ebeneezer|ebeneezers/i;

export function matchFaqClient(query: string, faqs: CampusFaq[]): ClientFaqMatch | null {
  if (!query.trim() || faqs.length === 0) return null;

  const folded = foldToSimplified(query);
  if (generalFoodList.test(folded) && !specificFoodOutlet.test(folded)) {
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
