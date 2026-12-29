/** In order: what iPhones and most browsers can both make and play comes first. */
const FORMATS = [
  "audio/mp4;codecs=mp4a.40.2",
  "audio/mp4",
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
];
/** Clear for a voice, and about 0.5 MB for two minutes. */
const BITS_PER_SECOND = 32_000;
/** As in `public/voice-chunks.js`, which thins the sound out before sending it. */
const ENOUGH_FOR_SPEECH = 16_000;

type Options = Readonly<{
  /** Pieces of 16-bit sound, for live words. */
  onSound: (sound: ArrayBuffer) => void;
  /** At most once, if the recording ends by itself, as when a phone call comes in. */
  onEnded: () => void;
}>;

export type Microphone = Readonly<{
  /**
   * Of the pieces of sound, or `null` if this browser can record but not give live sound. Never
   * wait for it before offering "stop": on some phones it can hang.
   */
  sampleRate: Promise<number | null>;
  /** Ends the recording and lets go of the microphone. */
  stop: () => Promise<Blob>;
}>;

/**
 * Asks for the microphone and starts recording. Call it straight from a tap: iPhones allow
 * sound only then. Rejects if there is no microphone or no permission.
 */
export async function openMicrophone({ onSound, onEnded }: Options): Promise<Microphone> {
  const context = new AudioContext();
  let stream: MediaStream | null = null;
  async function letGo(): Promise<void> {
    stream?.getTracks().forEach((track) => track.stop());
    await context.close();
  }

  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
    const recording = record(stream, onEnded);
    return {
      sampleRate: giveLiveSound(context, stream, onSound),
      stop: async () => {
        try {
          return await recording.stop();
        } finally {
          await letGo();
        }
      },
    };
  } catch (error) {
    await letGo();
    throw error;
  }
}

function record(stream: MediaStream, onEnded: () => void) {
  const mimeType = FORMATS.find((format) => MediaRecorder.isTypeSupported(format));
  const recorder = new MediaRecorder(stream, {
    ...(mimeType ? { mimeType } : {}),
    audioBitsPerSecond: BITS_PER_SECOND,
  });
  const pieces: Blob[] = [];
  let isWanted = true;
  let resolveStopped: () => void = () => undefined;
  const stopped = new Promise<void>((resolve) => (resolveStopped = resolve));

  function endedByItself(): void {
    if (!isWanted) return;
    isWanted = false;
    onEnded();
  }

  recorder.addEventListener("dataavailable", ({ data }) => pieces.push(data));
  recorder.addEventListener("stop", () => {
    resolveStopped();
    endedByItself();
  });
  stream.getAudioTracks()[0]?.addEventListener("ended", endedByItself);
  // A piece each second, so that an interruption loses almost nothing.
  recorder.start(1000);

  return {
    stop: async () => {
      isWanted = false;
      if (recorder.state !== "inactive") recorder.stop();
      await stopped;
      return new Blob(pieces, { type: recorder.mimeType });
    },
  };
}

async function giveLiveSound(
  context: AudioContext,
  stream: MediaStream,
  onSound: (sound: ArrayBuffer) => void,
): Promise<number | null> {
  try {
    await context.resume();
    await context.audioWorklet.addModule("/voice-chunks.js");
    const chunks = new AudioWorkletNode(context, "voice-chunks");
    chunks.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => onSound(data);
    context.createMediaStreamSource(stream).connect(chunks);
    // It plays silence. Some browsers only run what is connected to the speaker.
    chunks.connect(context.destination);
    const step = Math.max(1, Math.floor(context.sampleRate / ENOUGH_FOR_SPEECH));
    return Math.round(context.sampleRate / step);
  } catch {
    // The recording matters more than the words, so it carries on without them.
    return null;
  }
}
