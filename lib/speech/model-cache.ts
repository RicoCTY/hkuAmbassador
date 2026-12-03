export const SENSEVOICE_CACHE_NAME = "sv-sensevoice.data";

export type ModelCacheProgress = {
  loaded: number;
  total: number;
  percent: number;
};

type SenseVoiceManifest = {
  totalBytes: number;
  chunks: string[];
};

async function readManifest(): Promise<SenseVoiceManifest> {
  const response = await fetch("/sensevoice/manifest.json");
  if (!response.ok) throw new Error("SenseVoice manifest failed.");
  return (await response.json()) as SenseVoiceManifest;
}

async function storageRoot() {
  if (!navigator.storage?.getDirectory) throw new Error("This browser cannot store the voice model.");
  return navigator.storage.getDirectory();
}

export async function senseVoiceModelReady(): Promise<boolean> {
  try {
    const manifest = await readManifest();
    const root = await storageRoot();
    const handle = await root.getFileHandle(SENSEVOICE_CACHE_NAME);
    const file = await handle.getFile();
    return file.size === manifest.totalBytes;
  } catch {
    return false;
  }
}

export async function downloadSenseVoiceModel(
  onProgress: (progress: ModelCacheProgress) => void,
  signal?: AbortSignal,
): Promise<void> {
  const manifest = await readManifest();
  const root = await storageRoot();
  try {
    const existing = await root.getFileHandle(SENSEVOICE_CACHE_NAME);
    const file = await existing.getFile();
    if (file.size === manifest.totalBytes) {
      onProgress({ loaded: file.size, total: file.size, percent: 100 });
      return;
    }
  } catch {
    // No complete copy yet.
  }

  const handle = await root.getFileHandle(SENSEVOICE_CACHE_NAME, { create: true });
  const writable = await handle.createWritable();
  let loaded = 0;
  try {
    for (const url of manifest.chunks) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const response = await fetch(url, { signal });
      if (!response.ok || !response.body) throw new Error(`SenseVoice model chunk failed (${response.status})`);
      const reader = response.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        await writable.write(value);
        loaded += value.byteLength;
        onProgress({
          loaded,
          total: manifest.totalBytes,
          percent: Math.min(99, Math.round((loaded / manifest.totalBytes) * 100)),
        });
      }
    }
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw error;
  }

  const saved = await (await root.getFileHandle(SENSEVOICE_CACHE_NAME)).getFile();
  if (saved.size !== manifest.totalBytes) throw new Error("SenseVoice model download was incomplete.");
  onProgress({ loaded: saved.size, total: saved.size, percent: 100 });
}
