// AudioWorklet for the Live coaching spike. It collects the microphone signal into fixed-size blocks
// and posts each block to the page as 16-bit PCM, with its loudness (RMS). No network, no storage.
class PcmCapture extends AudioWorkletProcessor {
  constructor(options) {
    super()
    this.size = options.processorOptions.chunkSamples
    this.buf = new Float32Array(this.size)
    this.n = 0
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0]
    if (channel) {
      for (let i = 0; i < channel.length; i += 1) {
        this.buf[this.n] = channel[i]
        this.n += 1
        if (this.n === this.size) this.flush()
      }
    }
    return true
  }

  flush() {
    const pcm = new Int16Array(this.size)
    let sum = 0
    for (let i = 0; i < this.size; i += 1) {
      const s = Math.max(-1, Math.min(1, this.buf[i]))
      pcm[i] = s < 0 ? s * 32768 : s * 32767
      sum += s * s
    }
    this.port.postMessage({ pcm: pcm.buffer, rms: Math.sqrt(sum / this.size) }, [pcm.buffer])
    this.n = 0
  }
}

registerProcessor('pcm-capture', PcmCapture)
