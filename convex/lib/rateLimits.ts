import { DAY, HOUR, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";
import { refuse } from "./refuse";
import { hashText } from "./secrets";

const MB = 1024 * 1024;

/**
 * Convex's free plan holds 1 GB of files, and sends out 1 GB of them a month. Past that the
 * whole app stops, so photos and recordings pause first. `capacity` is what can be used at once, `rate` how
 * fast it comes back. Each has a limit for one network address, so that one visitor cannot use
 * up what is there for everyone. Names ending in "Bytes" count bytes, the others requests.
 *
 * A phone asks for twelve photos at once, and four phones may do so together. Each request
 * changes the count, so the count is split into `shards` to keep them from waiting in line.
 */
export const LIMITS = {
  startPerAddress: { kind: "token bucket", rate: 20, period: HOUR, capacity: 20 },
  start: { kind: "token bucket", rate: 200, period: HOUR, capacity: 200 },
  /** Each sample adds about 15 small rows for a day, but no files. */
  samplePerAddress: { kind: "token bucket", rate: 40, period: HOUR, capacity: 40 },
  sample: { kind: "token bucket", rate: 600, period: HOUR, capacity: 600 },
  saveBytesPerAddress: {
    kind: "token bucket",
    rate: 40 * MB,
    period: DAY,
    capacity: 40 * MB,
  },
  saveBytes: { kind: "token bucket", rate: 20 * MB, period: DAY, capacity: 200 * MB },
  sendBytesPerAddress: {
    kind: "token bucket",
    rate: 60 * MB,
    period: DAY,
    capacity: 60 * MB,
    shards: 6,
  },
  sendBytes: {
    kind: "token bucket",
    rate: 10 * MB,
    period: DAY,
    capacity: 300 * MB,
    shards: 20,
  },
  /** Apart, so that visitors trying samples never stop real Families' photos. About 0.3 MB each. */
  sendSampleBytesPerAddress: {
    kind: "token bucket",
    rate: 30 * MB,
    period: DAY,
    capacity: 30 * MB,
    shards: 6,
  },
  sendSampleBytes: {
    kind: "token bucket",
    rate: 20 * MB,
    period: DAY,
    capacity: 300 * MB,
    shards: 20,
  },
  /** Sentry's free plan takes a few thousand reports a month, for everyone together. */
  problemPerAddress: { kind: "token bucket", rate: 20, period: DAY, capacity: 20 },
  problem: { kind: "token bucket", rate: 100, period: DAY, capacity: 200 },
  /** What our own server reports. A service that is down says the same thing every time. */
  ownProblem: { kind: "token bucket", rate: 5, period: DAY, capacity: 5 },
  /**
   * Live words cost $0.30 an hour: under $3 a day when each token is used once, as the app does.
   * A token can be used more than once in its few seconds, so an abuser could spend more. Only an
   * AssemblyAI account without a payment card truly limits that.
   */
  voicePerAddress: { kind: "token bucket", rate: 60, period: DAY, capacity: 60 },
  voice: { kind: "token bucket", rate: 200, period: DAY, capacity: 200 },
} as const;

type Shared = "start" | "problem" | "sample" | "voice" | "saveBytes" | "sendBytes" | "sendSampleBytes";
export type LimitName = keyof typeof LIMITS;

export const rateLimiter = new RateLimiter(components.rateLimiter, LIMITS);

export async function limitStarting(ctx: MutationCtx): Promise<void> {
  if ((await waitFor(ctx, "start")) > 0) {
    refuse("too_many_families", "Many families have started here just now. Please try again later.");
  }
}

export async function limitSamples(ctx: MutationCtx): Promise<void> {
  if ((await waitFor(ctx, "sample")) > 0) {
    refuse("too_many_samples", "Many people are trying the samples just now. Please try again later.");
  }
}

export async function limitSavingFile(ctx: MutationCtx, bytes: number): Promise<void> {
  if ((await waitFor(ctx, "saveBytes", bytes)) > 0) {
    refuse("too_many_files", "Too many photos and recordings were added just now. Please try again later.");
  }
}

/** How long to wait before a photo or recording can be sent. Zero means now, and counts it. */
export async function waitToSendFile(ctx: MutationCtx, bytes: number): Promise<number> {
  return await waitFor(ctx, "sendBytes", bytes);
}

export async function waitToSendSampleFile(ctx: MutationCtx, bytes: number): Promise<number> {
  return await waitFor(ctx, "sendSampleBytes", bytes);
}

/** Zero means that a report may go to Sentry now, and counts it. */
export async function waitToReport(ctx: MutationCtx): Promise<number> {
  return await waitFor(ctx, "problem");
}

export async function mayReportOwn(ctx: MutationCtx): Promise<boolean> {
  return (await rateLimiter.limit(ctx, "ownProblem")).ok;
}

/** How long to wait before another voice can be turned into words. Zero counts one. */
export async function waitToHearVoice(ctx: MutationCtx): Promise<number> {
  return await waitFor(ctx, "voice");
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
