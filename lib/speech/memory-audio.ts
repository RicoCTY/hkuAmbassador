const MAX_BYTES = 12 * 1024 * 1024;

const clips = new Map<string, Uint8Array>();
let usedBytes = 0;

export function readMemoryAudio(key: string) {
  const hit = clips.get(key);
  if (!hit) return null;
  clips.delete(key);
  clips.set(key, hit);
  return hit;
}

export function writeMemoryAudio(key: string, data: Uint8Array) {
  if (data.byteLength === 0 || data.byteLength > 1_500_000) return;
  const previous = clips.get(key);
  if (previous) {
    usedBytes -= previous.byteLength;
    clips.delete(key);
  }
  while (usedBytes + data.byteLength > MAX_BYTES && clips.size > 0) {
    const oldest = clips.keys().next().value;
    if (!oldest) break;
    usedBytes -= clips.get(oldest)?.byteLength ?? 0;
    clips.delete(oldest);
  }
  clips.set(key, data);
  usedBytes += data.byteLength;
}
