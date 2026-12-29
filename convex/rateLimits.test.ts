import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { addressKey, LIMITS, type LimitName, rateLimiter } from "./lib/rateLimits";
import {
  addObject,
  type Backend,
  joinedFamily,
  jpeg,
  newBackend,
  refusal,
} from "./testkit.helpers";

const HOUR = 60 * 60 * 1000;
const IP = "203.0.113.7";
const NAMES = { names: ["Ana", "Ben"] };

/** Uses up an whole allowance, as if there had been many requests. */
async function useUp(t: Backend, name: LimitName, key?: string) {
  await t.run(async (ctx) => {
    const count = LIMITS[name].capacity;
    expect((await rateLimiter.limit(ctx, name, { count, ...(key ? { key } : {}) })).ok).toBe(true);
  });
}

function fetchPhoto(t: Pick<Backend, "fetch">, objectId: string, secret: string) {
  return t.fetch(`/photo?object=${objectId}`, { headers: { Authorization: `Bearer ${secret}` } });
}

function from(t: Backend, ip: string): Pick<Backend, "mutation" | "fetch"> {
  return t.withRequestMetadata({ ip, userAgent: null });
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/**
 * The same for an untouched allowance split into shards. Each request empties a whole shard,
 * picked at random, so there are enough tries to be sure that none is missed.
 */
async function useUpShards(t: Backend, name: "viewPhotoBytes" | "viewPhotoBytesPerAddress", key?: string) {
  const { capacity, shards } = LIMITS[name];
  const options = { count: Math.floor(capacity / shards), ...(key ? { key } : {}) };
  await t.run(async (ctx) => {
    for (let i = 0; i < shards * 8; i++) await rateLimiter.limit(ctx, name, options);
  });
}

describe("starting Families", () => {
  test("is limited for one address, without stopping anyone else", async () => {
    const t = newBackend();
    const busy = from(t, IP);
    for (let i = 0; i < 20; i++) await busy.mutation(api.families.start, NAMES);

    const { code, message } = await refusal(busy.mutation(api.families.start, NAMES));

    expect(code).toBe("too_many_families");
    expect(message).toMatch(/later/);
    await from(t, "203.0.113.8").mutation(api.families.start, NAMES);
    vi.advanceTimersByTime(HOUR);
    await busy.mutation(api.families.start, NAMES);
  });

  test("has an overall limit, and leaves nothing behind when refused", async () => {
    const t = newBackend();
    await useUp(t, "start");
    expect((await refusal(t.mutation(api.families.start, NAMES))).code).toBe("too_many_families");
    expect(await t.run((ctx) => ctx.db.query("families").collect())).toEqual([]);
  });
});

describe("telling addresses apart", () => {
  test.each([
    { why: "one home's IPv6 addresses", a: "2001:db8:1:2::1", b: "2001:DB8:1:2:aaaa::1" },
    { why: "the same IPv6 address written out", a: "2001:db8::1", b: "2001:0db8:0:0:0:0:0:1" },
    { why: "IPv4 dressed as IPv6", a: "203.0.113.7", b: "::ffff:203.0.113.7" },
  ])("counts $why as one", async ({ a, b }) => {
    expect(await addressKey(a)).toBe(await addressKey(b));
  });

  test.each([
    { a: "203.0.113.7", b: "203.0.113.8" },
    { a: "::ffff:203.0.113.7", b: "::ffff:203.0.113.8" },
    { a: "2001:db8:1:2::1", b: "2001:db8:1:3::1" },
  ])("keeps $a and $b apart, and stores neither", async ({ a, b }) => {
    expect(await addressKey(a)).not.toBe(await addressKey(b));
    expect(await addressKey(a)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("saving photos", () => {
  test("is limited for one address, for new Objects and changed photos alike", async () => {
    const t = newBackend();
    const { Ana } = await joinedFamily(t);
    const objectId = await addObject(t, Ana!);
    await useUp(t, "savePhotoBytesPerAddress", await addressKey(IP));
    const words = { secret: Ana!, name: "Clock", description: "" };
    const busy = from(t, IP);

    const adding = busy.mutation(api.objects.add, { ...words, photo: jpeg() });
    const changing = busy.mutation(api.objects.edit, { ...words, objectId, photo: jpeg() });

    expect((await refusal(adding)).code).toBe("too_many_photos");
    expect((await refusal(changing)).code).toBe("too_many_photos");
    await busy.mutation(api.objects.edit, { ...words, objectId });
    await from(t, "203.0.113.8").mutation(api.objects.add, { ...words, photo: jpeg() });
  });

  test("has an overall limit, and stores nothing past it", async () => {
    const t = newBackend();
    const { Ana } = await joinedFamily(t);
    await useUp(t, "savePhotoBytes");
    expect((await refusal(addObject(t, Ana!))).code).toBe("too_many_photos");
    expect(await t.run((ctx) => ctx.db.system.query("_storage").collect())).toEqual([]);
  });
});

describe("fetching photos", () => {
  test("is limited for one address, which is told when to come back", async () => {
    const t = newBackend();
    const { Ana } = await joinedFamily(t);
    const objectId = await addObject(t, Ana!);
    await useUpShards(t, "viewPhotoBytesPerAddress", await addressKey(IP));

    const refused = await fetchPhoto(from(t, IP), objectId, Ana!);

    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(refused.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect((await fetchPhoto(from(t, "203.0.113.8"), objectId, Ana!)).status).toBe(200);
  });

  test("has an overall limit that leaves room in the monthly allowance", async () => {
    const t = newBackend();
    const { Ana } = await joinedFamily(t);
    const objectId = await addObject(t, Ana!);
    await useUpShards(t, "viewPhotoBytes");
    expect((await fetchPhoto(t, objectId, Ana!)).status).toBe(429);
    const { rate, capacity } = LIMITS.viewPhotoBytes;
    expect(capacity + 31 * rate).toBeLessThan(0.7 * 1024 ** 3);
  });

  test("costs nothing for a link that opens nothing", async () => {
    const t = newBackend();
    const { Ana } = await joinedFamily(t);
    const objectId = await addObject(t, Ana!);
    await useUpShards(t, "viewPhotoBytes");
    expect((await fetchPhoto(t, objectId, "A".repeat(43))).status).toBe(404);
  });
});
