// Runs before each commit, from .githooks/pre-commit, and stops it if a key is about to go in.
import { execFileSync } from "node:child_process";
import { basename } from "node:path";

const SECRETS: Readonly<Record<string, RegExp>> = {
  "a key like AssemblyAI's": /(?<![0-9a-z])[0-9a-f]{32}(?![0-9a-z])/i,
  "a Convex deploy key": /\b(prod|dev|preview|project):[\w:-]+\|[\w+/=-]{20,}/,
  "a GitHub token": /\b(gh[pousr]_[A-Za-z0-9]{36}|github_pat_\w{40})/,
  "an AWS key": /\b(AKIA|ASIA)[A-Z0-9]{16}\b/,
  "an API key": /\bsk-[\w-]{24,}/,
  "a private key": /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
};

/** Where a diff adds something secret. Never repeats the secret, only says where it is. */
export function findSecrets(diff: string): string[] {
  const found: string[] = [];
  let file = "";
  let line = 0;
  let previous = "";
  for (const text of diff.split("\n")) {
    const hunk = /^@@ -\S+ \+(\d+)/.exec(text);
    if (text.startsWith("+++ ") && previous.startsWith("--- ")) {
      file = text.slice(4).replace(/^"?b\//, "").replace(/"$/, "");
      const name = basename(file);
      if (/^\.env(\.|$)/.test(name) && name !== ".env.example") {
        found.push(`${file}: settings files hold keys, so they stay on this computer`);
      }
    } else if (hunk) {
      line = Number(hunk[1]);
    } else if (text.startsWith("+")) {
      const what = Object.keys(SECRETS).find((name) => SECRETS[name]!.test(text));
      if (what && !text.includes("not-a-secret")) found.push(`${file}:${line}: ${what}`);
      line += 1;
    }
    previous = text;
  }
  return found;
}

if (import.meta.main) {
  // As text and without renames, or Git leaves out what is in some files.
  const how = ["--unified=0", "--text", "--no-renames", "--no-color", "--no-ext-diff", "--no-textconv"];
  const diff = execFileSync(
    "git",
    ["diff", "--cached", ...how, "--src-prefix=a/", "--dst-prefix=b/"],
    { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  );
  const found = findSecrets(diff);
  if (found.length) {
    console.error(`Not committed. This may be a secret:\n  ${found.join("\n  ")}`);
    console.error('If it is made up, add "not-a-secret" to that line.');
    process.exitCode = 1;
  }
}
