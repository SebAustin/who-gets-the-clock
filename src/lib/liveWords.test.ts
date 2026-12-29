// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { listenForWords } from "./liveWords";

class FakeSocket extends EventTarget {
  static last: FakeSocket;
  static readonly OPEN = 1;
  readyState = 0;
  binaryType = "";
  readonly sent: unknown[] = [];
  constructor(readonly url: string) {
    super();
    FakeSocket.last = this;
  }
  send(data: unknown) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event("open"));
  }
  say(message: object) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) }));
  }
  drop() {
    this.readyState = 3;
    this.dispatchEvent(new Event("close"));
  }
}

const turn = (turn_order: number, transcript: string) => ({ type: "Turn", turn_order, transcript });
const chunk = (mark: number) => new Uint8Array([mark, 0]).buffer;
let words: string[];
let lost: number;

function start() {
  return listenForWords({
    token: "short lived&",
    sampleRate: 16000,
    onWords: (text) => words.push(text),
    onLost: () => (lost += 1),
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", FakeSocket);
  words = [];
  lost = 0;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("listening for words", () => {
  test("connects to the European server with a token, never a key", () => {
    start();
    const url = new URL(FakeSocket.last.url);
    expect(url.origin).toBe("wss://streaming.eu.assemblyai.com");
    expect(url.pathname).toBe("/v3/ws");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      token: "short lived&",
      sample_rate: "16000",
      encoding: "pcm_s16le",
      speech_model: "assemblyai-stt-3-7-realtime",
    });
  });

  test("loses nothing said while it was still connecting", () => {
    const listener = start();
    listener.hear(chunk(1));
    listener.hear(chunk(2));
    expect(FakeSocket.last.sent).toEqual([]);
    FakeSocket.last.open();
    listener.hear(chunk(3));
    expect(FakeSocket.last.sent).toEqual([chunk(1), chunk(2), chunk(3)]);
  });

  test("replaces each turn as it becomes clearer, and joins the turns", () => {
    start();
    FakeSocket.last.open();
    FakeSocket.last.say({ type: "Begin", id: "x" });
    FakeSocket.last.say(turn(0, "dad wound"));
    FakeSocket.last.say(turn(0, "Dad wound it every Sunday."));
    FakeSocket.last.say(turn(1, "it was"));
    FakeSocket.last.say(turn(1, "It was always late."));
    FakeSocket.last.say(turn(2, ""));
    expect(words[0]).toBe("dad wound");
    expect(words.at(-1)).toBe("Dad wound it every Sunday. It was always late.");
  });

  test("ignores messages it does not understand", () => {
    start();
    FakeSocket.last.dispatchEvent(new MessageEvent("message", { data: "not json" }));
    FakeSocket.last.say({ type: "Turn", turn_order: "0", transcript: 5 });
    FakeSocket.last.say({ type: "SpeechStarted" });
    expect(words).toEqual([]);
    expect(lost).toBe(0);
  });

  test("waits for the last words after someone stops speaking", async () => {
    const listener = start();
    FakeSocket.last.open();
    const finished = listener.finish();
    expect(FakeSocket.last.sent.at(-1)).toBe('{"type":"Terminate"}');
    FakeSocket.last.say(turn(0, "The end."));
    FakeSocket.last.say({ type: "Termination" });
    await finished;
    expect(words).toEqual(["The end."]);
    expect(FakeSocket.last.readyState).toBe(3);
    expect(lost).toBe(0);
  });

  test("does not wait for ever, or for a connection that never opened", async () => {
    const slow = start();
    FakeSocket.last.open();
    const finished = slow.finish();
    await vi.advanceTimersByTimeAsync(5_000);
    await finished;
    expect(FakeSocket.last.readyState).toBe(3);

    const neverOpened = start().finish();
    await vi.advanceTimersByTimeAsync(5_000);
    await neverOpened;
    expect(FakeSocket.last.readyState).toBe(3);
  });

  test("says once that it was lost, and then stays quiet", () => {
    const listener = start();
    FakeSocket.last.open();
    FakeSocket.last.say({ type: "Error", error_code: 1008, error: "Insufficient funds" });
    FakeSocket.last.drop();
    listener.hear(chunk(1));
    expect(lost).toBe(1);
    expect(FakeSocket.last.sent).toEqual([]);
  });

  test("gives up on a connection that never opens", async () => {
    start();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(lost).toBe(1);
    expect(FakeSocket.last.readyState).toBe(3);
  });

  test("still sends a short story that ended before the connection opened", async () => {
    const listener = start();
    listener.hear(chunk(1));
    const finished = listener.finish();
    FakeSocket.last.open();
    expect(FakeSocket.last.sent).toEqual([chunk(1), '{"type":"Terminate"}']);
    FakeSocket.last.say(turn(0, "Short."));
    FakeSocket.last.say({ type: "Termination" });
    await finished;
    expect(words).toEqual(["Short."]);
  });
});
