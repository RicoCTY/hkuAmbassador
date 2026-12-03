import type { Passage } from "@/lib/prompt";
import type { QuickLink } from "@/lib/rag/faq-utils";

const EATERIES = "https://catering.hku.hk/en/eateries/";
const MAP = "https://www.maps.hku.hk/";
const CYM_ROUTE = "https://www.cedars.hku.hk/CYMCC/plan-your-visit/getting-there";

const cymQuery = /cym|香江冰室|hong kong daily|chong yuet ming/i;
const foodQuery = /canteen|eatery|restaurant|食堂|飯堂|饭堂|餐廳|餐厅|食飯|冰室|starbucks|subway|譚仔|聚英|kebab|bijas|咖啡/i;

export function linkInsteadOfGuess(query: string) {
  return cymQuery.test(query) || foodQuery.test(query);
}

export function linkReply(language: "en" | "zh-HK" | "zh-CN") {
  if (language === "zh-HK") return "呢條路我唔會估。撳下面個連結睇點去同樓層。";
  if (language === "zh-CN") return "这条路我不会猜。点下面的链接看怎么去和楼层。";
  return "I won't guess that route. Open the button below for the way there and the floor.";
}

/**
 * Buttons shown under an answer. Passage pages come first.
 * A canteen or CYM question always keeps a list or route button, even when retrieval is thin.
 */
export function guideLinks(query: string, passages: Passage[]): QuickLink[] {
  const links: QuickLink[] = [];
  const seen = new Set<string>();
  const add = (label: string, url: string) => {
    if (!url || seen.has(url)) return;
    seen.add(url);
    links.push({ label, url });
  };

  for (const passage of passages) {
    if (passage.sourceUrl) add(passage.title || passage.sourceUrl, passage.sourceUrl);
  }

  if (cymQuery.test(query)) {
    add("CYM Canteen route", CYM_ROUTE);
    add("All campus eateries", EATERIES);
  } else if (foodQuery.test(query)) {
    add("All campus eateries", EATERIES);
    add("Campus map", MAP);
  }

  return links.slice(0, 3);
}
