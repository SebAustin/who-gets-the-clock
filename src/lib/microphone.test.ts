// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { openMicrophone } from "./microphone";

const events: string[] = [];
let track: EventTarget & { stop: () => void };
let supported: string[];
let recorder: FakeRecorder;
let workletFails: boolean;
let workletHangs: boolean;
let recorderFails: boolean;
let port: { onmessage: ((event: { data: ArrayBuffer }) => void) | null };

class FakeRecorder extends EventTarget {
  static isTypeSupported = (type: string) => supported.includes(type);
  state = "inactive";
  readonly mimeType: string;
  constructor(_stream: unknown, readonly options: MediaRecorderOptions) {
    super();
    this.mimeType = options.mimeType ?? "";
    // oxlint-disable-next-line typescript/no-this-alias -- So that a test can speak into it.
    recorder = this;
  }
  start() {
    if (recorderFails) throw new Error("no recorder");
    this.state = "recording";
  }
  give(text: string) {
    this.dispatchEvent(Object.assign(new Event("dataavailable"), { data: new Blob([text]) }));
  }
  stop() {
    this.state = "inactive";
    this.give("-end");
    this.dispatchEvent(new Event("stop"));
  }
}

class FakeContext {
  sampleRate = 48000;
  destination = {};
  audioWorklet = {
    addModule: async () => {
      if (workletHangs) await new Promise(() => undefined);
      if (workletFails) throw new Error("no worklet");
    },
  };
  constructor() {
    events.push("context");
  }
  resume = async () => undefined;
  close = async () => void events.push("context closed");
  createMediaStreamSource = () => ({ connect: () => undefined });
}

beforeEach(() => {
  events.length = 0;
  supported = ["audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus"];
  workletFails = false;
  workletHangs = false;
  recorderFails = false;
  port = { onmessage: null };
  track = Object.assign(new EventTarget(), { stop: () => void events.push("track stopped") });
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal("AudioWorkletNode", class { port = port; connect = () => undefined; });
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: async () => {
        events.push("asked");
        return stream;
      },
    },
  });
});

afterEach(() => vi.unstubAllGlobals());

const quiet = { onSound: () => undefined, onEnded: () => undefined };

describe("the microphone", () => {
  test("starts its sound engine before asking, because iPhones need that within the tap", async () => {
    await openMicrophone(quiet);
    expect(events).toEqual(["context", "asked"]);
  });

  test("records in the format every phone can play, in small files", async () => {
    const microphone = await openMicrophone(quiet);
    expect(recorder.options).toEqual({
      mimeType: "audio/mp4;codecs=mp4a.40.2",
      audioBitsPerSecond: 32_000,
    });
    recorder.give("start");
    expect(await (await microphone.stop()).text()).toBe("start-end");
    expect(events).toContain("track stopped");
    expect(events).toContain("context closed");
  });

  test("uses another format where that one is missing", async () => {
    supported = ["audio/webm;codecs=opus"];
    await openMicrophone(quiet);
    expect(recorder.options.mimeType).toBe("audio/webm;codecs=opus");
  });

  test("passes on sound for live words, and says how fast it is", async () => {
    const onSound = vi.fn();
    const microphone = await openMicrophone({ ...quiet, onSound });
    await microphone.sampleRate;
    const sound = new ArrayBuffer(2);
    port.onmessage!({ data: sound });
    expect(onSound).toHaveBeenCalledWith(sound);
    expect(await microphone.sampleRate).toBe(16000);
  });

  test("still records when live sound is not possible", async () => {
    workletFails = true;
    const microphone = await openMicrophone(quiet);
    expect(await microphone.sampleRate).toBeNull();
    recorder.give("start");
    expect(await (await microphone.stop()).text()).toBe("start-end");
  });

  test("keeps what it has when a phone call takes the microphone away", async () => {
    const onEnded = vi.fn();
    const microphone = await openMicrophone({ ...quiet, onEnded });
    recorder.give("start");
    recorder.stop();
    track.dispatchEvent(new Event("ended"));
    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(await (await microphone.stop()).text()).toBe("start-end");
  });

  test("lets go of everything when permission is refused", async () => {
    vi.stubGlobal("navigator", {
      mediaDevices: { getUserMedia: async () => Promise.reject(new Error("denied")) },
    });
    await expect(openMicrophone(quiet)).rejects.toThrow("denied");
    expect(events).toEqual(["context", "context closed"]);
  });

  test("can be stopped even while live sound hangs", async () => {
    workletHangs = true;
    const microphone = await openMicrophone(quiet);
    recorder.give("start");
    expect(await (await microphone.stop()).text()).toBe("start-end");
  });

  test("switches the microphone off again if recording cannot start", async () => {
    recorderFails = true;
    await expect(openMicrophone(quiet)).rejects.toThrow("no recorder");
    expect(events).toContain("track stopped");
  });

  test("fails the same way in a browser without a microphone", async () => {
    vi.stubGlobal("navigator", {});
    await expect(openMicrophone(quiet)).rejects.toThrow();
  });
});
