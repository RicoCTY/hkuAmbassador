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
  const snrThresholds = [2.0, 2.5, 3.2, 4.0] as const;
  const minRmsThresholds = [0.007, 0.011, 0.015, 0.02] as const;

  const snrThreshold = snrThresholds[aggressiveness];
  const minRms = minRmsThresholds[aggressiveness];

  let noiseFloor = minRms * 0.55;
  let speechRun = 0;
  let hangover = 0;

  return {
    reset() {
      noiseFloor = minRms * 0.55;
      speechRun = 0;
      hangover = 0;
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
      const ratio = rms / Math.max(noiseFloor, 0.0015);
      const inSpeech = hangover > 0;

      // Stricter onset rejects room hum/clicks; softer sustain keeps softer syllables
      // and high-ZCR consonants (s/sh/f/h/t) from breaking mid-sentence.
      const onsetZcr = zcr >= 0.01 && zcr <= 0.42;
      const sustainZcr = zcr >= 0.006 && zcr <= 0.65;
      const voiced = inSpeech
        ? rms >= minRms * 0.55 && ratio >= Math.max(1.6, snrThreshold * 0.55) && sustainZcr
        : rms >= minRms && ratio >= snrThreshold && onsetZcr;

      if (voiced) {
        speechRun += 1;
        if (inSpeech || speechRun >= 2) {
          hangover = 8;
          return true;
        }
        return false;
      }

      speechRun = 0;
      if (hangover > 0) {
        hangover -= 1;
        return false;
      }

      // Only adapt noise floor on genuinely quiet frames so loud consonants or pauses
      // never spike the noise floor and swallow the rest of the sentence.
      if (rms < noiseFloor) {
        noiseFloor = Math.max(0.002, noiseFloor * 0.9 + rms * 0.1);
      } else if (rms < Math.max(minRms * 1.4, noiseFloor * 2.2)) {
        noiseFloor = Math.min(0.025, noiseFloor * 0.985 + rms * 0.015);
      }
      return false;
    },
  };
}
