import { foldToSimplified } from "@/lib/chinese-script";
import type { Passage } from "@/lib/prompt";
import type { QuickLink } from "@/lib/rag/faq-utils";

const EATERIES = "https://catering.hku.hk/en/eateries/";
const MAP = "https://www.maps.hku.hk/";
const CYM_ROUTE = "https://www.cedars.hku.hk/CYMCC/plan-your-visit/getting-there";

const cymQuery = /cym|香江冰室|hong kong daily|chong yuet ming|庄月明/i;
const foodQuery =
  /canteen|eatery|eateries|restaurant|dining|hungry|food|lunch|dinner|breakfast|cafe|coffee|食堂|饭堂|餐厅|食饭|吃饭|肚饿|饿|揾食|找吃|嘢食|食嘢|冰室|starbucks|subway|谭仔|聚英|kebab|bijas|咖啡|素食|三文治/i;
const routeAsk = /点去|点样去|怎样去|怎么去|如何去|喺边|在哪|which floor|how (?:do i |to )?get|where is/i;
const foodMenuAsk =
  /有咩食|有什么吃|有啲咩|有哪些|可以食|可以吃|推荐|推介|肚饿|好饿|想食|想吃|hungry|recommend|suggest|where (?:can i |to )?eat|what (?:to |can i )?eat|边度食|哪里吃|哪里吃饭/i;

export function linkInsteadOfGuess(query: string) {
  const folded = foldToSimplified(query);
  if (foodMenuAsk.test(folded)) return false;
  return (cymQuery.test(folded) || foodQuery.test(folded)) && routeAsk.test(folded);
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

  const folded = foldToSimplified(query);
  if (cymQuery.test(folded)) {
    add("CYM Canteen route", CYM_ROUTE);
    add("All campus eateries", EATERIES);
  } else if (foodQuery.test(folded)) {
    add("All campus eateries", EATERIES);
    add("Campus map", MAP);
  }

  return links.slice(0, 3);
}
