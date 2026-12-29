import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type QueryCtx } from "./_generated/server";
import { findCaller, requireCaller, siblingsOf } from "./lib/access";
import { MAX_OBJECTS, MAX_SIBLINGS, MAX_STORY_LENGTH } from "./lib/limits";
import { nameKey, tidyParagraphs } from "./lib/names";
import { limitSavingFile, waitToSendFile } from "./lib/rateLimits";
import { checkRecording } from "./lib/recordings";
import { refuse } from "./lib/refuse";

/** Every Story in the caller's Family, oldest first. `null` for a link that opens nothing. */
export const list = query({
  args: { secret: v.string() },
  returns: v.union(
    v.null(),
    v.array(
      v.object({
        id: v.id("stories"),
        objectId: v.id("objects"),
        speaker: v.string(),
        isYours: v.boolean(),
        /** Empty when only the recording was kept. */
        words: v.string(),
        /** Fetched from `/recording`, which checks the link again. */
        hasRecording: v.boolean(),
      }),
    ),
  ),
  handler: async (ctx, { secret }) => {
    const caller = await findCaller(ctx, secret);
    if (!caller) return null;
    const [siblings, stories] = await Promise.all([
      siblingsOf(ctx, caller.familyId),
      ctx.db
        .query("stories")
        .withIndex("by_family", (q) => q.eq("familyId", caller.familyId))
        .take(MAX_OBJECTS * MAX_SIBLINGS),
    ]);
    return stories.map((story) => ({
      id: story._id,
      objectId: story.objectId,
      speaker: siblings.find((sibling) => sibling._id === story.speakerId)?.name ?? "",
      isYours: story.speakerId === caller._id,
      words: story.words,
      hasRecording: story.recordingId !== undefined,
    }));
  },
});

/** One Story per Sibling for each Object: words, a recording, or both. */
export const tell = mutation({
  args: {
    secret: v.string(),
    objectId: v.id("objects"),
    words: v.string(),
    recording: v.optional(v.bytes()),
  },
  returns: v.id("stories"),
  handler: async (ctx, args) => {
    const caller = await requireCaller(ctx, args.secret);
    const object = await ctx.db.get("objects", args.objectId);
    if (!object || object.familyId !== caller.familyId) {
      refuse("object_not_found", "This is no longer on the table.");
    }
    if ((await storiesAbout(ctx, object._id)).some((story) => story.speakerId === caller._id)) {
      refuse("story_exists", "You have already told a story about this. Delete it to tell another.");
    }

    const words = checkWords(args.words, args.recording !== undefined);
    const recording = args.recording === undefined ? undefined : checkRecording(args.recording);
    if (recording) await limitSavingFile(ctx, recording.size);
    return await ctx.db.insert("stories", {
      familyId: caller.familyId,
      objectId: object._id,
      speakerId: caller._id,
      words,
      ...(recording ? { recordingId: await ctx.storage.store(recording) } : {}),
    });
  },
});

/** Only the speaker can delete a Story, at any time. */
export const remove = mutation({
  args: { secret: v.string(), storyId: v.id("stories") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const caller = await requireCaller(ctx, args.secret);
    const story = await ctx.db.get("stories", args.storyId);
    if (!story || story.familyId !== caller.familyId) {
      refuse("story_not_found", "This story is already gone.");
    }
    if (story.speakerId !== caller._id) {
      refuse("story_not_yours", "Only the person who told this story can delete it.");
    }
    await ctx.db.delete("stories", story._id);
    if (story.recordingId) await ctx.storage.delete(story.recordingId);
    return null;
  },
});

/** Like `claimPhoto`: whether this link may hear this Story now. Takes any text as an id. */
export const claimRecording = internalMutation({
  args: { secret: v.string(), id: v.string() },
  returns: v.union(
    v.null(),
    v.object({ fileId: v.id("_storage") }),
    v.object({ waitMs: v.number() }),
  ),
  handler: async (ctx, args) => {
    const caller = await findCaller(ctx, args.secret);
    const storyId = ctx.db.normalizeId("stories", args.id);
    const story = storyId && (await ctx.db.get("stories", storyId));
    if (!caller || !story?.recordingId || story.familyId !== caller.familyId) return null;
    const file = await ctx.db.system.get("_storage", story.recordingId);
    if (!file) return null;
    const waitMs = await waitToSendFile(ctx, file.size);
    return waitMs > 0 ? { waitMs } : { fileId: story.recordingId };
  },
});

export async function storiesAbout(
  ctx: QueryCtx,
  objectId: Id<"objects">,
): Promise<Doc<"stories">[]> {
  return await ctx.db
    .query("stories")
    .withIndex("by_object", (q) => q.eq("objectId", objectId))
    .take(MAX_SIBLINGS);
}

function checkWords(rawWords: string, hasRecording: boolean): string {
  const words = tidyParagraphs(rawWords);
  if (nameKey(words) === "" && !hasRecording) {
    refuse("story_empty", "Tell it aloud or type a few words first.");
  }
  if (words.length > MAX_STORY_LENGTH) {
    refuse("story_too_long", `Stories can be up to ${MAX_STORY_LENGTH} characters.`);
  }
  return words;
}
