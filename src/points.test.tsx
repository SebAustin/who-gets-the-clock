// @vitest-environment jsdom
import { Blob as NodeBlob } from "node:buffer";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { FamilyPage } from "./FamilyPage";
import { ownPlaces } from "./lib/rememberedLinks";
import { BackendContext, SharedBackend } from "./testing/phones";

vi.mock("convex/react", () => import("./testing/phones"));

let backend: SharedBackend;
let ana: string;
let ben: string;
let objectIds: Record<string, string>;

/** Someone's phone, which already knows this link is its own. */
function phone(secret: string) {
  ownPlaces.remember({ [secret]: secret });
  return visitor(secret);
}

/** A phone that has never seen this link. */
function visitor(secret: string) {
  return within(
    render(
      <BackendContext value={backend}>
        <FamilyPage secret={secret} />
      </BackendContext>,
    ).container,
  );
}

type Phone = ReturnType<typeof phone>;

async function putOnTable(...names: string[]) {
  for (const name of names) {
    const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer;
    const args = { secret: ana, name, description: "", photo };
    objectIds[name] = (await backend.mutation(api.objects.add, args)) as string;
  }
}

async function openChoosing() {
  await putOnTable("Clock", "Piano", "Ring");
  await backend.mutation(api.points.open, { secret: ana });
}

async function slider(on: Phone, name: string) {
  return (await on.findByRole("slider", { name: `Points for ${name}` })) as HTMLInputElement;
}

async function give(on: Phone, name: string, points: number) {
  fireEvent.change(await slider(on, name), { target: { value: String(points) } });
}

/** Makes the next save wait until the returned function is called. */
function holdNextSave({ failSealing = false } = {}): () => void {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  const real = backend.mutation.bind(backend);
  let isFirst = true;
  vi.spyOn(backend, "mutation").mockImplementation(async (fn, args) => {
    if (failSealing && getFunctionName(fn) === "points:seal") throw new Error("offline");
    if (isFirst) {
      isFirst = false;
      await held;
    }
    return await real(fn, args);
  });
  return release;
}

async function kept(secret: string) {
  return (await backend.query(api.points.mine, { secret })) as {
    points: Record<string, number>;
    isSealed: boolean;
  };
}

beforeEach(async () => {
  vi.stubGlobal("Blob", NodeBlob);
  URL.createObjectURL = vi.fn(() => "blob:photo");
  URL.revokeObjectURL = vi.fn();
  vi.stubEnv("VITE_CONVEX_SITE_URL", "https://server.example");
  window.sessionStorage.clear();
  window.localStorage.clear();
  objectIds = {};
  backend = new SharedBackend();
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("opening the Points", () => {
  test("waits until there is enough on the table, and says so", async () => {
    await putOnTable("Clock");
    const on = phone(ana);
    expect(await on.findByText(/at least 2 things/)).toBeTruthy();
    expect(on.queryByRole("button", { name: "Start choosing" })).toBeNull();
  });

  test("moves every phone on once the starter confirms", async () => {
    await putOnTable("Clock", "Piano");
    const user = userEvent.setup();
    const onBen = phone(ben);
    const onAna = phone(ana);
    expect(await onBen.findByText(/Ana will start the choosing/)).toBeTruthy();
    expect(onBen.queryByRole("button", { name: "Start choosing" })).toBeNull();

    await user.click(await onAna.findByRole("button", { name: "Start choosing" }));
    expect(onAna.getByText(/nobody can add, change or remove/)).toBeTruthy();
    await user.click(onAna.getByRole("button", { name: "Yes, start choosing" }));

    expect(await slider(onBen, "Clock")).toBeTruthy();
    expect(await slider(onAna, "Clock")).toBeTruthy();
    expect(onAna.queryByRole("button", { name: "Add something" })).toBeNull();
    expect(["Hello, Ana", "Hello, Ben"]).toContain(document.activeElement?.textContent);
  });

  test("tells the starter who hasn't arrived yet", async () => {
    const links = (await backend.mutation(api.families.start, { names: ["Dan", "Eve"] })) as {
      secret: string;
    }[];
    ana = links[0]!.secret;
    await putOnTable("Clock", "Piano");
    const on = phone(ana);
    await userEvent.setup().click(await on.findByRole("button", { name: "Start choosing" }));
    expect(on.getByText(/Eve hasn’t joined yet/)).toBeTruthy();
  });

  test("shows a refusal and stays put", async () => {
    await putOnTable("Clock", "Piano");
    const on = phone(ana);
    const user = userEvent.setup();
    await user.click(await on.findByRole("button", { name: "Start choosing" }));
    vi.spyOn(backend, "mutation").mockRejectedValueOnce(new Error("offline"));
    await user.click(on.getByRole("button", { name: "Yes, start choosing" }));
    expect((await on.findByRole("alert")).textContent).toMatch(/Something went wrong/);
    expect(on.getByRole("button", { name: "Yes, start choosing" })).toBeTruthy();
  });
});

describe("spreading Points", () => {
  test("always shows how many are left, and keeps them for the next visit", async () => {
    await openChoosing();
    const user = userEvent.setup();
    const on = phone(ben);
    expect(await on.findByText("100 points left")).toBeTruthy();

    await give(on, "Clock", 40);
    await user.click(on.getByRole("button", { name: "Five more for Clock" }));
    await user.click(on.getByRole("button", { name: "Five more for Piano" }));
    await user.click(on.getByRole("button", { name: "Five fewer for Clock" }));

    expect(await on.findByText("55 points left")).toBeTruthy();
    await waitFor(async () =>
      expect((await kept(ben)).points).toEqual({ [objectIds.Clock!]: 40, [objectIds.Piano!]: 5 }),
    );
    cleanup();
    const again = phone(ben);
    expect(await again.findByText("55 points left")).toBeTruthy();
    expect((await slider(again, "Clock")).value).toBe("40");
  });

  test("never offers to fill in the Points of a real family", async () => {
    await openChoosing();
    const on = phone(ana);
    await slider(on, "Clock");
    expect(on.queryByRole("button", { name: /Fill in/ })).toBeNull();
  });

  test("never lets anyone spend Points they don't have, or over 50 on one thing", async () => {
    await openChoosing();
    const user = userEvent.setup();
    const on = phone(ben);
    await give(on, "Clock", 50);
    const more = on.getByRole("button", { name: "Five more for Clock" });
    expect(more.getAttribute("aria-disabled")).toBe("true");
    await user.click(more);
    expect((await slider(on, "Clock")).value).toBe("50");

    await give(on, "Piano", 45);
    await give(on, "Ring", 30);

    expect((await slider(on, "Ring")).value).toBe("5");
    expect(on.getByText("0 points left")).toBeTruthy();
  });

  test("takes a button's five down to what is left, and never below zero", async () => {
    await openChoosing();
    const user = userEvent.setup();
    const on = phone(ben);
    await give(on, "Clock", 48);
    await give(on, "Ring", 3);
    await user.click(on.getByRole("button", { name: "Five more for Clock" }));
    expect((await slider(on, "Clock")).value).toBe("50");
    await user.click(on.getByRole("button", { name: "Five fewer for Ring" }));
    expect((await slider(on, "Ring")).value).toBe("0");
  });

  test("says when they are ready to be sealed, and only then", async () => {
    await openChoosing();
    const on = phone(ben);
    await give(on, "Clock", 50);
    await on.findByText("Saved. Only you can see them.");
    await give(on, "Piano", 50);
    await on.findByText("Saved. Seal them below when you’re ready.");
  });

  test("sends only the latest choice when changes come faster than they can be saved", async () => {
    await openChoosing();
    const on = phone(ben);
    const clock = await slider(on, "Clock");
    const sent = vi.spyOn(backend, "mutation");

    for (let points = 1; points <= 30; points++) {
      fireEvent.change(clock, { target: { value: String(points) } });
    }

    await waitFor(async () =>
      expect((await kept(ben)).points).toEqual({ [objectIds.Clock!]: 30 }),
    );
    expect(sent).toHaveBeenCalledTimes(2);
  });

  test("keeps the choice on screen when saving fails, and can try again", async () => {
    await openChoosing();
    const on = phone(ben);
    await slider(on, "Clock");
    vi.spyOn(backend, "mutation").mockRejectedValueOnce(new Error("offline"));

    await give(on, "Clock", 20);

    expect((await on.findByRole("alert")).textContent).toMatch(/isn’t saved/);
    expect((await slider(on, "Clock")).value).toBe("20");
    await userEvent.setup().click(on.getByRole("button", { name: "Save again" }));
    expect(document.activeElement?.textContent).toBe("80 points left");
    await waitFor(() => expect(on.queryByRole("alert")).toBeNull());
    expect((await kept(ben)).points).toEqual({ [objectIds.Clock!]: 20 });
  });

  test("waits for an answer about a link someone sent", async () => {
    await openChoosing();
    const on = visitor(ben);
    const claim = await on.findByRole("button", { name: "I saved it myself" });
    // By the time another phone shows its sliders, this one would have too.
    await slider(phone(ana), "Clock");
    expect(on.queryByRole("slider")).toBeNull();
    expect(on.getByText(/before you choose/)).toBeTruthy();

    await userEvent.setup().click(claim);

    expect(await slider(on, "Clock")).toBeTruthy();
  });
});

describe("sealing Points", () => {
  test("gives the reason when it isn't possible yet", async () => {
    await openChoosing();
    const user = userEvent.setup();
    const on = phone(ben);
    await give(on, "Clock", 50);
    await user.click(on.getByRole("button", { name: "Seal my points" }));
    expect(on.getByRole("alert").textContent).toBe("You still have 50 points to place.");
    expect(on.queryByRole("button", { name: "Yes, seal them" })).toBeNull();
  });

  test("asks first, then shows others only that it happened", async () => {
    await openChoosing();
    const user = userEvent.setup();
    const onAna = phone(ana);
    const on = phone(ben);
    await give(on, "Clock", 47);
    await give(on, "Piano", 50);
    await give(on, "Ring", 3);
    await user.click(on.getByRole("button", { name: "Seal my points" }));
    expect((await kept(ben)).isSealed).toBe(false);
    await user.click(on.getByRole("button", { name: "Yes, seal them" }));

    const heading = await on.findByRole("heading", { name: "Your points are sealed" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(on.queryByRole("slider")).toBeNull();
    expect(on.getByText("47 points")).toBeTruthy();
    expect(on.getByText("Waiting for Ana to seal.")).toBeTruthy();
    expect(await onAna.findByText("Sealed")).toBeTruthy();
    expect(onAna.queryByText(/47/)).toBeNull();
  });

  test("a change after asking takes the question back", async () => {
    await openChoosing();
    const user = userEvent.setup();
    const on = phone(ben);
    await give(on, "Clock", 50);
    await give(on, "Piano", 50);
    await user.click(on.getByRole("button", { name: "Seal my points" }));
    await user.click(on.getByRole("button", { name: "Five fewer for Clock" }));
    expect(on.queryByRole("button", { name: "Yes, seal them" })).toBeNull();
  });

  test("a save that finishes meanwhile doesn't take the question back", async () => {
    await openChoosing();
    const user = userEvent.setup();
    const on = phone(ben);
    await give(on, "Ring", 1);
    await on.findByText(/^Saved\./);
    const release = holdNextSave();
    await give(on, "Ring", 0);
    await give(on, "Clock", 50);
    await give(on, "Piano", 50);
    await user.click(on.getByRole("button", { name: "Seal my points" }));
    release();
    await on.findByText(/^Saved\./);
    expect(on.getByRole("button", { name: "Yes, seal them" })).toBeTruthy();
  });

  test("keeps the newest choice when sealing fails during a save", async () => {
    await openChoosing();
    const user = userEvent.setup();
    const on = phone(ben);
    const release = holdNextSave({ failSealing: true });
    await give(on, "Clock", 10);
    await give(on, "Clock", 50);
    await give(on, "Piano", 50);
    await user.click(on.getByRole("button", { name: "Seal my points" }));
    await user.click(on.getByRole("button", { name: "Yes, seal them" }));
    release();
    await on.findByRole("alert");
    await on.findByText(/^Saved\./);
    expect((await slider(on, "Clock")).value).toBe("50");
    expect((await slider(on, "Piano")).value).toBe("50");
  });

  test.each([
    { outcome: "works", failSealing: false },
    { outcome: "fails", failSealing: true },
  ])("holds the Points still until sealing $outcome", async ({ failSealing }) => {
    await openChoosing();
    const user = userEvent.setup();
    const on = phone(ben);
    const release = holdNextSave({ failSealing });
    await give(on, "Clock", 50);
    await give(on, "Piano", 50);
    await user.click(on.getByRole("button", { name: "Seal my points" }));
    await user.click(on.getByRole("button", { name: "Yes, seal them" }));

    await user.click(on.getByRole("button", { name: "Five fewer for Clock" }));
    await give(on, "Piano", 7);
    const waiting = on.getByRole("button", { name: "Sealing…" });
    expect(document.activeElement).not.toBe(document.body);
    await user.click(waiting);

    expect((await slider(on, "Clock")).value).toBe("50");
    expect((await slider(on, "Piano")).value).toBe("50");
    release();
    if (failSealing) {
      await on.findByRole("alert");
      await user.click(on.getByRole("button", { name: "Five fewer for Clock" }));
      expect((await slider(on, "Clock")).value).toBe("45");
      expect(on.queryByRole("alert")).toBeNull();
    } else {
      await on.findByRole("heading", { name: "Your points are sealed" });
      expect(Object.values((await kept(ben)).points)).toEqual([50, 50]);
    }
  });

  test("tells screen readers what is left once the changes pause", async () => {
    await openChoosing();
    const on = phone(ben);
    await give(on, "Clock", 10);
    await give(on, "Clock", 30);
    expect(on.queryByText("You have 70 points left.")).toBeNull();
    const told = await on.findByText("You have 70 points left.", {}, { timeout: 2000 });
    expect(told.getAttribute("role")).toBe("status");
  });

  test("shows a failure and leaves the Points open", async () => {
    await openChoosing();
    const user = userEvent.setup();
    const on = phone(ben);
    await give(on, "Clock", 50);
    await give(on, "Piano", 50);
    await on.findByText(/^Saved\./);
    await user.click(on.getByRole("button", { name: "Seal my points" }));
    vi.spyOn(backend, "mutation").mockRejectedValueOnce(new Error("offline"));
    await user.click(on.getByRole("button", { name: "Yes, seal them" }));
    expect((await on.findByRole("alert")).textContent).toMatch(/Something went wrong/);
    expect((await kept(ben)).isSealed).toBe(false);
  });

  test("warns the starter that replacing a link erases Points", async () => {
    await openChoosing();
    const on = phone(ana);
    await userEvent
      .setup()
      .click(await on.findByRole("button", { name: /Make a new link for Ben|new link for Ben/ }));
    expect(on.getByText(/Ben’s points will be erased/)).toBeTruthy();
  });
});

test("a save that fails is reported, because the page only says that it isn't saved yet", async () => {
  await openChoosing();
  const on = phone(ben);
  await slider(on, "Clock");
  const beacon = vi.fn((_url: string, _body: string) => true);
  Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true });
  // Without a stack, because this test's own file would count as someone else's code.
  const error = Object.assign(new Error("[CONVEX M(points:save)] Server Error"), { stack: "" });
  vi.spyOn(backend, "mutation").mockRejectedValue(error);
  await give(on, "Clock", 50);
  expect(await on.findByText(/isn’t saved yet/)).toBeTruthy();
  const told = JSON.parse(beacon.mock.calls[0]![1]);
  expect(told).toMatchObject({ message: "Server Error", server: "points:save" });
});
