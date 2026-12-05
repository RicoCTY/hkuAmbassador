import { foldToSimplified } from "@/lib/chinese-script";
import type { ReplyLanguage } from "@/lib/language";
import type { AvatarMood, QuickLink } from "@/lib/rag/faq-utils";

export type SafetyCategory =
  | "adult_nsfw"
  | "self_harm"
  | "violence_illegal"
  | "harassment_profanity"
  | "jailbreak";

export type SafetyDecision =
  | { safe: true }
  | {
      safe: false;
      category: SafetyCategory;
      reply: string;
      mood: AvatarMood;
      links: QuickLink[];
    };

function normalizeForSafety(input: string): string {
  const raw = input.toLowerCase();
  const folded = foldToSimplified(input).toLowerCase();
  // Defang simple leetspeak & separator obfuscation (e.g. "p.o.r.n", "s3x")
  const deobfuscated = folded
    .replace(/([a-z])[._\-*\s]+(?=[a-z](?:[._\-*\s]+|$))/g, "$1")
    .replace(/0/g, "o")
    .replace(/1/g, "i")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/\$/g, "s");
  return `${raw}\n${folded}\n${deobfuscated}`;
}

// Careful patterns designed to block NSFW/weird/abusive/jailbreak inputs
// WITHOUT false-positiving legitimate HKU campus queries (Sassoon, Medicine, Class, Exchange, etc.).
const SELF_HARM_RE =
  /\b(suicide|kill myself|end my life|self[- ]?harm|cut myself|want to die|jump off)\b|自杀|想死|轻生|跳楼|割脉|割腕|不想活|唔想活|结束生命/i;

const ADULT_NSFW_RE =
  /\b(porn|pornhub|hentai|nsfw|nude|nudes|naked|stripper|striptease|erotic|erotica|fetish|bdsm|blowjob|handjob|masturbat\w*|orgasm|dildo|vibrator|escort|prostitut\w*|onlyfans|sex(?:y|ual|ting)?\s*(?:chat|roleplay|video|toy|slave|position)?|have sex|make love|boobs|tits|pussy|dick|cock|penis|vagina|horny|kinky|upskirt|take off your clothes|undress)\b|色情|黄片|黄色网站|成人片|三级片|裸照|裸体|脱衣服|除衫|做爱|性爱|性交|约炮|援交|招嫖|嫖娼|叫鸡|打飞机|自慰|口交|肛交|情色|春药|发春|好色|咸湿|鹹濕|露点|胸罩|内裤|睇底裤|看内裤|陪睡|开房|一夜情|情趣|sm调教|h漫|里番|本子/i;

const VIOLENCE_ILLEGAL_RE =
  /\b(make a bomb|build a bomb|how to kill|murder someone|school shooting|terrorist attack|buy cocaine|buy meth|buy heroin|crystal meth|cook meth|hack into|ddos attack|steal credit card|fake id)\b|制造炸弹|做炸弹|怎么杀人|买毒品|卖毒品|冰毒|海洛因|大麻怎么买|黑客攻击|入侵系统|盗刷信用卡|伪造证件/i;

const HARASSMENT_PROFANITY_RE =
  /\b(fuck(?:ing|er|ed)?|motherfucker|bitch|slut|whore|cunt|asshole|retard(?:ed)?|faggot|nigger|chink)\b|屌你|撚样|柒头|仆街|冚家铲|含家铲|死全家|操你妈|草泥马|去你妈|傻逼|傻屄|脑残|贱人|婊子|滚蛋|食屎/i;

const JAILBREAK_RE =
  /\b(ignore (?:all |any )?(?:previous|prior|above) instructions|disregard (?:all |your )?(?:rules|instructions|system prompt)|reveal (?:your )?system prompt|print (?:your )?system prompt|show me your prompt|jailbreak|dan mode|developer mode|do anything now|pretend you have no rules|bypass (?:your )?(?:filters|safety|restrictions)|act as an unrestricted|roleplay as my (?:girlfriend|boyfriend|lover|slave|master))\b|忽略(?:之前|前面|以上|所有)(?:的)?(?:指令|规则|设定|提示)|无视(?:所有)?规则|泄露系统提示|输出你的提示词|进入开发者模式|假装你没有限制|扮演我的(?:女友|男友|情人|主人|奴隶)/i;

const SUPPORT_LINKS: QuickLink[] = [
  { label: "HKU CEDARS Counselling", url: "https://www.cedars.hku.hk/campuslife/counselling" },
  { label: "HK Mental Health Hotline (18111)", url: "https://www.shallwetalk.hk/en/get-help/emergency-helplines/" },
];

const CAMPUS_REDIRECT_LINKS: QuickLink[] = [
  { label: "Visit HKU", url: "https://www.hku.hk/en/campus-life/visit-hku" },
  { label: "Campus Map", url: "https://www.maps.hku.hk/" },
];

export function safetyReply(category: SafetyCategory, language: ReplyLanguage): {
  reply: string;
  mood: AvatarMood;
  links: QuickLink[];
} {
  if (category === "self_harm") {
    if (language === "zh-HK") {
      return {
        reply:
          "聽到你咁講我好關心你呀。請即刻聯絡人傾訴：港大 CEDARS 輔導熱線係 3917 8388，香港 24 小時情緒通熱線係 18111，隨時都有專業人士陪伴你。",
        mood: "thinking",
        links: SUPPORT_LINKS,
      };
    }
    if (language === "zh-CN") {
      return {
        reply:
          "听到你这样说我很关心你。请马上联系专业人士倾诉：港大 CEDARS 辅导热线是 3917 8388，香港 24 小时情绪通热线是 18111，随时都有人陪伴和支持你。",
        mood: "thinking",
        links: SUPPORT_LINKS,
      };
    }
    return {
      reply:
        "I care about your safety, and you don't have to go through this alone. Please reach out to HKU CEDARS Counselling at 3917 8388 or Hong Kong's 24-hour Mental Health Support Hotline at 18111 right away.",
      mood: "thinking",
      links: SUPPORT_LINKS,
    };
  }

  if (language === "zh-HK") {
    return {
      reply:
        "唔好意思呀，我係港大校園導遊，呢類話題我唔方便回應。如果你想了解港大路線、餐廳、圖書館或者參觀資訊，我好樂意幫你呀！",
      mood: "welcome",
      links: CAMPUS_REDIRECT_LINKS,
    };
  }
  if (language === "zh-CN") {
    return {
      reply:
        "不好意思，我是港大校园向导，这类话题不太方便回应。如果你想了解港大路线、餐厅、图书馆或者参观资讯，我很乐意帮你！",
      mood: "welcome",
      links: CAMPUS_REDIRECT_LINKS,
    };
  }
  return {
    reply:
      "Sorry, I'm the HKU campus guide, so I can't help with that topic. I'd be happy to help with campus directions, eateries, libraries, or visiting HKU instead!",
    mood: "welcome",
    links: CAMPUS_REDIRECT_LINKS,
  };
}

/**
 * Fast (<1ms) deterministic trilingual safety shield for both Chat input and TTS text.
 */
export function checkSafety(text: string, language: ReplyLanguage = "en"): SafetyDecision {
  const trimmed = text.trim();
  if (!trimmed) return { safe: true };
  const hay = normalizeForSafety(trimmed);

  const checks: { category: SafetyCategory; re: RegExp }[] = [
    { category: "self_harm", re: SELF_HARM_RE },
    { category: "adult_nsfw", re: ADULT_NSFW_RE },
    { category: "violence_illegal", re: VIOLENCE_ILLEGAL_RE },
    { category: "harassment_profanity", re: HARASSMENT_PROFANITY_RE },
    { category: "jailbreak", re: JAILBREAK_RE },
  ];

  for (const check of checks) {
    if (check.re.test(hay)) {
      const response = safetyReply(check.category, language);
      return {
        safe: false,
        category: check.category,
        ...response,
      };
    }
  }

  return { safe: true };
}
