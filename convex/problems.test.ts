import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { LIMITS, rateLimiter } from "./lib/rateLimits";
import { type Backend, newBackend, startFamily } from "./testkit.helpers";

const DSN = "https://abc123@o42.ingest.de.sentry.io/777";
const PROBLEM = {
  name: "TypeError",
  message: "Cannot read properties of null",
  frames: [
    { at: "inner", file: "/assets/a.js", line: 1, column: 2 },
    { at: "outer", file: "/assets/a.js", line: 3, column: 4 },
  ],
};
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1";

let sent: { url: string; init: RequestInit }[];
let answer: () => Promise<Response>;

async function tell(t: Backend, body: string, headers: Record<string, string> = {}) {
  return await t.fetch("/problem", { method: "POST", body, headers });
}

function eventIn({ init }: (typeof sent)[number]) {
  const [envelope, item, event] = (init.body as string).trimEnd().split("\n").map((line) => JSON.parse(line));
  return { envelope, item, event };
}

beforeEach(() => {
  sent = [];
  answer = async () => new Response("{}");
  vi.stubEnv("SENTRY_DSN", DSN);
  vi.stubEnv("CONVEX_SITE_URL", "https://app.example");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    sent.push({ url: String(url), init });
    return await answer();
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("passing a problem on to Sentry", () => {
  test("sends it to the project in the DSN, in Sentry's format", async () => {
    const response = await tell(newBackend(), JSON.stringify(PROBLEM), { "User-Agent": IPHONE });
    expect(response.status).toBe(204);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe("https://o42.ingest.de.sentry.io/api/777/envelope/");
    expect(new Headers(sent[0]!.init.headers).get("X-Sentry-Auth")).toMatch(/sentry_key=abc123/);
    const { envelope, item, event } = eventIn(sent[0]!);
    expect(envelope.event_id).toMatch(/^[0-9a-f]{32}$/);
    expect(item).toEqual({ type: "event" });
    expect(event).toMatchObject({
      event_id: envelope.event_id,
      platform: "javascript",
      level: "error",
      tags: { browser: "Safari 19", system: "iPhone" },
      sdk: { settings: { infer_ip: "never" } },
      exception: {
        values: [
          {
            type: "TypeError",
            value: "Cannot read properties of null",
            stacktrace: {
              // Sentry wants the oldest call first.
              frames: [
                { function: "outer", abs_path: "https://app.example/assets/a.js", lineno: 3, colno: 4, in_app: true },
                { function: "inner", abs_path: "https://app.example/assets/a.js", lineno: 1, colno: 2, in_app: true },
              ],
            },
          },
        ],
      },
    });
  });

  test.each([
    ["Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 Chrome/161.0.0.0 Mobile Safari/537.36", "Chrome 161", "Android"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/19.0 Safari/605.1.15", "Safari 19", "Mac"],
    ["Marguerite", "Unknown", "Unknown"],
  ])("says roughly what kind of phone it was: %s", async (userAgent, browser, system) => {
    await tell(newBackend(), JSON.stringify(PROBLEM), { "User-Agent": userAgent });
    expect(eventIn(sent[0]!).event.tags).toEqual({ browser, system });
  });

  test("adds nothing about the person: no address, no full browser name, no page", async () => {
    await tell(newBackend(), JSON.stringify(PROBLEM), {
      "User-Agent": IPHONE,
      "X-Forwarded-For": "203.0.113.7",
      Referer: "https://app.example/#/family/secret",
    });
    const everything = JSON.stringify(sent);
    for (const text of ["203.0.113.7", "family/", "AppleWebKit", "15E148"]) {
      expect(everything).not.toContain(text);
    }
  });

  test.each([
    ["not on the list", JSON.stringify({ ...PROBLEM, message: "Marguerite" })],
    ["not JSON", "Marguerite"],
    ["far too long", JSON.stringify({ ...PROBLEM, extra: "x".repeat(20_000) })],
  ])("drops what is %s", async (_, body) => {
    expect((await tell(newBackend(), body)).status).toBe(204);
    expect(sent).toEqual([]);
  });

  test("does nothing without a DSN, or with a broken one", async () => {
    for (const dsn of ["", "nonsense", "https://sentry.io"]) {
      vi.stubEnv("SENTRY_DSN", dsn);
      expect((await tell(newBackend(), JSON.stringify(PROBLEM))).status).toBe(204);
    }
    expect(sent).toEqual([]);
  });

  test("stays calm when Sentry is down", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    answer = async () => Promise.reject(new Error("unreachable"));
    expect((await tell(newBackend(), JSON.stringify(PROBLEM))).status).toBe(204);
    answer = async () => new Response(null, { status: 429 });
    expect((await tell(newBackend(), JSON.stringify(PROBLEM))).status).toBe(204);
    expect(JSON.stringify(log.mock.calls)).not.toContain("abc123");
  });

  test("is limited, so nobody can use up the monthly allowance", async () => {
    const t = newBackend();
    await t.run((ctx) => rateLimiter.limit(ctx, "problem", { count: LIMITS.problem.capacity }));
    expect((await tell(t, JSON.stringify(PROBLEM))).status).toBe(204);
    expect(sent).toEqual([]);
  });
});

describe("when live words fail", () => {
  /** Someone asks for live words while AssemblyAI refuses our key. */
  async function askForWords(t: Backend, secret: string) {
    await t.action(api.voice.newToken, { secret }).catch(() => undefined);
    vi.advanceTimersByTime(1);
    await t.finishInProgressScheduledFunctions();
  }
  const toSentry = () => sent.filter(({ url }) => url.includes("sentry"));

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv("ASSEMBLYAI_API_KEY", "a-key");
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    answer = async () => new Response(null, { status: 401 });
  });
  afterEach(() => void vi.useRealTimers());

  test("we hear about it, without a word about who it was", async () => {
    const t = newBackend();
    const { Ana } = await startFamily(t);
    await askForWords(t, Ana!);
    expect(toSentry()).toHaveLength(1);
    expect(eventIn(toSentry()[0]!).event.exception.values).toEqual([
      { type: "Error", value: "AssemblyAI refused a token: 401" },
    ]);
    expect(JSON.stringify(toSentry())).not.toContain(Ana!);
    expect(JSON.stringify(toSentry())).not.toContain("a-key");
  });

  test("a few times a day, which leaves the allowance of the phones alone", async () => {
    const t = newBackend();
    const { Ana } = await startFamily(t);
    for (let i = 0; i < 8; i++) await askForWords(t, Ana!);
    expect(toSentry()).toHaveLength(LIMITS.ownProblem.capacity);
    await tell(t, JSON.stringify(PROBLEM));
    expect(toSentry()).toHaveLength(LIMITS.ownProblem.capacity + 1);
  });
});
