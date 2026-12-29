// Turns samples/*.svg into JPEGs and packs them, with samples/*.m4a, into one module. The server
// can then make a sample Family by itself, on any deployment. Needs macOS and rsvg-convert.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, extname, join } from "node:path";

const work = mkdtempSync(join(tmpdir(), "samples-"));

function toJpeg(svg) {
  const [png, jpg] = ["picture.png", "picture.jpg"].map((name) => join(work, name));
  execFileSync("rsvg-convert", ["-w", "800", svg, "-o", png]);
  execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "75", png, "--out", jpg], {
    stdio: "ignore",
  });
  return readFileSync(jpg);
}

try {
  const entries = readdirSync("samples")
    .filter((file) => [".svg", ".m4a"].includes(extname(file)))
    .sort()
    .map((file) => {
      const path = join("samples", file);
      const bytes = extname(file) === ".svg" ? toJpeg(path) : readFileSync(path);
      const version = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
      console.log(`${file}: ${Math.round(bytes.length / 1024)} KB`);
      return { name: basename(file, extname(file)), version, base64: bytes.toString("base64") };
    });
  const lines = entries.map(
    ({ name, version, base64 }) =>
      `  ${JSON.stringify(name)}: { version: "${version}", base64: "${base64}" },`,
  );
  writeFileSync(
    "convex/lib/sampleFiles.ts",
    `// Made by \`npm run samples\` from samples/. Don't edit.
export const SAMPLE_FILES: Readonly<
  Record<string, Readonly<{ version: string; base64: string }> | undefined>
> = {
${lines.join("\n")}
};
`,
  );
} finally {
  rmSync(work, { recursive: true });
}
