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
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9_000);
    });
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

  test("comes before any checks, so that nobody misses the tags turning over", async () => {
    const on = phone("Ana");
    await seal("Ben", DIFFERENT);
    await on.findByText("5");
    await wait(6);
    const share = await on.findByRole("region", { name: "For Ana (you)" });
    const check = on.getByRole("region", { name: "Your own check" });
    expect(share.compareDocumentPosition(check) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(share.closest(".just-revealed")).not.toBeNull();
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

describe("checking the Proposal with your own Points", () => {
  /** A new Family in which everyone makes these choices. */
  async function revealFor(choices: Record<string, Record<string, number>>) {
    ids = {};
    const names = Object.keys(choices);
    const links = (await backend.mutation(api.families.start, { names })) as { secret: string }[];
    const joined = await Promise.all(
      links.slice(1).map(({ secret }) => backend.mutation(api.families.join, { secret })),
    );
    const all = [links[0]!.secret, ...joined.map((one) => (one as { secret: string }).secret)];
    secrets = Object.fromEntries(names.map((name, i) => [name, all[i]!]));
    await putOnTable("Clock", "Piano", "Ring", "Lamp");
    await backend.mutation(api.points.open, { secret: secrets.Ana! });
    for (const [name, points] of Object.entries(choices)) await seal(name, points);
    await wait(6);
  }

  const ONE_GAP = {
    Ana: { Clock: 25, Piano: 30, Ring: 35, Lamp: 10 },
    Ben: { Clock: 30, Piano: 10, Ring: 20, Lamp: 40 },
    Cleo: { Clock: 20, Piano: 25, Ring: 30, Lamp: 25 },
  };

  const TWO_GAPS = {
    Ana: { Clock: 40, Piano: 20, Ring: 30, Lamp: 10 },
    Ben: { Clock: 15, Piano: 45, Ring: 5, Lamp: 35 },
    Cleo: { Clock: 25, Piano: 40, Ring: 25, Lamp: 10 },
  };
  const TALK = "Something to talk about";

  type Phone = ReturnType<typeof phone>;

  async function openOwnCheck(on: Phone) {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(await on.findByRole("button", { name: "Show my own check" }));
    return on.getByRole("region", { name: "Your own check" });
  }

  test("stays hidden until you ask, looking the same on every phone", async () => {
    await revealFor(ONE_GAP);
    const looks: (string | null)[] = [];
    for (const name of ["Ana", "Ben", "Cleo"]) {
      const own = await phone(name).findByRole("region", { name: "Your own check" });
      looks.push(own.textContent);
      await wait(1);
      expect(document.body.textContent).not.toMatch(/about you|would rather swap|to you, and yours|Your share:/);
    }
    expect(new Set(looks).size).toBe(1);
  });

  test("shows what every Share is worth to you, and hides it again", async () => {
    await seal("Ben", DIFFERENT);
    await wait(6);
    const on = phone("Ana");
    const own = within(await openOwnCheck(on));
    const worth = (await own.findAllByRole("listitem")).map((item) => item.textContent);
    expect(worth).toEqual(["Your share: 50 points", "Ben’s share: 50 points"]);
    expect(on.getByText(/No other share is worth more to you than yours/)).toBeTruthy();

    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(on.getByRole("button", { name: "Hide my own check" }));
    expect(on.queryByText(/Your share/)).toBeNull();
    expect(on.getByRole("button", { name: "Show my own check" })).toBeTruthy();
  });

  test("says plainly when nobody would swap", async () => {
    await seal("Ben", DIFFERENT);
    await wait(6);
    const on = phone("Ana");
    expect(await on.findByRole("heading", { name: "Nobody would swap" })).toBeTruthy();
    expect(on.queryByRole("region", { name: TALK })).toBeNull();
  });

  test("names what to talk about to everyone, and tells only one person it is theirs", async () => {
    await revealFor(ONE_GAP);
    const onCleo = phone("Cleo");
    const talk = await onCleo.findByRole("region", { name: TALK });
    expect(within(talk).getByText(/Worth talking about: “Piano”/)).toBeTruthy();
    const cleos = await openOwnCheck(onCleo);
    expect(within(cleos).getByText(/This is about you/)).toBeTruthy();
    expect(within(cleos).getByText(/Ana’s share is worth 45 points to you, and yours 30/)).toBeTruthy();

    for (const name of ["Ana", "Ben"]) {
      const on = phone(name);
      const seen = await on.findByRole("region", { name: TALK });
      expect(seen.textContent).toBe(talk.textContent);
      expect(seen.textContent).toMatch(/may be able to guess/);
      const own = await openOwnCheck(on);
      expect(within(own).getByText(/Someone else would rather swap/)).toBeTruthy();
      // The list of shares names everyone alike. No sentence may say whose Gap it is.
      const sentences = [...own.querySelectorAll("p")].map((p) => p.textContent).join(" ");
      expect(sentences).not.toMatch(/Cleo/);
      expect(within(own).getAllByRole("listitem")).toHaveLength(3);
      expect(on.queryByRole("heading", { name: "Nobody would swap" })).toBeNull();
      expect(document.body.textContent).not.toMatch(/\bfair/i);
    }
  });

  test("works for several Gaps, and tells each person about their own", async () => {
    await revealFor(TWO_GAPS);
    const onAna = phone("Ana");
    const talk = await onAna.findByRole("region", { name: TALK });
    expect(talk.textContent).toMatch(/at least one of you/);
    expect(talk.textContent).toMatch(/No way of sharing these things out would avoid that/);
    expect(talk.textContent).toMatch(/Worth talking about: “Clock” and “Piano”/);
    expect((await openOwnCheck(onAna)).textContent).toMatch(/Someone else would rather swap/);
    expect((await openOwnCheck(phone("Ben"))).textContent).toMatch(/most in it is “Piano”/);
    expect((await openOwnCheck(phone("Cleo"))).textContent).toMatch(/most in it is “Clock”/);
  });

  test("admits that two people can always tell", async () => {
    await revealFor({
      Ana: { Clock: 45, Piano: 40, Ring: 15 },
      Ben: { Clock: 45, Piano: 40, Ring: 15 },
    });
    const talk = await phone("Ana").findByRole("region", { name: TALK });
    expect(talk.textContent).toMatch(/only two of you, so you can both tell who it is/);
    expect(talk.textContent).not.toMatch(/may be able to guess/);
  });

  test("doesn't claim anything about a Proposal made before this was kept", async () => {
    await revealFor(ONE_GAP);
    await backend.forgetGaps();
    const on = phone("Ana");
    expect(await on.findByText(/didn’t record whether anyone would swap/)).toBeTruthy();
    expect(on.queryByRole("heading", { name: "Nobody would swap" })).toBeNull();
    expect(on.queryByRole("region", { name: TALK })).toBeNull();
  });

  test("explains missing scores after a link was replaced, instead of showing zeros", async () => {
    await revealFor(ONE_GAP);
    const family = (await backend.query(api.families.view, { secret: secrets.Ana! })) as {
      siblings: { id: string; name: string }[];
    };
    const { secret: invite } = (await backend.mutation(api.families.replaceLink, {
      secret: secrets.Ana!,
      siblingId: family.siblings.find(({ name }) => name === "Cleo")!.id,
    })) as { secret: string };
    const again = (await backend.mutation(api.families.join, { secret: invite })) as {
      secret: string;
    };
    secrets = { ...secrets, Cleo: again.secret };

    const on = phone("Cleo");
    const own = await openOwnCheck(on);

    expect(await within(own).findByText(/Your points were erased/)).toBeTruthy();
    expect(on.getByRole("region", { name: TALK })).toBeTruthy();
    expect(on.queryByText(/about you|worth more to you|Your share:/)).toBeNull();
  });
});
