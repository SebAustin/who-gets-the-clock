import { describe, expect, test } from "vitest";
import { contentSecurityPolicy, withPolicy } from "./contentSecurityPolicy";

const SERVER = "https://happy-otter-123.convex.cloud";

function rulesOf(policy: string) {
  return Object.fromEntries(
    policy.split("; ").map((rule) => {
      const [name, ...sources] = rule.split(" ");
      return [name, sources];
    }),
  );
}

describe("the Content-Security-Policy", () => {
  test("allows only our own code, our server, and photos made on the page", () => {
    expect(rulesOf(contentSecurityPolicy(SERVER))).toEqual({
      "default-src": ["'none'"],
      "script-src": ["'self'"],
      "style-src": ["'self'"],
      "font-src": ["'self'"],
      "img-src": ["blob:", "data:"],
      "connect-src": ["'self'", SERVER, "wss://happy-otter-123.convex.cloud",
        "wss://streaming.eu.assemblyai.com",
      ],
      "media-src": ["blob:"],
      "base-uri": ["'none'"],
      "form-action": ["'none'"],
    });
  });

  test("works with a local server too", () => {
    const rules = rulesOf(contentSecurityPolicy("http://127.0.0.1:3210"));
    expect(rules["connect-src"]).toContain("ws://127.0.0.1:3210");
  });

  test("is refused without a server, instead of building a page that cannot connect", () => {
    expect(() => contentSecurityPolicy(undefined)).toThrow(/VITE_CONVEX_URL/);
  });

  test("comes first in the page, before anything it should control", () => {
    const page = withPolicy("<html><head><script src='/a.js'></script></head></html>", SERVER);
    expect(page).toMatch(/<head>\s*<meta http-equiv="Content-Security-Policy" content="[^"]+" \/>/);
  });
});
