import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { findCaller, objectsOf, siblingsOf } from "./lib/access";
import { pointsOf } from "./lib/keptPoints";
import { proposalOf } from "./lib/keptProposals";
import { REVEAL_SECONDS } from "./lib/limits";
import { newSeed } from "./lib/secrets";
import { findGap, proposeSplit, scoreShares } from "./lib/split";

/** The Proposal, the same for the whole Family. `null` until the Reveal. */
export const current = query({
  args: { secret: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      /** To say which Proposal an answer is about. */
      id: v.id("proposals"),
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
      /** Empty when nobody would swap. `null` when that was not kept. */
      gapObjectIds: v.union(v.null(), v.array(v.id("objects"))),
    }),
  ),
  handler: async (ctx, { secret }) => {
    const revealed = await findRevealed(ctx, secret);
    if (!revealed) return null;
    const { caller, proposal } = revealed;
    const siblings = await siblingsOf(ctx, caller.familyId);
    return {
      id: proposal._id,
      shares: proposal.shares.map(({ siblingId, objectIds }) => ({
        siblingId,
        name: siblings.find((sibling) => sibling._id === siblingId)?.name ?? "",
        isYou: siblingId === caller._id,
        objectIds,
      })),
      unchosenObjectIds: proposal.unchosenObjectIds,
      wasTieBroken: proposal.wasTieBroken,
      gapObjectIds: proposal.gapObjectIds ?? null,
    };
  },
});

/**
 * The Proposal judged by the caller's own Points, worked out each time and never stored. `null`
 * if those Points are gone, which happens when a link is replaced (ADR-0003).
 */
export const ownCheck = query({
  args: { secret: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      scores: v.array(v.object({ siblingId: v.id("siblings"), points: v.number() })),
      /** What the caller wants most in the Share they prefer to their own, if there is one. */
      gapObjectId: v.union(v.null(), v.id("objects")),
    }),
  ),
  handler: async (ctx, { secret }) => {
    const revealed = await findRevealed(ctx, secret);
    if (!revealed) return null;
    const { caller, proposal } = revealed;
    const kept = await pointsOf(ctx, caller._id);
    if (!kept) return null;
    const own = { siblingId: caller._id, points: kept.points };
    return {
      scores: scoreShares(own, proposal.shares),
      gapObjectId: findGap(own, proposal.shares)[0]?.objectId ?? null,
    };
  },
});

/** Every query about a Proposal starts here, so that none can answer before the Reveal. */
async function findRevealed(ctx: QueryCtx, secret: string) {
  const caller = await findCaller(ctx, secret);
  if (!caller) return null;
  const found = await proposalOf(ctx, caller.familyId);
  return found && { caller, proposal: found.proposal };
}

/**
 * The Reveal. Every phone hears of it at once, so none of their clocks matter. Does nothing for
 * a Proposal that a Reopening has since removed.
 */
export const reveal = internalMutation({
  args: { familyId: v.id("families"), proposalId: v.id("proposals") },
  returns: v.null(),
  handler: async (ctx, { familyId, proposalId }) => {
    const [family, proposal] = await Promise.all([
      ctx.db.get("families", familyId),
      ctx.db.get("proposals", proposalId),
    ]);
    if (family?.state === "revealing" && proposal) {
      await ctx.db.patch("families", familyId, { state: "proposed" });
    }
    return null;
  },
});

/**
 * Called in the transaction that seals someone's Points. Once all are Sealed, it stores the
 * Proposal and starts the countdown. It keeps only what the whole Family will see. Gap Objects
 * are kept in table order, because `gaps` is in the order of the Siblings they belong to.
 */
export async function proposeOnceAllSealed(
  ctx: MutationCtx,
  familyId: Id<"families">,
): Promise<void> {
  const siblings = await siblingsOf(ctx, familyId);
  if (siblings.some((sibling) => sibling.sealedAt === undefined)) return;

  const objects = await objectsOf(ctx, familyId);
  const seed = newSeed();
  const { gaps, ...split } = proposeSplit({
    siblings: await Promise.all(
      siblings.map(async ({ _id }) => ({
        siblingId: _id,
        points: (await pointsOf(ctx, _id))?.points ?? {},
      })),
    ),
    objectIds: objects.map((object) => object._id),
    seed,
  });
  const proposalId = await ctx.db.insert("proposals", {
    familyId,
    seed,
    shares: split.shares,
    unchosenObjectIds: split.unchosenObjectIds,
    wasTieBroken: split.wasTieBroken,
    gapObjectIds: objects
      .map((object) => object._id)
      .filter((id) => gaps.some((gap) => gap.objectId === id)),
  });
  await ctx.db.patch("families", familyId, { state: "revealing" });
  const revealed = { familyId, proposalId };
  await ctx.scheduler.runAfter(REVEAL_SECONDS * 1000, internal.proposals.reveal, revealed);
}
