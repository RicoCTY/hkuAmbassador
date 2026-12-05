import { checkRateLimit } from "@/lib/rate-limit";

function todayHongKongKey(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function parseLimit(envValue: string | undefined, fallback: number): number {
  const n = Number(envValue?.trim());
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Global daily circuit-breaker for paid Layer 2 LLM calls.
 * Protects against Info Day / viral spikes or IP-rotation abuse.
 * When exhausted, /api/chat gracefully degrades to Layer 1 + Layer 1.5 + extractive notes ($0).
 */
export async function checkDailyLlmBudget(): Promise<{ allowed: boolean; limit: number }> {
  const limit = parseLimit(process.env.DAILY_LLM_BUDGET, 3000);
  const result = await checkRateLimit(`budget:llm:${todayHongKongKey()}`, limit, DAY_MS);
  return { allowed: result.allowed, limit };
}

/**
 * Global daily circuit-breaker for live (cache-miss) Fish Audio TTS synthesis calls.
 * Cached audio and preset FAQ MP3s are NEVER counted against this budget.
 */
export async function checkDailyTtsBudget(): Promise<{ allowed: boolean; limit: number }> {
  const limit = parseLimit(process.env.DAILY_TTS_BUDGET, 6000);
  const result = await checkRateLimit(`budget:tts:${todayHongKongKey()}`, limit, DAY_MS);
  return { allowed: result.allowed, limit };
}
