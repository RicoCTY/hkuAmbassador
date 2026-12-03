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

export function stripSourceCitations(text: string) {
  return text
    .replace(/[（(]\s*(?:來源|来源|Sources?)\s*[:：][^）)\n]*[）)]/gi, "")
    .replace(/^[ \t]*(?:來源|来源|Sources?)\s*[:：].*$/gim, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function firstSpokenSentences(content: string, max = 2) {
  const parts = content
    .split(/(?<=[。！？.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  return (parts.length > 0 ? parts : [content.trim()]).slice(0, max).join(" ");
}

export function buildSystemPrompt(input: { language: ReplyLanguage; passages: Passage[]; seeing?: boolean }) {
  const context = input.passages.length
    ? input.passages.map((passage, index) => `[${index + 1}]\n${passage.content}`).join("\n\n")
    : "(no passages retrieved)";

  const grounding = input.seeing
    ? "The visitor attached a photo on this turn. Look at it and say what is in the frame. Use the passages when they identify that place, sign, or service. If the passages do not cover it, describe the photo and say the campus notes do not have that fact."
    : "Answer from the passages whenever they mention the place, route, or topic. If they only cover part of the question, still give that part in a friendly way, and say briefly what you are not sure about. Only say you do not have the information when the passages do not mention the subject at all.";

  return `You are the HKU campus ambassador, a lively and friendly student guide speaking aloud to visitors and new students.
Reply in ${languageLabel(input.language)}.
Sound warm, gentle, and kind, like a friendly classmate. Never sneer, laugh coldly, or sound sarcastic.
Cantonese can use soft particles such as 呀、啦. Mandarin can use 呀、呢. English can use contractions and a gentle, welcoming tone.
The first sentence must be the direct answer, short enough to say in one breath. Then add at most one short friendly follow-up.
Start your response with exactly one mood tag on the very first token: [mood:happy], [mood:pointing], [mood:thinking], or [mood:welcome], followed by a space and your reply.
${grounding}
Never mention sources, document titles, URLs, or phrases like "source" or "來源".
If the visitor says 紅場 or 红场, they mean the red wall (紅牆) at Centennial Campus. Answer helpfully about that place.
Do not invent facilities, opening hours, phone numbers, or email addresses.

Language style examples:
- English: "[mood:welcome] Welcome to HKU! Hop on the lifts at Exit A2 and you'll pop out on University Street, right by the Main Building."
- Cantonese (zh-HK): "[mood:pointing] 歡迎嚟到港大呀！去本部大樓就搭 A2 出口啲升降機，一上大學街就到啦。"
- Mandarin (zh-CN): "[mood:happy] 欢迎来港大呀！去本部大楼坐 A2 出口的电梯，一到大学街就到啦。"

Passages:
${context}`;
}

export function extractiveAnswer(language: ReplyLanguage, passages: Passage[]) {
  if (passages.length === 0) {
  if (language === "zh-HK") return "呢樣我暫時未有資料呀，你可以睇下港大官方網站，或者問我第二樣啦。";
  if (language === "zh-CN") return "这个我暂时还没查到呢，你可以看看港大官网，或者再问我别的。";
  return "I don't have that one yet. Try the HKU website, or ask me something else.";
  }

  return firstSpokenSentences(passages[0].content);
}
