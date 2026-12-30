import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

const SCRIPT = resolve("tools/addCommitCheck.mjs");
const OURS = readFileSync(".githooks/pre-commit", "utf8");
let folder: string;
let hook: string;
let env: NodeJS.ProcessEnv;

const git = (...args: string[]) => execFileSync("git", args, { cwd: folder, env, stdio: "pipe" });
const install = () => execFileSync(process.execPath, [SCRIPT], { cwd: folder, env, stdio: "pipe" });

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "commit-check-"));
  hook = join(folder, ".git/hooks/pre-commit");
  // Whoever runs this test may have Git settings of their own, or run it from a Git hook.
  const own = Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"));
  env = { ...Object.fromEntries(own), GIT_CONFIG_GLOBAL: join(folder, "settings"), GIT_CONFIG_NOSYSTEM: "1" };
  mkdirSync(join(folder, ".githooks"));
  writeFileSync(join(folder, ".githooks/pre-commit"), OURS);
});
afterEach(() => rmSync(folder, { recursive: true }));

describe("switching on the check before each commit", () => {
  test("adds it, and brings an older copy of it up to date", () => {
    git("init", "-q");
    install();
    expect(readFileSync(hook, "utf8")).toBe(OURS);
    writeFileSync(hook, "exec node tools/findSecrets.ts --old\n");
    install();
    expect(readFileSync(hook, "utf8")).toBe(OURS);
  });

  test("leaves somebody's own check alone", () => {
    git("init", "-q");
    mkdirSync(join(folder, ".git/hooks"), { recursive: true });
    writeFileSync(hook, "echo mine\n");
    install();
    expect(readFileSync(hook, "utf8")).toBe("echo mine\n");
  });

  test("never writes to a folder that is shared with other projects", () => {
    git("init", "-q");
    const shared = join(folder, "shared");
    mkdirSync(shared);
    git("config", "--global", "core.hooksPath", shared);
    install();
    expect(existsSync(join(shared, "pre-commit"))).toBe(false);
  });

  test("does not stop an install where there is no Git folder", () => {
    expect(() => install()).not.toThrow();
  });

  test("does not stop commits on a branch from before it existed", () => {
    git("init", "-q");
    install();
    chmodSync(hook, 0o755);
    expect(() =>
      git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "x"),
    ).not.toThrow();
  });
});
