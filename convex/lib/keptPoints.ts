import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/** Only for the Sibling's own view and for the split. Never send it to anyone else (ADR-0002). */
export async function pointsOf(
  ctx: QueryCtx,
  siblingId: Id<"siblings">,
): Promise<Doc<"points"> | null> {
  return await ctx.db
    .query("points")
    .withIndex("by_sibling", (q) => q.eq("siblingId", siblingId))
    .unique();
}

/** For a replaced link, so the new one never shows the old Points (ADR-0003). */
export async function erasePoints(ctx: MutationCtx, siblingId: Id<"siblings">): Promise<void> {
  const kept = await pointsOf(ctx, siblingId);
  if (kept) await ctx.db.delete("points", kept._id);
}
