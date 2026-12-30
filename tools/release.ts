// `npm run release` puts the app online, but only what GitHub has checked.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { LIVE_DEPLOYMENT, LIVE_SITE } from "./live.ts";

type Tools = {
  /** Runs a command and gives back what it printed. */
  read: (program: string, args: string[]) => string;
  /** Runs a command that prints for itself. */
  run: (program: string, args: string[]) => void;
  builtPage: () => string;
  livePage: () => Promise<string>;
  say: (text: string) => void;
};

/** The commit this computer would put online. Stops if it isn't exactly what is on GitHub. */
function commitToRelease({ read }: Tools): string {
  const git = (...args: string[]) => read("git", args).trim();
  if (git("branch", "--show-current") !== "main") throw new Error("Switch to main first.");
  if (git("status", "--porcelain")) throw new Error("Some changes are not committed yet.");
  git("fetch", "--quiet", "origin", "main");
  const head = git("rev-parse", "HEAD");
  if (head !== git("rev-parse", "origin/main")) {
    throw new Error("This is not what is on GitHub. Push or pull first.");
  }
  return head;
}

function latestCheck({ read }: Tools, commit: string) {
  const fields = "databaseId,status,conclusion";
  const args = ["run", "list", "--workflow", "check.yml", "--commit", commit, "--limit", "1"];
  const [latest] = JSON.parse(read("gh", [...args, "--json", fields])) as {
    databaseId: number;
    status: string;
    conclusion: string;
  }[];
  if (!latest) throw new Error("GitHub has not checked this commit yet. Try again in a moment.");
  return latest;
}

/** Each build names its files after what is in them, so the same names mean the same website. */
const filesIn = (page: string) => (page.match(/\/assets\/[^"']+/g) ?? []).sort().join(" ");

export async function release(tools: Tools): Promise<void> {
  const { run, say } = tools;
  const commit = commitToRelease(tools);
  let check = latestCheck(tools, commit);
  if (check.status !== "completed") {
    say("GitHub is still checking this commit. Waiting for it…");
    run("gh", ["run", "watch", String(check.databaseId), "--interval", "10"]);
    check = latestCheck(tools, commit);
    if (commitToRelease(tools) !== commit) throw new Error("The commit changed while waiting.");
  }
  if (check.conclusion !== "success") {
    throw new Error(`GitHub's checks ended with "${check.conclusion || check.status}".`);
  }

  say("GitHub's checks passed. Putting it online…");
  // The packages GitHub checked it with, not what happens to be on this computer.
  run("npm", ["ci"]);
  run("npx", ["static-hosting", "deploy"]);

  const built = filesIn(tools.builtPage());
  if (!built || built !== filesIn(await tools.livePage())) {
    throw new Error("It was sent, but the live site shows a different page. Look at it now.");
  }
  say(`${commit.slice(0, 7)} is live: ${LIVE_SITE}. Going through a sample there…`);
  try {
    run("npm", ["run", "check:live"]);
  } catch {
    throw new Error(`The new version is online, but a sample went wrong there. Look at it now: ${LIVE_SITE}`);
  }
  say("The samples work on the live site.");
}

if (import.meta.main) {
  try {
    await release({
      read: (program, args) => execFileSync(program, args, { encoding: "utf8" }),
      run: (program, args) => {
        const env = { ...process.env, CONVEX_DEPLOYMENT: LIVE_DEPLOYMENT };
        execFileSync(program, args, { stdio: "inherit", env });
      },
      builtPage: () => readFileSync("dist/index.html", "utf8"),
      livePage: async () => {
        const answer = await fetch(LIVE_SITE, { cache: "no-store" });
        if (!answer.ok) throw new Error(`The live site answers with an error: ${answer.status}.`);
        return answer.text();
      },
      say: (text) => console.log(text),
    });
  } catch (error) {
    console.error(`Stopped. ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
