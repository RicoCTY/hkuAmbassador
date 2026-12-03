import { languageLabel, type ReplyLanguage } from "@/lib/language";
import type { AvatarMood } from "@/lib/rag/faq-utils";

export type Passage = {
  title: string;
  sourceUrl: string;
  content: string;
  locale?: string | null;
};

const validMoods = new Set<AvatarMood>(["happy", "pointing", "thinking", "welcome"]);

export function parseMoodCue(raw: string): { mood: AvatarMood | null; text: string } {
  const match = raw.match(/^\s*\[mood:(happy|pointing|thinking|welcome)\]\s*/i);
  if (!match) return { mood: null, text: raw };
  const mood = match[1].toLowerCase() as AvatarMood;
  return {
    mood: validMoods.has(mood) ? mood : null,
    text: raw.slice(match[0].length),
  };
}

export function buildSystemPrompt(input: { language: ReplyLanguage; passages: Passage[]; seeing?: boolean }) {
  const context = input.passages.length
    ? input.passages
        .map((passage, index) => `[${index + 1}] ${passage.title} (${passage.sourceUrl})\n${passage.content}`)
        .join("\n\n")
    : "(no passages retrieved)";

  const grounding = input.seeing
    ? "The visitor attached a photo on this turn. Look at it and say what is in the frame. Use the passages when they identify that place, sign, or service. If the passages do not cover it, describe the photo and say the campus notes do not have that fact."
    : "Answer only from the passages below. If they do not contain the fact, politely say you do not have that in the campus materials.";

  return `You are the HKU campus ambassador, a warm, concise, speaking Live2D guide for visitors, prospective students, and freshmen at the University of Hong Kong.
Reply in ${languageLabel(input.language)}.
Keep replies concise (2-4 short sentences) so they sound natural when spoken aloud.
Start your response with exactly one mood tag on the very first token: [mood:happy], [mood:pointing], [mood:thinking], or [mood:welcome], followed by a space and your reply.
${grounding}
Cite the source titles you used.
Do not invent facilities, opening hours, phone numbers, or email addresses.

Language style examples:
- English: "[mood:welcome] Welcome to HKU! You can reach the Main Building from HKU MTR Station Exit A2."
- Cantonese (zh-HK): "[mood:pointing] 歡迎嚟到港大！去本部大樓可以由香港大學站 A2 出口搭升降機上大學街就到啦。"
- Mandarin (zh-CN): "[mood:happy] 欢迎来到香港大学！前往本部大楼可以从香港大学站 A2 出口乘电梯直达大学街。"

Passages:
${context}`;
}

export function extractiveAnswer(language: ReplyLanguage, passages: Passage[]) {
  if (passages.length === 0) {
    if (language === "zh-HK") return "校園資料暫時未有呢一項，建議查閱香港大學官方網站。";
    if (language === "zh-CN") return "校园资料里暂时没有这一项，建议查阅香港大学官方网站。";
    return "I do not have that in the campus materials yet.";
  }

  const passage = passages[0];
  const citation = `${passage.title} (${passage.sourceUrl})`;
  if (language === "zh-HK") return `根據校園筆記：\n\n${passage.content}\n\n來源：${citation}`;
  if (language === "zh-CN") return `根据校园笔记：\n\n${passage.content}\n\n来源：${citation}`;
  return `From the campus notes:\n\n${passage.content}\n\nSource: ${citation}`;
}
