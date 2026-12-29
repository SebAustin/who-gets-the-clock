// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { App } from "./App";
import { ErrorBoundary } from "./ErrorBoundary";
import { FamilyPage } from "./FamilyPage";
import { createLinkStore } from "./lib/rememberedLinks";
import { BackendContext, SharedBackend } from "./testing/phones";

vi.mock("convex/react", () => import("./testing/phones"));

type Links = { name: string; siblingId: string; secret: string }[];
let backend: SharedBackend;

function phone(ui: React.ReactNode) {
  return within(
    render(
      <BackendContext value={backend}>
        <ErrorBoundary>{ui}</ErrorBoundary>
      </BackendContext>,
    ).container,
  );
}

async function startFamily(names = ["Ana", "Ben", "Cleo"]) {
  const links = (await backend.mutation(api.families.start, { names })) as Links;
  return Object.fromEntries(links.map(({ name, secret }) => [name, secret])) as Record<
    string,
    string
  >;
}

/** Everyone else's invite is accepted, so each name has a personal link. */
async function joinedFamily(names?: string[]) {
  const [starter, ...invited] = Object.entries(await startFamily(names));
  const joined = await Promise.all(
    invited.map(async ([name, invite]) => {
      const { secret } = (await backend.mutation(api.families.join, { secret: invite })) as {
        secret: string;
      };
      return [name, secret] as const;
    }),
  );
  return Object.fromEntries([starter!, ...joined]) as Record<string, string>;
}

async function fillNames(user: ReturnType<typeof userEvent.setup>, names: string[]) {
  const boxes = screen.getAllByRole("textbox");
  for (const [i, name] of names.entries()) await user.type(boxes[i]!, name);
}

beforeEach(() => {
  backend = new SharedBackend();
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.location.hash = "";
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("starting", () => {
  test("takes the starter to their own page with a link for everyone", async () => {
    const user = userEvent.setup();
    phone(<App />);
    await fillNames(user, ["Ana", "Ben", "Cleo"]);
    await user.click(screen.getByRole("button", { name: "Make our private links" }));

    const heading = await screen.findByRole("heading", { name: "Hello, Ana" });
    expect(document.activeElement).toBe(heading);
    expect(screen.getByText("Waiting for Ben and Cleo.")).toBeTruthy();
    const ben = screen.getByLabelText<HTMLInputElement>("Ben’s invite");
    expect(ben.value).toMatch(/#\/family\/[\w-]{43}$/);
  });

  test("still shows every link when the browser blocks storage", async () => {
    vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    const user = userEvent.setup();
    phone(<App />);
    await fillNames(user, ["Ana", "Ben", "Cleo"]);
    await user.click(screen.getByRole("button", { name: "Make our private links" }));

    expect(await screen.findByLabelText("Cleo’s invite")).toBeTruthy();
  });

  test("explains a refusal and lets the starter correct it", async () => {
    const user = userEvent.setup();
    phone(<App />);
    await fillNames(user, ["Ana", "ana", "Cleo"]);
    await user.click(screen.getByRole("button", { name: "Make our private links" }));

    expect((await screen.findByRole("alert")).textContent).toMatch(/same name/);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Make our private links" }).disabled,
    ).toBe(false);
  });

  test("puts the keyboard in a field that was removed and added again", async () => {
    const user = userEvent.setup();
    phone(<App />);

    await user.click(screen.getByRole("button", { name: "Remove person 3" }));
    await user.click(screen.getByRole("button", { name: "Add another person" }));

    expect(document.activeElement).toBe(screen.getByLabelText("Person 3"));
  });

  test("offers two to four places, and never leaves the keyboard on another Remove", async () => {
    const user = userEvent.setup();
    phone(<App />);

    await user.click(screen.getByRole("button", { name: "Add another person" }));
    expect(screen.getAllByRole("textbox")).toHaveLength(4);
    expect(document.activeElement).toBe(screen.getByLabelText("Person 4"));
    expect(screen.queryByRole("button", { name: "Add another person" })).toBeNull();

    await fillNames(user, ["Ana", "Ben", "Cleo", "Dev"]);
    await user.click(screen.getByRole("button", { name: "Remove Ben" }));
    expect(screen.getAllByRole<HTMLInputElement>("textbox").map((box) => box.value)).toEqual([
      "Ana",
      "Cleo",
      "Dev",
    ]);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add another person" }));

    await user.click(screen.getByRole("button", { name: "Remove Dev" }));
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  });
});

describe("accepting an invite", () => {
  test("greets the Sibling and waits for them to agree", async () => {
    const invites = await startFamily();
    const ana = phone(<FamilyPage secret={invites.Ana!} />);
    const ben = phone(<FamilyPage secret={invites.Ben!} />);

    await ben.findByRole("heading", { name: "Hello, Ben" });
    expect(ben.getByText(/Ana has made a private place/)).toBeTruthy();
    expect(ben.queryByText("Cleo")).toBeNull();
    expect(await ana.findByText("Waiting for Ben and Cleo.")).toBeTruthy();
  });

  test("moves them to a personal link, and shows them as joined on the other phone", async () => {
    const user = userEvent.setup();
    const invites = await startFamily();
    const ana = phone(<FamilyPage secret={invites.Ana!} />);
    window.location.hash = `#/family/${invites.Ben}`;
    const ben = phone(<App />);

    await user.click(await ben.findByRole("button", { name: "Open my place" }));

    await ana.findByText("Waiting for Cleo.");
    await ben.findByText("Waiting for Cleo.");
    expect(window.location.hash).toMatch(/^#\/family\/[\w-]{43}$/);
    expect(window.location.hash).not.toContain(invites.Ben);
    const own = ben.getByLabelText<HTMLInputElement>("Your own link");
    expect(own.value).toContain(window.location.hash);
  });

  test("still opens their place when they tap the used invite on the same phone", async () => {
    const user = userEvent.setup();
    const invites = await startFamily();
    window.location.hash = `#/family/${invites.Ben}`;
    phone(<App />);
    await user.click(await screen.findByRole("button", { name: "Open my place" }));
    await screen.findByText("Waiting for Cleo.");
    cleanup();
    // A fresh store reads only what was really saved, as a phone does the next day.
    const saved = createLinkStore(() => window.localStorage, "own-places").recall();
    expect(window.location.hash).toBe(`#/family/${saved[invites.Ben!]}`);

    window.location.hash = `#/family/${invites.Ben}`;
    phone(<App />);

    await screen.findByText("Waiting for Cleo.");
    expect(window.location.hash).not.toContain(invites.Ben);
  });

  test("follows along when the invite is accepted in another tab", async () => {
    const invites = await startFamily();
    window.location.hash = `#/family/${invites.Ben}`;
    phone(<App />);
    await screen.findByRole("button", { name: "Open my place" });

    const joined = await backend.mutation(api.families.join, { secret: invites.Ben });
    const { secret } = joined as { secret: string };
    window.localStorage.setItem("own-places", JSON.stringify({ [invites.Ben!]: secret }));
    window.dispatchEvent(new StorageEvent("storage"));

    await screen.findByText("Waiting for Cleo.");
    expect(window.location.hash).toContain(secret);
  });

  test("shows the friendly page when a used invite is opened somewhere else", async () => {
    const invites = await startFamily();
    await backend.mutation(api.families.join, { secret: invites.Ben });

    phone(<FamilyPage secret={invites.Ben!} />);

    await screen.findByRole("heading", { name: /doesn’t open anything/ });
  });
});

describe("a personal link this phone did not make", () => {
  const WARNING = /Did someone send you this link/;

  test("warns that whoever sent it can open the same place", async () => {
    const user = userEvent.setup();
    const secrets = await joinedFamily();
    phone(<FamilyPage secret={secrets.Ben!} />);

    await screen.findByText(WARNING);
    await user.click(screen.getByRole("button", { name: "I saved it myself" }));

    expect(screen.queryByText(WARNING)).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Hello, Ben" }));
    cleanup();
    phone(<FamilyPage secret={secrets.Ben!} />);
    await screen.findByRole("heading", { name: "Hello, Ben" });
    expect(screen.queryByText(WARNING)).toBeNull();
  });

  test("stays quiet for someone who just accepted their invite", async () => {
    const user = userEvent.setup();
    const invites = await startFamily();
    window.location.hash = `#/family/${invites.Ben}`;
    phone(<App />);

    await user.click(await screen.findByRole("button", { name: "Open my place" }));

    await screen.findByText("Waiting for Cleo.");
    expect(screen.queryByText(WARNING)).toBeNull();
  });
});

describe("a Family on several phones", () => {
  test("says when everyone is here", async () => {
    const secrets = await joinedFamily();
    phone(<FamilyPage secret={secrets.Ana!} />);
    await screen.findByText("Everyone is here.");
  });

  test("shows each Sibling only their own link, and lets only the starter replace one", async () => {
    const secrets = await joinedFamily();
    const ana = phone(<FamilyPage secret={secrets.Ana!} />);
    const ben = phone(<FamilyPage secret={secrets.Ben!} />);

    await ben.findByLabelText("Your own link");
    expect(ben.queryByLabelText(/invite/)).toBeNull();
    expect(ben.queryByRole("button", { name: /new link/ })).toBeNull();
    await ana.findByLabelText("Your own link");
    expect(ana.queryByLabelText(/invite/)).toBeNull();
    expect(ana.getAllByRole("button", { name: /new link/ })).toHaveLength(3);
  });

  test("an invite disappears from the starter's screen once it is used", async () => {
    const user = userEvent.setup();
    phone(<App />);
    await fillNames(user, ["Ana", "Ben", "Cleo"]);
    await user.click(screen.getByRole("button", { name: "Make our private links" }));
    const invite = await screen.findByLabelText<HTMLInputElement>("Ben’s invite");
    expect(screen.queryByText(/Did someone send you/)).toBeNull();

    await backend.mutation(api.families.join, { secret: invite.value.split("/").at(-1) });

    await waitFor(() => expect(screen.queryByLabelText("Ben’s invite")).toBeNull());
    expect(screen.getByLabelText("Cleo’s invite")).toBeTruthy();
  });

  test("replacing a link closes the old one, and everyone can see it happened", async () => {
    const user = userEvent.setup();
    const secrets = await joinedFamily();
    const ana = phone(<FamilyPage secret={secrets.Ana!} />);
    const ben = phone(<FamilyPage secret={secrets.Ben!} />);
    const cleo = phone(<FamilyPage secret={secrets.Cleo!} />);
    await ben.findByRole("heading", { name: "Hello, Ben" });

    await user.click(await ana.findByRole("button", { name: /Make a new link for Ben/ }));
    expect(ana.getByText(/Everyone will see that you replaced it/)).toBeTruthy();
    await user.click(ana.getByRole("button", { name: "Replace it" }));

    await ben.findByRole("heading", { name: /doesn’t open anything/ });
    await ana.findByLabelText("Ben’s invite");
    await ana.findByText("New link ready.");
    await cleo.findByText("Ana replaced this link after Ben had joined.");
  });

  test("replacing a link moves the keyboard to the new one", async () => {
    const user = userEvent.setup();
    const secrets = await startFamily();
    const ana = phone(<FamilyPage secret={secrets.Ana!} />);

    await user.click(await ana.findByRole("button", { name: /Make a new link for Ben/ }));
    await user.click(ana.getByRole("button", { name: "Replace it" }));

    const input = await ana.findByLabelText("Ben’s invite");
    await waitFor(() => expect(document.activeElement).toBe(input));
  });

  test("the starter can replace their own link and stay in place", async () => {
    const user = userEvent.setup();
    const secrets = await startFamily();
    window.location.hash = `#/family/${secrets.Ana}`;
    const ana = phone(<App />);

    await user.click(await ana.findByRole("button", { name: /Make a new link for Ana/ }));
    const seen: string[] = [];
    const watcher = new MutationObserver(() => seen.push(document.body.textContent));
    watcher.observe(document.body, { childList: true, subtree: true });
    await user.click(ana.getByRole("button", { name: "Replace it" }));

    await waitFor(() => expect(window.location.hash).not.toContain(secrets.Ana));
    await ana.findByRole("heading", { name: "Hello, Ana" });
    expect(ana.queryByText(/Did someone send you/)).toBeNull();
    watcher.disconnect();
    expect(seen.filter((text) => text.includes("doesn’t open anything"))).toEqual([]);
  });
});

describe("copying a link", () => {
  test("says when it worked", async () => {
    const user = userEvent.setup();
    const secrets = await startFamily();
    const ana = phone(<FamilyPage secret={secrets.Ana!} />);

    await user.click(await ana.findByRole("button", { name: "Copy your link" }));

    await ana.findByText("Copied.");
    expect(await navigator.clipboard.readText()).toContain(secrets.Ana);
  });

  test("offers another way when the browser refuses", async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("no"));
    const secrets = await startFamily();
    const ana = phone(<FamilyPage secret={secrets.Ana!} />);

    await user.click(await ana.findByRole("button", { name: "Copy your link" }));

    await ana.findByText(/Select the link and copy it/);
  });
});

describe("when something breaks", () => {
  test("shows a way back instead of a blank page", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const secrets = await startFamily();
    backend.queryFailure = new Error("server is down");

    phone(<FamilyPage secret={secrets.Ana!} />);

    await screen.findByRole("heading", { name: "Something went wrong" });
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(document.body.textContent).not.toContain("server is down");
  });
});
