/// <reference lib="webworker" />

type SherpaRecognizer = {
  createStream: () => {
    acceptWaveform: (sampleRate: number, samples: Float32Array) => void;
    free: () => void;
  };
  decode: (stream: unknown) => void;
  getResult: (stream: unknown) => { text?: string; lang?: string; emotion?: string };
  free: () => void;
};

type SherpaModule = {
  FS_createDataFile: (parent: string, name: string, data: Uint8Array, canRead: boolean, canWrite: boolean, canOwn: boolean) => void;
  createOfflineRecognizer?: (config: unknown) => SherpaRecognizer;
};

type RecognizerCtor = new (config: unknown, module: SherpaModule) => SherpaRecognizer;

type WorkerScope = DedicatedWorkerGlobalScope & {
  Module?: Record<string, unknown>;
  OfflineRecognizer?: RecognizerCtor;
  createOfflineRecognizer?: (module: SherpaModule) => SherpaRecognizer;
  importScripts: (...urls: string[]) => void;
};

const workerScope = globalThis as unknown as WorkerScope;

let recognizer: SherpaRecognizer | null = null;

async function fetchWithProgress(url: string, opfsName: string, stage: string, weightStart: number, weightSpan: number): Promise<Uint8Array> {
  // Check OPFS cache first for instant repeat visits
  if (workerScope.navigator?.storage?.getDirectory) {
    try {
      const root = await workerScope.navigator.storage.getDirectory();
      const handle = await root.getFileHandle(opfsName);
      const file = await handle.getFile();
      if (file.size > 0) {
        workerScope.postMessage({ type: "progress", percent: Math.round(weightStart + weightSpan), stage: `${stage} (cached)` });
        return new Uint8Array(await file.arrayBuffer());
      }
    } catch {
      // Not cached yet
    }
  }

  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to fetch ${stage} (${response.status})`);

  const total = Number(response.headers.get("content-length") ?? 0);
  const reader = response.body?.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  if (reader) {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.byteLength;
      if (total > 0) {
        const percent = Math.min(99, Math.round(weightStart + (loaded / total) * weightSpan));
        workerScope.postMessage({ type: "progress", percent, stage });
      }
    }
  } else {
    chunks.push(new Uint8Array(await response.arrayBuffer()));
  }

  const merged = new Uint8Array(chunks.reduce((acc, c) => acc + c.byteLength, 0));
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  // Persist to OPFS for subsequent sessions
  if (workerScope.navigator?.storage?.getDirectory) {
    try {
      const root = await workerScope.navigator.storage.getDirectory();
      const handle = await root.getFileHandle(opfsName, { create: true });
      const writable = await handle.createWritable();
      await writable.write(merged);
      await writable.close();
    } catch {
      // Ignore OPFS quota errors on private browsing
    }
  }

  return merged;
}

workerScope.onmessage = async (event: MessageEvent<{ type: string; baseUrl?: string; id?: number; samples?: Float32Array }>) => {
  const msg = event.data;

  if (msg.type === "init" && msg.baseUrl) {
    try {
      const base = msg.baseUrl.replace(/\/$/, "");
      workerScope.postMessage({ type: "progress", percent: 2, stage: "tokens" });
      const tokensBytes = await fetchWithProgress(`${base}/tokens.txt`, "sv-tokens.txt", "tokens", 2, 5);
      const modelBytes = await fetchWithProgress(`${base}/model.int8.onnx`, "sv-model.int8.onnx", "model", 7, 85);

      workerScope.postMessage({ type: "progress", percent: 94, stage: "wasm" });
      const wasmReady = new Promise<SherpaModule>((resolve, reject) => {
        workerScope.Module = {
          locateFile: (file: string) => `${base}/${file}`,
          onRuntimeInitialized: () => resolve(workerScope.Module as unknown as SherpaModule),
          onAbort: (reason: unknown) => reject(new Error(String(reason))),
        };
        try {
          workerScope.importScripts(`${base}/sherpa-onnx-wasm-main-asr.js`, `${base}/sherpa-onnx-asr.js`);
        } catch (error) {
          reject(error);
        }
      });

      const mod = await wasmReady;
      mod.FS_createDataFile("/", "tokens.txt", tokensBytes, true, true, true);
      mod.FS_createDataFile("/", "model.int8.onnx", modelBytes, true, true, true);

      // Leave language unset so SenseVoice keeps its default: it identifies yue, zh, and en itself.
      const config = {
        featConfig: { sampleRate: 16000, featureDim: 80 },
        modelConfig: {
          senseVoice: {
            model: "/model.int8.onnx",
            // Empty language is SenseVoice's own default: it labels the audio yue, zh, or en.
            // The page locale is never passed in.
            language: "",
            useInverseTextNormalization: 1,
          },
          tokens: "/tokens.txt",
          numThreads: 1,
          provider: "cpu",
        },
      };

      if (typeof workerScope.OfflineRecognizer === "function") {
        recognizer = new workerScope.OfflineRecognizer(config, mod);
      } else if (typeof mod.createOfflineRecognizer === "function") {
        recognizer = mod.createOfflineRecognizer(config);
      } else if (typeof workerScope.createOfflineRecognizer === "function") {
        recognizer = workerScope.createOfflineRecognizer(mod);
      } else {
        throw new Error("sherpa-onnx recognizer factory not found");
      }

      workerScope.postMessage({ type: "progress", percent: 100, stage: "ready" });
      workerScope.postMessage({ type: "ready" });
    } catch (error) {
      workerScope.postMessage({
        type: "init-error",
        error: error instanceof Error ? error.message : "SenseVoice WASM init failed",
      });
    }
    return;
  }

  if (msg.type === "transcribe" && msg.id !== undefined && msg.samples) {
    if (!recognizer) {
      workerScope.postMessage({ type: "result", id: msg.id, error: "Recognizer not ready." });
      return;
    }
    try {
      const stream = recognizer.createStream();
      stream.acceptWaveform(16000, msg.samples);
      recognizer.decode(stream);
      const res = recognizer.getResult(stream);
      stream.free();
      workerScope.postMessage({
        type: "result",
        id: msg.id,
        text: res.text ?? "",
        lang: res.lang ?? "",
        emotion: res.emotion ?? "",
      });
    } catch (error) {
      workerScope.postMessage({
        type: "result",
        id: msg.id,
        error: error instanceof Error ? error.message : "SenseVoice inference failed",
      });
    }
  }
};
