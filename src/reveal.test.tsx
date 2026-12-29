// @vitest-environment jsdom
import { Blob as NodeBlob } from "node:buffer";
import { act, cleanup, render, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { FamilyPage } from "./FamilyPage";
import { ownPlaces } from "./lib/rememberedLinks";
import { BackendContext, SharedBackend } from "./testing/phones";

vi.mock("convex/react", () => import("./testing/phones"));

let backend: SharedBackend;
let secrets: Record<string, string>;
let ids: Record<string, string>;

function phone(name: string) {
  const secret = secrets[name]!;
  ownPlaces.remember({ [secret]: secret });
  return within(
    render(
      <BackendContext value={backend}>
        <FamilyPage secret={secret} />
      </BackendContext>,
    ).container,
  );
}

async function putOnTable(...names: string[]) {
  for (const name of names) {
    const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer;
    const args = { secret: secrets.Ana!, name, description: "", photo };
    ids[name] = (await backend.mutation(api.objects.add, args)) as string;
  }
}

async function seal(name: string, points: Record<string, number>) {
  const byId = Object.fromEntries(Object.entries(points).map(([object, n]) => [ids[object]!, n]));
  await act(() => backend.mutation(api.points.seal, { secret: secrets[name]!, points: byId }));
}

/** Moves time on, a second at a time as a phone would see it. */
async function wait(seconds: number) {
  for (let i = 0; i < seconds; i++) await act(() => backend.passTime(1000));
}

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal("Blob", NodeBlob);
  URL.createObjectURL = vi.fn(() => "blob:photo");
  URL.revokeObjectURL = vi.fn();
  vi.stubEnv("VITE_CONVEX_SITE_URL", "https://server.example");
  window.sessionStorage.clear();
  window.localStorage.clear();
  ids = {};
  backend = new SharedBackend();
  vi.stubGlobal("fetch", backend.fetch);
  const links = (await backend.mutation(api.families.start, { names: ["Ana", "Ben"] })) as {
    secret: string;
  }[];
  const joined = await backend.mutation(api.families.join, { secret: links[1]!.secret });
  secrets = { Ana: links[0]!.secret, Ben: (joined as { secret: string }).secret };
  await putOnTable("Clock", "Piano", "Lamp");
  await backend.mutation(api.points.open, { secret: secrets.Ana! });
  await seal("Ana", { Clock: 50, Piano: 50 });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const SEALED = "Everyone has sealed their points. The proposal opens in a few seconds.";
const DIFFERENT = { Clock: 40, Piano: 45, Lamp: 15 };

describe("the countdown", () => {
  test("starts on every phone when the last Points are sealed", async () => {
    const [onAna, onBen] = [phone("Ana"), phone("Ben")];
    await onAna.findByText("Waiting for Ben to seal.");

    await seal("Ben", DIFFERENT);

    for (const on of [onAna, onBen]) {
      expect(await on.findByText(SEALED)).toBeTruthy();
      expect(on.getByText("5")).toBeTruthy();
      expect(on.queryByRole("slider")).toBeNull();
    }
    await wait(2);
    expect(onAna.getByText("3")).toBeTruthy();
    expect(onAna.queryByRole("heading", { name: /For Ana/ })).toBeNull();
  });

  test("is told once to screen readers, not every second", async () => {
    const on = phone("Ana");
    await seal("Ben", DIFFERENT);
    expect((await on.findByText(SEALED)).getAttribute("role")).toBe("status");
    expect(on.getByText("5").closest("[aria-hidden=true]")).not.toBeNull();
    expect(on.getByText("5").closest("[role=status]")).toBeNull();
  });

  test("never opens by itself: it waits for the server at the end", async () => {
    const on = phone("Ana");
    await seal("Ben", DIFFERENT);
    await on.findByText("5");
    // The news from the server is late: time passes here, and nothing has been pushed yet.
    await act(async () => void (await vi.advanceTimersByTimeAsync(9_000)));
    expect(on.queryByRole("heading", { name: /For Ana/ })).toBeNull();
    expect(on.getByText("1")).toBeTruthy();
  });
});

describe("the Reveal", () => {
  test("opens the same Proposal on both phones", async () => {
    const [onAna, onBen] = [phone("Ana"), phone("Ben")];
    await seal("Ben", DIFFERENT);
    await onAna.findByText("5");

    await wait(6);

    const anas = await onAna.findByRole("region", { name: "For Ana (you)" });
    expect(within(anas).getByRole("heading", { name: "Clock" })).toBeTruthy();
    expect(within(anas).queryByRole("heading", { name: "Piano" })).toBeNull();
    const bens = await onBen.findByRole("region", { name: "For Ana" });
    expect(within(bens).getByRole("heading", { name: "Clock" })).toBeTruthy();
    expect(await onBen.findByRole("region", { name: "For Ben (you)" })).toBeTruthy();
    expect(onAna.getByText(/a suggestion/)).toBeTruthy();
    expect(onAna.queryByText(/coin/)).toBeNull();
  });

  test("brings everyone to the top of each new page", async () => {
    const on = phone("Ana");
    (await on.findByRole("button", { name: "Copy your link" })).focus();
    await seal("Ben", DIFFERENT);
    await on.findByText("5");
    expect(document.activeElement?.textContent).toBe("Hello, Ana");

    (document.activeElement as HTMLElement).blur();
    await wait(6);
    await on.findByRole("region", { name: "For Ben" });
    expect(document.activeElement?.textContent).toBe("Hello, Ana");
  });

  test("is there for someone who comes back later", async () => {
    await seal("Ben", DIFFERENT);
    await wait(6);
    expect(await phone("Ben").findByRole("region", { name: "For Ben (you)" })).toBeTruthy();
  });

  test("lists what nobody chose, and admits to a coin flip", async () => {
    await seal("Ben", { Clock: 50, Piano: 50 });
    await wait(6);
    const on = phone("Ana");
    const unchosen = await on.findByRole("region", { name: "Nobody chose" });
    expect(within(unchosen).getByRole("heading", { name: "Lamp" })).toBeTruthy();
    expect(on.getByText(/coin/)).toBeTruthy();
  });

  test("leaves out the unchosen part when everything was chosen", async () => {
    await seal("Ben", DIFFERENT);
    await wait(6);
    const on = phone("Ana");
    await on.findByRole("region", { name: "For Ben" });
    expect(on.queryByRole("region", { name: "Nobody chose" })).toBeNull();
  });

  test("shows a replaced Sibling as joined again, with the Proposal unchanged", async () => {
    await seal("Ben", DIFFERENT);
    await wait(6);
    const on = phone("Ana");
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(await on.findByRole("button", { name: /new link for Ben/ }));
    expect(on.getByText(/The proposal stays as it is/)).toBeTruthy();
    expect(on.queryByText(/need to choose again/)).toBeNull();
    await user.click(on.getByRole("button", { name: "Replace it" }));
    expect(await on.findByText("Not here yet")).toBeTruthy();
    expect(on.getByRole("region", { name: "For Ben" })).toBeTruthy();
    expect(on.queryByText("Choosing")).toBeNull();
  });
});
