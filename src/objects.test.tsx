// @vitest-environment jsdom
import { Blob as NodeBlob } from "node:buffer";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { ObjectsOnTable } from "./ObjectsOnTable";
import { StoryDeskProvider } from "./StoryDeskProvider";
import { shrinkPhoto } from "./lib/shrinkPhoto";
import { BackendContext, SharedBackend } from "./testing/phones";

vi.mock("convex/react", () => import("./testing/phones"));
// Drawing a photo needs a real browser; the size rules have their own test.
vi.mock("./lib/shrinkPhoto", () => ({ shrinkPhoto: vi.fn() }));

const PHOTO = new File(["from the camera"], "clock.heic", { type: "image/heic" });
let backend: SharedBackend;
let ana: string;
let ben: string;

function phone(secret: string) {
  return within(
    render(
      <BackendContext value={backend}>
        <StoryDeskProvider secret={secret}>
          <ObjectsOnTable secret={secret} />
        </StoryDeskProvider>
      </BackendContext>,
    ).container,
  );
}

function jpeg(): ArrayBuffer {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).buffer;
}

async function add(secret: string, name: string) {
  await backend.mutation(api.objects.add, { secret, name, description: "", photo: jpeg() });
}

type Phone = ReturnType<typeof phone>;

async function fillForm(user: ReturnType<typeof userEvent.setup>, on: Phone, name: string) {
  await user.click(await on.findByRole("button", { name: "Add something" }));
  await user.upload(on.getByLabelText("Photo"), PHOTO);
  await user.type(on.getByLabelText("What is it?"), name);
}

beforeEach(async () => {
  vi.stubGlobal("Blob", NodeBlob);
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
  vi.mocked(shrinkPhoto).mockReset().mockImplementation(async () => jpeg());
  backend = new SharedBackend();
  vi.stubEnv("VITE_CONVEX_SITE_URL", "https://server.example");
  vi.stubGlobal("fetch", backend.fetch);
  const links = (await backend.mutation(api.families.start, { names: ["Ana", "Ben"] })) as {
    secret: string;
  }[];
  ana = links[0]!.secret;
  const joined = await backend.mutation(api.families.join, { secret: links[1]!.secret });
  ben = (joined as { secret: string }).secret;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("putting an Object on the table", () => {
  test("shows it on the other phone, described for screen readers", async () => {
    const user = userEvent.setup();
    const onAna = phone(ana);
    const onBen = phone(ben);
    await onAna.findByText(/Nothing is on the table yet/);

    await fillForm(user, onBen, "Clock");
    await user.type(onBen.getByLabelText(/Describe the photo/), "Brass, with a cracked face");
    await user.click(onBen.getByRole("button", { name: "Put it on the table" }));

    await onAna.findByRole("heading", { name: "Clock" });
    expect(await onAna.findByRole("img", { name: "Brass, with a cracked face" })).toBeTruthy();
    expect(onAna.getByText("Added by Ben")).toBeTruthy();
    await onBen.findByText("Clock is on the table.");
    await waitFor(() =>
      expect(document.activeElement).toBe(onBen.getByRole("button", { name: "Add something" })),
    );
  });

  test("falls back to its name when there is no description", async () => {
    await add(ana, "Piano");
    phone(ben);
    expect(await screen.findByRole("img", { name: "Piano" })).toBeTruthy();
  });

  test("says so and offers another try when a photo cannot be loaded", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await add(ana, "Piano");
    const user = userEvent.setup();
    const on = phone(ben);
    const retry = await on.findByRole("button", { name: "Load the photo of Piano again" });

    vi.stubGlobal("fetch", backend.fetch);
    await user.click(retry);

    const photo = await on.findByRole("img", { name: "Piano" });
    expect(document.activeElement).toBe(photo.parentElement);
  });

  test("keeps the last photo chosen, however long the first one takes", async () => {
    let finishFirst: (photo: ArrayBuffer) => void = () => undefined;
    const first = new Promise<ArrayBuffer>((resolve) => (finishFirst = resolve));
    const second = new Uint8Array([0xff, 0xd8, 0xff, 2]).buffer;
    vi.mocked(shrinkPhoto).mockReturnValueOnce(first).mockResolvedValueOnce(second);
    const saved = vi.spyOn(backend, "mutation");
    const user = userEvent.setup();
    const on = phone(ana);
    await fillForm(user, on, "Clock");
    await user.upload(on.getByLabelText("Photo"), new File(["another"], "clock-2.heic", { type: "image/heic" }));
    finishFirst(new Uint8Array([0xff, 0xd8, 0xff, 1]).buffer);

    await user.click(on.getByRole("button", { name: "Put it on the table" }));

    await on.findByText("Clock is on the table.");
    expect(saved.mock.calls.at(-1)![1].photo).toBe(second);
  });

  test("keeps no photo in memory when the form is closed while preparing one", async () => {
    let finish: (photo: ArrayBuffer) => void = () => undefined;
    vi.mocked(shrinkPhoto).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    const on = phone(ana);
    await fillForm(user, on, "Clock");
    await user.click(on.getByRole("button", { name: "Cancel" }));

    finish(jpeg());
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  test("moves the keyboard to the heading once the twelfth is added", async () => {
    for (let i = 1; i <= 11; i++) await add(ana, `Object ${i}`);
    const user = userEvent.setup();
    const on = phone(ana);
    await fillForm(user, on, "Clock");

    await user.click(on.getByRole("button", { name: "Put it on the table" }));

    await on.findByText(/Twelve is the most/);
    expect(document.activeElement).toBe(on.getByRole("heading", { name: /On the table/ }));
  });

  test("asks for a photo before saving", async () => {
    const user = userEvent.setup();
    const on = phone(ana);
    await user.click(await on.findByRole("button", { name: "Add something" }));
    await user.type(on.getByLabelText("What is it?"), "Clock");

    await user.click(on.getByRole("button", { name: "Put it on the table" }));

    expect((await on.findByRole("alert")).textContent).toMatch(/add a photo/i);
  });

  test("explains when a file cannot be opened as a photo", async () => {
    vi.mocked(shrinkPhoto).mockRejectedValue(new Error("not an image"));
    const user = userEvent.setup();
    const on = phone(ana);
    await user.click(await on.findByRole("button", { name: "Add something" }));

    await user.upload(on.getByLabelText("Photo"), PHOTO);

    expect((await on.findByRole("alert")).textContent).toMatch(/couldn’t open/);
  });

  test("keeps what was typed when the server refuses", async () => {
    vi.mocked(shrinkPhoto).mockResolvedValue(new ArrayBuffer(8));
    const user = userEvent.setup();
    const on = phone(ana);
    await fillForm(user, on, "Clock");

    await user.click(on.getByRole("button", { name: "Put it on the table" }));

    expect((await on.findByRole("alert")).textContent).toMatch(/doesn't look like a photo/);
    expect(on.getByLabelText<HTMLInputElement>("What is it?").value).toBe("Clock");
  });

  test("explains the limit once twelve are on the table", async () => {
    for (let i = 1; i <= 12; i++) await add(ana, `Object ${i}`);
    const on = phone(ben);

    await on.findByText(/Twelve is the most/);

    expect(on.queryByRole("button", { name: "Add something" })).toBeNull();
  });
});

describe("changing what you added", () => {
  test("offers it only to the Sibling who added it", async () => {
    await add(ben, "Clock");
    const onAna = phone(ana);
    const onBen = phone(ben);

    await onBen.findByRole("button", { name: "Edit Clock" });
    await onAna.findByRole("heading", { name: "Clock" });
    expect(onAna.queryByRole("button", { name: /^(Edit|Remove) Clock/ })).toBeNull();
  });

  test("corrects the words without needing a new photo", async () => {
    await add(ben, "Clok");
    const user = userEvent.setup();
    const onAna = phone(ana);
    const onBen = phone(ben);

    await user.click(await onBen.findByRole("button", { name: "Edit Clok" }));
    const name = onBen.getByLabelText<HTMLInputElement>("What is it?");
    expect(name.value).toBe("Clok");
    await user.clear(name);
    await user.type(name, "Clock");
    await user.click(onBen.getByRole("button", { name: "Save" }));

    await onAna.findByRole("heading", { name: "Clock" });
    const edit = await onBen.findByRole("button", { name: "Edit Clock" });
    await waitFor(() => expect(document.activeElement).toBe(edit));
  });

  test("does not download the photo again to edit the words", async () => {
    await add(ben, "Clock");
    const download = vi.fn(backend.fetch);
    vi.stubGlobal("fetch", download);
    const user = userEvent.setup();
    const on = phone(ben);
    await on.findByRole("img", { name: "Clock" });

    await user.click(on.getByRole("button", { name: "Edit Clock" }));
    expect(on.getByRole("img", { name: "Clock" })).toBeTruthy();
    await user.click(on.getByRole("button", { name: "Cancel" }));

    expect(on.getByRole("img", { name: "Clock" })).toBeTruthy();
    expect(download).toHaveBeenCalledOnce();
  });

  test("changes nothing when the edit is cancelled", async () => {
    await add(ben, "Clock");
    const user = userEvent.setup();
    const on = phone(ben);
    await user.click(await on.findByRole("button", { name: "Edit Clock" }));
    await user.type(on.getByLabelText("What is it?"), " and more");

    await user.click(on.getByRole("button", { name: "Cancel" }));

    expect(on.getByRole("heading", { name: "Clock" })).toBeTruthy();
    expect(document.activeElement).toBe(on.getByRole("button", { name: "Edit Clock" }));
  });

  test("asks before removing, then clears it from every phone", async () => {
    await add(ben, "Clock");
    const user = userEvent.setup();
    const onAna = phone(ana);
    const onBen = phone(ben);

    await user.click(await onBen.findByRole("button", { name: "Remove Clock" }));
    expect(onAna.getByRole("heading", { name: "Clock" })).toBeTruthy();
    await user.click(onBen.getByRole("button", { name: "Yes, remove Clock" }));

    await onAna.findByText(/Nothing is on the table yet/);
    await onBen.findByText("Clock was removed.");
    expect(document.activeElement).toBe(onBen.getByRole("heading", { name: /On the table/ }));
  });
});
