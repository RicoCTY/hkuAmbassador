/* Classic worker. sherpa-onnx's runtime is a script, so this file cannot be a module worker. */
let recognizer = null;

const CACHE_NAME = "sv-sensevoice.data";

function postProgress(percent, stage) {
  self.postMessage({ type: "progress", percent, stage });
}

async function readCached(totalBytes) {
  if (!navigator.storage?.getDirectory) return null;
  try {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(CACHE_NAME);
    const file = await handle.getFile();
    if (file.size !== totalBytes) return null;
    return new Uint8Array(await file.arrayBuffer());
  } catch {
    return null;
  }
}

async function writeCached(bytes) {
  if (!navigator.storage?.getDirectory) return;
  try {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(CACHE_NAME, { create: true });
    if (typeof handle.createWritable === "function") {
      const writable = await handle.createWritable();
      await writable.write(bytes);
      await writable.close();
    } else if (typeof handle.createSyncAccessHandle === "function") {
      const access = await handle.createSyncAccessHandle();
      access.truncate(0);
      access.write(bytes, { at: 0 });
      access.flush();
      access.close();
    }
  } catch {
    // Private mode and small phones can refuse the cache. Recognition still works this visit.
  }
}

async function loadModelBytes() {
  const cached = await readCached(241357257);
  if (cached) {
    postProgress(90, "cached");
    return cached;
  }

  const manifest = await (await fetch("/sensevoice/manifest.json")).json();
  const parts = [];
  let loaded = 0;
  for (const url of manifest.chunks) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`SenseVoice model chunk failed (${response.status})`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    parts.push(bytes);
    loaded += bytes.byteLength;
    postProgress(Math.min(90, Math.round((loaded / manifest.totalBytes) * 90)), "model");
  }

  const merged = new Uint8Array(loaded);
  let offset = 0;
  for (const part of parts) {
    merged.set(part, offset);
    offset += part.byteLength;
  }
  if (merged.byteLength !== manifest.totalBytes) {
    throw new Error("SenseVoice model download was incomplete.");
  }
  await writeCached(merged);
  return merged;
}

self.onmessage = async (event) => {
  const msg = event.data;

  if (msg.type === "init") {
    try {
      postProgress(2, "model");
      const modelBytes = await loadModelBytes();
      const modelUrl = URL.createObjectURL(new Blob([modelBytes], { type: "application/octet-stream" }));
      postProgress(94, "wasm");

      self.Module = {
        locateFile(path) {
          if (String(path).endsWith(".data")) return modelUrl;
          return `/sensevoice/${path}`;
        },
        onRuntimeInitialized() {
          try {
            recognizer = new OfflineRecognizer(
              {
                featConfig: { sampleRate: 16000, featureDim: 80 },
                modelConfig: {
                  senseVoice: {
                    model: "./sense-voice.onnx",
                    language: "",
                    useInverseTextNormalization: 1,
                  },
                  tokens: "./tokens.txt",
                  numThreads: 1,
                  debug: 0,
                },
              },
              self.Module,
            );
            URL.revokeObjectURL(modelUrl);
            postProgress(100, "ready");
            self.postMessage({ type: "ready" });
          } catch (error) {
            self.postMessage({
              type: "init-error",
              error: error instanceof Error ? error.message : "SenseVoice init failed",
            });
          }
        },
      };

      self.importScripts("/sensevoice/sherpa-onnx-asr.js", "/sensevoice/sherpa-onnx-wasm-main-vad-asr.js");
    } catch (error) {
      self.postMessage({
        type: "init-error",
        error: error instanceof Error ? error.message : "SenseVoice init failed",
      });
    }
    return;
  }

  if (msg.type === "transcribe" && msg.id !== undefined && msg.samples) {
    if (!recognizer) {
      self.postMessage({ type: "result", id: msg.id, error: "Recognizer not ready." });
      return;
    }
    try {
      const stream = recognizer.createStream();
      stream.acceptWaveform(16000, msg.samples);
      recognizer.decode(stream);
      const result = recognizer.getResult(stream);
      stream.free();
      self.postMessage({
        type: "result",
        id: msg.id,
        text: result.text ?? "",
        lang: result.lang ?? "",
        emotion: result.emotion ?? "",
      });
    } catch (error) {
      self.postMessage({
        type: "result",
        id: msg.id,
        error: error instanceof Error ? error.message : "SenseVoice inference failed",
      });
    }
  }
};
