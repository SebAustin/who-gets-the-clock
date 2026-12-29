import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { lastActiveAt } from "./lib/activity";
import { QUIET_DAYS } from "./lib/limits";
import { removeFamily } from "./lib/removeFamily";
import { SAMPLE_HOURS } from "./lib/samples";

const HOUR_MS = 60 * 60 * 1000;
/** One day more, because activity is noted at most once a day. */
const QUIET_MS = (QUIET_DAYS + 1) * 24 * HOUR_MS;
/** Samples delete themselves. This is for any that failed to, so it gives them an hour. */
const SAMPLE_MS = (SAMPLE_HOURS + 1) * HOUR_MS;
const AT_ONCE = 100;

/**
 * The daily job. It only finds what may be old and lets each be removed on its own, so that one
 * that fails holds up no other. `before` is set once and passed on: Convex refuses to continue
 * from one page to the next if the question has changed in between.
 */
export const sweep = internalMutation({
  args: { before: v.optional(v.number()), page: v.optional(paginationOptsValidator) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const before = args.before ?? Date.now() - QUIET_MS;
    const page = args.page ?? { numItems: AT_ONCE, cursor: null };
    // Families without a note come first here, and get one if they are not old yet.
    const quiet = await ctx.db
      .query("families")
      .withIndex("by_activity", (q) => q.lt("activeAt", before))
      .paginate(page);
    const samples = page.cursor
      ? []
      : await ctx.db
          .query("families")
          .withIndex("by_sample", (q) =>
            q.eq("isSample", true).lt("_creationTime", Date.now() - SAMPLE_MS),
          )
          .take(AT_ONCE);

    for (const { _id } of [...quiet.page, ...samples]) {
      await ctx.scheduler.runAfter(0, internal.cleanup.removeIfOld, { familyId: _id });
    }
    if (!quiet.isDone) {
      const next = { numItems: page.numItems, cursor: quiet.continueCursor };
      await ctx.scheduler.runAfter(0, internal.cleanup.sweep, { before, page: next });
    }
    return null;
  },
});

/** Looks again first, because someone may have opened it since it was found. */
export const removeIfOld = internalMutation({
  args: { familyId: v.id("families") },
  returns: v.null(),
  handler: async (ctx, { familyId }) => {
    const family = await ctx.db.get("families", familyId);
    if (!family) return null;
    const now = Date.now();
    const isOldSample = family.isSample === true && now - family._creationTime > SAMPLE_MS;
    if (isOldSample || now - lastActiveAt(family) > QUIET_MS) {
      await removeFamily(ctx, familyId);
    } else if (family.activeAt === undefined) {
      await ctx.db.patch("families", familyId, { activeAt: lastActiveAt(family) });
    }
    return null;
  },
});
