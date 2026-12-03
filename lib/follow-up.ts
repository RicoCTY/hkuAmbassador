import { foldToSimplified } from "@/lib/chinese-script";

const anaphora =
  /嗰|那里|那儿|\bthere\b|\bthat\b|\bwhich one\b|\bwhat else\b|\bany other|佢|呢度|呢个|这个|同一个|仲有冇|仲有咩|还有吗|其他呢|边间好|哪家好|近唔近|近不近/i;

const namedPlace =
  /图书馆|博物馆|餐厅|饭堂|本部|红墙|百周|港铁|地铁|学院|mtr|library|museum|canteen|centennial|main building|exit\s*[ac]/i;

/**
 * A short question that only makes sense together with the previous place.
 * "總圖書館幾點開" names the place, so it is a new question.
 */
export function isFollowUp(text: string) {
  const query = foldToSimplified(text.trim());
  if (!query || query.length > 40) return false;
  if (anaphora.test(query)) return true;
  if (namedPlace.test(query)) return false;
  return /几点|开不开|开唔开|what time|opening hours|何时|\bwhen\b|\bhours\b|营业|点样去|点去|怎样去|怎么去|how (?:do i |to )?get there/i.test(
    query,
  );
}

export function retrievalTextFor(query: string, priorQuery?: string) {
  const current = query.trim();
  if (priorQuery && isFollowUp(current)) return `${priorQuery.trim()}\n${current}`;
  return current;
}
