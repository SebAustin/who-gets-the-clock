// @vitest-environment jsdom
import { Blob as NodeBlob } from "node:buffer";
import { act, cleanup, render, waitFor, within } from "@testing-library/react";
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
let user: ReturnType<typeof userEvent.setup>;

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

type Phone = ReturnType<typeof phone>;

const CHOICES = {
  Ana: { Clock: 50, Piano: 30, Ring: 20 },
  Ben: { Clock: 30, Piano: 50, Ring: 20 },
  Cleo: { Clock: 25, Piano: 25, Ring: 50 },
};

async function sealAll() {
  for (const [name, points] of Object.entries(CHOICES)) {
    const byId = Object.fromEntries(Object.entries(points).map(([object, n]) => [ids[object]!, n]));
    await act(() => backend.mutation(api.points.seal, { secret: secrets[name]!, points: byId }));
  }
  for (let i = 0; i < 6; i++) await act(() => backend.passTime(1000));
}

async function tap(on: Phone, name: string | RegExp) {
  await user.click(await on.findByRole("button", { name }));
}

async function answer(name: string, given: "accepted" | "talk") {
  const secret = secrets[name]!;
  const { id } = (await backend.query(api.proposals.current, { secret })) as { id: string };
  await act(() => backend.mutation(api.answers.give, { secret, proposalId: id, answer: given }));
}

async function chooseAgain() {
  await answer("Ben", "talk");
  await act(() => backend.mutation(api.answers.reopen, { secret: secrets.Ana! }));
}

/** The card of one person, in the list of people. */
async function card(on: Phone, name: string) {
  const heading = await on.findByRole("heading", { name: new RegExp(`^${name}( \\(you\\))?$`) });
  return within(heading.closest("li")!);
}

async function replaceLinkOf(name: string, { opens = true } = {}) {
  const { siblings } = (await backend.query(api.families.view, { secret: secrets.Ana! })) as {
    siblings: { id: string; name: string }[];
  };
  const siblingId = siblings.find((sibling) => sibling.name === name)!.id;
  const args = { secret: secrets.Ana!, siblingId };
  const invite = (await backend.mutation(api.families.replaceLink, args)) as { secret: string };
  if (!opens) return;
  const joined = await backend.mutation(api.families.join, { secret: invite.secret });
  secrets = { ...secrets, [name]: (joined as { secret: string }).secret };
}

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  vi.stubGlobal("Blob", NodeBlob);
  URL.createObjectURL = vi.fn(() => "blob:photo");
  URL.revokeObjectURL = vi.fn();
  vi.stubEnv("VITE_CONVEX_SITE_URL", "https://server.example");
  window.sessionStorage.clear();
  window.localStorage.clear();
  backend = new SharedBackend();
  vi.stubGlobal("fetch", backend.fetch);
  const names = Object.keys(CHOICES);
  const links = (await backend.mutation(api.families.start, { names })) as { secret: string }[];
  const joined = await Promise.all(
    links.slice(1).map(({ secret }) => backend.mutation(api.families.join, { secret })),
  );
  const all = [links[0]!.secret, ...joined.map((one) => (one as { secret: string }).secret)];
  secrets = Object.fromEntries(names.map((name, i) => [name, all[i]!]));
  ids = {};
  for (const name of ["Clock", "Piano", "Ring"]) {
    const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer;
    const args = { secret: secrets.Ana!, name, description: "", photo };
    ids[name] = (await backend.mutation(api.objects.add, args)) as string;
  }
  await backend.mutation(api.points.open, { secret: secrets.Ana! });
  await sealAll();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("answering the Proposal", () => {
  test("shows each answer on every phone, and says who is still missing", async () => {
    const [onAna, onBen] = [phone("Ana"), phone("Ben")];
    await tap(onAna, "I accept this");
    expect(await (await card(onBen, "Ana")).findByText("Accepted")).toBeTruthy();
    expect((await card(onBen, "Cleo")).getByText("No answer yet")).toBeTruthy();
    expect(onBen.getByText("Waiting for you and Cleo to answer.").getAttribute("role")).toBe("status");

    await tap(onBen, "I’d like to talk");
    expect(await onAna.findByText("Ben would like to talk.")).toBeTruthy();
    expect(await onBen.findByText("You would like to talk.")).toBeTruthy();
    expect((await card(onAna, "Ben")).getByText("Would like to talk")).toBeTruthy();
  });

  test("shows which answer is yours, and lets you change it without losing your place", async () => {
    const on = phone("Ana");
    await tap(on, "I accept this");
    const accept = on.getByRole("button", { name: "I accept this" });
    await waitFor(() => expect(accept.getAttribute("aria-pressed")).toBe("true"));
    expect(document.activeElement).toBe(accept);

    // Taps are ignored, and the buttons dimmed, until the last one has arrived.
    await waitFor(() => expect(accept.getAttribute("aria-disabled")).toBe("false"));
    await tap(on, "I’d like to talk");
    await waitFor(() => expect(accept.getAttribute("aria-pressed")).toBe("false"));
    const talk = on.getByRole("button", { name: "I’d like to talk" });
    expect(talk.getAttribute("aria-pressed")).toBe("true");
  });

  test("asks the last person to confirm, then settles it on every phone", async () => {
    await answer("Ana", "accepted");
    await answer("Ben", "accepted");
    const [onAna, onCleo] = [phone("Ana"), phone("Cleo")];
    await tap(onCleo, "I accept this");
    expect(onCleo.getByText(/Everyone else has accepted/)).toBeTruthy();
    expect(onAna.queryByText(/It’s settled/)).toBeNull();

    await tap(onCleo, "Yes, settle it");
    for (const each of [onAna, onCleo]) {
      expect(await each.findByText("Everyone has accepted. It’s settled.")).toBeTruthy();
      expect(each.queryByRole("button", { name: "I accept this" })).toBeNull();
      expect(each.getByText(/not a legal decision/)).toBeTruthy();
      expect(each.getByRole("region", { name: /For Ben/ })).toBeTruthy();
    }
    expect(document.activeElement?.textContent).toMatch(/^Hello, /);
  });

  test("moves to the question when it opens, and back if someone changes their mind", async () => {
    await answer("Ana", "accepted");
    await answer("Ben", "accepted");
    const on = phone("Cleo");
    await tap(on, "I accept this");
    expect(document.activeElement?.textContent).toMatch(/Everyone else has accepted/);

    await answer("Ben", "talk");
    await waitFor(() => expect(on.queryByText(/Everyone else has accepted/)).toBeNull());
    expect(document.activeElement?.textContent).toBe("I accept this");
    await answer("Ben", "accepted");
    await on.findByText("Waiting for you to answer.");
    expect(on.queryByText(/Everyone else has accepted/)).toBeNull();
  });

  test("never carries a half-given answer over to the next Proposal", async () => {
    await answer("Ana", "accepted");
    await answer("Ben", "accepted");
    const on = phone("Cleo");
    await tap(on, "I accept this");
    expect(on.getByRole("button", { name: "Yes, settle it" })).toBeTruthy();

    // Cleo's phone sleeps through the second round, and wakes up to the same kind of page.
    backend.isAsleep = true;
    await chooseAgain();
    await sealAll();
    await answer("Ana", "accepted");
    await answer("Ben", "accepted");
    backend.isAsleep = false;
    await act(() => backend.passTime(0));

    expect(await on.findByText(/second proposal/)).toBeTruthy();
    expect(on.queryByRole("button", { name: "Yes, settle it" })).toBeNull();
  });

  test("says why an answer didn't arrive", async () => {
    const on = phone("Ana");
    await on.findByRole("button", { name: "I accept this" });
    vi.spyOn(backend, "mutation").mockRejectedValueOnce(new Error("offline"));
    await tap(on, "I accept this");
    expect((await on.findByRole("alert")).textContent).toMatch(/try again/);
  });

  test("says that it is not a legal decision", async () => {
    expect(await phone("Cleo").findByText(/not a legal decision/)).toBeTruthy();
  });
});

describe("choosing again", () => {
  test("is offered to the starter only while someone asks to talk", async () => {
    const [onAna, onBen] = [phone("Ana"), phone("Ben")];
    await onAna.findByRole("button", { name: "I accept this" });
    expect(onAna.queryByRole("button", { name: "Let everyone choose again" })).toBeNull();

    await answer("Ben", "talk");
    expect(await onAna.findByRole("button", { name: "Let everyone choose again" })).toBeTruthy();
    expect(await onBen.findByText(/Ana can let everyone choose again, once/)).toBeTruthy();
    expect(onBen.queryByRole("button", { name: "Let everyone choose again" })).toBeNull();
  });

  test("explains what it does before doing it, then takes everyone back to choosing", async () => {
    await answer("Ben", "talk");
    const [onAna, onBen] = [phone("Ana"), phone("Ben")];
    await tap(onAna, "Let everyone choose again");
    expect(onAna.getByText(/only once/)).toBeTruthy();
    expect(onAna.getByText(/may guess more/)).toBeTruthy();
    expect(onBen.queryByRole("slider")).toBeNull();

    await tap(onAna, "Yes, choose again");
    for (const each of [onAna, onBen]) {
      expect(await each.findByText(/^Ana has let everyone choose again\./)).toBeTruthy();
      expect(await each.findByText(/second and last time/)).toBeTruthy();
    }
    const bens = (await onBen.findByRole("slider", { name: "Points for Piano" })) as HTMLInputElement;
    expect(bens.value).toBe("50");
    expect(onBen.getByRole("button", { name: "Seal my points" })).toBeTruthy();
  });

  test("is not offered a second time, and the second Proposal says what it is", async () => {
    await chooseAgain();
    await sealAll();
    await answer("Cleo", "talk");
    const on = phone("Ana");
    expect(await on.findByText(/your family’s second proposal/)).toBeTruthy();
    expect(on.getByText(/already chosen again once/)).toBeTruthy();
    expect(on.queryByRole("button", { name: "Let everyone choose again" })).toBeNull();
    expect(on.getByRole("button", { name: "I accept this" })).toBeTruthy();
  });

  test("waits for someone whose link was replaced", async () => {
    await replaceLinkOf("Cleo", { opens: false });
    await answer("Ben", "talk");
    const on = phone("Ana");
    expect(await on.findByText(/Cleo needs to open their new link/)).toBeTruthy();
    expect(on.queryByRole("button", { name: "Let everyone choose again" })).toBeNull();
  });

  test("a first Proposal says nothing about a second", async () => {
    const on = phone("Ana");
    await on.findByRole("button", { name: "I accept this" });
    expect(on.queryByText(/second/)).toBeNull();
  });
});

describe("a link replaced after answering", () => {
  test("shows that the next answer came from the new link", async () => {
    await answer("Ben", "accepted");
    await replaceLinkOf("Ben");
    const on = phone("Cleo");
    expect(await (await card(on, "Ben")).findByText("No answer yet")).toBeTruthy();
    expect(on.queryByText(/answer came from the new link/)).toBeNull();
    await answer("Ben", "talk");
    expect(await (await card(on, "Ben")).findByText(/This answer came from the new link/)).toBeTruthy();
  });

  test("warns the starter that a settled Family will be open again", async () => {
    for (const name of ["Ana", "Ben", "Cleo"]) await answer(name, "accepted");
    const on = phone("Ana");
    await tap(on, /new link for Ben/);
    expect(on.getByText(/no longer be settled until Ben accepts again/)).toBeTruthy();
    await tap(on, "Replace it");
    expect(await on.findByText("Waiting for Ben to answer.")).toBeTruthy();

    await tap(on, "I’d like to talk");
    expect(await on.findByText(/All of you had accepted this proposal, so it stays/)).toBeTruthy();
    expect(on.queryByRole("button", { name: "Let everyone choose again" })).toBeNull();
  });
});
