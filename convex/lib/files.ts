import { type Infer, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { noteActivity } from "./activity";
import { waitToSendFile, waitToSendSampleFile } from "./rateLimits";

/** What `/photo` and `/recording` may do about a request. `null` when there is nothing to see. */
export const fileClaim = v.union(
  v.null(),
  v.object({ fileId: v.id("_storage"), isShared: v.boolean() }),
  v.object({ waitMs: v.number() }),
);
export type FileClaim = Infer<typeof fileClaim>;

/**
 * For a Sibling of this Family, who may see its files: counts one as sent, or says how long to
 * wait. Phones ask for photos whenever a place is opened, so it also counts as activity.
 */
export async function claimFile(
  ctx: MutationCtx,
  familyId: Id<"families">,
  fileId: Id<"_storage">,
): Promise<FileClaim> {
  await noteActivity(ctx, familyId);
  const file = await ctx.db.system.get("_storage", fileId);
  if (!file) return null;
  const isShared = await isSharedFile(ctx, fileId);
  const waitMs = await (isShared ? waitToSendSampleFile : waitToSendFile)(ctx, file.size);
  return waitMs > 0 ? { waitMs } : { fileId, isShared };
}

/** Deletes a photo or recording, unless it is one that all sample Families share. */
export async function deleteFile(ctx: MutationCtx, fileId: Id<"_storage">): Promise<void> {
  if (!(await isSharedFile(ctx, fileId))) await ctx.storage.delete(fileId);
}

async function isSharedFile(ctx: MutationCtx, fileId: Id<"_storage">): Promise<boolean> {
  const shared = await ctx.db
    .query("sampleFiles")
    .withIndex("by_file", (q) => q.eq("fileId", fileId))
    .first();
  return shared !== null;
}
