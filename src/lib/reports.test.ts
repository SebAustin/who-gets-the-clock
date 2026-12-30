// @vitest-environment jsdom
import { ConvexError } from "convex/values";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { messageFrom } from "./errors";
import { createReporter, reportUncaught } from "./reports";

let send: ReturnType<typeof vi.fn<(body: string) => void>>;
let report: (error: unknown) => void;
const failure = (message: string) => Object.assign(new Error(message), { stack: "" });

beforeEach(() => {
  send = vi.fn();
  report = createReporter(send);
});

describe("reporting from a phone", () => {
  test("sends only what the list allows", () => {
    report(failure("Failed to fetch Mum's clock"));
    expect(JSON.parse(send.mock.calls[0]![0])).toEqual({ name: "Error", message: "Failed to fetch", frames: [] });
  });

  test("says the same thing only once, and stops after ten", () => {
    report(failure("Failed to fetch"));
    report(failure("Failed to fetch"));
    expect(send).toHaveBeenCalledTimes(1);
    for (let i = 100; i < 130; i++) report(failure(`Minified React error #${i};`));
    expect(send).toHaveBeenCalledTimes(10);
  });

  test("never makes things worse when sending fails", () => {
    send.mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => report(failure("Failed to fetch"))).not.toThrow();
  });

  test("leaves out what is normal: being offline, or a file of a link just replaced", () => {
    report(failure("Asking for a photo failed: 404"));
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    report(failure("Failed to fetch"));
    expect(send).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    report(failure("Asking for a photo failed: 500"));
    expect(send).toHaveBeenCalledTimes(1);
  });

  test("leaves out refusals we wrote ourselves, which are not mistakes", () => {
    report(new ConvexError({ code: "name_missing", message: "Everyone needs a name." }));
    expect(send).not.toHaveBeenCalled();
  });
});

test("an unexpected error is reported when someone is told about it, a refusal is not", () => {
  const beacon = vi.fn(() => true);
  Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true });
  vi.stubEnv("VITE_CONVEX_SITE_URL", "https://server.example");
  expect(messageFrom(new ConvexError({ code: "x", message: "Everyone needs a name." }))).toBe("Everyone needs a name.");
  expect(beacon).not.toHaveBeenCalled();
  expect(messageFrom(failure("Failed to fetch"))).toMatch(/try again/);
  expect(beacon).toHaveBeenCalledWith("https://server.example/api/problem", expect.any(String));
  vi.unstubAllEnvs();
});

test("notices from the browser that carry no error are left alone", () => {
  const beacon = vi.fn(() => true);
  Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true });
  vi.stubEnv("VITE_CONVEX_SITE_URL", "https://server.example");
  reportUncaught();
  window.dispatchEvent(new ErrorEvent("error", { message: "ResizeObserver loop", error: null }));
  const rejected = (reason: unknown) => Object.assign(new Event("unhandledrejection"), { reason });
  window.dispatchEvent(rejected("something an extension says"));
  expect(beacon).not.toHaveBeenCalled();
  window.dispatchEvent(rejected(failure("Minified React error #418;")));
  window.dispatchEvent(new ErrorEvent("error", { error: failure("Load failed") }));
  expect(beacon).toHaveBeenCalledTimes(2);
  vi.unstubAllEnvs();
});
