/**
 * Runs beside the page while someone speaks. Turns the microphone's sound into the plain 16-bit
 * numbers AssemblyAI expects, in pieces of about a tenth of a second. A separate file, because
 * browsers load it on its own and our security policy allows no code from anywhere else.
 */
const ENOUGH_FOR_SPEECH = 16000;
const PIECES_PER_SECOND = 10;

class VoiceChunks extends AudioWorkletProcessor {
  constructor() {
    super();
    // Phones record up to 48,000 numbers a second. Averaging neighbours sends a third of that.
    this.step = Math.max(1, Math.floor(sampleRate / ENOUGH_FOR_SPEECH));
    this.piece = new Int16Array(Math.floor(sampleRate / this.step / PIECES_PER_SECOND));
    this.filled = 0;
    this.sum = 0;
    this.count = 0;
  }

  process([input]) {
    for (const sample of input?.[0] ?? []) {
      this.sum += sample;
      this.count += 1;
      if (this.count === this.step) this.add(this.sum / this.step);
    }
    return true;
  }

  add(sample) {
    this.piece[this.filled] = Math.max(-1, Math.min(1, sample)) * 0x7fff;
    this.filled += 1;
    this.sum = 0;
    this.count = 0;
    if (this.filled < this.piece.length) return;
    this.port.postMessage(this.piece.slice().buffer);
    this.filled = 0;
  }
}

registerProcessor("voice-chunks", VoiceChunks);
