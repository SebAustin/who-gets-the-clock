import { MAX_STORY_SECONDS } from "../../convex/lib/voice";
import { listenForWords, type WordListener } from "./liveWords";
import { type Microphone, openMicrophone } from "./microphone";

export type Recording = Readonly<{
  stage: "opening" | "recording" | "finishing";
  seconds: number;
  words: string;
  areWordsLost: boolean;
}>;

export type RecordingTrouble = "no_microphone" | "nothing_recorded" | "only_words";

/** What is being told about one Object, before it is kept. */
export type Telling =
  | Readonly<{ kind: "asking" }>
  | (Readonly<{ kind: "recording" }> & Recording)
  | Readonly<{
      kind: "draft";
      words: string;
      recording: ArrayBuffer | null;
      /** What went wrong with the recording, if something did. */
      trouble: RecordingTrouble | null;
    }>;

export type Running = Readonly<{ objectId: string; telling: Recording }>;

type AskForToken = () => Promise<string>;

/** One recording as it happens. It changes with every piece of sound, unlike a `Telling`. */
type Session = {
  readonly objectId: string;
  microphone: Microphone | null;
  /** Settles once words can arrive, or never will. */
  connecting: Promise<void>;
  listener: WordListener | null;
  /** Sound from before the words could connect. `null` once there is no use for it. */
  early: ArrayBuffer[] | null;
  timer: ReturnType<typeof setInterval> | undefined;
  isOver: boolean;
  /** Nobody wants it: it was cancelled, or the page went away. */
  isUnwanted: boolean;
};

/** After "stop", how long to wait for words that have not even connected. */
const CONNECTING_MS = 4_000;
const START: Recording = { stage: "opening", seconds: 0, words: "", areWordsLost: false };

/**
 * Holds every Story someone has begun and not yet kept. It sits above the page's stages, so
 * that nothing is lost when the Family moves on while someone is speaking. The recording and
 * its words are separate: if the words stop, or never start, the recording goes on.
 */
export class StoryDesk {
  private tellings: ReadonlyMap<string, Telling> = new Map();
  private readonly listeners = new Set<() => void>();
  private session: Session | null = null;
  private lastRunning: Running | null = null;

  readonly subscribe = (notify: () => void): (() => void) => {
    this.listeners.add(notify);
    return () => this.listeners.delete(notify);
  };

  at(objectId: string): Telling | undefined {
    return this.tellings.get(objectId);
  }

  /** The recording that has the microphone now, wherever its Object is, or isn't, on screen. */
  running(): Running | null {
    for (const [objectId, telling] of this.tellings) {
      if (telling.kind === "recording" && telling.stage === "recording") {
        // The same answer until something changes, as React expects.
        if (this.lastRunning?.telling !== telling) this.lastRunning = { objectId, telling };
        return this.lastRunning;
      }
    }
    return null;
  }

  open(objectId: string): void {
    this.put(objectId, { kind: "asking" });
  }

  write(objectId: string, words: string): void {
    const now = this.at(objectId);
    if (now?.kind === "draft") this.put(objectId, { ...now, words });
    else this.put(objectId, { kind: "draft", words, recording: null, trouble: null });
  }

  /** Forgets it, and lets go of the microphone if it was on. */
  clear(objectId: string): void {
    if (this.session?.objectId === objectId) this.drop();
    this.put(objectId, undefined);
  }

  /** For a page that goes away. */
  close(): void {
    this.drop();
    this.tellings = new Map();
    this.listeners.forEach((notify) => notify());
  }

  /** Must run straight from a tap, or iPhones refuse the microphone. */
  async record(objectId: string, askForToken: AskForToken): Promise<void> {
    this.makeRoom();
    const session: Session = {
      objectId,
      microphone: null,
      connecting: Promise.resolve(),
      listener: null,
      early: [],
      timer: undefined,
      isOver: false,
      isUnwanted: false,
    };
    this.session = session;
    this.put(objectId, { kind: "recording", ...START });

    let hasEnded = false;
    try {
      session.microphone = await openMicrophone({
        onSound: (sound) => {
          if (session.listener) session.listener.hear(sound);
          else session.early?.push(sound);
        },
        onEnded: () => {
          hasEnded = true;
          void this.finish(session);
        },
      });
    } catch {
      if (session.isUnwanted) return;
      this.session = null;
      this.put(objectId, { kind: "draft", words: "", recording: null, trouble: "no_microphone" });
      return;
    }
    if (session.isUnwanted) return void session.microphone.stop();
    this.show(session, { stage: "recording" });
    this.startClock(session);
    session.connecting = this.connectWords(session, session.microphone, askForToken);
    if (hasEnded) await this.finish(session);
  }

  stop(objectId: string): void {
    if (this.session?.objectId === objectId) void this.finish(this.session);
  }

  /** Phones have one microphone, so a Story still being told elsewhere ends first. */
  private makeRoom(): void {
    const earlier = this.session;
    if (!earlier) return;
    if (earlier.microphone) return void this.finish(earlier);
    // Still asking for the microphone: there is nothing to keep, only something to call off.
    this.drop();
    this.open(earlier.objectId);
  }

  private startClock(session: Session): void {
    const started = performance.now();
    session.timer = setInterval(() => {
      const passed = Math.floor((performance.now() - started) / 1000);
      this.show(session, { seconds: Math.min(passed, MAX_STORY_SECONDS) });
      if (passed >= MAX_STORY_SECONDS) void this.finish(session);
    }, 1000);
  }

  private async connectWords(
    session: Session,
    microphone: Microphone,
    askForToken: AskForToken,
  ): Promise<void> {
    const lose = () => {
      session.early = null;
      this.show(session, { areWordsLost: true });
    };
    try {
      const sampleRate = await microphone.sampleRate;
      if (sampleRate === null) return lose();
      const token = await askForToken();
      if (session.isUnwanted || session.early === null) return;
      const listener = listenForWords({
        token,
        sampleRate,
        onWords: (words) => this.show(session, { words }),
        onLost: lose,
      });
      session.early.forEach((sound) => listener.hear(sound));
      session.early = null;
      session.listener = listener;
    } catch {
      lose();
    }
  }

  private async finish(session: Session): Promise<void> {
    const { microphone, objectId } = session;
    if (session.isOver || !microphone) return;
    session.isOver = true;
    clearInterval(session.timer);
    this.show(session, { stage: "finishing" });

    const [recording] = await Promise.all([bytesFrom(microphone), lastWords(session)]);
    if (session.isUnwanted) return;
    const now = this.at(objectId);
    const words = now?.kind === "recording" ? now.words : "";
    if (this.session === session) this.session = null;
    this.put(objectId, { kind: "draft", words, recording, trouble: troubleWith(recording, words) });
  }

  /** Nothing is kept, and nothing is left running or paid for. */
  private drop(): void {
    const session = this.session;
    this.session = null;
    if (!session) return;
    session.isUnwanted = true;
    session.early = null;
    clearInterval(session.timer);
    void session.listener?.finish();
    if (!session.isOver) void session.microphone?.stop();
  }

  private show(session: Session, change: Partial<Recording>): void {
    const now = this.at(session.objectId);
    if (session.isUnwanted || now?.kind !== "recording") return;
    this.put(session.objectId, { ...now, ...change });
  }

  private put(objectId: string, telling: Telling | undefined): void {
    const others = [...this.tellings].filter(([id]) => id !== objectId);
    this.tellings = new Map(telling ? [...others, [objectId, telling]] : others);
    this.listeners.forEach((notify) => notify());
  }
}

/** A phone call, or a phone that sleeps, can end a recording before it holds any sound. */
function troubleWith(recording: ArrayBuffer | null, words: string): RecordingTrouble | null {
  if (recording) return null;
  return words ? "only_words" : "nothing_recorded";
}

/** `null` if the phone could not hand over its recording. The words may still be there. */
async function bytesFrom(microphone: Microphone): Promise<ArrayBuffer | null> {
  try {
    const bytes = await (await microphone.stop()).arrayBuffer();
    return bytes.byteLength > 0 ? bytes : null;
  } catch {
    return null;
  }
}

/** A short Story can be over before its words have connected, so they get a moment to. */
async function lastWords(session: Session): Promise<void> {
  const tooLong = new Promise((resolve) => setTimeout(resolve, CONNECTING_MS));
  await Promise.race([session.connecting, tooLong]);
  session.early = null;
  await session.listener?.finish();
}
