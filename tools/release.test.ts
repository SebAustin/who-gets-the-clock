import { describe, expect, test } from "vitest";
import { release } from "./release";

const HEAD = "a".repeat(40);
const page = (name: string) => `<script src="/assets/index-${name}.js"></script>`;

/** A computer where everything is ready to go online, except for what a test changes. */
function computer(
  changes: Partial<Record<string, string | string[]>> = {},
  { live = page("new"), breaks = "" } = {},
) {
  const answers: Record<string, string | string[] | undefined> = {
    "git branch --show-current": "main",
    "git status --porcelain": "",
    "git rev-parse HEAD": HEAD,
    "git rev-parse origin/main": HEAD,
    "gh run list": JSON.stringify([{ databaseId: 7, status: "completed", conclusion: "success" }]),
    ...changes,
  };
  const ran: string[] = [];
  return {
    ran,
    deployed: () => ran.some((command) => command.includes("static-hosting deploy")),
    tools: {
      read(program: string, args: string[]) {
        const command = [program, ...args].join(" ");
        ran.push(command);
        const key = Object.keys(answers).find((start) => command.startsWith(start));
        const answer = key ? answers[key] : "";
        return (Array.isArray(answer) ? answer.shift() : answer) ?? "";
      },
      run(program: string, args: string[]) {
        const command = [program, ...args].join(" ");
        ran.push(command);
        if (command === breaks) throw new Error(`Command failed: ${command}`);
      },
      builtPage: () => page("new"),
      livePage: async () => live,
      say: () => {},
    },
  };
}

const runs = (status: string, conclusion: string) =>
  JSON.stringify([{ databaseId: 7, status, conclusion }]);

describe("a release", () => {
  test("goes online when everything is saved, pushed and passing", async () => {
    const { tools, deployed } = computer();
    await release(tools);
    expect(deployed()).toBe(true);
  });

  test("is built with the same packages GitHub used, not with what is lying around", async () => {
    const { tools, ran } = computer();
    await release(tools);
    expect(ran.indexOf("npm ci")).toBeGreaterThan(-1);
    expect(ran.indexOf("npm ci")).toBeLessThan(ran.indexOf("npx static-hosting deploy"));
  });

  test.each([
    ["another branch", { "git branch --show-current": "try-this" }, /main/],
    ["unsaved changes", { "git status --porcelain": " M src/App.tsx" }, /commit/i],
    ["a commit that isn't on GitHub", { "git rev-parse origin/main": "b".repeat(40) }, /push/i],
    ["a commit GitHub never checked", { "gh run list": "[]" }, /not checked/i],
    ["failed checks", { "gh run list": runs("completed", "failure") }, /failure/],
    ["cancelled checks", { "gh run list": runs("completed", "cancelled") }, /cancelled/],
  ])("stops at %s, with nothing put online", async (_, changes, reason) => {
    const { tools, deployed } = computer(changes);
    await expect(release(tools)).rejects.toThrow(reason);
    expect(deployed()).toBe(false);
  });

  test("asks GitHub what is there now, before comparing", async () => {
    const { tools, ran } = computer();
    await release(tools);
    expect(ran.indexOf("git fetch --quiet origin main")).toBeGreaterThan(-1);
    expect(ran.indexOf("git fetch --quiet origin main")).toBeLessThan(
      ran.indexOf("git rev-parse origin/main"),
    );
  });

  test("waits for checks that are still running, then goes by how they ended", async () => {
    const good = computer({ "gh run list": [runs("in_progress", ""), runs("completed", "success")] });
    await release(good.tools);
    expect(good.ran.some((command) => command.startsWith("gh run watch 7"))).toBe(true);
    expect(good.deployed()).toBe(true);

    const bad = computer({ "gh run list": [runs("in_progress", ""), runs("completed", "failure")] });
    await expect(release(bad.tools)).rejects.toThrow(/failure/);
    expect(bad.deployed()).toBe(false);
  });

  test("stops if the files changed while it waited", async () => {
    const { tools, deployed } = computer({
      "gh run list": [runs("in_progress", ""), runs("completed", "success")],
      "git status --porcelain": ["", " M src/App.tsx"],
    });
    await expect(release(tools)).rejects.toThrow(/commit/i);
    expect(deployed()).toBe(false);
  });

  test("says so when the live site still shows the old page", async () => {
    const { tools } = computer({}, { live: page("old") });
    await expect(release(tools)).rejects.toThrow(/old|different/i);
  });

  test("goes through a sample on the live site once it is online", async () => {
    const { tools, ran } = computer();
    await release(tools);
    expect(ran.at(-1)).toBe("npm run check:live");
    expect(ran.at(-2)).toBe("npx static-hosting deploy");
  });

  test("says that it is online, but broken, when that sample goes wrong", async () => {
    const { tools, deployed } = computer({}, { breaks: "npm run check:live" });
    await expect(release(tools)).rejects.toThrow(/is online, but/i);
    expect(deployed()).toBe(true);
  });
});
