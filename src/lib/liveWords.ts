import { LIVE_WORDS_ORIGIN, SPEECH_MODEL } from "../../convex/lib/voice";

/** After "stop", how long the last words may take to arrive. */
const LAST_WORDS_MS = 4_000;
/** How long the connection may take to open. */
const OPENING_MS = 10_000;
const TERMINATE = JSON.stringify({ type: "Terminate" });

type Options = Readonly<{
  token: string;
  sampleRate: number;
  /** Everything said so far, each time it changes. */
  onWords: (text: string) => void;
  /** At most once, if words will stop arriving before `finish`. */
  onLost: () => void;
}>;

export type WordListener = Readonly<{
  /** Takes 16-bit sound. Kept until the connection is ready. */
  hear: (sound: ArrayBuffer) => void;
  /** Resolves once the last words have arrived, or it is clear that they won't. */
  finish: () => Promise<void>;
}>;

/** Sends sound straight from this phone to AssemblyAI and hears the words back. */
export function listenForWords({ token, sampleRate, onWords, onLost }: Options): WordListener {
  const socket = new WebSocket(addressFor(token, sampleRate));
  const turns = new Map<number, string>();
  let waiting: ArrayBuffer[] = [];
  let state: "listening" | "finishing" | "done" = "listening";
  let resolveFinished: () => void = () => undefined;
  const finished = new Promise<void>((resolve) => (resolveFinished = resolve));

  function end(): void {
    if (state === "done") return;
    const wasLost = state === "listening";
    clearTimeout(opening);
    state = "done";
    waiting = [];
    socket.close();
    resolveFinished();
    if (wasLost) onLost();
  }

  const opening = setTimeout(end, OPENING_MS);
  socket.addEventListener("open", () => {
    clearTimeout(opening);
    waiting.forEach((sound) => socket.send(sound));
    waiting = [];
    if (state === "finishing") socket.send(TERMINATE);
  });
  socket.addEventListener("close", end);
  socket.addEventListener("error", end);
  socket.addEventListener("message", ({ data }: MessageEvent<unknown>) => {
    const message = parse(data);
    if (message.type === "Error" || message.type === "Termination") return end();
    const { type, turn_order: order, transcript } = message;
    if (type !== "Turn" || typeof order !== "number" || typeof transcript !== "string") return;
    // Each message holds the whole turn again, a little clearer than before.
    turns.set(order, transcript);
    onWords(textOf(turns));
  });

  function hear(sound: ArrayBuffer): void {
    if (state !== "listening") return;
    if (socket.readyState === WebSocket.OPEN) socket.send(sound);
    else waiting.push(sound);
  }

  async function finish(): Promise<void> {
    if (state === "done") return;
    state = "finishing";
    if (socket.readyState === WebSocket.OPEN) socket.send(TERMINATE);
    const timer = setTimeout(end, LAST_WORDS_MS);
    await finished;
    clearTimeout(timer);
  }

  return { hear, finish };
}

/** Browsers cannot send headers here, so the token goes in the address. It lasts 10 seconds. */
function addressFor(token: string, sampleRate: number): string {
  const url = new URL("/v3/ws", LIVE_WORDS_ORIGIN);
  url.search = new URLSearchParams({
    token,
    sample_rate: String(sampleRate),
    encoding: "pcm_s16le",
    speech_model: SPEECH_MODEL,
  }).toString();
  return url.href;
}

function textOf(turns: ReadonlyMap<number, string>): string {
  return [...turns]
    .sort(([a], [b]) => a - b)
    .map(([, transcript]) => transcript.trim())
    .filter(Boolean)
    .join(" ");
}

function parse(data: unknown): Record<string, unknown> {
  try {
    const message: unknown = JSON.parse(String(data));
    return typeof message === "object" && message !== null ? { ...message } : {};
  } catch {
    return {};
  }
}
