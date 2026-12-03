export async function saveBrowserFile(name: string, data: ArrayBuffer | Uint8Array) {
  if (typeof navigator === "undefined" || !navigator.storage?.getDirectory) return;
  const root = await navigator.storage.getDirectory();
  const handle = await root.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  const buffer = data instanceof Uint8Array ? data.slice().buffer : data;
  await writable.write(buffer);
  await writable.close();
}

export async function readBrowserFile(name: string): Promise<ArrayBuffer | null> {
  if (typeof navigator === "undefined" || !navigator.storage?.getDirectory) return null;
  try {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(name);
    return await (await handle.getFile()).arrayBuffer();
  } catch {
    return null;
  }
}

export async function deleteBrowserFile(name: string) {
  if (typeof navigator === "undefined" || !navigator.storage?.getDirectory) return;
  try {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry(name);
  } catch {
    // Already removed.
  }
}

export async function clearBrowserFiles(prefix?: string) {
  if (typeof navigator === "undefined" || !navigator.storage?.getDirectory) return;
  try {
    const root = (await navigator.storage.getDirectory()) as FileSystemDirectoryHandle & {
      keys?: () => AsyncIterable<string>;
    };
    if (!root.keys) return;
    for await (const key of root.keys()) {
      if (!prefix || key.startsWith(prefix)) {
        await root.removeEntry(key).catch(() => undefined);
      }
    }
  } catch {
    // OPFS unavailable in private browsing.
  }
}
