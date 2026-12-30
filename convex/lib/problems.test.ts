import { describe, expect, test } from "vitest";
import { checkProblem, describeError, safeMessage } from "./problems";

const SECRET = "GBCwSFzBSslPds1swwR8mcDQ7hdo2yorMFOUAQCO0UA";
const SITE = "https://app.example";

/** What browsers, React and Convex really say, with a Family's data where it can turn up. */
const LEAKY = [
  `[CONVEX M(points:save)] [Request ID: 1a2b3c] Server Error\nArgumentValidationError: Object {points: {k17: 42}, secret: "${SECRET}"} is not valid`,
  `[CONVEX M(stories:tell)] ArgumentValidationError: words: "Dad wound this clock", recording: ArrayBuffer(12)`,
  `Unexpected token 'M', "Mum's clock" is not valid JSON`,
  `Failed to execute 'replace' on 'Location': '#/family/${SECRET}' is not a valid URL`,
  `Cannot read properties of undefined (reading '${SECRET}')`,
  `Can't find variable: Marguerite`,
  "Marguerite is not defined",
  `undefined is not an object (evaluating 'family.Marguerite.points')`,
  "Marguerite",
];
const PRIVATE = [SECRET, "42", "k17", "wound", "Mum", "Marguerite", "ArrayBuffer", "family/"];

function errorWith(message: string, stack: string, name = "TypeError"): Error {
  return Object.assign(new Error(message), { name, stack });
}

describe("what a report says about an error", () => {
  test.each(LEAKY)("never repeats what the error says: %s", (message) => {
    const stack = `TypeError: ${message}\n    at save (${SITE}/assets/index-Ab1.js:1:200)`;
    const report = JSON.stringify(describeError(errorWith(message, stack), SITE));
    for (const secret of PRIVATE) expect(report).not.toContain(secret);
  });

  test("keeps what helps to find the mistake", () => {
    const stack = [
      "TypeError: Cannot read properties of null (reading 'name')",
      `    at Tag (${SITE}/assets/index-Ab_1-x.js:12:345)`,
      `    at async ${SITE}/assets/index-Ab_1-x.js:7:8`,
    ].join("\n");
    const error = errorWith("Cannot read properties of null (reading 'name')", stack);
    expect(describeError(error, SITE)).toEqual({
      name: "TypeError",
      message: "Cannot read properties of null",
      frames: [
        { at: "Tag", file: "/assets/index-Ab_1-x.js", line: 12, column: 345 },
        { at: "?", file: "/assets/index-Ab_1-x.js", line: 7, column: 8 },
      ],
    });
  });

  test("reads the stacks of iPhones and Firefox too", () => {
    const stack = `Tag@${SITE}/assets/index-Ab1.js:12:345\n@${SITE}/assets/index-Ab1.js:7:8`;
    expect(describeError(errorWith("Load failed", stack), SITE)?.frames).toEqual([
      { at: "Tag", file: "/assets/index-Ab1.js", line: 12, column: 345 },
      { at: "?", file: "/assets/index-Ab1.js", line: 7, column: 8 },
    ]);
  });

  test("keeps the names of calls that Chrome and Firefox decorate", () => {
    const file = `${SITE}/assets/a.js:1:2`;
    const stack = `Error: x\n    at new Desk (${file})\n    at Object.stop [as onClick] (${file})\nasync*load@${file}`;
    const names = describeError(errorWith("x", stack), SITE)?.frames.map(({ at }) => at);
    expect(names).toEqual(["Desk", "Object.stop", "load"]);
  });

  test("names the server function that failed, and nothing it was given", () => {
    const report = describeError(errorWith(LEAKY[0]!, "", "Error"), SITE);
    expect(report).toEqual({ name: "Error", message: "Server Error", server: "points:save", frames: [] });
  });

  test("leaves out where the page was, even if the page itself is in the stack", () => {
    const stack = `Error\n    at go (${SITE}/?x=1#/family/${SECRET}:3:4)\n    at a (${SITE}/assets/a.js?key=${SECRET}:1:2)`;
    expect(describeError(errorWith("x", stack), SITE)?.frames).toEqual([
      { at: "a", file: "/assets/a.js", line: 1, column: 2 },
    ]);
  });

  test("is not fooled by a message that looks like a call", () => {
    const message = `x\n    at Marguerite (${SITE}/assets/a.js:1:2)`;
    const stack = `TypeError: ${message}\n    at b (${SITE}/assets/b.js:3:4)`;
    expect(describeError(errorWith(message, stack), SITE)?.frames).toEqual([
      { at: "b", file: "/assets/b.js", line: 3, column: 4 },
    ]);
  });

  test("ignores mistakes in other people's code, such as browser extensions", () => {
    const stack = "Error: x\n    at a (chrome-extension://abc/content.js:1:2)";
    expect(describeError(errorWith("x", stack), SITE)).toBeNull();
  });

  test("copes with things that are not errors", () => {
    for (const thrown of [undefined, null, "Marguerite", 42, { secret: SECRET }]) {
      const report = describeError(thrown, SITE);
      expect(report).toEqual({ name: "Error", message: "(left out)", frames: [] });
    }
  });

  test("replaces a name it doesn't know", () => {
    expect(describeError(errorWith("x", "", "Marguerite"), SITE)?.name).toBe("Error");
  });
});

describe("the server's own check", () => {
  const GOOD = { name: "TypeError", message: "Failed to fetch", frames: [] };

  test("accepts every report that a phone makes", () => {
    for (const message of [...LEAKY, "Failed to fetch", "Minified React error #310; visit https://x", "Asking for a photo failed: 500"]) {
      const report = describeError(errorWith(message, `f@${SITE}/assets/a.js:1:2`), SITE);
      expect(checkProblem(JSON.parse(JSON.stringify(report)))).toEqual(report);
    }
  });

  test.each([
    ["a message of its own", { ...GOOD, message: "Marguerite" }],
    ["a name of its own", { ...GOOD, name: "Marguerite" }],
    ["another file", { ...GOOD, frames: [{ at: "a", file: `/#/family/${SECRET}`, line: 1, column: 1 }] }],
    ["a file elsewhere", { ...GOOD, frames: [{ at: "a", file: "/assets/../x.js", line: 1, column: 1 }] }],
    ["words as a function", { ...GOOD, frames: [{ at: "Dad wound this", file: "/assets/a.js", line: 1, column: 1 }] }],
    ["a server function with more in it", { ...GOOD, server: `points:save ${SECRET}` }],
    ["too many frames", { ...GOOD, frames: Array(31).fill({ at: "a", file: "/assets/a.js", line: 1, column: 1 }) }],
    ["something else entirely", ["Marguerite"]],
    ["nothing", null],
  ])("refuses %s", (_, report) => {
    expect(checkProblem(report)).toBeNull();
  });

  test("drops anything extra", () => {
    expect(checkProblem({ ...GOOD, story: "Dad wound this clock" })).toEqual(GOOD);
  });
});

test("a safe message stays the same when it is checked again", () => {
  for (const message of [...LEAKY, "Minified React error #310; visit", "Load failed", "Asking for a photo failed: 503"]) {
    expect(safeMessage(safeMessage(message))).toBe(safeMessage(message));
  }
});
