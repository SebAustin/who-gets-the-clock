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
