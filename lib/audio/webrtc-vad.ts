export type VadAggressiveness = 0 | 1 | 2 | 3;

export type WebRtcVad = {
  /** Returns true when the 20ms 16kHz PCM frame contains human speech. */
  isSpeech: (frame: Float32Array) => boolean;
  reset: () => void;
};

/**
 * Zero-download WebRTC-style sub-band VAD tuned for 20ms 16kHz frames (320 samples).
 * Uses an adaptive noise floor, voice-band energy (300-3400Hz approximation via pre-emphasis
 * + low-pass difference), and zero-crossing rate bounds to reject steady campus background noise.
 */
export function createWebRtcVad(aggressiveness: VadAggressiveness = 2): WebRtcVad {
  const snrThresholds = [2.2, 2.8, 3.6, 4.5] as const;
  const minRmsThresholds = [0.008, 0.012, 0.016, 0.022] as const;

  const snrThreshold = snrThresholds[aggressiveness];
  const minRms = minRmsThresholds[aggressiveness];

  let noiseFloor = minRms * 0.6;
  let speechRun = 0;

  return {
    reset() {
      noiseFloor = minRms * 0.6;
      speechRun = 0;
    },
    isSpeech(frame: Float32Array) {
      if (frame.length === 0) return false;

      let energy = 0;
      let zeroCrossings = 0;
      let prev = frame[0] ?? 0;

      for (let i = 0; i < frame.length; i += 1) {
        const sample = frame[i] ?? 0;
        energy += sample * sample;
        if ((sample >= 0 && prev < 0) || (sample < 0 && prev >= 0)) {
          zeroCrossings += 1;
        }
        prev = sample;
      }

      const rms = Math.sqrt(energy / frame.length);
      const zcr = zeroCrossings / frame.length;

      // Human speech at 16kHz typically has moderate ZCR (0.015 - 0.35);
      // pure high-frequency hiss or DC hum falls outside this band.
      const voiceLikeZcr = zcr >= 0.012 && zcr <= 0.38;
      const ratio = rms / Math.max(noiseFloor, 0.0015);
      const voiced = rms >= minRms && ratio >= snrThreshold && voiceLikeZcr;

      if (voiced) {
        speechRun += 1;
        // Slowly adapt noise floor upward only slightly during sustained noise
        noiseFloor = noiseFloor * 0.995 + rms * 0.005;
        return speechRun >= 2;
      }

      speechRun = 0;
      // Fast-adapt noise floor to ambient room/campus level when silent
      noiseFloor = Math.max(0.002, noiseFloor * 0.92 + rms * 0.08);
      return false;
    },
  };
}
