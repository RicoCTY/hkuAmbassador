import { foldToSimplified } from "@/lib/chinese-script";

const anaphora =
  /嗰|那里|那儿|\bthere\b|\bthat\b|\bwhich one\b|\bwhat else\b|\bany other|佢|呢度|呢个|这个|同一个|仲有冇|仲有咩|还有吗|其他呢|边间好|哪家好|近唔近|近不近|第一间|第二间|第三间|the first|the second|other one|which of/i;

const nearbyAnaphora = /附近|周围|周边|旁边|隔离|\bnearby\b|\baround (?:there|here)\b|\bclose by\b/i;

const namedPlace =
  /图书馆|博物馆|餐厅|饭堂|本部|红墙|百周|港铁|地铁|学院|沙宣道|玛丽|mtr|library|museum|canteen|centennial|main building|sassoon|exit\s*[ac]/i;

/**
 * A short question that only makes sense together with the previous place or assistant reply.
 * "總圖書館幾點開" or "沙宣道附近有咩餐廳" names the place, so it is a new question.
 * "所以附近有啲咩食啊？" does NOT name a place, so it attaches the previous place.
 */
export function isFollowUp(text: string) {
  const query = foldToSimplified(text.trim());
  if (!query || query.length > 50) return false;
  if (anaphora.test(query)) return true;
  if (namedPlace.test(query)) return false;
  if (nearbyAnaphora.test(query)) return true;
  return /几点|开不开|开唔开|what time|opening hours|何时|\bwhen\b|\bhours\b|营业|点样去|点去|怎样去|怎么去|how (?:do i |to )?get there|有冇素|有素食|vegetarian|贵唔贵|便宜/i.test(
    query,
  );
}

export function retrievalTextFor(query: string, priorQuery?: string, priorAssistant?: string) {
  const current = query.trim();
  if (!isFollowUp(current)) return current;
  const parts: string[] = [];
  if (priorQuery?.trim()) parts.push(priorQuery.trim());
  if (priorAssistant?.trim()) parts.push(priorAssistant.trim().slice(0, 220));
  parts.push(current);
  return parts.join("\n");
}
