import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import {
  joinedFamily,
  newBackend,
  openFamily,
  refusal,
  siblingId,
  startFamily,
} from "./testkit.helpers";

const NAMES = ["Ana", "Ben", "Cleo"];

afterEach(() => {
  vi.restoreAllMocks();
});

describe("starting a Family", () => {
  test.each([2, 3, 4])("gives %i Siblings a different private link each", async (count) => {
    const t = newBackend();
    const names = ["Ana", "Ben", "Cleo", "Dev"].slice(0, count);

    const links = await t.mutation(api.families.start, { names });

    expect(links.map((link) => link.name)).toEqual(names);
    expect(new Set(links.map((link) => link.secret)).size).toBe(count);
    for (const { secret } of links) expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  test.each([
    { size: "nobody", names: [] },
    { size: "one Sibling", names: ["Ana"] },
    { size: "five Siblings", names: ["Ana", "Ben", "Cleo", "Dev", "Eli"] },
  ])("refuses $size with a clear message", async ({ names }) => {
    const t = newBackend();

    const { code, message } = await refusal(t.mutation(api.families.start, { names }));

    expect(code).toBe("family_size");
    expect(message).toMatch(/two to four/);
  });

  test("tidies the names it is given", async () => {
    const t = newBackend();

    const links = await t.mutation(api.families.start, { names: ["  Ana  ", "Ben   Lee"] });

    expect(links.map((link) => link.name)).toEqual(["Ana", "Ben Lee"]);
  });

  test("removes characters that can disguise a name, and keeps joiners some scripts need", async () => {
    const t = newBackend();

    const links = await t.mutation(api.families.start, {
      names: ["\u202EAna", "\u0646\u200C\u0627"],
    });

    expect(links.map((link) => link.name)).toEqual(["Ana", "\u0646\u200C\u0627"]);
  });

  test.each([
    { problem: "an empty name", names: ["Ana", "   "], code: "name_missing" },
    { problem: "a very long name", names: ["Ana", "B".repeat(41)], code: "name_too_long" },
    { problem: "the same name twice", names: ["Ana", "ana "], code: "name_repeated" },
    { problem: "a hidden difference", names: ["Ana", "Ana\u200B"], code: "name_repeated" },
    { problem: "a hidden gap", names: ["Ben Lee", "Ben \u200B Lee"], code: "name_repeated" },
    { problem: "a hidden joiner", names: ["Ana", "Ana\u200D"], code: "name_repeated" },
    { problem: "accents typed two ways", names: ["Zo\u00EB", "Zoe\u0308"], code: "name_repeated" },
    { problem: "an invisible name", names: ["Ana", "\u200B\u200D"], code: "name_missing" },
  ])("refuses $problem", async ({ names, code }) => {
    const t = newBackend();

    expect((await refusal(t.mutation(api.families.start, { names }))).code).toBe(code);
  });
});

describe("a one-time invite", () => {
  test("says who it is for and who sent it, and nothing else about the Family", async () => {
    const t = newBackend();
    const invites = await startFamily(t);

    expect(await t.query(api.families.view, { secret: invites.Ben! })).toEqual({
      kind: "invite",
      name: "Ben",
      starterName: "Ana",
    });
  });

  test("becomes a personal link that the starter never had", async () => {
    const t = newBackend();
    const invites = await startFamily(t);

    const { secret } = await t.mutation(api.families.join, { secret: invites.Ben! });

    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Object.values(invites)).not.toContain(secret);
    const you = (await openFamily(t, secret)).siblings.filter((sibling) => sibling.isYou);
    expect(you.map((sibling) => sibling.name)).toEqual(["Ben"]);
  });

  test("works only once", async () => {
    const t = newBackend();
    const invites = await startFamily(t);
    const { secret } = await t.mutation(api.families.join, { secret: invites.Ben! });

    expect(await t.query(api.families.view, { secret: invites.Ben! })).toBeNull();
    const again = t.mutation(api.families.join, { secret: invites.Ben! });
    expect((await refusal(again)).code).toBe("link_not_found");
    expect((await openFamily(t, secret)).kind).toBe("family");
  });

  test("cannot be used to act before it is accepted", async () => {
    const t = newBackend();
    const invites = await startFamily(t);

    const attempt = t.mutation(api.families.replaceLink, {
      secret: invites.Ben!,
      siblingId: await siblingId(t, invites.Ana!, "Cleo"),
    });

    expect((await refusal(attempt)).code).toBe("link_not_found");
  });

  test("is not what a personal link is: joining with one is refused", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);

    const attempt = t.mutation(api.families.join, { secret: secrets.Ben! });

    expect((await refusal(attempt)).code).toBe("link_not_found");
    expect((await openFamily(t, secrets.Ben!)).kind).toBe("family");
  });
});

describe("opening a personal link", () => {
  test("identifies exactly one Sibling, every time it is opened", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);

    for (const name of NAMES) {
      const first = await openFamily(t, secrets[name]!);
      const again = await openFamily(t, secrets[name]!);

      expect(first.siblings.filter((sibling) => sibling.isYou).map((s) => s.name)).toEqual([name]);
      expect(again).toEqual(first);
    }
  });

  test("shows everyone who has joined and who is awaited", async () => {
    const t = newBackend();
    const invites = await startFamily(t);
    const ben = await t.mutation(api.families.join, { secret: invites.Ben! });

    for (const secret of [invites.Ana!, ben.secret]) {
      const family = await openFamily(t, secret);
      expect(
        family.siblings.map(({ name, isStarter, hasJoined }) => [name, isStarter, hasJoined]),
      ).toEqual([
        ["Ana", true, true],
        ["Ben", false, true],
        ["Cleo", false, false],
      ]);
    }
  });

  test("keeps Families apart", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);
    await joinedFamily(t, ["Xan", "Yui"]);

    const family = await openFamily(t, secrets.Ben!);

    expect(family.siblings.map((sibling) => sibling.name)).toEqual(NAMES);
  });

  test.each([
    { kind: "unknown", secret: "A".repeat(43) },
    { kind: "empty", secret: "" },
    { kind: "far too long", secret: "A".repeat(100_000) },
  ])("reveals nothing for an $kind link", async ({ secret }) => {
    const t = newBackend();
    await startFamily(t);

    expect(await t.query(api.families.view, { secret })).toBeNull();
    expect((await refusal(t.mutation(api.families.join, { secret }))).code).toBe("link_not_found");
  });
});

describe("replacing a link", () => {
  test("stops the old one, sends a new invite and tells the whole Family", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);

    const replaced = await t.mutation(api.families.replaceLink, {
      secret: secrets.Ana!,
      siblingId: await siblingId(t, secrets.Ana!, "Ben"),
    });

    expect(await t.query(api.families.view, { secret: secrets.Ben! })).toBeNull();
    expect(await t.query(api.families.view, { secret: replaced.secret })).toMatchObject({
      kind: "invite",
      name: "Ben",
    });
    const ben = (await openFamily(t, secrets.Cleo!)).siblings[1];
    expect(ben).toMatchObject({ name: "Ben", hasJoined: false, wasReplacedAfterJoining: true });
  });

  test("keeps telling the Family after the new invite is accepted", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);
    const replaced = await t.mutation(api.families.replaceLink, {
      secret: secrets.Ana!,
      siblingId: await siblingId(t, secrets.Ana!, "Ben"),
    });

    await t.mutation(api.families.join, { secret: replaced.secret });

    const ben = (await openFamily(t, secrets.Cleo!)).siblings[1];
    expect(ben).toMatchObject({ hasJoined: true, wasReplacedAfterJoining: true });
  });

  test("raises no alarm when an unopened invite is simply sent again", async () => {
    const t = newBackend();
    const invites = await startFamily(t);

    await t.mutation(api.families.replaceLink, {
      secret: invites.Ana!,
      siblingId: await siblingId(t, invites.Ana!, "Ben"),
    });

    expect(await t.query(api.families.view, { secret: invites.Ben! })).toBeNull();
    const family = await openFamily(t, invites.Ana!);
    expect(family.siblings.some((sibling) => sibling.wasReplacedAfterJoining)).toBe(false);
  });

  test("gives the starter a new personal link without losing their place", async () => {
    const t = newBackend();
    const secrets = await startFamily(t);

    const replaced = await t.mutation(api.families.replaceLink, {
      secret: secrets.Ana!,
      siblingId: await siblingId(t, secrets.Ana!, "Ana"),
    });

    expect(await t.query(api.families.view, { secret: secrets.Ana! })).toBeNull();
    expect((await openFamily(t, replaced.secret)).siblings[0]).toMatchObject({
      isYou: true,
      isStarter: true,
      hasJoined: true,
      wasReplacedAfterJoining: false,
    });
  });

  test("is refused to anyone but the starter", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);

    const attempt = t.mutation(api.families.replaceLink, {
      secret: secrets.Ben!,
      siblingId: await siblingId(t, secrets.Ben!, "Cleo"),
    });

    expect((await refusal(attempt)).code).toBe("starter_only");
    expect((await openFamily(t, secrets.Cleo!)).kind).toBe("family");
  });

  test("cannot reach a Sibling in another Family", async () => {
    const t = newBackend();
    const ours = await joinedFamily(t);
    const theirs = await joinedFamily(t, ["Xan", "Yui"]);

    const attempt = t.mutation(api.families.replaceLink, {
      secret: ours.Ana!,
      siblingId: await siblingId(t, theirs.Xan!, "Yui"),
    });

    expect((await refusal(attempt)).code).toBe("sibling_not_found");
    expect((await openFamily(t, theirs.Yui!)).kind).toBe("family");
  });
});

describe("keeping secrets", () => {
  test("stores only a hash, and never sends a secret or hash back when viewing", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);

    const stored = await t.run(async (ctx) => ({
      families: await ctx.db.query("families").collect(),
      siblings: await ctx.db.query("siblings").collect(),
    }));
    const seen = JSON.stringify(await t.query(api.families.view, { secret: secrets.Ben! }));

    for (const secret of Object.values(secrets)) {
      expect(JSON.stringify(stored)).not.toContain(secret);
      expect(seen).not.toContain(secret);
    }
    for (const { linkHash } of stored.siblings) {
      expect(linkHash).toMatch(/^[0-9a-f]{64}$/);
      expect(seen).not.toContain(linkHash);
    }
  });

  test("writes nothing to the logs and leaves secrets out of errors", async () => {
    const logs = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    );
    const t = newBackend();
    const secrets = await joinedFamily(t);
    const wrong = "B".repeat(43);

    const error = await refusal(t.mutation(api.families.join, { secret: wrong }));

    expect(JSON.stringify(error)).not.toContain(wrong);
    const logged = JSON.stringify(logs.flatMap((log) => log.mock.calls));
    for (const secret of [...Object.values(secrets), wrong]) expect(logged).not.toContain(secret);
  });
});
