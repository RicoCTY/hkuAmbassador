import type { Profile } from "wlipsync";
import { mouthFromFrame, type VowelKey } from "@/lib/audio/lipsync-math";

export type { VowelKey } from "@/lib/audio/lipsync-math";

export type Live2DLipSyncOptions = {
  /** Cap each vowel weight after volume scaling. AIRI default: 0.7 */
  cap?: number;
  /** Volume multiplier before the exponent. AIRI default: 0.9 */
  volumeScale?: number;
  /** Softens peaks. AIRI default: 0.7 */
  volumeExponent?: number;
  /** Min ms between raw mouth-open samples. AIRI Stage: 50 */
  mouthUpdateIntervalMs?: number;
  /** Lerp window for mouth-open. AIRI Stage: 50 */
  mouthLerpWindowMs?: number;
};

export type Live2DLipSync = {
  node: AudioWorkletNode & {
    volume: number;
    weights: Record<string, number>;
  };
  getVowelWeights: () => Record<VowelKey, number>;
  /** Sample once per animation frame — shares the AIRI lerp clock. */
  sample: () => { open: number; form: number };
  connectSource: (source: AudioNode) => void;
};

/**
 * AIRI-style Live2D lip sync on top of wLipSync.
 * @see /Users/yinc04/Documents/airi/packages/model-driver-lipsync/src/live2d/index.ts
 */
export async function createLive2DLipSync(
  audioContext: AudioContext,
  profile: Profile,
  options: Live2DLipSyncOptions = {},
): Promise<Live2DLipSync> {
  const { createWLipSyncNode } = await import("wlipsync");
  const node = await createWLipSyncNode(audioContext, profile);

  const cap = options.cap ?? 0.7;
  const volumeScale = options.volumeScale ?? 0.9;
  const volumeExponent = options.volumeExponent ?? 0.7;
  const mouthUpdateIntervalMs = options.mouthUpdateIntervalMs ?? 50;
  const mouthLerpWindowMs = options.mouthLerpWindowMs ?? 50;
  const curve = { cap, volumeScale, volumeExponent };

  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

  let lastRawMouthOpen = 0;
  let lastRawMouthForm = 0;
  let lastRawUpdateMs = 0;
  let smoothedMouthOpen = 0;
  let smoothedMouthForm = 0;
  let lastSmoothedMs = 0;

  const getVowelWeights = (): Record<VowelKey, number> =>
    mouthFromFrame(node.volume ?? 0, node.weights ?? {}, curve).weights;

  const computeMouth = () => {
    const mouth = mouthFromFrame(node.volume ?? 0, node.weights ?? {}, curve);
    return { open: mouth.open, form: mouth.form };
  };

  const maybeUpdateRaw = (timestamp: number) => {
    if (lastRawUpdateMs === 0 || mouthUpdateIntervalMs <= 0 || timestamp - lastRawUpdateMs >= mouthUpdateIntervalMs) {
      const mouth = computeMouth();
      lastRawMouthOpen = mouth.open;
      lastRawMouthForm = mouth.form;
      lastRawUpdateMs = timestamp;
    }
  };

  const getSmoothed = (timestamp: number) => {
    if (lastSmoothedMs === 0 || mouthLerpWindowMs <= 0) {
      smoothedMouthOpen = lastRawMouthOpen;
      smoothedMouthForm = lastRawMouthForm;
      lastSmoothedMs = timestamp;
      return { open: smoothedMouthOpen, form: smoothedMouthForm };
    }

    const alpha = Math.min(1, (timestamp - lastSmoothedMs) / mouthLerpWindowMs);
    smoothedMouthOpen += (lastRawMouthOpen - smoothedMouthOpen) * alpha;
    smoothedMouthForm += (lastRawMouthForm - smoothedMouthForm) * alpha;
    lastSmoothedMs = timestamp;
    return { open: smoothedMouthOpen, form: smoothedMouthForm };
  };

  const initialTimestamp = now();
  const initial = computeMouth();
  lastRawMouthOpen = initial.open;
  lastRawMouthForm = initial.form;
  lastRawUpdateMs = initialTimestamp;
  smoothedMouthOpen = initial.open;
  smoothedMouthForm = initial.form;
  lastSmoothedMs = initialTimestamp;

  return {
    node: node as Live2DLipSync["node"],
    getVowelWeights,
    sample: () => {
      const timestamp = now();
      maybeUpdateRaw(timestamp);
      return getSmoothed(timestamp);
    },
    connectSource: (source: AudioNode) => {
      source.connect(node);
    },
  };
}
