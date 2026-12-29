import { ConvexError } from "convex/values";
import { describe, expect, test } from "vitest";
import { messageFrom } from "./errors";
import { linkFor, secretFromHash } from "./links";
import { createLinkStore } from "./rememberedLinks";

const SECRET = "Ab3_-".repeat(9).slice(0, 43);

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe("private links", () => {
  test("keep the secret in the fragment, out of the page request", () => {
    const url = new URL(linkFor(SECRET, "https://clock.example/?ref=mail#old"));

    expect(url.hash).toContain(SECRET);
    expect(url.origin + url.pathname + url.search).toBe("https://clock.example/");
  });

  test("give back the secret they were made from", () => {
    expect(secretFromHash(new URL(linkFor(SECRET, "https://clock.example/")).hash)).toBe(SECRET);
  });

  test.each(["", "#", "#/", "#/about"])("treat %j as no link at all", (hash) => {
    expect(secretFromHash(hash)).toBeNull();
  });

  test("keep a damaged secret, so the page can say the link does not work", () => {
    expect(secretFromHash("#/family/oops")).toBe("oops");
  });
});

describe("links remembered in this tab", () => {
  test("add to what was there and replace older ones", () => {
    const storage = memoryStorage();
    const store = createLinkStore(() => storage, "links");
    store.remember({ ana: "1", ben: "2" });
    store.remember({ ben: "3" });

    expect(store.recall()).toEqual({ ana: "1", ben: "3" });
  });

  test("survive a refresh", () => {
    const storage = memoryStorage();
    createLinkStore(() => storage, "links").remember({ ana: "1" });

    expect(createLinkStore(() => storage, "links").recall()).toEqual({ ana: "1" });
  });

  test.each(["not json", "[1]", "null", '{"ana":5}'])("ignore unreadable data: %s", (saved) => {
    const storage = memoryStorage({ links: saved });
    expect(createLinkStore(() => storage, "links").recall()).toEqual({});
  });

  test("last until the page is closed when the browser blocks storage", () => {
    const store = createLinkStore(() => {
      throw new DOMException("blocked", "SecurityError");
    }, "links");

    store.remember({ ana: "1" });

    expect(store.recall()).toEqual({ ana: "1" });
  });
});

describe("error messages", () => {
  test("show the server's own words when it refused on purpose", () => {
    const error = new ConvexError({ code: "family_size", message: "Two to four people." });
    expect(messageFrom(error)).toBe("Two to four people.");
  });

  test("hide the details of anything unexpected", () => {
    expect(messageFrom(new Error("secret internals"))).toMatch(/Something went wrong/);
  });
});
