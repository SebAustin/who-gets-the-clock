import { MAX_RECORDING_BYTES } from "./limits";
import { refuse } from "./refuse";

/** Each phone records in its own format. What the first bytes say is what we call the file. */
const FORMATS = [
  { type: "audio/mp4", at: 4, bytes: [0x66, 0x74, 0x79, 0x70] },
  { type: "audio/webm", at: 0, bytes: [0x1a, 0x45, 0xdf, 0xa3] },
  { type: "audio/ogg", at: 0, bytes: [0x4f, 0x67, 0x67, 0x53] },
] as const;

export function checkRecording(recording: ArrayBuffer): Blob {
  if (recording.byteLength > MAX_RECORDING_BYTES) {
    refuse("recording_size", "That recording is too long to keep. Please try a shorter one.");
  }
  const start = new Uint8Array(recording.slice(0, 12));
  const format = FORMATS.find(({ at, bytes }) => bytes.every((byte, i) => start[at + i] === byte));
  if (!format) {
    refuse("recording_type", "We couldn’t keep that recording. Please try again, or type instead.");
  }
  return new Blob([recording], { type: format.type });
}
