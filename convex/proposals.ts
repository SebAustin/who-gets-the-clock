import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, query, type MutationCtx } from "./_generated/server";
import { findCaller, objectsOf, siblingsOf } from "./lib/access";
import { pointsOf } from "./lib/keptPoints";
import { REVEAL_SECONDS } from "./lib/limits";
import { newSeed } from "./lib/secrets";
import { proposeSplit } from "./lib/split";

/** The Proposal, the same for the whole Family. `null` until the Reveal. */
export const current = query({
  args: { secret: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      shares: v.array(
        v.object({
          siblingId: v.id("siblings"),
          name: v.string(),
          isYou: v.boolean(),
          objectIds: v.array(v.id("objects")),
        }),
      ),
      unchosenObjectIds: v.array(v.id("objects")),
      wasTieBroken: v.boolean(),
    }),
  ),
  handler: async (ctx, { secret }) => {
    const caller = await findCaller(ctx, secret);
    if (!caller) return null;
    const family = await ctx.db.get("families", caller.familyId);
    if (family?.state !== "proposed") return null;

    const [proposal, siblings] = await Promise.all([
      ctx.db
        .query("proposals")
        .withIndex("by_family", (q) => q.eq("familyId", family._id))
        .unique(),
      siblingsOf(ctx, family._id),
    ]);
    if (!proposal) return null;
    return {
      shares: proposal.shares.map(({ siblingId, objectIds }) => ({
        siblingId,
        name: siblings.find((sibling) => sibling._id === siblingId)?.name ?? "",
        isYou: siblingId === caller._id,
        objectIds,
      })),
      unchosenObjectIds: proposal.unchosenObjectIds,
      wasTieBroken: proposal.wasTieBroken,
    };
  },
});

/** The Reveal. Every phone hears of it at once, so none of their clocks matter. */
export const reveal = internalMutation({
  args: { familyId: v.id("families") },
  returns: v.null(),
  handler: async (ctx, { familyId }) => {
    const family = await ctx.db.get("families", familyId);
    if (family?.state === "revealing") {
      await ctx.db.patch("families", familyId, { state: "proposed" });
    }
    return null;
  },
});

/**
 * Called in the transaction that seals someone's Points. Once all are Sealed, it stores the
 * Proposal and starts the countdown. It keeps only what the whole Family will see: how each
 * Sibling values a Share is worked out from their own Points, and goes when those are erased.
 */
export async function proposeOnceAllSealed(
  ctx: MutationCtx,
  familyId: Id<"families">,
): Promise<void> {
  const siblings = await siblingsOf(ctx, familyId);
  if (siblings.some((sibling) => sibling.sealedAt === undefined)) return;

  const objects = await objectsOf(ctx, familyId);
  const seed = newSeed();
  const { shares, unchosenObjectIds, wasTieBroken } = proposeSplit({
    siblings: await Promise.all(
      siblings.map(async ({ _id }) => ({
        siblingId: _id,
        points: (await pointsOf(ctx, _id))?.points ?? {},
      })),
    ),
    objectIds: objects.map((object) => object._id),
    seed,
  });
  await ctx.db.insert("proposals", { familyId, seed, shares, unchosenObjectIds, wasTieBroken });
  await ctx.db.patch("families", familyId, { state: "revealing" });
  await ctx.scheduler.runAfter(REVEAL_SECONDS * 1000, internal.proposals.reveal, { familyId });
}
