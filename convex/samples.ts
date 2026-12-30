import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, mutation, type MutationCtx } from "./_generated/server";
import { checkPhoto } from "./lib/photos";
import { withoutZeros } from "./lib/points";
import { limitSamples } from "./lib/rateLimits";
import { checkRecording } from "./lib/recordings";
import { removeFamily } from "./lib/removeFamily";
import { SAMPLE_FILES } from "./lib/sampleFiles";
import { SAMPLE_HOURS, SAMPLE_NAMES, SAMPLES } from "./lib/samples";
import { hashSecret, newSecret } from "./lib/secrets";

/**
 * A Family of the visitor's own, in which Ben and Cleo have already Sealed. Only the starting
 * data is made up: everything after this uses the same functions as any Family. Returns the
 * personal link of every seat, Ana's first, because the visitor plays them all.
 */
export const start = mutation({
  args: { kind: v.union(v.literal("different"), v.literal("contested")) },
  returns: v.array(v.object({ name: v.string(), secret: v.string() })),
  handler: async (ctx, { kind }) => {
    await limitSamples(ctx);
    const { objects, stories, choices } = SAMPLES[kind];
    const now = Date.now();
    const familyId = await ctx.db.insert("families", {
      state: "choosing",
      isSample: true,
      ...(kind === "contested" ? { isContested: true as const } : {}),
      activeAt: now,
    });

    const siblingIds: Id<"siblings">[] = [];
    const seats: { name: string; secret: string }[] = [];
    for (const [position, name] of SAMPLE_NAMES.entries()) {
      const secret = newSecret();
      const linkHash = await hashSecret(secret);
      const sealed = position === 0 ? {} : { sealedAt: now };
      siblingIds.push(
        await ctx.db.insert("siblings", { familyId, name, position, linkHash, joinedAt: now, ...sealed }),
      );
      seats.push({ name, secret });
    }

    const objectIds: Id<"objects">[] = [];
    for (const { name, description, picture, addedBy } of objects) {
      const photoId = await sharedFile(ctx, picture, checkPhoto);
      if (!photoId) throw new Error(`The picture "${picture}" is missing. Run npm run samples`);
      const row = { familyId, name, description, photoId, addedBy: siblingIds[addedBy]! };
      objectIds.push(await ctx.db.insert("objects", row));
    }
    for (const { object, speaker, words, voice } of stories) {
      const recordingId = await sharedFile(ctx, voice, checkRecording);
      await ctx.db.insert("stories", {
        familyId,
        objectId: objectIds[object]!,
        speakerId: siblingIds[speaker]!,
        words,
        ...(recordingId ? { recordingId } : {}),
      });
    }
    for (const [i, given] of [choices.Ben, choices.Cleo].entries()) {
      const points = Object.fromEntries(objectIds.map((id, j) => [id, given[j]!]));
      await ctx.db.insert("points", { siblingId: siblingIds[i + 1]!, points: withoutZeros(points) });
    }

    await ctx.scheduler.runAfter(SAMPLE_HOURS * 3600 * 1000, internal.samples.expire, { familyId });
    return seats;
  },
});

export const expire = internalMutation({
  args: { familyId: v.id("families") },
  returns: v.null(),
  handler: async (ctx, { familyId }) => {
    const family = await ctx.db.get("families", familyId);
    if (family?.isSample) await removeFamily(ctx, familyId);
    return null;
  },
});

/** Stored by the first sample that needs it, then shared by all. `null` if we don't have it. */
async function sharedFile(
  ctx: MutationCtx,
  name: string,
  check: (bytes: ArrayBuffer) => Blob,
): Promise<Id<"_storage"> | null> {
  const packed = SAMPLE_FILES[name];
  if (!packed) return null;
  const key = `${name}-${packed.version}`;
  const kept = await ctx.db
    .query("sampleFiles")
    .withIndex("by_key", (q) => q.eq("key", key))
    .unique();
  if (kept) return kept.fileId;
  const bytes = Uint8Array.from(atob(packed.base64), (char) => char.charCodeAt(0));
  const fileId = await ctx.storage.store(check(bytes.buffer));
  await ctx.db.insert("sampleFiles", { key, fileId });
  return fileId;
}
