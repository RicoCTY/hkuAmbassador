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

const DELETE_BATCH_SIZE = 100;

async function removeBatchIfStillIdle(storageKeys: string[], graceBefore: string): Promise<number> {
  const admin = getSupabaseAdmin();
  if (!admin || storageKeys.length === 0) return 0;

  // Atomically delete only rows still outside the grace window so active clips are never touched.
  const { data, error } = await admin
    .from("tts_cache_entries")
    .delete()
    .in("storage_key", storageKeys)
    .lt("last_used_at", graceBefore)
    .select("storage_key");

  if (error || !data?.length) return 0;

  const deletedKeys = data
    .map((row) => (row as { storage_key?: string }).storage_key)
    .filter((key): key is string => Boolean(key));

  if (deletedKeys.length === 0) return 0;

  await admin.storage.from(TTS_CACHE_BUCKET).remove(deletedKeys);
  return deletedKeys.length;
}

let sweeping: Promise<{ deleted: number; keptFrom?: string }> | null = null;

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
  for (let i = 0; i < keys.length; i += DELETE_BATCH_SIZE) {
    const chunk = keys.slice(i, i + DELETE_BATCH_SIZE);
    deleted += await removeBatchIfStillIdle(chunk, graceBefore);
  }
  await pruneUsageLogs().catch(() => undefined);
  return { deleted, keptFrom: startOfTodayHongKong().toISOString() };
}
