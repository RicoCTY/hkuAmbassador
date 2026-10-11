const RAW_KEYS = ["A", "E", "I", "O", "U", "S"] as const;
export type VowelKey = "A" | "E" | "I" | "O" | "U";

export const RAW_TO_VOWEL: Record<(typeof RAW_KEYS)[number], VowelKey> = {
  A: "A",
  E: "E",
  I: "I",
  O: "O",
  U: "U",
  S: "I",
};

/** Form bias for Hiyori's ParamMouthForm (−1 round … +1 wide). */
export const VOWEL_FORM: Record<VowelKey, number> = {
  A: 0.1,
  E: 0.45,
  I: 0.85,
  O: -0.55,
  U: -0.85,
};

export type MouthCurveOptions = {
  cap?: number;
  volumeScale?: number;
  volumeExponent?: number;
};

/** AIRI live2d mouth-open: max of volume-scaled AEIOU weights, capped. */
export function mouthFromFrame(
  volume: number,
  weights: Partial<Record<(typeof RAW_KEYS)[number], number>>,
  options: MouthCurveOptions = {},
) {
  const cap = options.cap ?? 0.7;
  const volumeScale = options.volumeScale ?? 0.9;
  const volumeExponent = options.volumeExponent ?? 0.7;
  const amp = Math.min(volume * volumeScale, 1) ** volumeExponent;
  const projected: Record<VowelKey, number> = { A: 0, E: 0, I: 0, O: 0, U: 0 };

  for (const raw of RAW_KEYS) {
    const vowel = RAW_TO_VOWEL[raw];
    projected[vowel] = Math.max(projected[vowel], Math.min(cap, (weights[raw] ?? 0) * amp));
  }

  const open = Math.max(projected.A, projected.E, projected.I, projected.O, projected.U);
  const total = projected.A + projected.E + projected.I + projected.O + projected.U;
  const form =
    total <= 1e-4
      ? 0
      : (projected.A * VOWEL_FORM.A +
          projected.E * VOWEL_FORM.E +
          projected.I * VOWEL_FORM.I +
          projected.O * VOWEL_FORM.O +
          projected.U * VOWEL_FORM.U) /
        total;

  return {
    open,
    form: Math.max(-1, Math.min(1, form)),
    weights: projected,
  };
}

export { RAW_KEYS };
