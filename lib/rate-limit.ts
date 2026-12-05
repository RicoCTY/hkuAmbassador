import { getSupabaseAdmin } from "@/lib/rag/store";

type Bucket = {
  count: number;
  resetAt: number;
};

export type RateLimitResult = {
  allowed: boolean;
  retryAfterSec: number;
  remaining: number;
  backend: "supabase" | "memory";
};

const buckets = new Map<string, Bucket>();

export function clientIp(request: Request): string {
  // Prefer platform-set headers that cannot be trivially spoofed by clients.
  const vercel = request.headers.get("x-vercel-forwarded-for");
  if (vercel) return vercel.split(",")[0]?.trim() || "unknown";
  const cf = request.headers.get("cf-connecting-ip");
  if (cf) return cf.trim() || "unknown";
  const real = request.headers.get("x-real-ip");
  if (real) return real.trim() || "unknown";
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return "unknown";
}

function checkMemoryRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  if (buckets.size > 2000) {
    for (const [entryKey, entry] of buckets.entries()) {
      if (entry.resetAt <= now) buckets.delete(entryKey);
    }
  }

  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0, remaining: Math.max(0, limit - 1), backend: "memory" };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      remaining: 0,
      backend: "memory",
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    retryAfterSec: 0,
    remaining: Math.max(0, limit - existing.count),
    backend: "memory",
  };
}

export function isDistributedRateLimitConfigured(): boolean {
  return Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());
}

/**
 * Distributed fixed-window rate limiter backed by your existing Supabase Postgres (`check_rate_limit` RPC)
 * — zero extra Redis/Upstash service needed. Falls back to per-instance memory if Supabase is unavailable.
 */
export async function checkRateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  // Always use fast in-memory buckets inside unit tests so Vitest runs offline.
  if (process.env.VITEST) return checkMemoryRateLimit(key, limit, windowMs);

  const admin = getSupabaseAdmin();
  if (!admin) return checkMemoryRateLimit(key, limit, windowMs);

  try {
    const { data, error } = await admin.rpc("check_rate_limit", {
      p_bucket_key: key,
      p_max_hits: limit,
      p_window_ms: windowMs,
    });
    if (error || !Array.isArray(data) || data.length === 0) {
      return checkMemoryRateLimit(key, limit, windowMs);
    }
    const row = data[0] as { allowed?: boolean; hits?: number; retry_after_sec?: number };
    const allowed = row.allowed !== false;
    const hits = Number(row.hits ?? 1);
    const retryAfterSec = Math.max(1, Number(row.retry_after_sec ?? Math.ceil(windowMs / 1000)));
    return {
      allowed,
      retryAfterSec: allowed ? 0 : retryAfterSec,
      remaining: Math.max(0, limit - hits),
      backend: "supabase",
    };
  } catch {
    return checkMemoryRateLimit(key, limit, windowMs);
  }
}
