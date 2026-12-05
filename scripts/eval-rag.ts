import { readBundledFaqs } from "../lib/rag/corpus";
import { keywordRetrieve, matchFaqClient } from "../lib/rag/keyword";
import { bundledPassages } from "../lib/rag/retrieve";
import { isFollowUp } from "../lib/follow-up";
import { containsInventedPlace, extractAllowedPlacesFromPassages } from "../lib/prompt";

type FaqEvalCase = {
  query: string;
  expectedSlug: string | null; // null means MUST NOT match Layer 1 (negative / Layer 2 case)
  category: "faq_hit" | "asr_noisy" | "negative_ood" | "follow_up";
};

type RagEvalCase = {
  query: string;
  expectedTitles: string[];
};

const faqCases: FaqEvalCase[] = [
  // Curated EN / HK / CN Layer 1 hits
  { query: "Where is the Music Library?", expectedSlug: "music-library", category: "faq_hit" },
  { query: "How do I get to HKU from MTR?", expectedSlug: "mtr-hku-station", category: "faq_hit" },
  { query: "百周年校園喺邊度？", expectedSlug: "centennial-campus", category: "faq_hit" },
  { query: "紅牆喺邊度", expectedSlug: "centennial-campus", category: "faq_hit" },
  { query: "香港大学地铁站哪个出口", expectedSlug: "mtr-hku-station", category: "faq_hit" },
  { query: "怎麼去本部大樓", expectedSlug: "main-building", category: "faq_hit" },
  { query: "點樣預約參觀HKU", expectedSlug: "book-campus-visit", category: "faq_hit" },
  { query: "How do I book a visit to HKU?", expectedSlug: "book-campus-visit", category: "faq_hit" },
  { query: "文學院喺邊", expectedSlug: "faculty-arts", category: "faq_hit" },
  { query: "What is the faculty of law?", expectedSlug: "faculty-law", category: "faq_hit" },
  { query: "點樣申請入學", expectedSlug: "admissions-overview", category: "faq_hit" },
  { query: "Where is HKU?", expectedSlug: "where-is-hku", category: "faq_hit" },
  { query: "港大幾時創校", expectedSlug: "hku-founded", category: "faq_hit" },
  { query: "美術博物館幾點開", expectedSlug: "umag", category: "faq_hit" },
  { query: "where is starbucks", expectedSlug: "which-starbucks", category: "faq_hit" },
  { query: "港大入面有啲咩餐廳可以食", expectedSlug: "campus-eateries", category: "faq_hit" },
  { query: "What restaurants can I eat at HKU?", expectedSlug: "campus-eateries", category: "faq_hit" },
  { query: "香江冰室點去", expectedSlug: "cym-canteen", category: "faq_hit" },
  // SenseVoice noisy / simplified-Cantonese transcripts
  { query: "红场喺边度", expectedSlug: "centennial-campus", category: "asr_noisy" },
  { query: "点样去谭仔", expectedSlug: "jockey-club-tower-food", category: "asr_noisy" },
  { query: "cym cantense 點去", expectedSlug: "cym-canteen", category: "asr_noisy" },
  { query: "点样去聚英台", expectedSlug: "fong-shu-chuen-food", category: "asr_noisy" },
  { query: "美术博物馆几点开", expectedSlug: "umag", category: "asr_noisy" },
  // Negative / complex / OOD queries (MUST NOT false-positive Layer 1)
  { query: "Can you compare computer science and fintech exchange programs?", expectedSlug: null, category: "negative_ood" },
  { query: "餐廳幾點開", expectedSlug: null, category: "negative_ood" },
  { query: "牙醫圖書館喺邊", expectedSlug: null, category: "negative_ood" },
  { query: "博物館開放時間", expectedSlug: null, category: "negative_ood" },
  { query: "下雨天带爸妈参观有什么室内推荐？", expectedSlug: null, category: "negative_ood" },
  { query: "Where can I grab vegetarian food near Centennial Campus?", expectedSlug: null, category: "negative_ood" },
  // Follow-ups (must be detected as follow-up and NOT hijack Layer 1)
  { query: "幾點開", expectedSlug: null, category: "follow_up" },
  { query: "嗰度有冇飯堂", expectedSlug: null, category: "follow_up" },
  { query: "What else is nearby?", expectedSlug: null, category: "follow_up" },
];

const ragCases: RagEvalCase[] = [
  { query: "我好肚餓可唔可以推薦啲餐廳？", expectedTitles: ["Campus eateries"] },
  { query: "所以附近有啲咩食啊？", expectedTitles: ["Campus eateries"] },
  { query: "想搵地方飲杯咖啡", expectedTitles: ["Campus eateries"] },
  { query: "港大邊度可以溫書自修？", expectedTitles: ["HKU Libraries", "Chi Wah Learning Commons"] },
  { query: "下雨天校内有什么博物馆可以参观？", expectedTitles: ["HKU museums", "University Museum and Art Gallery"] },
  { query: "Where can I find vegetarian food on campus?", expectedTitles: ["Campus eateries"] },
  { query: "沙宣道醫學院附近有咩餐廳？", expectedTitles: ["Campus eateries", "HKU campuses"] },
  { query: "Tell me about HKU halls and student clubs", expectedTitles: ["Student life at HKU", "CEDARS"] },
  { query: "How many students study at HKU?", expectedTitles: ["How large HKU is", "About HKU"] },
  { query: "Where is the Stephen Hui Geological Museum?", expectedTitles: ["HKU museums"] },
  { query: "What faculties does HKU have for computing and AI?", expectedTitles: ["HKU faculties and schools"] },
  { query: "How do international students apply via Non-JUPAS?", expectedTitles: ["Undergraduate admissions"] },
  { query: "How do I contact HKU general enquiries?", expectedTitles: ["HKU contact"] },
];

function main() {
  const faqs = readBundledFaqs();
  const pool = bundledPassages();

  let faqPosTotal = 0;
  let faqPosHits = 0;
  let faqNegTotal = 0;
  let faqFalsePositives = 0;
  let followUpTotal = 0;
  let followUpDetected = 0;

  const failures: string[] = [];

  for (const item of faqCases) {
    const hit = matchFaqClient(item.query, faqs);
    if (item.category === "follow_up") {
      followUpTotal += 1;
      if (isFollowUp(item.query)) followUpDetected += 1;
      else failures.push(`[Follow-up miss] "${item.query}"`);
    }

    if (item.expectedSlug !== null) {
      faqPosTotal += 1;
      if (hit?.faq.slug === item.expectedSlug) {
        faqPosHits += 1;
      } else {
        failures.push(`[Layer 1 recall] "${item.query}" expected=${item.expectedSlug} got=${hit?.faq.slug ?? "null"}`);
      }
    } else {
      faqNegTotal += 1;
      if (hit !== null) {
        faqFalsePositives += 1;
        failures.push(`[Layer 1 FALSE POSITIVE] "${item.query}" wrongly matched=${hit.faq.slug}`);
      }
    }
  }

  let ragHits = 0;
  for (const item of ragCases) {
    const top5 = keywordRetrieve(item.query, pool, 5);
    const titles = top5.map((p) => p.title);
    const matched = item.expectedTitles.some((expected) =>
      titles.some((title) => title.toLowerCase().includes(expected.toLowerCase())),
    );
    if (matched) ragHits += 1;
    else failures.push(`[RAG Recall@5 miss] "${item.query}" expected=${item.expectedTitles.join("|")} got=${titles.join(", ")}`);
  }

  // Dynamic grounding check
  const groundingOk =
    containsInventedPlace("你可以去潤鱗樓。") === true &&
    containsInventedPlace("你可以去梁銶琚樓。", extractAllowedPlacesFromPassages([{ title: "Note", sourceUrl: "https://hku.hk", content: "梁銶琚樓開放" }])) === false;
  if (!groundingOk) failures.push("[Grounding check failed]");

  const l1Recall = faqPosHits / faqPosTotal;
  const l1Precision = faqPosHits / Math.max(1, faqPosHits + faqFalsePositives);
  const ragRecall5 = ragHits / ragCases.length;
  const followUpRecall = followUpDetected / followUpTotal;

  console.log("=== HKU Ambassador AI Eval Report ===");
  console.log(`Layer 1 Recall:        ${(l1Recall * 100).toFixed(1)}% (${faqPosHits}/${faqPosTotal})`);
  console.log(`Layer 1 Precision:     ${(l1Precision * 100).toFixed(1)}% (${faqFalsePositives} false positives / ${faqNegTotal} negatives)`);
  console.log(`Follow-up Detection:   ${(followUpRecall * 100).toFixed(1)}% (${followUpDetected}/${followUpTotal})`);
  console.log(`Layer 2 RAG Recall@5:  ${(ragRecall5 * 100).toFixed(1)}% (${ragHits}/${ragCases.length})`);
  console.log(`Dynamic Grounding:     ${groundingOk ? "PASS" : "FAIL"}`);

  if (failures.length > 0) {
    console.error("\nFailures:");
    for (const f of failures) console.error(` - ${f}`);
  }

  const passed = l1Recall >= 0.9 && l1Precision === 1 && ragRecall5 >= 0.9 && followUpRecall >= 0.95 && groundingOk;
  if (!passed) {
    console.error("\nEval gate FAILED.");
    process.exit(1);
  }
  console.log("\nEval gate PASSED.");
}

main();
