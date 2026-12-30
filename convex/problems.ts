import { v } from "convex/values";
import { internal } from "./_generated/api";
import { httpAction, internalAction, internalMutation } from "./_generated/server";
import { checkProblem, safeMessage } from "./lib/problems";
import { mayReportOwn, waitToReport } from "./lib/rateLimits";
import { deviceFrom, tellSentry } from "./lib/sentry";

const MAX_LENGTH = 10_000;

/** Phones tell us here when something broke. Always the same answer, whatever was sent. */
export const receive = httpAction(async (ctx, request) => {
  if (Number(request.headers.get("Content-Length")) > MAX_LENGTH) return new Response(null, { status: 204 });
  const text = await request.text();
  const problem = text.length <= MAX_LENGTH ? checkProblem(parsed(text)) : null;
  if (problem && (await ctx.runMutation(internal.problems.claimReport, {}))) {
    await tellSentry(problem, deviceFrom(request.headers.get("User-Agent") ?? ""));
  }
  return new Response(null, { status: 204 });
});

export const claimReport = internalMutation({
  args: {},
  returns: v.boolean(),
  handler: async (ctx) => (await waitToReport(ctx)) === 0,
});

/** For what our own server notices. Schedule it, so that nobody waits for Sentry. */
export const tellOwn = internalAction({
  args: { message: v.string() },
  returns: v.null(),
  handler: async (ctx, { message }) => {
    const isAllowed = await ctx.runMutation(internal.problems.claimOwnReport, {});
    if (isAllowed) await tellSentry({ name: "Error", message: safeMessage(message), frames: [] });
    return null;
  },
});

export const claimOwnReport = internalMutation({
  args: {},
  returns: v.boolean(),
  handler: async (ctx) => await mayReportOwn(ctx),
});

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
