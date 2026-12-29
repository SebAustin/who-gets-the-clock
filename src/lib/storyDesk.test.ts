// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from "vitest";
import { listenForWords } from "./liveWords";
import { openMicrophone } from "./microphone";
import { StoryDesk } from "./storyDesk";

vi.mock("./microphone", () => ({ openMicrophone: vi.fn() }));
vi.mock("./liveWords", () => ({ listenForWords: vi.fn() }));

type Opened = { allow: () => void; refuse: () => void; stop: ReturnType<typeof vi.fn> };
let opened: Opened[];
let desk: StoryDesk;
const token = async () => "short-lived";
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  opened = [];
  desk = new StoryDesk();
  vi.mocked(listenForWords).mockReset().mockReturnValue({
    hear: () => undefined,
    finish: async () => undefined,
  });
  vi.mocked(openMicrophone).mockReset().mockImplementation(() => {
    const stop = vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(4) }) as Blob);
    return new Promise((resolve, reject) => {
      opened.push({
        allow: () => resolve({ sampleRate: Promise.resolve(16000), stop }),
        refuse: () => reject(new Error("denied")),
        stop,
      });
    });
  });
});

describe("one microphone at a time", () => {
  test("a second start before the first has opened leaves nothing running", async () => {
    void desk.record("clock", token);
    void desk.record("piano", token);
    opened[0]!.allow();
    opened[1]!.allow();
    await settle();

    expect(opened[0]!.stop).toHaveBeenCalledTimes(1);
    expect(desk.at("clock")).toEqual({ kind: "asking" });
    expect(desk.at("piano")).toMatchObject({ kind: "recording", stage: "recording" });
    expect(desk.running()?.objectId).toBe("piano");

    desk.stop("piano");
    await settle();
    expect(opened[1]!.stop).toHaveBeenCalledTimes(1);
    expect(desk.running()).toBeNull();
  });

  test("a second start while the first is recording keeps the first as a draft", async () => {
    void desk.record("clock", token);
    opened[0]!.allow();
    await settle();
    void desk.record("piano", token);
    opened[1]!.allow();
    await settle();
    expect(opened[0]!.stop).toHaveBeenCalledTimes(1);
    expect(desk.at("clock")).toMatchObject({ kind: "draft", recording: expect.any(ArrayBuffer) });
    expect(desk.running()?.objectId).toBe("piano");
  });

  test("a refusal that arrives late does not disturb the recording that followed", async () => {
    void desk.record("clock", token);
    void desk.record("piano", token);
    opened[1]!.allow();
    await settle();
    opened[0]!.refuse();
    await settle();
    expect(desk.running()?.objectId).toBe("piano");
    expect(desk.at("clock")).toEqual({ kind: "asking" });
  });

  test("closing the page stops whatever is running, or about to", async () => {
    void desk.record("clock", token);
    desk.close();
    opened[0]!.allow();
    await settle();
    expect(opened[0]!.stop).toHaveBeenCalledTimes(1);
    expect(desk.at("clock")).toBeUndefined();
    expect(desk.running()).toBeNull();
  });
});
