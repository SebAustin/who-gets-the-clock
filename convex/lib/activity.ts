import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Notes that someone is using this Family, so the daily job leaves it alone. At most once a
 * day, because every change to a Family's row is sent to all of its phones.
 */
export async function noteActivity(ctx: MutationCtx, familyId: Id<"families">): Promise<void> {
  const family = await ctx.db.get("families", familyId);
  if (family && Date.now() - lastActiveAt(family) >= DAY_MS) {
    await ctx.db.patch("families", familyId, { activeAt: Date.now() });
  }
}

/** The first Families ever made have no note. */
export function lastActiveAt(family: Doc<"families">): number {
  return family.activeAt ?? family._creationTime;
}
