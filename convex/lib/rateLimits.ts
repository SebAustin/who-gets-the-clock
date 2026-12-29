import { DAY, HOUR, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";
import { refuse } from "./refuse";
import { hashText } from "./secrets";

const MB = 1024 * 1024;

/**
 * Convex's free plan holds 1 GB of files, and sends out 1 GB of them a month. Past that the
 * whole app stops, so photos pause first. `capacity` is what can be used at once, `rate` how
 * fast it comes back. Each has a limit for one network address, so that one visitor cannot use
 * up what is there for everyone. Names ending in "Bytes" count bytes, the others requests.
 *
 * A phone asks for twelve photos at once, and four phones may do so together. Each request
 * changes the count, so the count is split into `shards` to keep them from waiting in line.
 */
export const LIMITS = {
  startPerAddress: { kind: "token bucket", rate: 20, period: HOUR, capacity: 20 },
  start: { kind: "token bucket", rate: 200, period: HOUR, capacity: 200 },
  savePhotoBytesPerAddress: {
    kind: "token bucket",
    rate: 40 * MB,
    period: DAY,
    capacity: 40 * MB,
  },
  savePhotoBytes: { kind: "token bucket", rate: 20 * MB, period: DAY, capacity: 200 * MB },
  viewPhotoBytesPerAddress: {
    kind: "token bucket",
    rate: 60 * MB,
    period: DAY,
    capacity: 60 * MB,
    shards: 6,
  },
  viewPhotoBytes: {
    kind: "token bucket",
    rate: 10 * MB,
    period: DAY,
    capacity: 300 * MB,
    shards: 20,
  },
} as const;

type Shared = "start" | "savePhotoBytes" | "viewPhotoBytes";
export type LimitName = keyof typeof LIMITS;

export const rateLimiter = new RateLimiter(components.rateLimiter, LIMITS);

export async function limitStarting(ctx: MutationCtx): Promise<void> {
  if ((await waitFor(ctx, "start")) > 0) {
    refuse("too_many_families", "Many families have started here just now. Please try again later.");
  }
}

export async function limitSavingPhoto(ctx: MutationCtx, bytes: number): Promise<void> {
  if ((await waitFor(ctx, "savePhotoBytes", bytes)) > 0) {
    refuse("too_many_photos", "Too many photos were added just now. Please try again later.");
  }
}

/** How long to wait before this photo can be sent. Zero means now, and counts it. */
export async function waitToViewPhoto(ctx: MutationCtx, bytes: number): Promise<number> {
  return await waitFor(ctx, "viewPhotoBytes", bytes);
}

/**
 * Milliseconds until this is allowed, or zero if it is, which also counts it. Without accounts,
 * the network address is all that tells visitors apart.
 */
async function waitFor(ctx: MutationCtx, name: Shared, count = 1): Promise<number> {
  const { ip } = await ctx.meta.getRequestMetadata();
  if (ip !== null) {
    const own = { key: await addressKey(ip), count };
    const mine = await rateLimiter.limit(ctx, `${name}PerAddress`, own);
    if (!mine.ok) return mine.retryAfter;
  }
  const everyone = await rateLimiter.limit(ctx, name, { count });
  return everyone.ok ? 0 : everyone.retryAfter;
}

/** Hashed so that addresses don't lie around in the database, though a hash can be guessed. */
export async function addressKey(ip: string): Promise<string> {
  // An IPv4 address may arrive dressed as IPv6: `::ffff:203.0.113.7`.
  const plain = ip.toLowerCase().replace(/^::ffff:(?=\d+\.)/, "");
  return await hashText(plain.includes(":") ? homeOf(plain) : plain);
}

/** One home gets a whole /64 of IPv6 addresses, so only that half counts. */
function homeOf(ipv6: string): string {
  const [start = "", end = ""] = ipv6.split("::");
  const before = start ? start.split(":") : [];
  const after = end ? end.split(":") : [];
  const missing = ipv6.includes("::") ? Math.max(0, 8 - before.length - after.length) : 0;
  return [...before, ...Array<string>(missing).fill("0"), ...after]
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, "") || "0")
    .join(":");
}
