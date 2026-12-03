import { getSupabaseAdmin, pruneUsageLogs } from "@/lib/rag/store";
import {
  selectTtsCacheDeletions,
  startOfTodayHongKong,
  TTS_CACHE_BUCKET,
  TTS_CACHE_CAP,
  TTS_CACHE_GRACE_MS,
  type TtsCacheEntry,
} from "@/lib/speech/tts-cache";

export async function rememberTtsCacheEntry(storageKey: string, sizeBytes = 0) {
  const admin = getSupabaseAdmin();
  if (!admin) return;
  const now = new Date().toISOString();
  const existing = await admin.from("tts_cache_entries").select("storage_key").eq("storage_key", storageKey).maybeSingle();
  if (existing.error) return;
  if (existing.data) {
    await admin
      .from("tts_cache_entries")
      .update(sizeBytes > 0 ? { last_used_at: now, size_bytes: sizeBytes } : { last_used_at: now })
      .eq("storage_key", storageKey);
    return;
  }
  await admin.from("tts_cache_entries").insert({
    storage_key: storageKey,
    size_bytes: sizeBytes,
    created_at: now,
    last_used_at: now,
  });
}

async function listStoredEntries(): Promise<TtsCacheEntry[]> {
  const admin = getSupabaseAdmin();
  if (!admin) return [];
  const rows: TtsCacheEntry[] = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await admin
      .from("tts_cache_entries")
      .select("storage_key,created_at,last_used_at")
      .range(from, from + pageSize - 1);
    if (error || !data?.length) break;
    rows.push(...(data as TtsCacheEntry[]));
    if (data.length < pageSize) break;
  }
  return rows;
}

async function removeIfStillIdle(storageKey: string, graceBefore: string) {
  const admin = getSupabaseAdmin();
  if (!admin) return false;
  const { data, error } = await admin
    .from("tts_cache_entries")
    .delete()
    .eq("storage_key", storageKey)
    .lt("last_used_at", graceBefore)
    .select("storage_key");
  if (error || !data?.length) return false;
  await admin.storage.from(TTS_CACHE_BUCKET).remove([storageKey]);
  return true;
}

let sweeping: Promise<{ deleted: number }> | null = null;

export function sweepTtsCache(protect: string[] = []) {
  sweeping ??= runSweep(protect).finally(() => {
    sweeping = null;
  });
  return sweeping;
}

async function runSweep(protect: string[]) {
  const admin = getSupabaseAdmin();
  if (!admin) return { deleted: 0 };
  const entries = await listStoredEntries();
  const keys = selectTtsCacheDeletions(entries, {
    protect,
    cap: TTS_CACHE_CAP,
    graceMs: TTS_CACHE_GRACE_MS,
  });
  const graceBefore = new Date(Date.now() - TTS_CACHE_GRACE_MS).toISOString();
  let deleted = 0;
  for (const key of keys) {
    if (await removeIfStillIdle(key, graceBefore)) deleted += 1;
  }
  await pruneUsageLogs().catch(() => undefined);
  return { deleted, keptFrom: startOfTodayHongKong().toISOString() };
}
