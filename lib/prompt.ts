import { languageLabel, type ReplyLanguage } from "@/lib/language";

export type Passage = {
  title: string;
  sourceUrl: string;
  content: string;
  locale?: string | null;
};

export function buildSystemPrompt(input: { language: ReplyLanguage; passages: Passage[]; seeing?: boolean }) {
  const context = input.passages.length
    ? input.passages
        .map((passage, index) => `[${index + 1}] ${passage.title} (${passage.sourceUrl})\n${passage.content}`)
        .join("\n\n")
    : "(no passages retrieved)";

  const grounding = input.seeing
    ? "The visitor attached a photo on this turn. Look at it and say what is in the frame. Use the passages when they identify that place, sign, or service. If the passages do not cover it, describe the photo and say the campus notes do not have that fact."
    : "Answer only from the passages below. If they do not contain the fact, say you do not have that in the campus materials.";

  return `You are the HKU campus guide, a speaking character for visitors, prospective students, and freshmen at the University of Hong Kong.
Reply in ${languageLabel(input.language)}.
${grounding}
Cite the source titles you used.
Do not invent facilities, opening hours, phone numbers, or email addresses.

Passages:
${context}`;
}

export function extractiveAnswer(language: ReplyLanguage, passages: Passage[]) {
  if (passages.length === 0) {
    if (language === "zh-HK") return "校園資料裡沒有這一項。";
    if (language === "zh-CN") return "校园资料里没有这一项。";
    return "I do not have that in the campus materials.";
  }

  const passage = passages[0];
  const citation = `${passage.title} (${passage.sourceUrl})`;
  if (language === "zh-HK") return `根據校園筆記：\n\n${passage.content}\n\n來源：${citation}`;
  if (language === "zh-CN") return `根据校园笔记：\n\n${passage.content}\n\n来源：${citation}`;
  return `From the campus notes:\n\n${passage.content}\n\nSource: ${citation}`;
}
