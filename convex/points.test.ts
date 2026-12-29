import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import {
  addObject,
  type Backend,
  choosingFamily,
  everythingSeen,
  fillTable,
  joinedFamily,
  jpeg,
  newBackend,
  OBJECT_NAMES,
  on,
  openFamily,
  publicQueries,
  refusal,
  type Secrets,
  siblingId,
  startFamily,
} from "./testkit.helpers";

async function mine(t: Backend, secret: string) {
  return await t.query(api.points.mine, { secret });
}

async function hasSealed(t: Backend, secret: string, name: string) {
  return (await openFamily(t, secret)).siblings.find((sibling) => sibling.name === name)!.hasSealed;
}

const GOOD = { Clock: 50, Piano: 30, Ring: 20 };

describe("opening the Points", () => {
  test("moves the whole Family on to choosing", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);
    await fillTable(t, secrets.Ana!);
    expect((await openFamily(t, secrets.Ben!)).state).toBe("gathering");

    await t.mutation(api.points.open, { secret: secrets.Ana! });

    expect((await openFamily(t, secrets.Ben!)).state).toBe("choosing");
  });

  test("is only for the starter", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);
    await fillTable(t, secrets.Ana!);

    const { code } = await refusal(t.mutation(api.points.open, { secret: secrets.Ben! }));

    expect(code).toBe("starter_only");
    expect((await openFamily(t, secrets.Ana!)).state).toBe("gathering");
  });

  test("needs at least as many Objects as Siblings", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);
    await addObject(t, secrets.Ana!, "Clock");
    await addObject(t, secrets.Ana!, "Piano");

    const { code, message } = await refusal(t.mutation(api.points.open, { secret: secrets.Ana! }));
    expect(code).toBe("too_few_objects");
    expect(message).toMatch(/3/);

    await addObject(t, secrets.Ana!, "Ring");
    await t.mutation(api.points.open, { secret: secrets.Ana! });
    expect((await openFamily(t, secrets.Ana!)).state).toBe("choosing");
  });

  test("changes nothing when tapped twice", async () => {
    const { t, secrets, ids } = await choosingFamily();
    await t.mutation(api.points.save, { secret: secrets.Ben!, points: on(ids, { Clock: 10 }) });

    await t.mutation(api.points.open, { secret: secrets.Ana! });

    expect((await mine(t, secrets.Ben!))!.points).toEqual(on(ids, { Clock: 10 }));
  });

  test("fixes the Objects: none can be added, edited or removed", async () => {
    const { t, secrets, ids } = await choosingFamily();
    const secret = secrets.Ana!;
    const words = { name: "Other", description: "" };

    const attempts = [
      t.mutation(api.objects.add, { secret, ...words, photo: jpeg() }),
      t.mutation(api.objects.edit, { secret, objectId: ids.Clock, ...words }),
      t.mutation(api.objects.remove, { secret, objectId: ids.Clock }),
    ];

    for (const attempt of attempts) expect((await refusal(attempt)).code).toBe("objects_fixed");
    const names = (await t.query(api.objects.list, { secret }))!.map((object) => object.name);
    expect(names).toEqual([...OBJECT_NAMES]);
  });

  test("still lets someone accept their invite and choose", async () => {
    const t = newBackend();
    const secrets = await startFamily(t);
    const ids = await fillTable(t, secrets.Ana!);
    await t.mutation(api.points.open, { secret: secrets.Ana! });

    const { secret } = await t.mutation(api.families.join, { secret: secrets.Ben! });
    await t.mutation(api.points.seal, { secret, points: on(ids, GOOD) });

    expect(await hasSealed(t, secrets.Ana!, "Ben")).toBe(true);
  });
});

describe("spreading Points", () => {
  test("keeps unfinished Points for the next visit", async () => {
    const { t, secrets, ids } = await choosingFamily();
    expect(await mine(t, secrets.Ben!)).toEqual({ points: {}, isSealed: false });

    await t.mutation(api.points.save, { secret: secrets.Ben!, points: on(ids, { Clock: 40 }) });
    await t.mutation(api.points.save, {
      secret: secrets.Ben!,
      points: on(ids, { Clock: 0, Piano: 15 }),
    });

    expect(await mine(t, secrets.Ben!)).toEqual({
      points: on(ids, { Piano: 15 }),
      isSealed: false,
    });
    expect(await hasSealed(t, secrets.Ana!, "Ben")).toBe(false);
  });

  test("is refused before the Points are open", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);
    const ids = await fillTable(t, secrets.Ana!);
    const args = { secret: secrets.Ana!, points: on(ids, GOOD) };

    expect((await refusal(t.mutation(api.points.save, args))).code).toBe("points_not_open");
    expect((await refusal(t.mutation(api.points.seal, args))).code).toBe("points_not_open");
  });

  test.each([
    { problem: "part of a Point", points: { Clock: 1.5 }, code: "points_not_whole" },
    { problem: "less than none", points: { Clock: -1 }, code: "points_not_whole" },
    { problem: "not a number", points: { Clock: Number.NaN }, code: "points_not_whole" },
    { problem: "over 50 on one Object", points: { Clock: 51 }, code: "points_too_many_on_one" },
    {
      problem: "over 100 in all",
      points: { Clock: 50, Piano: 50, Ring: 1 },
      code: "points_over_total",
    },
  ])("is refused for $problem", async ({ points, code }) => {
    const { t, secrets, ids } = await choosingFamily();
    const args = { secret: secrets.Ben!, points: on(ids, points) };

    expect((await refusal(t.mutation(api.points.save, args))).code).toBe(code);
    expect((await refusal(t.mutation(api.points.seal, args))).code).toBe(code);
    expect((await mine(t, secrets.Ben!))!.points).toEqual({});
  });

  test("is refused on another Family's Object", async () => {
    const { t, secrets } = await choosingFamily();
    const others = await joinedFamily(t, ["Dan", "Eve"]);
    const foreign = await addObject(t, others.Dan!, "Vase");
    const args = { secret: secrets.Ben!, points: { [foreign]: 10 } };

    expect((await refusal(t.mutation(api.points.save, args))).code).toBe("object_not_found");
    expect((await refusal(t.mutation(api.points.seal, args))).code).toBe("object_not_found");
  });

  test("needs a working personal link", async () => {
    const { t, ids } = await choosingFamily();
    const invites = await startFamily(t);
    for (const secret of [invites.Ben!, "nonsense"]) {
      const args = { secret, points: on(ids, GOOD) };
      expect(await mine(t, secret)).toBeNull();
      expect((await refusal(t.mutation(api.points.save, args))).code).toBe("link_not_found");
      expect((await refusal(t.mutation(api.points.seal, args))).code).toBe("link_not_found");
      expect((await refusal(t.mutation(api.points.open, { secret }))).code).toBe("link_not_found");
    }
  });
});

describe("sealing Points", () => {
  test("commits exactly the Points on screen, and everyone sees only that it happened", async () => {
    const { t, secrets, ids } = await choosingFamily();
    await t.mutation(api.points.save, { secret: secrets.Ben!, points: on(ids, { Lamp: 5 }) });

    await t.mutation(api.points.seal, { secret: secrets.Ben!, points: on(ids, GOOD) });

    expect(await mine(t, secrets.Ben!)).toEqual({ points: on(ids, GOOD), isSealed: true });
    expect(await hasSealed(t, secrets.Ana!, "Ben")).toBe(true);
    expect(await hasSealed(t, secrets.Ana!, "Cleo")).toBe(false);
  });

  test.each([
    { problem: "Points are left", points: { Clock: 50, Piano: 30, Ring: 19 }, code: "points_left" },
    { problem: "there are too few Objects", points: { Clock: 50, Piano: 50 }, code: "points_too_narrow" },
    { problem: "zeros pad out the Objects", points: { Clock: 50, Piano: 50, Ring: 0 }, code: "points_too_narrow" },
  ])("is refused with a reason when $problem", async ({ points, code }) => {
    const { t, secrets, ids } = await choosingFamily();
    const attempt = t.mutation(api.points.seal, { secret: secrets.Ben!, points: on(ids, points) });

    const refused = await refusal(attempt);

    expect(refused.code).toBe(code);
    expect(refused.message).toMatch(/\d/);
    expect(await hasSealed(t, secrets.Ana!, "Ben")).toBe(false);
  });

  test("needs only two Objects in a Family of two", async () => {
    const { t, secrets, ids } = await choosingFamily(["Ana", "Ben"]);
    const points = on(ids, { Clock: 50, Piano: 50 });
    await t.mutation(api.points.seal, { secret: secrets.Ben!, points });
    expect(await hasSealed(t, secrets.Ana!, "Ben")).toBe(true);
  });

  test("cannot be undone or changed", async () => {
    const { t, secrets, ids } = await choosingFamily();
    const secret = secrets.Ben!;
    await t.mutation(api.points.seal, { secret, points: on(ids, GOOD) });
    const other = on(ids, { Lamp: 50, Piano: 30, Ring: 20 });

    const save = refusal(t.mutation(api.points.save, { secret, points: other }));
    const seal = refusal(t.mutation(api.points.seal, { secret, points: other }));

    expect((await save).code).toBe("already_sealed");
    expect((await seal).code).toBe("already_sealed");
    expect(await mine(t, secret)).toEqual({ points: on(ids, GOOD), isSealed: true });
  });
});

describe("replacing a link", () => {
  async function sealedBen() {
    const family = await choosingFamily();
    const { t, secrets, ids } = family;
    await t.mutation(api.points.seal, { secret: secrets.Ben!, points: on(ids, GOOD) });
    return family;
  }

  async function replace({ t, secrets }: { t: Backend; secrets: Secrets }, name: string) {
    const id = await siblingId(t, secrets.Ana!, name);
    return await t.mutation(api.families.replaceLink, { secret: secrets.Ana!, siblingId: id });
  }

  test("erases and unseals the Points, so the new link never shows them", async () => {
    const family = await sealedBen();
    const { t, secrets, ids } = family;

    const invite = await replace(family, "Ben");

    expect(await t.run((ctx) => ctx.db.query("points").collect())).toEqual([]);
    expect(await hasSealed(t, secrets.Ana!, "Ben")).toBe(false);
    expect(await mine(t, invite.secret)).toBeNull();
    const { secret } = await t.mutation(api.families.join, { secret: invite.secret });
    expect(await mine(t, secret)).toEqual({ points: {}, isSealed: false });
    await t.mutation(api.points.seal, { secret, points: on(ids, GOOD) });
    expect(await hasSealed(t, secrets.Ana!, "Ben")).toBe(true);
  });

  test("erases unfinished Points too, and nobody else's", async () => {
    const family = await sealedBen();
    const { t, secrets, ids } = family;
    await t.mutation(api.points.save, { secret: secrets.Cleo!, points: on(ids, { Clock: 9 }) });

    await replace(family, "Cleo");

    const left = await t.run((ctx) => ctx.db.query("points").collect());
    expect(left.map(({ points }) => points)).toEqual([on(ids, GOOD)]);
    expect(await hasSealed(t, secrets.Ana!, "Ben")).toBe(true);
  });

  test("keeps the starter's own Points when they replace their own link", async () => {
    const family = await choosingFamily();
    const { t, secrets, ids } = family;
    await t.mutation(api.points.seal, { secret: secrets.Ana!, points: on(ids, GOOD) });

    const { secret } = await replace(family, "Ana");

    expect(await mine(t, secret)).toEqual({ points: on(ids, GOOD), isSealed: true });
  });
});

describe("keeping Points private", () => {
  test("finds every public query", async () => {
    expect(await publicQueries()).toEqual([
      "families:view",
      "objects:list",
      "points:mine",
      "proposals:current",
      "proposals:ownCheck",
      "stories:list",
    ]);
  });

  test("shows others nothing that changes with someone's unfinished Points", async () => {
    const { t, secrets, ids } = await choosingFamily();
    const before = await everythingSeen(t, secrets.Ben!);

    await t.mutation(api.points.save, { secret: secrets.Ana!, points: on(ids, { Clock: 37 }) });

    expect(await everythingSeen(t, secrets.Ben!)).toEqual(before);
  });

  // Ana is the starter, who can do the most.
  test.each([
    { owner: "Ana", other: "Ben" },
    { owner: "Ben", other: "Ana" },
  ])("tells $other the same, whatever $owner sealed", async ({ owner, other }) => {
    const { t, secrets, ids } = await choosingFamily();
    await t.mutation(api.points.seal, {
      secret: secrets[owner]!,
      points: on(ids, { Clock: 37, Piano: 41, Ring: 22 }),
    });
    const before = await everythingSeen(t, secrets[other]!);
    const ownBefore = await everythingSeen(t, secrets[owner]!);

    await t.run(async (ctx) => {
      const [stored] = await ctx.db.query("points").collect();
      await ctx.db.patch("points", stored!._id, { points: on(ids, GOOD) });
    });

    expect(await everythingSeen(t, secrets[other]!)).toEqual(before);
    // Proves the comparison above can fail: the owner's own answer did change.
    expect(await everythingSeen(t, secrets[owner]!)).not.toEqual(ownBefore);
  });
});
