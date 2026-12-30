import { describe, expect, test } from "vitest";
import { keyFrom, readRequest, typed } from "./setKey";

const KEY = "0123456789abcdef".repeat(2); // not-a-secret
const DSN = "https://abc123@o1.ingest.de.sentry.io/42";

describe("asking for a key", () => {
  test("is for this computer unless it says live", () => {
    expect(readRequest(["ASSEMBLYAI_API_KEY"])).toEqual({ name: "ASSEMBLYAI_API_KEY", isLive: false });
    expect(readRequest(["SENTRY_DSN", "live"])).toEqual({ name: "SENTRY_DSN", isLive: true });
  });

  test.each([[[]], [["OTHER"]], [["ASSEMBLYAI_API_KEY", KEY]], [[`ASSEMBLYAI_API_KEY=${KEY}`]]])(
    "refuses anything else, without repeating it",
    (args) => {
      expect(() => readRequest(args)).toThrow(/npm run key/);
      try {
        readRequest(args);
      } catch (error) {
        expect(String(error)).not.toContain(KEY);
      }
    },
  );
});

describe("the key itself", () => {
  test("may come with its name, quotes or spaces around it", () => {
    for (const text of [KEY, ` ${KEY} `, `ASSEMBLYAI_API_KEY=${KEY}`, `"${KEY}"`]) {
      expect(keyFrom("ASSEMBLYAI_API_KEY", text)).toBe(KEY);
    }
    expect(keyFrom("SENTRY_DSN", `SENTRY_DSN='${DSN}'`)).toBe(DSN);
  });

  test.each([
    ["ASSEMBLYAI_API_KEY", ""],
    ["ASSEMBLYAI_API_KEY", DSN],
    ["ASSEMBLYAI_API_KEY", KEY.slice(1)],
    ["SENTRY_DSN", KEY],
    ["SENTRY_DSN", "https://sentry.io/settings"],
  ] as const)("is refused when it isn't one, without repeating it: %s", (name, text) => {
    expect(() => keyFrom(name, text)).toThrow(/doesn’t look like/);
    try {
      keyFrom(name, text);
    } catch (error) {
      if (text) expect(String(error)).not.toContain(text);
    }
  });
});

describe("typing", () => {
  test("ends at Enter, whether the key was pasted or typed", () => {
    expect(typed("", "abc")).toEqual({ text: "abc", end: undefined });
    expect(typed("ab", "c\rrest")).toEqual({ text: "abc", end: "enter" });
  });

  test("can be corrected or stopped", () => {
    expect(typed("abc", "\u007f")).toEqual({ text: "ab", end: undefined });
    expect(typed("abc", "\u0003")).toEqual({ text: "", end: "stop" });
  });
});
