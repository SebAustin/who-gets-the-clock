import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import {
  type Backend,
  choosingFamily,
  everythingSeen,
  fillTable,
  joinedFamily,
  newBackend,
  type ObjectIds,
  on,
  openFamily,
  refusal,
  type Secrets,
  siblingId,
} from "./testkit.helpers";

type Kept = Parameters<typeof on>[1];

/** Everyone wants something different, and nobody wants the lamp. */
const EASY = {
  Ana: { Clock: 50, Piano: 30, Ring: 20 },
  Ben: { Clock: 30, Piano: 50, Ring: 20 },
  Cleo: { Clock: 25, Piano: 25, Ring: 50 },
};

/** Cleo gets the ring, worth 30 to her, but would rather have Ana's clock and piano, worth 45. */
const ONE_GAP = {
  Ana: { Clock: 25, Piano: 30, Ring: 35, Lamp: 10 },
  Ben: { Clock: 30, Piano: 10, Ring: 20, Lamp: 40 },
  Cleo: { Clock: 20, Piano: 25, Ring: 30, Lamp: 25 },
};

/** Ben would rather have the piano, and Cleo the clock. */
const TWO_GAPS = {
  Ana: { Clock: 40, Piano: 20, Ring: 30, Lamp: 10 },
  Ben: { Clock: 15, Piano: 45, Ring: 5, Lamp: 35 },
  Cleo: { Clock: 25, Piano: 40, Ring: 25, Lamp: 10 },
};

async function seal(t: Backend, secrets: Secrets, ids: ObjectIds, name: string, points: Kept) {
  await t.mutation(api.points.seal, { secret: secrets[name]!, points: on(ids, points) });
}

async function sealedFamily(choices: Record<string, Kept> = EASY) {
  const family = await choosingFamily(Object.keys(choices));
  for (const [name, points] of Object.entries(choices)) {
    await seal(family.t, family.secrets, family.ids, name, points);
  }
  return family;
}

async function waitForReveal(t: Backend) {
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

async function proposal(t: Backend, secret: string) {
  return await t.query(api.proposals.current, { secret });
}

async function ownCheck(t: Backend, secret: string) {
  return await t.query(api.proposals.ownCheck, { secret });
}

async function revealedFamily(choices: Record<string, Kept>) {
  const family = await sealedFamily(choices);
  await waitForReveal(family.t);
  return family;
}

async function stored(t: Backend) {
  return await t.run((ctx) => ctx.db.query("proposals").collect());
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("sealing the last Points", () => {
  test("starts the countdown in the same step", async () => {
    const { t, secrets, ids } = await choosingFamily();
    await seal(t, secrets, ids, "Ana", EASY.Ana);
    await seal(t, secrets, ids, "Ben", EASY.Ben);
    expect((await openFamily(t, secrets.Ana!)).state).toBe("choosing");
    expect(await stored(t)).toEqual([]);

    await seal(t, secrets, ids, "Cleo", EASY.Cleo);

    expect((await openFamily(t, secrets.Ana!)).state).toBe("revealing");
    expect(await stored(t)).toHaveLength(1);
  });

  test("waits for someone who hasn't joined", async () => {
    const t = newBackend();
    const { Ana, Ben } = await joinedFamily(t, ["Ana", "Ben"]);
    const ids = await fillTable(t, Ana!);
    await t.mutation(api.points.open, { secret: Ana! });
    const id = await siblingId(t, Ana!, "Ben");
    await seal(t, { Ben: Ben! }, ids, "Ben", EASY.Ben);
    await t.mutation(api.families.replaceLink, { secret: Ana!, siblingId: id });

    await seal(t, { Ana: Ana! }, ids, "Ana", EASY.Ana);

    expect((await openFamily(t, Ana!)).state).toBe("choosing");
  });

  test("makes exactly one Proposal when two Siblings seal at the same instant", async () => {
    const { t, secrets, ids } = await choosingFamily();
    await seal(t, secrets, ids, "Ana", EASY.Ana);

    // convex-test runs these one after the other. The real guarantee is Convex's: mutations that
    // read what another wrote run again. Tried on a local server with four seals at once.
    await Promise.all([
      seal(t, secrets, ids, "Ben", EASY.Ben),
      seal(t, secrets, ids, "Cleo", EASY.Cleo),
    ]);
    await waitForReveal(t);

    expect(await stored(t)).toHaveLength(1);
    expect((await openFamily(t, secrets.Ana!)).state).toBe("proposed");
  });

  test("fixes everyone's Points", async () => {
    const { t, secrets, ids } = await sealedFamily();
    const args = { secret: secrets.Ben!, points: on(ids, EASY.Ana) };
    expect((await refusal(t.mutation(api.points.seal, args))).code).toBe("points_not_open");
    await waitForReveal(t);
    expect((await refusal(t.mutation(api.points.save, args))).code).toBe("points_not_open");
  });
});

describe("before the Reveal", () => {
  test("no query gives away any part of the Proposal", async () => {
    const { t, secrets } = await sealedFamily();
    const before = await Promise.all(Object.values(secrets).map((s) => everythingSeen(t, s)));
    expect(before.map((seen) => seen["proposals:current"])).toEqual([null, null, null]);

    await t.run(async (ctx) => {
      const [kept] = await ctx.db.query("proposals").collect();
      await ctx.db.patch("proposals", kept!._id, {
        shares: kept!.shares.map((share) => ({ ...share, objectIds: [] })),
        unchosenObjectIds: [],
        wasTieBroken: !kept!.wasTieBroken,
      });
    });

    const after = await Promise.all(Object.values(secrets).map((s) => everythingSeen(t, s)));
    expect(after).toEqual(before);
  });

  test("lasts five seconds by the server's clock", async () => {
    const { t, secrets } = await sealedFamily();
    vi.advanceTimersByTime(4_900);
    await t.finishInProgressScheduledFunctions();
    expect((await openFamily(t, secrets.Ana!)).state).toBe("revealing");

    vi.advanceTimersByTime(200);
    await t.finishInProgressScheduledFunctions();
    expect((await openFamily(t, secrets.Ana!)).state).toBe("proposed");
  });
});

describe("the Proposal", () => {
  test("is the same for everyone, apart from which Share is theirs", async () => {
    const { t, secrets, ids } = await sealedFamily();
    await waitForReveal(t);

    const seen = await proposal(t, secrets.Ben!);

    expect(seen).toEqual({
      shares: [
        { siblingId: expect.any(String), name: "Ana", isYou: false, objectIds: [ids.Clock] },
        { siblingId: expect.any(String), name: "Ben", isYou: true, objectIds: [ids.Piano] },
        { siblingId: expect.any(String), name: "Cleo", isYou: false, objectIds: [ids.Ring] },
      ],
      unchosenObjectIds: [ids.Lamp],
      wasTieBroken: false,
      gapObjectIds: [],
    });
    const anas = (await proposal(t, secrets.Ana!))!;
    const withoutYou = (from: typeof anas) => from.shares.map(({ isYou: _, ...share }) => share);
    expect(withoutYou(anas)).toEqual(withoutYou(seen!));
  });

  test("says when a coin flip settled equal splits, and keeps the seed", async () => {
    const same = { Clock: 50, Piano: 50 };
    const { t, secrets } = await sealedFamily({ Ana: same, Ben: same });
    await waitForReveal(t);

    expect((await proposal(t, secrets.Ana!))!.wasTieBroken).toBe(true);
    const [kept] = await stored(t);
    expect(Number.isInteger(kept!.seed)).toBe(true);
  });

  test("stores nothing that only one Sibling may know", async () => {
    const { t } = await sealedFamily();
    const [kept] = await stored(t);
    expect(Object.keys(kept!).filter((key) => !key.startsWith("_")).sort()).toEqual([
      "familyId",
      "gapObjectIds",
      "seed",
      "shares",
      "unchosenObjectIds",
      "wasTieBroken",
    ]);
  });

  test("is not shown to a link that opens nothing, or to another Family", async () => {
    const { t, secrets } = await sealedFamily();
    await waitForReveal(t);
    const others = await joinedFamily(t, ["Dan", "Eve"]);
    expect(await proposal(t, "nonsense")).toBeNull();
    expect(await proposal(t, others.Dan!)).toBeNull();
    expect(await proposal(t, secrets.Ana!)).not.toBeNull();
  });
});

describe("checking the Proposal", () => {
  test("scores every Share with the caller's own Points", async () => {
    const { t, secrets } = await revealedFamily(EASY);
    const pointsSeen = async (name: string) =>
      (await ownCheck(t, secrets[name]!))!.scores.map(({ points }) => points);

    expect(await pointsSeen("Ana")).toEqual([50, 30, 20]);
    expect(await pointsSeen("Ben")).toEqual([30, 50, 20]);
    expect(await pointsSeen("Cleo")).toEqual([25, 25, 50]);
    const shares = (await proposal(t, secrets.Ana!))!.shares;
    expect((await ownCheck(t, secrets.Ana!))!.scores.map(({ siblingId: id }) => id)).toEqual(
      shares.map(({ siblingId: id }) => id),
    );
  });

  test("is not there before the Reveal, or for a link that opens nothing", async () => {
    const { t, secrets } = await sealedFamily();
    expect(await ownCheck(t, secrets.Ana!)).toBeNull();
    await waitForReveal(t);
    expect(await ownCheck(t, secrets.Ana!)).not.toBeNull();
    expect(await ownCheck(t, "nonsense")).toBeNull();
  });

  test("names the Object behind a Gap to everyone, and whose it is only to them", async () => {
    const { t, secrets, ids } = await revealedFamily(ONE_GAP);

    const seen = await Promise.all(Object.values(secrets).map((secret) => proposal(t, secret)));
    expect(seen.map((one) => one!.gapObjectIds)).toEqual([[ids.Piano], [ids.Piano], [ids.Piano]]);

    expect((await ownCheck(t, secrets.Ana!))!.gapObjectId).toBeNull();
    expect((await ownCheck(t, secrets.Ben!))!.gapObjectId).toBeNull();
    const cleos = (await ownCheck(t, secrets.Cleo!))!;
    expect(cleos.gapObjectId).toBe(ids.Piano);
    expect(cleos.scores.map(({ points }) => points)).toEqual([45, 25, 30]);
  });

  test("lists Gap Objects in table order, because the order of Siblings would name them", async () => {
    const { t, secrets, ids } = await revealedFamily(TWO_GAPS);
    expect((await ownCheck(t, secrets.Ben!))!.gapObjectId).toBe(ids.Piano);
    expect((await ownCheck(t, secrets.Cleo!))!.gapObjectId).toBe(ids.Clock);
    expect((await proposal(t, secrets.Ana!))!.gapObjectIds).toEqual([ids.Clock, ids.Piano]);
  });

  test("names an Object once, even when two Siblings want it", async () => {
    const same = { Clock: 50, Piano: 25, Ring: 25 };
    const { t, secrets, ids } = await revealedFamily({ Ana: same, Ben: same, Cleo: same });
    expect((await proposal(t, secrets.Ana!))!.gapObjectIds).toEqual([ids.Clock]);
  });

  test.each([
    { owner: "Cleo", others: ["Ana", "Ben"] },
    { owner: "Ana", others: ["Ben", "Cleo"] },
  ])("tells the others nothing that changes with $owner's Points", async ({ owner, others }) => {
    const { t, secrets, ids } = await revealedFamily(ONE_GAP);
    const ownerId = await siblingId(t, secrets.Ana!, owner);
    const all = () => Promise.all(others.map((name) => everythingSeen(t, secrets[name]!)));
    const before = await all();
    const ownBefore = await ownCheck(t, secrets[owner]!);

    await t.run(async (ctx) => {
      const rows = await ctx.db.query("points").collect();
      const kept = rows.find((row) => row.siblingId === ownerId)!;
      await ctx.db.patch("points", kept._id, { points: on(ids, { Piano: 50, Lamp: 50 }) });
    });

    expect(await all()).toEqual(before);
    expect(await ownCheck(t, secrets[owner]!)).not.toEqual(ownBefore);
  });

  test("never sends the seed", async () => {
    const { t, secrets } = await revealedFamily(ONE_GAP);
    const [kept] = await stored(t);
    const everything = JSON.stringify(await everythingSeen(t, secrets.Ana!));
    expect(everything).not.toContain(String(kept!.seed));
    expect(everything).not.toContain("seed");
  });

  test("replacing a link erases the scores but changes no answer about Gaps", async () => {
    const { t, secrets } = await revealedFamily(ONE_GAP);
    const answers = () =>
      Promise.all([
        proposal(t, secrets.Ana!),
        proposal(t, secrets.Ben!),
        ownCheck(t, secrets.Ana!),
        ownCheck(t, secrets.Ben!),
      ]);
    const before = await answers();

    const { secret: invite } = await t.mutation(api.families.replaceLink, {
      secret: secrets.Ana!,
      siblingId: await siblingId(t, secrets.Ana!, "Cleo"),
    });
    expect(await answers()).toEqual(before);
    expect(await ownCheck(t, invite)).toBeNull();

    const { secret } = await t.mutation(api.families.join, { secret: invite });
    expect(await answers()).toEqual(before);
    expect(await ownCheck(t, secret)).toBeNull();
    expect((await proposal(t, secret))!.gapObjectIds).toHaveLength(1);
  });

  test("says nothing about Gaps for a Proposal made before they were kept", async () => {
    const { t, secrets } = await revealedFamily(ONE_GAP);
    await t.run(async (ctx) => {
      const [kept] = await ctx.db.query("proposals").collect();
      await ctx.db.patch("proposals", kept!._id, { gapObjectIds: undefined });
    });
    expect((await proposal(t, secrets.Ana!))!.gapObjectIds).toBeNull();
  });
});

describe("replacing a link after the split", () => {
  test.each([{ when: "during the countdown" }, { when: "after the Reveal" }])(
    "$when leaves the Proposal standing and erases the Points",
    async ({ when }) => {
      const { t, secrets } = await sealedFamily();
      if (when === "after the Reveal") await waitForReveal(t);
      const [before] = await stored(t);

      const { secret: invite } = await t.mutation(api.families.replaceLink, {
        secret: secrets.Ana!,
        siblingId: await siblingId(t, secrets.Ana!, "Ben"),
      });
      await waitForReveal(t);

      expect(await proposal(t, secrets.Ben!)).toBeNull();
      expect(await proposal(t, invite)).toBeNull();
      const { secret } = await t.mutation(api.families.join, { secret: invite });
      expect(await stored(t)).toEqual([before]);
      expect((await proposal(t, secret))!.shares).toHaveLength(3);
      expect(await t.query(api.points.mine, { secret })).toEqual({ points: {}, isSealed: false });
    },
  );
});
