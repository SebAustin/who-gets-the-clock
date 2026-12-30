// `npm run check:live` goes through the samples on the live site, as a visitor with a phone would.
import { spawnSync } from "node:child_process";
import { LIVE_SITE } from "./live.ts";

// One phone size, because each run makes real samples there, and an address gets 40 an hour.
const { status } = spawnSync("npx", ["playwright", "test", "sample", "--project=phone", "--workers=2"], {
  stdio: "inherit",
  env: { ...process.env, SITE: LIVE_SITE },
});
process.exitCode = status ?? 1;
