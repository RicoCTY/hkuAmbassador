export const TTS_CACHE_BUCKET = "tts-cache";
export const TTS_CACHE_CAP = 500;
export const TTS_CACHE_GRACE_MS = 15 * 60 * 1000;

export type TtsCacheEntry = {
  storage_key: string;
  created_at: string;
  last_used_at: string;
};

/** Midnight in Hong Kong, where the campus guide is used. */
export function startOfTodayHongKong(now = new Date()) {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return new Date(`${day}T00:00:00+08:00`);
}

/**
 * Previous calendar days are removed at the next sweep.
 * If more than `cap` files remain, the least recently used idle files go next.
 * Anything used inside the grace window stays, even when the library is over the cap,
 * so a clip someone is playing or about to replay is not removed.
 */
export function selectTtsCacheDeletions(
  entries: TtsCacheEntry[],
  options: { now?: Date; cap?: number; graceMs?: number; protect?: Iterable<string> } = {},
) {
  const now = options.now ?? new Date();
  const cap = options.cap ?? TTS_CACHE_CAP;
  const graceMs = options.graceMs ?? TTS_CACHE_GRACE_MS;
  const protect = new Set(options.protect ?? []);
  const graceBefore = now.getTime() - graceMs;
  const todayStart = startOfTodayHongKong(now).getTime();
  const idle = (entry: TtsCacheEntry) =>
    !protect.has(entry.storage_key) && new Date(entry.last_used_at).getTime() < graceBefore;

  const staleKeys = entries
    .filter((entry) => idle(entry) && new Date(entry.created_at).getTime() < todayStart)
    .map((entry) => entry.storage_key);
  const stale = new Set(staleKeys);
  const remaining = entries.filter((entry) => !stale.has(entry.storage_key));
  const overflow = Math.max(0, remaining.length - cap);
  const oldestKeys = remaining
    .filter(idle)
    .sort(
      (a, b) =>
        new Date(a.last_used_at).getTime() - new Date(b.last_used_at).getTime() ||
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    )
    .slice(0, overflow)
    .map((entry) => entry.storage_key);

  return [...staleKeys, ...oldestKeys];
}
