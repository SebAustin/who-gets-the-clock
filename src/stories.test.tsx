// @vitest-environment jsdom
import { Blob as NodeBlob } from "node:buffer";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { listenForWords } from "./lib/liveWords";
import { openMicrophone } from "./lib/microphone";
import type { FamilyObject } from "./ObjectsOnTable";
import { FamilyPage } from "./FamilyPage";
import { ownPlaces } from "./lib/rememberedLinks";
import { Stories } from "./Stories";
import { StoryDeskProvider } from "./StoryDeskProvider";
import { BackendContext, SharedBackend } from "./testing/phones";

vi.mock("convex/react", () => import("./testing/phones"));
// Both need a real phone, and have their own tests.
vi.mock("./lib/microphone", () => ({ openMicrophone: vi.fn() }));
vi.mock("./lib/liveWords", () => ({ listenForWords: vi.fn() }));

const MP4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 1, 2, 3, 4]);
let backend: SharedBackend;
let ana: string;
let ben: string;
let objectId: FamilyObject["id"];

type MicrophoneOptions = Parameters<typeof openMicrophone>[0];
type WordOptions = Parameters<typeof listenForWords>[0];
let microphone: MicrophoneOptions;
let live: WordOptions;
let listener: { hear: ReturnType<typeof vi.fn>; finish: ReturnType<typeof vi.fn> };
let stopMicrophone: ReturnType<typeof vi.fn>;

function phone(secret: string, isFolded = false) {
  return within(
    render(
      <BackendContext value={backend}>
        <StoryDeskProvider secret={secret}>
          <Stories secret={secret} objectId={objectId} objectName="Clock" isFolded={isFolded} />
        </StoryDeskProvider>
      </BackendContext>,
    ).container,
  );
}

type Phone = ReturnType<typeof phone>;
type User = ReturnType<typeof userEvent.setup>;

async function agreeAndRecord(user: User, on: Phone) {
  await user.click(await on.findByRole("button", { name: "Tell a story about Clock" }));
  await user.click(on.getByRole("button", { name: "I agree, start recording" }));
  await on.findByRole("button", { name: "Stop recording" });
  await waitFor(() => expect(listenForWords).toHaveBeenCalled());
}

function type(on: Phone) {
  return on.getByLabelText("Your story") as HTMLTextAreaElement;
}

beforeEach(async () => {
  window.localStorage.clear();
  vi.stubGlobal("Blob", NodeBlob);
  URL.createObjectURL = vi.fn(() => "blob:voice");
  URL.revokeObjectURL = vi.fn();
  vi.stubEnv("VITE_CONVEX_SITE_URL", "https://server.example");
  stopMicrophone = vi.fn(async () => ({ arrayBuffer: async () => MP4.slice().buffer }));
  listener = { hear: vi.fn(), finish: vi.fn(async () => undefined) };
  vi.mocked(openMicrophone).mockReset().mockImplementation(async (options) => {
    microphone = options;
    return { sampleRate: Promise.resolve(16000), stop: stopMicrophone as unknown as () => Promise<Blob> };
  });
  vi.mocked(listenForWords).mockReset().mockImplementation((options) => {
    live = options;
    return listener as unknown as ReturnType<typeof listenForWords>;
  });
  backend = new SharedBackend();
  backend.answers.set("voice:newToken", async () => ({ token: "short-lived" }));
  vi.stubGlobal("fetch", backend.fetch);
  const links = (await backend.mutation(api.families.start, { names: ["Ana", "Ben"] })) as {
    secret: string;
  }[];
  ana = links[0]!.secret;
  ben = ((await backend.mutation(api.families.join, { secret: links[1]!.secret })) as {
    secret: string;
  }).secret;
  const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer;
  const args = { secret: ana, name: "Clock", description: "", photo };
  objectId = (await backend.mutation(api.objects.add, args)) as FamilyObject["id"];
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("telling a Story aloud", () => {
  test("asks first, and names who will process the voice", async () => {
    const user = userEvent.setup();
    const on = phone(ben);
    await user.click(await on.findByRole("button", { name: "Tell a story about Clock" }));
    expect(on.getByText(/AssemblyAI/)).toBeTruthy();
    expect(on.getByText(/European servers/)).toBeTruthy();
    expect(openMicrophone).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(document.body);
  });

  test("shows the words while speaking, then keeps both for everyone", async () => {
    const user = userEvent.setup();
    const onAna = phone(ana);
    const on = phone(ben);
    await agreeAndRecord(user, on);
    act(() => live.onWords("Dad wound it"));
    expect(on.getByText("Dad wound it")).toBeTruthy();
    act(() => live.onWords("Dad wound it every Sunday."));

    await user.click(on.getByRole("button", { name: "Stop recording" }));

    await waitFor(() => expect(type(on).value).toBe("Dad wound it every Sunday."));
    expect(listener.finish).toHaveBeenCalled();
    await user.type(type(on), " Always late.");
    await user.click(on.getByRole("button", { name: "Keep this story" }));

    expect(await onAna.findByText("Dad wound it every Sunday. Always late.")).toBeTruthy();
    expect(onAna.getByRole("heading", { name: "Ben’s story" })).toBeTruthy();
    expect(on.queryByRole("button", { name: "Tell a story about Clock" })).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(on.getByRole("heading", { name: "Your story" })),
    );
  });

  test("asks only once on the same phone", async () => {
    const user = userEvent.setup();
    const first = phone(ben);
    await agreeAndRecord(user, first);
    cleanup();
    const again = phone(ben);
    await user.click(await again.findByRole("button", { name: "Tell a story about Clock" }));
    expect(again.queryByRole("button", { name: "I agree, start recording" })).toBeNull();
    expect(again.getByRole("button", { name: "Start recording" })).toBeTruthy();
  });

  test("passes on sound from the first moment, even before the words connect", async () => {
    let give: (answer: { token: string }) => void = () => undefined;
    backend.answers.set("voice:newToken", () => new Promise((resolve) => (give = resolve)));
    const user = userEvent.setup();
    const on = phone(ben);
    await user.click(await on.findByRole("button", { name: "Tell a story about Clock" }));
    await user.click(on.getByRole("button", { name: "I agree, start recording" }));
    await on.findByRole("button", { name: "Stop recording" });
    const early = new ArrayBuffer(2);
    microphone.onSound(early);
    await act(async () => give({ token: "short-lived" }));
    await waitFor(() => expect(listener.hear).toHaveBeenCalledWith(early));
  });

  test("keeps recording when the words stop midway", async () => {
    const user = userEvent.setup();
    const on = phone(ben);
    await agreeAndRecord(user, on);
    act(() => live.onWords("Dad wound it"));
    act(() => live.onLost());
    expect(on.getByText(/words have stopped, but your voice is still being recorded/)).toBeTruthy();
    expect(stopMicrophone).not.toHaveBeenCalled();

    await user.click(on.getByRole("button", { name: "Stop recording" }));
    await waitFor(() => expect(type(on).value).toBe("Dad wound it"));
    await user.click(on.getByRole("button", { name: "Keep this story" }));
    expect(await on.findByRole("button", { name: "Listen to your story" })).toBeTruthy();
  });

  test("keeps recording when no words can appear at all", async () => {
    backend.answers.set("voice:newToken", async () => {
      throw new ConvexError({ code: "words_unavailable", message: "Not now." });
    });
    const user = userEvent.setup();
    const on = phone(ben);
    await user.click(await on.findByRole("button", { name: "Tell a story about Clock" }));
    await user.click(on.getByRole("button", { name: "I agree, start recording" }));
    expect(await on.findByText(/Words can’t appear right now, but your voice is still/)).toBeTruthy();
    await user.click(on.getByRole("button", { name: "Stop recording" }));
    await user.click(await on.findByRole("button", { name: "Keep this story" }));
    expect(await on.findByText(/no words/)).toBeTruthy();
  });

  test("stops by itself after two minutes, or when the phone takes the microphone", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const on = phone(ben);
    await agreeAndRecord(user, on);
    await act(() => vi.advanceTimersByTimeAsync(90_000));
    expect(stopMicrophone).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(stopMicrophone).toHaveBeenCalledTimes(1);
    expect(await on.findByRole("button", { name: "Keep this story" })).toBeTruthy();
    cleanup();

    const interrupted = phone(ana);
    await agreeAndRecordAgain(user, interrupted);
    await act(async () => microphone.onEnded());
    expect(await interrupted.findByRole("button", { name: "Keep this story" })).toBeTruthy();
  });

  async function agreeAndRecordAgain(user: User, on: Phone) {
    await user.click(await on.findByRole("button", { name: "Tell a story about Clock" }));
    await user.click(on.getByRole("button", { name: "Start recording" }));
    await on.findByRole("button", { name: "Stop recording" });
  }

  test("lets go of the microphone and the paid session when the page goes away", async () => {
    const user = userEvent.setup();
    await agreeAndRecord(user, phone(ben));
    cleanup();
    await waitFor(() => expect(stopMicrophone).toHaveBeenCalled());
    expect(listener.finish).toHaveBeenCalled();
  });

  test("goes on when the Family moves to the next stage while someone speaks", async () => {
    const args = { secret: ana, name: "Piano", description: "", photo: new Uint8Array([0xff, 0xd8, 0xff]).buffer };
    await backend.mutation(api.objects.add, args);
    ownPlaces.remember({ [ben]: ben });
    const user = userEvent.setup();
    const on = within(
      render(
        <BackendContext value={backend}>
          <FamilyPage secret={ben} />
        </BackendContext>,
      ).container,
    );
    await agreeAndRecord(user, on);
    act(() => live.onWords("Dad wound it"));

    await act(() => backend.mutation(api.points.open, { secret: ana }));

    await on.findByRole("slider", { name: "Points for Clock" });
    expect(stopMicrophone).not.toHaveBeenCalled();
    expect(on.getByRole("region", { name: "The microphone is on" })).toBeTruthy();
    expect(await on.findByText("Dad wound it")).toBeTruthy();
    await user.click(on.getByRole("button", { name: "Stop recording" }));
    await waitFor(() => expect(type(on).value).toBe("Dad wound it"));
    await user.click(on.getByRole("button", { name: "Keep this story" }));
    expect(await on.findByRole("heading", { name: "Your story" })).toBeTruthy();
  });

  test("can always be stopped, even when its Object is not on screen", async () => {
    ownPlaces.remember({ [ana]: ana });
    const user = userEvent.setup();
    const on = within(
      render(
        <BackendContext value={backend}>
          <FamilyPage secret={ana} />
        </BackendContext>,
      ).container,
    );
    await agreeAndRecord(user, on);
    await user.click(on.getByRole("button", { name: "Edit Clock" }));
    expect(on.queryByRole("button", { name: "Stop recording" })).toBeNull();

    await user.click(on.getByRole("button", { name: "Stop" }));

    await waitFor(() => expect(stopMicrophone).toHaveBeenCalled());
    await user.click(on.getByRole("button", { name: "Cancel" }));
    expect(await on.findByRole("button", { name: "Keep this story" })).toBeTruthy();
    expect(on.queryByRole("region", { name: "The microphone is on" })).toBeNull();
  });

  test("can be cancelled while the phone is still asking, and then leaves nothing on", async () => {
    let allow: () => void = () => undefined;
    vi.mocked(openMicrophone).mockImplementation(async () => {
      await new Promise<void>((resolve) => (allow = resolve));
      return {
        sampleRate: Promise.resolve(16000),
        stop: stopMicrophone as unknown as () => Promise<Blob>,
      };
    });
    const user = userEvent.setup();
    const on = phone(ben);
    await user.click(await on.findByRole("button", { name: "Tell a story about Clock" }));
    await user.click(on.getByRole("button", { name: "I agree, start recording" }));
    await user.click(await on.findByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        on.getByRole("button", { name: "Tell a story about Clock" }),
      ),
    );
    await act(async () => allow());
    await waitFor(() => expect(stopMicrophone).toHaveBeenCalled());
    expect(listenForWords).not.toHaveBeenCalled();
    expect(on.queryByRole("button", { name: "Stop recording" })).toBeNull();
  });

  test("still gets the words when someone stops before they have connected", async () => {
    let give: (answer: { token: string }) => void = () => undefined;
    backend.answers.set("voice:newToken", () => new Promise((resolve) => (give = resolve)));
    listener.finish.mockImplementation(async () => live.onWords("Short."));
    const user = userEvent.setup();
    const on = phone(ben);
    await user.click(await on.findByRole("button", { name: "Tell a story about Clock" }));
    await user.click(on.getByRole("button", { name: "I agree, start recording" }));
    await user.click(await on.findByRole("button", { name: "Stop recording" }));
    await act(async () => give({ token: "short-lived" }));
    await waitFor(() => expect(type(on).value).toBe("Short."));
  });

  test("offers to keep only the words when the recording is refused", async () => {
    stopMicrophone.mockImplementation(async () => ({
      arrayBuffer: async () => new Uint8Array(12).buffer,
    }));
    const user = userEvent.setup();
    const on = phone(ben);
    await agreeAndRecord(user, on);
    act(() => live.onWords("Dad wound it."));
    await user.click(on.getByRole("button", { name: "Stop recording" }));
    await user.click(await on.findByRole("button", { name: "Keep this story" }));
    expect((await on.findByRole("alert")).textContent).toMatch(/couldn’t keep that recording/);
    await user.click(on.getByRole("button", { name: "Keep only the words" }));
    expect(await on.findByText("Dad wound it.")).toBeTruthy();
    expect(await on.findByRole("heading", { name: "Your story" })).toBeTruthy();
  });

  test("tells screen readers when to speak", async () => {
    const user = userEvent.setup();
    const on = phone(ben);
    await user.click(await on.findByRole("button", { name: "Tell a story about Clock" }));
    const news = on.getByRole("status");
    expect(news.textContent).toBe("");
    await user.click(on.getByRole("button", { name: "I agree, start recording" }));
    await waitFor(() => expect(news.textContent).toBe("Recording. Speak now."));
    act(() => live?.onLost());
    await waitFor(() => expect(news.textContent).toMatch(/Still recording/));
  });

  test("says so when the phone was interrupted before it recorded anything", async () => {
    stopMicrophone.mockResolvedValue({ arrayBuffer: async () => new ArrayBuffer(0) });
    const user = userEvent.setup();
    const on = phone(ben);
    await agreeAndRecord(user, on);
    await act(async () => microphone.onEnded());
    expect((await on.findByRole("alert")).textContent).toMatch(/Nothing was recorded/);
  });

  test("says so when only the words could be saved", async () => {
    stopMicrophone.mockRejectedValue(new Error("lost"));
    const user = userEvent.setup();
    const on = phone(ben);
    await agreeAndRecord(user, on);
    act(() => live.onWords("Dad wound it."));
    await user.click(on.getByRole("button", { name: "Stop recording" }));
    expect((await on.findByRole("alert")).textContent).toMatch(/only the words/);
    expect(type(on).value).toBe("Dad wound it.");
  });

  test("offers typing when the microphone is missing or refused", async () => {
    vi.mocked(openMicrophone).mockRejectedValue(new Error("denied"));
    const user = userEvent.setup();
    const on = phone(ben);
    await user.click(await on.findByRole("button", { name: "Tell a story about Clock" }));
    await user.click(on.getByRole("button", { name: "I agree, start recording" }));
    expect((await on.findByRole("alert")).textContent).toMatch(/microphone/);
    await user.type(type(on), "It chimes.");
    await user.click(on.getByRole("button", { name: "Keep this story" }));
    expect(await on.findByText("It chimes.")).toBeTruthy();
  });
});

describe("typing a Story", () => {
  test("needs no consent and no microphone", async () => {
    const user = userEvent.setup();
    const on = phone(ben);
    await user.click(await on.findByRole("button", { name: "Tell a story about Clock" }));
    await user.click(on.getByRole("button", { name: "Type it instead" }));
    await waitFor(() => expect(document.activeElement).toBe(type(on)));
    await user.click(on.getByRole("button", { name: "Keep this story" }));
    expect((await on.findByRole("alert")).textContent).toMatch(/type a few words/);
    await user.type(type(on), "It chimes.");
    await user.click(on.getByRole("button", { name: "Keep this story" }));
    expect(await on.findByText("It chimes.")).toBeTruthy();
    expect(on.queryByRole("button", { name: /Listen/ })).toBeNull();
    expect(openMicrophone).not.toHaveBeenCalled();
  });
});

describe("a kept Story", () => {
  beforeEach(async () => {
    const args = { secret: ben, objectId, words: "It chimes.", recording: MP4.slice().buffer };
    await backend.mutation(api.stories.tell, args);
  });

  test("plays in the speaker's voice, fetched only when asked", async () => {
    const fetched = vi.spyOn(backend, "fetch");
    vi.stubGlobal("fetch", backend.fetch);
    const user = userEvent.setup();
    const on = phone(ana);
    const listen = await on.findByRole("button", { name: "Listen to Ben’s story" });
    expect(fetched).not.toHaveBeenCalled();
    await user.click(listen);
    const player = await on.findByLabelText("Ben’s voice");
    expect(player.getAttribute("src")).toBe("blob:voice");
    await waitFor(() => expect(document.activeElement).toBe(player));
    expect(fetched.mock.calls[0]![0]).not.toContain(ana);
  });

  test.each([
    ["starts after one tap", () => Promise.resolve()],
    ["still has its controls when the phone won't start it", () => Promise.reject(new Error("NotAllowedError"))],
  ])("%s", async (_, answer) => {
    vi.stubGlobal("fetch", backend.fetch);
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(answer);
    const on = phone(ana);
    await userEvent.setup().click(await on.findByRole("button", { name: "Listen to Ben’s story" }));
    const player = await on.findByLabelText("Ben’s voice");
    await waitFor(() => expect(play.mock.contexts).toEqual([player]));
    expect(on.queryByRole("alert")).toBeNull();
    play.mockRestore();
  });

  test("stops another voice when it starts", async () => {
    vi.stubGlobal("fetch", backend.fetch);
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue();
    const other = document.body.appendChild(document.createElement("audio"));
    const on = phone(ana);
    await userEvent.setup().click(await on.findByRole("button", { name: "Listen to Ben’s story" }));
    fireEvent.play(await on.findByLabelText("Ben’s voice"));
    expect(pause.mock.contexts).toEqual([other]);
    other.remove();
    play.mockRestore();
    pause.mockRestore();
  });

  test("can be folded away until someone wants it", async () => {
    const on = phone(ana, true);
    const fold = (await on.findByText("Ben’s story", { selector: "summary" })).closest("details")!;
    expect(fold.open).toBe(false);
    expect(within(fold).getByText("It chimes.")).toBeTruthy();
    expect(on.getByRole("button", { name: "Tell a story about Clock" })).toBeTruthy();
  });

  test("goes quiet when it is folded away, even if the voice was still loading", async () => {
    vi.stubGlobal("fetch", backend.fetch);
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue();
    const user = userEvent.setup();
    const on = phone(ana, true);
    const fold = (await on.findByText("Ben’s story", { selector: "summary" })).closest("details")!;
    await user.click(within(fold).getByRole("button", { name: "Listen to Ben’s story", hidden: true }));
    const player = await on.findByLabelText("Ben’s voice");
    expect(play).not.toHaveBeenCalled();
    fold.open = true;
    fireEvent(fold, new Event("toggle"));
    fold.open = false;
    fireEvent(fold, new Event("toggle"));
    expect(pause.mock.contexts).toContain(player);
    play.mockRestore();
    pause.mockRestore();
  });

  test("unfolds to show a Story you have just told", async () => {
    const user = userEvent.setup();
    const on = phone(ana, true);
    await user.click(await on.findByRole("button", { name: "Tell a story about Clock" }));
    await user.click(on.getByRole("button", { name: "Type it instead" }));
    await user.type(type(on), "I broke the key.");
    await user.click(on.getByRole("button", { name: "Keep this story" }));
    const fold = (await on.findByText("2 stories", { selector: "summary" })).closest("details")!;
    await waitFor(() => expect(fold.open).toBe(true));
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Your story"));
  });

  test("says so when it cannot be loaded, and can try again", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const user = userEvent.setup();
    const on = phone(ana);
    await user.click(await on.findByRole("button", { name: "Listen to Ben’s story" }));
    expect((await on.findByRole("alert")).textContent).toMatch(/didn’t load/);
    vi.stubGlobal("fetch", backend.fetch);
    await user.click(on.getByRole("button", { name: "Listen to Ben’s story" }));
    expect(await on.findByLabelText("Ben’s voice")).toBeTruthy();
  });

  test("can be deleted only by its speaker, after asking", async () => {
    const user = userEvent.setup();
    const onAna = phone(ana);
    await onAna.findByText("It chimes.");
    expect(onAna.queryByRole("button", { name: /Delete/ })).toBeNull();
    const on = phone(ben);
    await user.click(await on.findByRole("button", { name: "Delete your story about Clock" }));
    expect(on.getByText(/recording and the words/)).toBeTruthy();
    await user.click(on.getByRole("button", { name: "Yes, delete it" }));
    await waitFor(() => expect(screen.queryByText("It chimes.")).toBeNull());
    await waitFor(() =>
      expect(document.activeElement).toBe(
        on.getByRole("button", { name: "Tell a story about Clock" }),
      ),
    );
  });
});
