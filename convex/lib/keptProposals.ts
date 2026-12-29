import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** The Family and its Proposal, or `null` until the Reveal. Nothing may be said before that. */
export async function proposalOf(ctx: QueryCtx, familyId: Id<"families">) {
  const family = await ctx.db.get("families", familyId);
  if (family?.state !== "proposed" && family?.state !== "settled") return null;
  const proposal = await ctx.db
    .query("proposals")
    .withIndex("by_family", (q) => q.eq("familyId", familyId))
    .unique();
  return proposal && { family, proposal };
}
