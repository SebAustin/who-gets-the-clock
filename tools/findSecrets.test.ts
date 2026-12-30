import { describe, expect, test } from "vitest";
import { findSecrets } from "./findSecrets";

const added = (line: string, file = "src/a.ts") =>
  `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -3,0 +4,2 @@\n+fine\n+${line}\n`;
const HEX = "0123456789abcdef".repeat(2); // not-a-secret

describe("looking for secrets in a commit", () => {
  // Put together here, so that this file doesn't look like it holds any.
  test.each([
    ["an AssemblyAI key", `const key = "${HEX}";`],
    ["a Convex deploy key", `prod:happy-otter-123|${"eyJ2MiI6".repeat(4)}`],
    ["a GitHub token", `ghp_${"a1B2".repeat(9)}`],
    ["an AWS key", `AKIA${"ABCD1234".repeat(2)}`],
    ["an API key", `sk-ant-${"a1b2c3".repeat(5)}`],
    ["a private key", `-----BEGIN ${"RSA PRIVATE"} KEY-----`],
  ])("finds %s, and says where without repeating it", (_, line) => {
    const found = findSecrets(added(line));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(/^src\/a\.ts:5: /);
    expect(found[0]).not.toContain(line.slice(8, 30));
  });

  test("lets ordinary long strings through", () => {
    const fine = ["9c1185a5c5e9fc54612808977ee8f548b2258d31", `sha512-${"Ab1+".repeat(20)}==`, "sk-short"];
    for (const line of fine) expect(findSecrets(added(line))).toEqual([]);
  });

  test("only looks at what is being added", () => {
    expect(findSecrets(added("ok").replace("+ok", `-${HEX}`))).toEqual([]);
  });

  test("lets a made-up one through when the line says so", () => {
    expect(findSecrets(added(`"${HEX}" // not-a-secret`))).toEqual([]);
  });

  test("never lets a settings file in, whatever it holds", () => {
    expect(findSecrets(added("A=1", ".env.local"))).toEqual([expect.stringMatching(/^\.env\.local: /)]);
    expect(findSecrets(added("A=", ".env.example"))).toEqual([]);
  });

  test("keeps counting lines after an added line that starts with ++", () => {
    const found = findSecrets(added(`x\n+++ counter\n+${HEX}`));
    expect(found).toEqual([expect.stringMatching(/^src\/a\.ts:7: /)]);
  });
});
