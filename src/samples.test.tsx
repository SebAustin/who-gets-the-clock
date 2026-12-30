// @vitest-environment jsdom
import { Blob as NodeBlob } from "node:buffer";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { App } from "./App";
import { BackendContext, SharedBackend } from "./testing/phones";

vi.mock("convex/react", () => import("./testing/phones"));

let backend: SharedBackend;
let user: ReturnType<typeof userEvent.setup>;

function openApp() {
  render(
    <BackendContext value={backend}>
      <App />
    </BackendContext>,
  );
}

async function tap(name: string | RegExp) {
  await user.click(await screen.findByRole("button", { name }));
}

async function sample() {
  return within(await screen.findByRole("region", { name: "Sample family" }));
}

async function sitAs(name: string) {
  const link = (await sample()).getByRole("link", { name });
  // jsdom doesn't follow links, so go where it points.
  await act(async () => {
    window.location.hash = new URL((link as HTMLAnchorElement).href).hash;
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  await screen.findByRole("heading", { name: `Hello, ${name}` });
}

async function give(name: string, points: number) {
  const slider = await screen.findByRole("slider", { name: `Points for ${name}` });
  fireEvent.change(slider, { target: { value: String(points) } });
}

async function sealAsAna() {
  await give("Dad’s clock", 50);
  await give("The piano", 30);
  await give("Mum’s ring", 20);
  await tap("Seal my points");
  await tap("Yes, seal them");
  await screen.findByText(/The proposal opens in a few seconds/);
  for (let i = 0; i < 6; i++) await act(() => backend.passTime(1000));
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  vi.stubGlobal("Blob", NodeBlob);
  URL.createObjectURL = vi.fn(() => "blob:photo");
  URL.revokeObjectURL = vi.fn();
  vi.stubEnv("VITE_CONVEX_SITE_URL", "https://server.example");
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.location.hash = "";
  backend = new SharedBackend();
  vi.stubGlobal("fetch", backend.fetch);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("a sample Family", () => {
  test("opens with one click, labelled, with Stories to read and Points to give", async () => {
    openApp();
    await tap("Try the sample");
    expect(await screen.findByRole("heading", { name: "Hello, Ana" })).toBeTruthy();
    const label = await sample();
    expect(label.getByText(/people, things and voices are made up/)).toBeTruthy();
    expect(label.getByText(/deleted after 24 hours/)).toBeTruthy();
    expect(label.getByText(/Ben and Cleo have sealed already/)).toBeTruthy();
    expect(label.queryByText(/everyone wants the clock/)).toBeNull();
    expect(await screen.findByText(/Dad wound this clock every Sunday/)).toBeTruthy();
    expect(await screen.findByRole("slider", { name: "Points for Dad’s clock" })).toBeTruthy();
    expect(screen.queryByText(/Did someone send you this link/)).toBeNull();
  });

  test("goes from the first click to a Proposal nobody would swap", async () => {
    openApp();
    await tap("Try the sample");
    await sealAsAna();
    const share = await screen.findByRole("region", { name: "For Ana (you)" });
    expect(within(share).getByRole("heading", { name: "Dad’s clock" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Nobody would swap" })).toBeTruthy();
    expect((await sample()).getByText(/switch seats/i)).toBeTruthy();
  });

  test("fills in Ana's points in one tap, and leaves the sealing to the visitor", async () => {
    openApp();
    await tap("Try the sample");
    await tap("Fill in Ana’s points for me");
    const given = (name: string) =>
      screen.getByRole<HTMLInputElement>("slider", { name: `Points for ${name}` }).value;
    expect(["Dad’s clock", "The piano", "Mum’s ring", "The garden bench"].map(given)).toEqual([
      "50", "30", "20", "0",
    ]);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Seal my points" }));
    await tap("Seal my points");
    await tap("Yes, seal them");
    await screen.findByText(/The proposal opens in a few seconds/);
  });

  test("offers a code that opens Ben on another phone, until Ana has sealed", async () => {
    openApp();
    await tap("Try the sample");
    const code = (await sample()).getByRole("img", { name: "Code that opens Ben’s place" });
    expect(code.querySelector("path")?.getAttribute("d")).toMatch(/^M\d/);
    await sealAsAna();
    expect((await sample()).queryByRole("img")).toBeNull();
  });

  test("opens on another phone without asking who sent the link, and waits for Ana", async () => {
    const seats = await backend.mutation(api.samples.start, { kind: "different" });
    const ben = (seats as { secret: string }[])[1]!.secret;
    window.location.hash = `#/family/${ben}`;
    openApp();
    expect((await sample()).getByText(/The proposal opens here as soon as Ana has sealed/)).toBeTruthy();
    expect((await sample()).queryByRole("img")).toBeNull();
    expect(screen.queryByText(/Did someone send you this link/)).toBeNull();
  });

  test("lets a visitor switch seats, and shows each only their own Points", async () => {
    openApp();
    await tap("Try the sample");
    await sitAs("Ben");
    expect(await screen.findByText("45 points")).toBeTruthy();
    expect(screen.queryByText("40 points")).toBeNull();
    expect((await sample()).getByRole("link", { name: "Ben" }).getAttribute("aria-current")).toBe("page");
    expect((await sample()).getByText(/Go back to Ana/)).toBeTruthy();
    await sitAs("Cleo");
    expect(await screen.findByText("40 points")).toBeTruthy();
    expect(screen.queryByText("45 points")).toBeNull();
    await sitAs("Ana");
    expect(await screen.findByRole("button", { name: "Seal my points" })).toBeTruthy();
  });

  test("where everyone wants the clock ends with something to talk about", async () => {
    openApp();
    await tap("Try one where everyone wants the clock");
    expect((await sample()).getByText(/Here, everyone wants the clock\./)).toBeTruthy();
    await sealAsAna();
    expect((await sample()).queryByText(/everyone wants the clock/)).toBeNull();
    const talk = await screen.findByRole("region", { name: "Something to talk about" });
    expect(talk.textContent).toMatch(/Dad’s clock/);
  });

  test("doesn't offer new links, or seats that this phone doesn't have", async () => {
    openApp();
    await tap("Try the sample");
    await sample();
    expect(screen.queryByRole("button", { name: /new link/ })).toBeNull();
    const { hash } = window.location;
    cleanup();
    window.localStorage.removeItem("sample-seats");
    vi.resetModules();
    const { SampleBar } = await import("./SampleBar");
    const names = ["Ana", "Ben", "Cleo"];
    const siblings = names.map((name, i) => ({ id: name, name, isYou: i === 1, hasSealed: i > 0 }));
    const family = { state: "choosing", siblings, hasReopened: false };
    render(<SampleBar family={family as never} secret={hash.split("/").at(-1)!} />);
    const label = await sample();
    expect(label.getByText(/You are looking as Ben/)).toBeTruthy();
    expect(label.queryByText(/Go back|switch seats/i)).toBeNull();
    expect(label.queryByRole("link")).toBeNull();
  });

  test("greets first, so that screen readers don't start after the label", async () => {
    openApp();
    await tap("Try the sample");
    const heading = await screen.findByRole("heading", { name: "Hello, Ana" });
    const label = await screen.findByRole("region", { name: "Sample family" });
    expect(heading.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("says so when too many people are trying it", async () => {
    vi.spyOn(backend, "mutation").mockRejectedValueOnce(new Error("busy"));
    openApp();
    await tap("Try the sample");
    expect((await screen.findByRole("alert")).textContent).toMatch(/try again/);
    expect(screen.getByRole("button", { name: "Try the sample" })).toBeTruthy();
  });

  test("still opens when the browser blocks storage", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    openApp();
    await tap("Try the sample");
    expect((await sample()).getByRole("link", { name: "Cleo" })).toBeTruthy();
  });
});
