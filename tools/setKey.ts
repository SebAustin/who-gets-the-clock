// `npm run key -- ASSEMBLYAI_API_KEY` asks for a key and gives it to the server on this computer,
// or to the live app with `live` at the end. Convex's own question shows the key while you type.
import { spawnSync } from "node:child_process";
import { LIVE_DEPLOYMENT } from "./live.ts";

const SHAPES = {
  ASSEMBLYAI_API_KEY: /^[0-9a-f]{32}$/i,
  SENTRY_DSN: /^https:\/\/[^\s/@:]+@[^\s/@]+\/\d+$/,
} as const;
type Name = keyof typeof SHAPES;

const isName = (text: string | undefined): text is Name => !!text && Object.hasOwn(SHAPES, text);

/** Never repeats what it was given: somebody may have put the key itself there. */
export function readRequest(args: readonly string[]): { name: Name; isLive: boolean } {
  const [name, where, ...rest] = args;
  if (!isName(name) || rest.length || (where !== undefined && where !== "live")) {
    throw new Error(
      `Use: npm run key -- NAME, or npm run key -- NAME live. NAME is ${Object.keys(SHAPES).join(" or ")}. Leave the key out: you are asked for it.`,
    );
  }
  return { name, isLive: where === "live" };
}

/** The key in what was pasted, which may have its name or quotes around it. */
export function keyFrom(name: Name, text: string): string {
  const value = text.trim().replace(new RegExp(`^${name}\\s*=\\s*`), "");
  const key = value.replace(/^(["'])(.*)\1$/, "$2");
  if (!SHAPES[name].test(key)) throw new Error(`That doesn’t look like a ${name}. Nothing changed.`);
  return key;
}

/** What has been typed after some more keys came in. */
export function typed(text: string, more: string): { text: string; end: "enter" | "stop" | undefined } {
  let now = text;
  for (const char of more) {
    if (char === "\r" || char === "\n") return { text: now, end: "enter" };
    if (char === "\u0003" || char === "\u0004") return { text: "", end: "stop" };
    if (char === "\u007f" || char === "\b") now = now.slice(0, -1);
    else now += char;
  }
  return { text: now, end: undefined };
}

/** Asks without showing anything, not even how long the answer is. */
function askInSecret(question: string): Promise<string> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) throw new Error("Run this yourself, in a terminal.");
  // Hidden first, so that nothing pasted early is shown.
  stdin.setRawMode(true).setEncoding("utf8").resume();
  stdout.write(question);
  return new Promise((resolve, reject) => {
    let text = "";
    const listen = (more: string) => {
      const next = typed(text, more);
      text = next.text;
      if (!next.end) return;
      stdin.off("data", listen).setRawMode(false).pause();
      stdout.write("\n");
      if (next.end === "enter") resolve(text);
      else reject(new Error("Nothing changed."));
    };
    stdin.on("data", listen);
  });
}

if (import.meta.main) {
  try {
    const { name, isLive } = readRequest(process.argv.slice(2));
    const where = isLive ? "the live app" : "this computer";
    const key = keyFrom(name, await askInSecret(`${name} for ${where} (stays hidden), then Enter: `));
    // Through its input, because other programs can read what a command was started with.
    const { status } = spawnSync("npx", ["convex", "env", "set", name], {
      input: key,
      stdio: ["pipe", "inherit", "inherit"],
      env: isLive ? { ...process.env, CONVEX_DEPLOYMENT: LIVE_DEPLOYMENT } : process.env,
    });
    if (status !== 0) throw new Error("Convex did not take it.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
