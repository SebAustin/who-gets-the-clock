// @vitest-environment jsdom
import { Blob as NodeBlob } from "node:buffer";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { App } from "./App";
import { hashFor } from "./lib/links";
import { ownPlaces } from "./lib/rememberedLinks";
import { BackendContext, SharedBackend } from "./testing/phones";

vi.mock("convex/react", () => import("./testing/phones"));

let backend: SharedBackend;
let secrets: Record<string, string>;
let saved: { name: string; blob: Blob }[];
let made: Map<string, Blob>;
const user = userEvent.setup();

function openAs(name: string) {
  const secret = secrets[name]!;
  ownPlaces.remember({ [secret]: secret });
  window.location.hash = hashFor(secret);
  render(
    <BackendContext value={backend}>
      <App />
    </BackendContext>,
  );
}

async function tap(name: string | RegExp) {
  await user.click(await screen.findByRole("button", { name }));
}

beforeEach(async () => {
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubEnv("VITE_CONVEX_SITE_URL", "https://server.example");
  window.localStorage.clear();
  window.sessionStorage.clear();
  made = new Map();
  saved = [];
  URL.createObjectURL = vi.fn((blob: Blob) => {
    const url = `blob:${made.size}`;
    made.set(url, blob);
    return url;
  }) as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    if (this.download) saved.push({ name: this.download, blob: made.get(this.href)! });
  });
  backend = new SharedBackend();
  vi.stubGlobal("fetch", backend.fetch);
  const links = (await backend.mutation(api.families.start, { names: ["Ana", "Ben"] })) as {
    secret: string;
  }[];
  const joined = await backend.mutation(api.families.join, { secret: links[1]!.secret });
  secrets = { Ana: links[0]!.secret, Ben: (joined as { secret: string }).secret };
  const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer;
  const objectId = await backend.mutation(api.objects.add, {
    secret: secrets.Ana!,
    name: "Clock",
    description: "",
    photo,
  });
  const recording = new Uint8Array(16);
  recording.set([0x66, 0x74, 0x79, 0x70], 4);
  const story = { objectId, words: "Dad wound it.", recording: recording.buffer };
  await backend.mutation(api.stories.tell, { secret: secrets.Ben!, ...story });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  window.location.hash = "";
});

describe("keeping the memories", () => {
  test("saves one file that anyone in the Family can make, without Points", async () => {
    openAs("Ben");
    await tap("Download the memories");
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.name).toBe("family-memories.html");
    const html = await saved[0]!.blob.text();
    expect(html).toMatch(/Clock/);
    expect(html).toMatch(/Dad wound it\./);
    expect(html).toMatch(/src="data:image\/jpeg;base64,/);
    expect(html).toMatch(/src="data:audio\/mp4;base64,/);
    expect(html).not.toMatch(/points/i);
    expect(html).not.toContain(secrets.Ben!);
    expect(await screen.findByText(/Look for family-memories\.html/)).toBeTruthy();
  });

  test("saves nothing when something is missing, and says so", async () => {
    openAs("Ben");
    await screen.findByRole("button", { name: "Download the memories" });
    vi.stubGlobal("fetch", async () => new Response(null, { status: 429 }));
    await tap("Download the memories");
    expect((await screen.findByRole("alert")).textContent).toMatch(/didn’t load, so nothing was saved/);
    expect(saved).toEqual([]);
  });
});

describe("deleting the Family", () => {
  test("is offered to the starter only, and everyone is told about the 30 days", async () => {
    openAs("Ben");
    expect(await screen.findByText(/30 days after anyone last uses it/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete everything" })).toBeNull();
    expect(screen.getByText(/Ana can delete everything/)).toBeTruthy();
  });

  test("asks first, deletes nothing if you change your mind", async () => {
    openAs("Ana");
    await tap("Delete everything");
    expect(screen.getByText(/can’t be undone/)).toBeTruthy();
    expect(screen.getByText(/everyone’s photos, stories and voices/)).toBeTruthy();
    await tap("Keep it");
    expect(screen.queryByText(/can’t be undone/)).toBeNull();
    expect(await backend.query(api.families.view, { secret: secrets.Ana! })).not.toBeNull();
    expect(document.activeElement?.textContent).toBe("Delete everything");
  });

  test("takes the starter to the start page, which says it is done", async () => {
    openAs("Ana");
    await tap("Delete everything");
    await tap("Yes, delete it for everyone");
    await act(async () => void window.dispatchEvent(new HashChangeEvent("hashchange")));
    expect(await screen.findByText(/Everything about your family has been deleted/)).toBeTruthy();
    expect(document.activeElement?.textContent).toMatch(/has been deleted/);
    expect(screen.getByRole("heading", { name: "Who gets the clock?" })).toBeTruthy();
    expect(await backend.query(api.families.view, { secret: secrets.Ben! })).toBeNull();
  });

  test("shows the others a friendly page", async () => {
    openAs("Ben");
    await screen.findByText(/Dad wound it/);
    await act(() => backend.mutation(api.families.remove, { secret: secrets.Ana! }));
    expect(await screen.findByRole("heading", { name: "This link doesn’t open anything" })).toBeTruthy();
    const page = within(document.querySelector("main")!);
    expect(page.getByText(/may have been deleted/)).toBeTruthy();
  });

  test("says so when it didn't work", async () => {
    openAs("Ana");
    await tap("Delete everything");
    vi.spyOn(backend, "mutation").mockRejectedValueOnce(new Error("offline"));
    await tap("Yes, delete it for everyone");
    expect((await screen.findByRole("alert")).textContent).toMatch(/try again/);
  });
});
