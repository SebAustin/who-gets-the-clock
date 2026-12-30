// `npm install` runs this. It makes Git look for keys before each commit, and never stops the
// install: somebody who only wants to try the app may have no Git at all.
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

/** A folder of hooks that somebody chose may serve all their projects. */
function hasOwnFolder() {
  try {
    return git("config", "--get", "core.hooksPath") !== "";
  } catch {
    return false;
  }
}

try {
  const hook = git("rev-parse", "--git-path", "hooks/pre-commit");
  const isTheirs = existsSync(hook) && !readFileSync(hook, "utf8").includes("tools/findSecrets.ts");
  if (hasOwnFolder() || isTheirs) {
    console.log("You have your own Git hooks, so the check for keys was not added.");
  } else {
    mkdirSync(dirname(hook), { recursive: true });
    copyFileSync(".githooks/pre-commit", hook);
    chmodSync(hook, 0o755);
  }
} catch {
  console.log("The check for keys before each commit was not added.");
}
