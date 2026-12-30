import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { LIMITS, rateLimiter } from "./lib/rateLimits";
import { problemSealing } from "./lib/points";
import { SAMPLES, type SampleKind } from "./lib/samples";
import {
  addObject,
  type Backend,
  everythingSeen,
  newBackend,
  openFamily,
  refusal,
  startFamily,
  waitForReveal,
} from "./testkit.helpers";

const DAY_MS = 24 * 60 * 60 * 1000;
const KINDS: SampleKind[] = ["different", "contested"];

async function startSample(t: Backend, kind: SampleKind = "different") {
  const seats = await t.mutation(api.samples.start, { kind });
  return Object.fromEntries(seats.map(({ name, secret }) => [name, secret]));
}

/** Seals these Points as Ana, in table order, and waits for the Reveal. */
async function sealAsAna(t: Backend, secret: string, given: readonly number[]) {
  const objects = (await t.query(api.objects.list, { secret }))!;
  const points = Object.fromEntries(
    objects.map(({ id }, i) => [id, given[i] ?? 0]),
  ) as Record<Id<"objects">, number>;
  await t.mutation(api.points.seal, { secret, points });
  await waitForAtMost(t, 6_000);
}

/** Unlike `waitForReveal`, doesn't run on until the sample has expired. */
async function waitForAtMost(t: Backend, ms: number) {
  vi.advanceTimersByTime(ms);
  await t.finishInProgressScheduledFunctions();
}

async function rowsLeft(t: Backend) {
  return await t.run(async (ctx) => {
    const tables = ["families", "siblings", "objects", "stories", "points", "proposals"] as const;
    const counts = await Promise.all(
      tables.map(async (table) => (await ctx.db.query(table).collect()).length),
    );
    return counts.reduce((sum, count) => sum + count, 0);
  });
}

async function filesKept(t: Backend) {
  return (await t.run((ctx) => ctx.db.system.query("_storage").collect())).length;
}

/** The start of a WebM recording is all that the server looks at. */
function recording(): ArrayBuffer {
  const bytes = new Uint8Array(64);
  bytes.set([0x1a, 0x45, 0xdf, 0xa3]);
  return bytes.buffer;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("starting a sample", () => {
  test.each(KINDS)("gives a visitor Ana's place, with the others Sealed (%s)", async (kind) => {
    const t = newBackend();
    const { Ana } = await startSample(t, kind);
    const family = await openFamily(t, Ana!);
    expect(family).toMatchObject({ state: "choosing", isSample: true });
    expect(family.siblings).toMatchObject([
      { name: "Ana", isYou: true, isStarter: true, hasJoined: true, hasSealed: false },
      { name: "Ben", hasJoined: true, hasSealed: true },
      { name: "Cleo", hasJoined: true, hasSealed: true },
    ]);
    const objects = (await t.query(api.objects.list, { secret: Ana! }))!;
    expect(objects.length).toBeGreaterThanOrEqual(5);
    expect(objects.every(({ description }) => description.length > 0)).toBe(true);
    const stories = (await t.query(api.stories.list, { secret: Ana! }))!;
    expect(stories.length).toBeGreaterThanOrEqual(2);
    expect(stories.every(({ isYours }) => !isYours)).toBe(true);
  });

  test("says which one is contested, and never says so of a real Family", async () => {
    const t = newBackend();
    const contested = async (secret: string) => (await openFamily(t, secret)).isContested;
    expect(await contested((await startSample(t, "contested")).Ana!)).toBe(true);
    expect(await contested((await startSample(t, "different")).Ana!)).toBe(false);
    const { Ana } = await startFamily(t, ["Ana", "Ben"]);
    expect(await contested(Ana!)).toBe(false);
  });

  test("opens every seat, each with only its own Points", async () => {
    const t = newBackend();
    const seats = await startSample(t);
    const seen = await Promise.all(
      Object.values(seats).map((secret) => t.query(api.points.mine, { secret })),
    );
    expect(seen.map((mine) => mine!.isSealed)).toEqual([false, true, true]);
    expect(seen[0]!.points).toEqual({});
    expect(seen[1]!.points).not.toEqual(seen[2]!.points);

    const before = await everythingSeen(t, seats.Ana!);
    await t.run(async (ctx) => {
      for (const { _id } of await ctx.db.query("points").collect()) {
        await ctx.db.patch("points", _id, { points: {} });
      }
    });
    expect(await everythingSeen(t, seats.Ana!)).toEqual(before);
  });

  test("gives each visitor their own copy, but keeps the pictures only once", async () => {
    const t = newBackend();
    const first = await startSample(t);
    const files = await filesKept(t);
    const second = await startSample(t, "contested");
    expect(await filesKept(t)).toBe(files);

    await sealAsAna(t, first.Ana!, [50, 30, 20]);
    expect((await openFamily(t, first.Ana!)).state).toBe("proposed");
    expect((await openFamily(t, second.Ana!)).state).toBe("choosing");
  });

  test("serves its photos like any others", async () => {
    const t = newBackend();
    const { Ana } = await startSample(t);
    const headers = { Authorization: `Bearer ${Ana}` };
    for (const { id } of (await t.query(api.objects.list, { secret: Ana! }))!) {
      const response = await t.fetch(`/photo?object=${id}`, { headers });
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe("image/jpeg");
    }
  });

  test("lets visitors hear Ben and Cleo", async () => {
    const t = newBackend();
    const { Ana } = await startSample(t);
    const stories = (await t.query(api.stories.list, { secret: Ana! }))!;
    expect(stories.map(({ speaker, hasRecording }) => ({ speaker, hasRecording }))).toEqual([
      { speaker: "Ben", hasRecording: true },
      { speaker: "Cleo", hasRecording: true },
    ]);
  });

  test("lets browsers keep the made-up pictures, but never a real photo", async () => {
    const t = newBackend();
    const keepingOf = async (secret: string) => {
      const [object] = (await t.query(api.objects.list, { secret }))!;
      const headers = { Authorization: `Bearer ${secret}` };
      return (await t.fetch(`/photo?object=${object!.id}`, { headers })).headers.get("Cache-Control");
    };
    expect(await keepingOf((await startSample(t)).Ana!)).toBe("private, max-age=86400");
    const { Dan } = await startFamily(t, ["Dan", "Eve"]);
    await addObject(t, Dan!);
    expect(await keepingOf(Dan!)).toBe("no-store");
  });

  test("never uses up what real Families' photos need, or the other way round", async () => {
    const t = newBackend();
    const { Ana } = await startSample(t);
    const { Dan } = await startFamily(t, ["Dan", "Eve"]);
    await addObject(t, Dan!);
    const statusFor = async (secret: string) => {
      const [object] = (await t.query(api.objects.list, { secret }))!;
      const headers = { Authorization: `Bearer ${secret}` };
      return (await t.fetch(`/photo?object=${object!.id}`, { headers })).status;
    };
    const { capacity, shards } = LIMITS.sendSampleBytes;
    await t.run(async (ctx) => {
      // Each try lands on a shard at random, so go on until hardly any of them has room.
      for (let i = 0; i < shards * 15; i++) {
        await rateLimiter.limit(ctx, "sendSampleBytes", { count: capacity / shards });
      }
    });
    expect(await statusFor(Ana!)).toBe(429);
    expect(await statusFor(Dan!)).toBe(200);
  });

  test("keeps its links, because the visitor needs every seat", async () => {
    const t = newBackend();
    const { Ana } = await startSample(t);
    const { siblings } = await openFamily(t, Ana!);
    const args = { secret: Ana!, siblingId: siblings[1]!.id };
    expect((await refusal(t.mutation(api.families.replaceLink, args))).code).toBe("sample_links");
  });

  test("does not call an ordinary Family a sample", async () => {
    const t = newBackend();
    const { Ana } = await startFamily(t);
    expect((await openFamily(t, Ana!)).isSample).toBe(false);
  });

  test("is limited", async () => {
    const t = newBackend();
    const count = LIMITS.sample.capacity;
    await t.run((ctx) => rateLimiter.limit(ctx, "sample", { count }));
    const start = t.mutation(api.samples.start, { kind: "different" });
    expect((await refusal(start)).code).toBe("too_many_samples");
  });
});

describe("the samples' own choices", () => {
  test.each(KINDS)("follow the rules everyone else follows (%s)", (kind) => {
    const { objects, choices } = SAMPLES[kind];
    for (const given of Object.values(choices)) {
      expect(given).toHaveLength(objects.length);
      const points = Object.fromEntries(given.map((n, i) => [String(i), n]));
      expect(problemSealing(points, 3)).toBeNull();
    }
  });

  test("give Ana the clock, with nobody wanting to swap, when it matters most to her", async () => {
    const t = newBackend();
    const { Ana } = await startSample(t);
    await sealAsAna(t, Ana!, [50, 20, 10, 10, 10]);
    const proposal = (await t.query(api.proposals.current, { secret: Ana! }))!;
    const [clock] = (await t.query(api.objects.list, { secret: Ana! }))!;
    expect(proposal.gapObjectIds).toEqual([]);
    expect(proposal.shares[0]!.objectIds).toContain(clock!.id);
  });

  test("always leave a Gap about the clock when everyone wants it, whatever Ana does", async () => {
    // Every way to spread 100 in tens over five things, at most 50 on one and three things or more.
    const spreads: number[][] = [];
    const tens = [0, 10, 20, 30, 40, 50];
    for (const a of tens) for (const b of tens) for (const c of tens) for (const d of tens) {
      const e = 100 - a - b - c - d;
      const spread = [a, b, c, d, e];
      if (e >= 0 && e <= 50 && spread.filter((n) => n > 0).length >= 3) spreads.push(spread);
    }
    expect(spreads.length).toBeGreaterThan(500);

    const { proposeSplit } = await import("./lib/split");
    const { objects, choices } = SAMPLES.contested;
    const ids = objects.map((_, i) => String(i));
    const of = (given: readonly number[]) =>
      Object.fromEntries(ids.map((id, i) => [id, given[i]!]).filter(([, n]) => n !== 0));
    for (const spread of spreads) {
      const { gaps } = proposeSplit({
        siblings: [spread, choices.Ben, choices.Cleo].map((given, i) => ({
          siblingId: `s${i}`,
          points: of(given),
        })),
        objectIds: ids,
        seed: 1,
      });
      expect(gaps.map(({ objectId }) => objectId), spread.join("/")).toContain("0");
    }
  });
});

describe("the end of a sample", () => {
  test("comes after 24 hours, and leaves nothing but the shared pictures", async () => {
    const t = newBackend();
    const { Ana, Ben } = await startSample(t);
    const shared = await filesKept(t);
    await sealAsAna(t, Ana!, [50, 30, 20]);
    const [object] = (await t.query(api.objects.list, { secret: Ana! }))!;
    await t.mutation(api.stories.tell, {
      secret: Ana!,
      objectId: object!.id,
      words: "Mine",
      recording: recording(),
    });
    expect(await filesKept(t)).toBe(shared + 1);

    await waitForAtMost(t, DAY_MS - 10_000);
    expect((await openFamily(t, Ana!)).state).toBe("proposed");
    await waitForAtMost(t, 10_000);

    expect(await t.query(api.families.view, { secret: Ana! })).toBeNull();
    expect(await t.query(api.families.view, { secret: Ben! })).toBeNull();
    expect(await rowsLeft(t)).toBe(0);
    expect(await filesKept(t)).toBe(shared);
  });

  test("never touches another Family", async () => {
    const t = newBackend();
    await startSample(t);
    const { Dan } = await startFamily(t, ["Dan", "Eve"]);
    await waitForReveal(t);
    expect((await openFamily(t, Dan!)).siblings).toHaveLength(2);
    expect(await rowsLeft(t)).toBe(3);
  });

  test("deleting a Story from a sample never takes the shared recording from the others", async () => {
    const t = newBackend();
    const { Ben } = await startSample(t);
    const files = await filesKept(t);
    const shared = await t.run(async (ctx) => (await ctx.db.query("sampleFiles").first())!.fileId);
    const [mine] = (await t.query(api.stories.list, { secret: Ben! }))!.filter((s) => s.isYours);
    await t.run((ctx) => ctx.db.patch("stories", mine!.id, { recordingId: shared }));

    await t.mutation(api.stories.remove, { secret: Ben!, storyId: mine!.id });

    expect(await filesKept(t)).toBe(files);
    expect((await t.query(api.stories.list, { secret: Ben! }))!.some((s) => s.isYours)).toBe(false);
  });
});
