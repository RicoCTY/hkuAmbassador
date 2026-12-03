class VadProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.pending = [];
    this.ratio = sampleRate / 16000;
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;

    for (let index = 0; index < channel.length; index += this.ratio) {
      this.pending.push(channel[Math.floor(index)] ?? 0);
    }

    // 320 samples at 16kHz = 20ms frame for WebRTC VAD
    while (this.pending.length >= 320) {
      const frame = new Float32Array(this.pending.splice(0, 320));
      this.port.postMessage(frame);
    }

    return true;
  }
}

registerProcessor("vad-processor", VadProcessor);
