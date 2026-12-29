import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, type MutationCtx, type QueryCtx } from "./_generated/server";
import { hasJoined, requireCaller, requireStarter, siblingsOf } from "./lib/access";
import { proposalOf } from "./lib/keptProposals";
import { refuse } from "./lib/refuse";
import { siblingAnswer } from "./schema";

/**
 * Accepts the Proposal or asks to talk, for the whole Family to see. It can be changed until
 * everyone has accepted, which settles the Family. The answer names its Proposal, because a
 * phone that was offline may send it after a Reopening has brought another one.
 */
export const give = mutation({
  args: { secret: v.string(), proposalId: v.id("proposals"), answer: siblingAnswer },
  returns: v.null(),
  handler: async (ctx, { secret, proposalId, answer }) => {
    const caller = await requireCaller(ctx, secret);
    const { family, proposal } = await requireProposal(ctx, caller.familyId);
    if (proposal._id !== proposalId) {
      refuse("proposal_replaced", "There is a new proposal. Please look at it before you answer.");
    }
    if (caller.answer === answer) return null;
    if (family.state === "settled") refuseSettled();

    await ctx.db.patch("siblings", caller._id, { answer });
    const siblings = await siblingsOf(ctx, family._id);
    if (siblings.every((sibling) => sibling.answer === "accepted")) {
      await ctx.db.patch("families", family._id, { state: "settled", settledAt: Date.now() });
    }
    return null;
  },
});

/**
 * The Family's one Reopening: the Proposal and all answers go, and everyone starts again from
 * their own Points. It stays visible for good, because two Proposals say more about others'
 * Points than one (ADR-0002). Never after everyone had accepted: the starter could replace a
 * link to undo that alone. Safe to tap twice.
 */
export const reopen = mutation({
  args: { secret: v.string() },
  returns: v.null(),
  handler: async (ctx, { secret }) => {
    const { familyId } = await requireStarter(ctx, secret);
    const now = await ctx.db.get("families", familyId);
    if (now?.state === "choosing" && now.reopenedAt !== undefined) return null;

    const { family, proposal } = await requireProposal(ctx, familyId);
    if (family.settledAt !== undefined) refuseSettled();
    if (family.reopenedAt !== undefined) {
      refuse("already_reopened", "Your family has already chosen again once.");
    }
    const siblings = await siblingsOf(ctx, familyId);
    if (!siblings.some((sibling) => sibling.answer === "talk")) {
      refuse("nobody_asked_to_talk", "You can choose again only while someone is asking to talk.");
    }
    if (!siblings.every(hasJoined)) {
      refuse("someone_missing", "Everyone needs to open their link before you can choose again.");
    }

    await ctx.db.delete("proposals", proposal._id);
    await Promise.all(
      siblings.map(({ _id }) =>
        ctx.db.patch("siblings", _id, { answer: undefined, sealedAt: undefined }),
      ),
    );
    await ctx.db.patch("families", familyId, { state: "choosing", reopenedAt: Date.now() });
    return null;
  },
});

/**
 * For a link replaced by the starter: whoever opens the new one has not answered. A Family that
 * was settled is not any more, because it no longer has everyone's word.
 */
export async function clearAnswer(ctx: MutationCtx, sibling: Doc<"siblings">): Promise<void> {
  if (sibling.answer === undefined) return;
  await ctx.db.patch("siblings", sibling._id, { answer: undefined });
  const family = await ctx.db.get("families", sibling.familyId);
  if (family?.state === "settled") {
    await ctx.db.patch("families", family._id, { state: "proposed" });
  }
}

async function requireProposal(ctx: QueryCtx, familyId: Id<"families">) {
  const found = await proposalOf(ctx, familyId);
  return found ?? refuse("no_proposal", "There is no proposal to answer yet.");
}

function refuseSettled(): never {
  refuse("already_settled", "Everyone had accepted this, so it is settled.");
}
