import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { objectsOf, siblingsOf } from "./access";
import { deleteFile } from "./files";
import { erasePoints } from "./keptPoints";
import { MAX_OBJECTS, MAX_SIBLINGS } from "./limits";

/** Removes every row, photo and recording. Safe to run again, and for a Family already gone. */
export async function removeFamily(ctx: MutationCtx, familyId: Id<"families">): Promise<void> {
  const [siblings, objects, stories, proposals] = await Promise.all([
    siblingsOf(ctx, familyId),
    objectsOf(ctx, familyId),
    ctx.db
      .query("stories")
      .withIndex("by_family", (q) => q.eq("familyId", familyId))
      .take(MAX_OBJECTS * MAX_SIBLINGS),
    ctx.db
      .query("proposals")
      .withIndex("by_family", (q) => q.eq("familyId", familyId))
      .take(1),
  ]);
  for (const { _id, recordingId } of stories) {
    if (recordingId) await deleteFile(ctx, recordingId);
    await ctx.db.delete("stories", _id);
  }
  for (const { _id, photoId } of objects) {
    await deleteFile(ctx, photoId);
    await ctx.db.delete("objects", _id);
  }
  for (const { _id } of siblings) {
    await erasePoints(ctx, _id);
    await ctx.db.delete("siblings", _id);
  }
  for (const { _id } of proposals) await ctx.db.delete("proposals", _id);
  if (await ctx.db.get("families", familyId)) await ctx.db.delete("families", familyId);
}
