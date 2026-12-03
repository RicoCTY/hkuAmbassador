const anaphora =
  /嗰|那里|那裡|那儿|那兒|\bthere\b|\bthat\b|佢|呢度|呢個|這個|这个|同一個|同一个/;

const namedPlace =
  /圖書館|图书馆|博物館|博物馆|餐廳|餐厅|飯堂|饭堂|本部|紅牆|红墙|百周|港鐵|港铁|地鐵|地铁|學院|学院|mtr|library|museum|canteen|centennial|main building|exit\s*[ac]/i;

/**
 * A short question that only makes sense together with the previous place.
 * "總圖書館幾點開" names the place, so it is a new question.
 */
export function isFollowUp(text: string) {
  const query = text.trim();
  if (!query || query.length > 40) return false;
  if (anaphora.test(query)) return true;
  if (namedPlace.test(query)) return false;
  return /幾點|几点|開唔開|开不开|what time|opening hours|何時|何时|\bwhen\b|\bhours\b|營業|营业|點樣去|点样去|點去|点去|怎樣去|怎样去|怎麼去|怎么去|how (?:do i |to )?get there/.test(
    query,
  );
}

export function retrievalTextFor(query: string, priorQuery?: string) {
  const current = query.trim();
  if (priorQuery && isFollowUp(current)) return `${priorQuery.trim()}\n${current}`;
  return current;
}
