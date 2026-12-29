import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import crons from "./crons";
import schema from "./schema";
import {
  addObject,
  type Backend,
  EASY,
  joinedFamily,
  newBackend,
  openFamily,
  refusal,
  revealedFamily,
  startFamily,
} from "./testkit.helpers";

const DAY_MS = 24 * 60 * 60 * 1000;

function recording(): ArrayBuffer {
  const bytes = new Uint8Array(64);
  bytes.set([0x1a, 0x45, 0xdf, 0xa3]);
  return bytes.buffer;
}

/** Every row and file there is. Asks the schema, so a table added later is counted too. */
async function everythingKept(t: Backend) {
  return await t.run(async (ctx) => {
    const tables = Object.keys(schema.tables).filter((name) => name !== "sampleFiles");
    const rows = await Promise.all(
      tables.map(async (name) => (await ctx.db.query(name as "families").collect()).length),
    );
    const files = (await ctx.db.system.query("_storage").collect()).length;
    return { rows: rows.reduce((sum, count) => sum + count, 0), files };
  });
}

/** A Family with something in every table: photos, recordings, Points, a Proposal and answers. */
async function fullFamily() {
  const family = await revealedFamily(EASY);
  const { t, secrets, ids } = family;
  for (const secret of [secrets.Ana!, secrets.Ben!]) {
    const story = { secret, objectId: ids.Clock, words: "Tick", recording: recording() };
    await t.mutation(api.stories.tell, story);
  }
  const { id } = (await t.query(api.proposals.current, { secret: secrets.Ana! }))!;
  await t.mutation(api.answers.give, { secret: secrets.Ben!, proposalId: id, answer: "talk" });
  return family;
}

/** What the daily job does, with everything it sets off. */
async function sweep(t: Backend) {
  await t.mutation(internal.cleanup.sweep, {});
  for (let i = 0; i < 4; i++) {
    vi.advanceTimersByTime(1);
    await t.finishInProgressScheduledFunctions();
  }
}

async function exists(t: Backend, secret: string) {
  return (await t.query(api.families.view, { secret })) !== null;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("deleting a Family", () => {
  test("leaves no row and no file behind", async () => {
    const { t, secrets } = await fullFamily();
    expect((await everythingKept(t)).files).toBe(6);
    await t.mutation(api.families.remove, { secret: secrets.Ana! });
    expect(await everythingKept(t)).toEqual({ rows: 0, files: 0 });
  });

  test("closes every link, and none says more than any other dead link", async () => {
    const { t, secrets } = await fullFamily();
    await t.mutation(api.families.remove, { secret: secrets.Ana! });
    for (const secret of Object.values(secrets)) expect(await exists(t, secret)).toBe(false);
    const again = t.mutation(api.families.remove, { secret: secrets.Ana! });
    expect((await refusal(again)).code).toBe("link_not_found");
  });

  test("is only for the starter, and never touches another Family", async () => {
    const { t, secrets } = await fullFamily();
    const { Dan, Eve } = await joinedFamily(t, ["Dan", "Eve"]);
    await addObject(t, Eve!);
    const attempt = t.mutation(api.families.remove, { secret: secrets.Ben! });
    expect((await refusal(attempt)).code).toBe("starter_only");
    expect(await exists(t, secrets.Ana!)).toBe(true);

    await t.mutation(api.families.remove, { secret: secrets.Ana! });
    expect((await openFamily(t, Dan!)).siblings).toHaveLength(2);
    expect(await t.query(api.objects.list, { secret: Dan! })).toHaveLength(1);
    expect((await everythingKept(t)).files).toBe(1);
  });

  test("during the countdown leaves nothing for the Reveal to trip over", async () => {
    const { t, secrets } = await revealedFamily(EASY);
    await t.run(async (ctx) => {
      const family = (await ctx.db.query("families").first())!;
      const proposal = (await ctx.db.query("proposals").first())!;
      await ctx.db.patch("families", family._id, { state: "revealing" });
      const args = { familyId: family._id, proposalId: proposal._id };
      await ctx.scheduler.runAfter(1000, internal.proposals.reveal, args);
    });
    await t.mutation(api.families.remove, { secret: secrets.Ana! });
    vi.advanceTimersByTime(2000);
    await t.finishInProgressScheduledFunctions();
    expect((await everythingKept(t)).rows).toBe(0);
  });
});

describe("the daily job", () => {
  test("runs every day", () => {
    expect(JSON.parse((crons as unknown as { export(): string }).export())).toMatchObject({
      "remove quiet families": {
        name: "cleanup:sweep",
        args: [{}],
        schedule: { type: "daily", hourUTC: 3 },
      },
    });
  });

  test("removes a Family after 30 quiet days, not before, with all its files", async () => {
    const { t, secrets } = await fullFamily();
    vi.advanceTimersByTime(29 * DAY_MS);
    await sweep(t);
    expect(await exists(t, secrets.Ana!)).toBe(true);
    vi.advanceTimersByTime(3 * DAY_MS);
    await sweep(t);
    expect(await everythingKept(t)).toEqual({ rows: 0, files: 0 });
  });

  test("counts any change, by anyone, as activity", async () => {
    const t = newBackend();
    const { Ana, Ben } = await joinedFamily(t, ["Ana", "Ben"]);
    vi.advanceTimersByTime(20 * DAY_MS);
    await addObject(t, Ben!);
    vi.advanceTimersByTime(20 * DAY_MS);
    await sweep(t);
    expect(await exists(t, Ana!)).toBe(true);
  });

  test("counts opening the place as activity, because that loads its photos", async () => {
    const t = newBackend();
    const { Ana, Ben } = await joinedFamily(t, ["Ana", "Ben"]);
    const id = await addObject(t, Ana!);
    vi.advanceTimersByTime(20 * DAY_MS);
    await t.fetch(`/photo?object=${id}`, { headers: { Authorization: `Bearer ${Ben}` } });
    vi.advanceTimersByTime(20 * DAY_MS);
    await sweep(t);
    expect(await exists(t, Ana!)).toBe(true);
  });

  test("counts an accepted invite as activity", async () => {
    const t = newBackend();
    const { Ana, Ben } = await startFamily(t, ["Ana", "Ben"]);
    vi.advanceTimersByTime(20 * DAY_MS);
    await t.mutation(api.families.join, { secret: Ben! });
    vi.advanceTimersByTime(20 * DAY_MS);
    await sweep(t);
    expect(await exists(t, Ana!)).toBe(true);
  });

  test("never cuts the 30 days short, although activity is noted only once a day", async () => {
    const t = newBackend();
    const { Ana } = await startFamily(t);
    vi.advanceTimersByTime(DAY_MS - 1000);
    await addObject(t, Ana!); // Too soon after the last note to make another.
    vi.advanceTimersByTime(30 * DAY_MS - 1000);
    await sweep(t);
    expect(await exists(t, Ana!)).toBe(true);
  });

  test("spares a Family that someone opens between being found and being removed", async () => {
    const t = newBackend();
    const { Ana } = await startFamily(t);
    vi.advanceTimersByTime(32 * DAY_MS);
    await t.mutation(internal.cleanup.sweep, {});
    await addObject(t, Ana!);
    vi.advanceTimersByTime(1);
    await t.finishInProgressScheduledFunctions();
    expect(await exists(t, Ana!)).toBe(true);
  });

  test("includes Families from before activity was noted", async () => {
    const t = newBackend();
    const { Ana } = await startFamily(t);
    await t.run(async (ctx) => {
      const { _id } = (await ctx.db.query("families").first())!;
      await ctx.db.patch("families", _id, { activeAt: undefined });
    });
    await sweep(t);
    expect(await exists(t, Ana!)).toBe(true);
    vi.advanceTimersByTime(32 * DAY_MS);
    await sweep(t);
    expect(await exists(t, Ana!)).toBe(false);
  });

  test("removes a sample whose own deletion failed, but no younger one", async () => {
    const t = newBackend();
    await t.mutation(api.samples.start, { kind: "different" });
    // Its scheduled deletion never happens here.
    await t.run(async (ctx) => {
      for (const job of await ctx.db.system.query("_scheduled_functions").collect()) {
        await ctx.scheduler.cancel(job._id);
      }
    });
    vi.advanceTimersByTime(2 * DAY_MS);
    const [young] = await t.mutation(api.samples.start, { kind: "different" });
    await sweep(t);
    expect(await exists(t, young!.secret)).toBe(true);
    expect(await t.run(async (ctx) => (await ctx.db.query("families").collect()).length)).toBe(1);
  });

  test("asks for every page with the same date, as Convex requires", async () => {
    const t = newBackend();
    await t.run(async (ctx) => {
      const row = { state: "gathering" as const, activeAt: Date.now() };
      for (let i = 0; i < 5; i++) await ctx.db.insert("families", row);
    });
    vi.advanceTimersByTime(40 * DAY_MS);
    const before = Date.now() - 35 * DAY_MS;
    await t.mutation(internal.cleanup.sweep, { before, page: { numItems: 2, cursor: null } });
    const next = await t.run(async (ctx) => {
      const jobs = await ctx.db.system.query("_scheduled_functions").collect();
      return jobs.filter(({ name }) => name.includes("sweep")).map(({ args }) => args[0]);
    });
    expect(next).toEqual([{ before, page: { numItems: 2, cursor: expect.any(String) } }]);
  });

  test("gets through more Families than fit in one go", async () => {
    const t = newBackend();
    await t.run(async (ctx) => {
      const activeAt = Date.now();
      const row = { state: "gathering" as const, activeAt };
      const ids: Id<"families">[] = [];
      for (let i = 0; i < 230; i++) ids.push(await ctx.db.insert("families", row));
    });
    vi.advanceTimersByTime(32 * DAY_MS);
    await sweep(t);
    expect((await everythingKept(t)).rows).toBe(0);
  });
});
