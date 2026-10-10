type Silero = {
  probability: (frame: Float32Array) => Promise<number>;
  reset: () => void;
};

export async function createSileroVad(): Promise<Silero> {
  const { AutoModel, Tensor } = await import("@huggingface/transformers");
  const model = await AutoModel.from_pretrained("onnx-community/silero-vad", { dtype: "fp32" });
  const hidden = 128;
  let state = new Tensor("float32", new Float32Array(2 * 1 * hidden), [2, 1, hidden]);
  const sr = new Tensor("int64", [BigInt(16000)], []);

  return {
    reset() {
      state = new Tensor("float32", new Float32Array(2 * 1 * hidden), [2, 1, hidden]);
    },
    async probability(frame) {
      const input = new Tensor("float32", frame, [1, frame.length]);
      const result = (await model({ input, sr, state })) as {
        state?: typeof state;
        output?: { data?: ArrayLike<number> };
        logits?: { data?: ArrayLike<number> };
      };
      if (result.state) state = result.state;
      const data = result.output?.data ?? result.logits?.data;
      return Number(data?.[0] ?? 0);
    },
  };
}
