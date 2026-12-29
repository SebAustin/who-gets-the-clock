import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx } from "./_generated/server";
import { findCaller, objectsOf, requireCaller, requireState, siblingsOf } from "./lib/access";
import { MAX_DESCRIPTION_LENGTH, MAX_OBJECT_NAME_LENGTH, MAX_OBJECTS } from "./lib/limits";
import { nameKey, tidyText } from "./lib/names";
import { checkPhoto } from "./lib/photos";
import { limitSavingFile, waitToSendFile } from "./lib/rateLimits";
import { refuse } from "./lib/refuse";
import { storiesAbout } from "./stories";

/** Every Object in the caller's Family, oldest first. `null` for a link that opens nothing. */
export const list = query({
  args: { secret: v.string() },
  returns: v.union(
    v.null(),
    v.array(
      v.object({
        id: v.id("objects"),
        name: v.string(),
        description: v.string(),
        /** Changes with the photo, so phones know to fetch it again from `/photo`. */
        photoVersion: v.string(),
        addedBy: v.string(),
        isYours: v.boolean(),
      }),
    ),
  ),
  handler: async (ctx, { secret }) => {
    const caller = await findCaller(ctx, secret);
    if (!caller) return null;

    const [siblings, objects] = await Promise.all([
      siblingsOf(ctx, caller.familyId),
      objectsOf(ctx, caller.familyId),
    ]);
    return objects.map((object) => ({
      id: object._id,
      name: object.name,
      description: object.description,
      photoVersion: object.photoId,
      addedBy: siblings.find((sibling) => sibling._id === object.addedBy)?.name ?? "",
      isYours: object.addedBy === caller._id,
    }));
  },
});

/**
 * The photo behind an Object, if this link may see it and the allowance is not used up. A
 * mutation, because it counts what is about to be sent. Takes any text as an id.
 */
export const claimPhoto = internalMutation({
  args: { secret: v.string(), id: v.string() },
  returns: v.union(
    v.null(),
    v.object({ fileId: v.id("_storage") }),
    v.object({ waitMs: v.number() }),
  ),
  handler: async (ctx, args) => {
    const caller = await findCaller(ctx, args.secret);
    const objectId = ctx.db.normalizeId("objects", args.id);
    const object = objectId && (await ctx.db.get("objects", objectId));
    if (!caller || !object || object.familyId !== caller.familyId) return null;
    const file = await ctx.db.system.get("_storage", object.photoId);
    if (!file) return null;
    const waitMs = await waitToSendFile(ctx, file.size);
    return waitMs > 0 ? { waitMs } : { fileId: object.photoId };
  },
});

/** The photo is stored in the same transaction, so a refused Object leaves no file behind. */
export const add = mutation({
  args: { secret: v.string(), name: v.string(), description: v.string(), photo: v.bytes() },
  returns: v.id("objects"),
  handler: async (ctx, args) => {
    const caller = await requireCaller(ctx, args.secret);
    await requireState(ctx, caller.familyId, "gathering");
    const words = checkWords(args);
    const photo = checkPhoto(args.photo);
    if ((await objectsOf(ctx, caller.familyId)).length >= MAX_OBJECTS) {
      refuse(
        "object_limit",
        "There are already twelve things on the table, the most we can share out fairly. Someone can remove one to make room.",
      );
    }
    await limitSavingFile(ctx, photo.size);
    return await ctx.db.insert("objects", {
      familyId: caller.familyId,
      addedBy: caller._id,
      ...words,
      photoId: await ctx.storage.store(photo),
    });
  },
});

/** Changes the words, and the photo if a new one is given. */
export const edit = mutation({
  args: {
    secret: v.string(),
    objectId: v.id("objects"),
    name: v.string(),
    description: v.string(),
    photo: v.optional(v.bytes()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const object = await requireOwnObject(ctx, args.secret, args.objectId);
    const words = checkWords(args);
    if (args.photo === undefined) {
      await ctx.db.patch("objects", object._id, words);
      return null;
    }
    const photo = checkPhoto(args.photo);
    await limitSavingFile(ctx, photo.size);
    const photoId = await ctx.storage.store(photo);
    await ctx.db.patch("objects", object._id, { ...words, photoId });
    await ctx.storage.delete(object.photoId);
    return null;
  },
});

export const remove = mutation({
  args: { secret: v.string(), objectId: v.id("objects") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const object = await requireOwnObject(ctx, args.secret, args.objectId);
    await removeOwnStory(ctx, object);
    await ctx.db.delete("objects", object._id);
    await ctx.storage.delete(object.photoId);
    return null;
  },
});

/** The remover's own Story goes with the Object. Only its speaker may delete any other. */
async function removeOwnStory(ctx: MutationCtx, object: Doc<"objects">): Promise<void> {
  const stories = await storiesAbout(ctx, object._id);
  const others = stories.filter((story) => story.speakerId !== object.addedBy);
  if (others.length > 0) {
    const siblings = await siblingsOf(ctx, object.familyId);
    const names = siblings
      .filter((sibling) => others.some((story) => story.speakerId === sibling._id))
      .map((sibling) => sibling.name)
      .join(" and ");
    refuse("object_has_stories", `This holds a story from ${names}. Only they can delete it.`);
  }
  for (const story of stories) {
    await ctx.db.delete("stories", story._id);
    if (story.recordingId) await ctx.storage.delete(story.recordingId);
  }
}

/** Only the Sibling who added an Object may change it, while gathering. Other Families learn nothing. */
async function requireOwnObject(ctx: MutationCtx, secret: string, objectId: Id<"objects">) {
  const caller = await requireCaller(ctx, secret);
  await requireState(ctx, caller.familyId, "gathering");
  const object = await ctx.db.get("objects", objectId);
  if (!object || object.familyId !== caller.familyId) {
    refuse("object_not_found", "This is no longer on the table.");
  }
  if (object.addedBy !== caller._id) {
    refuse("object_not_yours", "Only the person who added this can change it.");
  }
  return object;
}

function checkWords(words: { name: string; description: string }) {
  const name = tidyText(words.name);
  const description = tidyText(words.description);
  if (nameKey(name) === "") refuse("object_name_missing", "Please give it a name.");
  if (name.length > MAX_OBJECT_NAME_LENGTH) {
    refuse("object_name_too_long", `Names can be up to ${MAX_OBJECT_NAME_LENGTH} characters.`);
  }
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    refuse(
      "description_too_long",
      `Descriptions can be up to ${MAX_DESCRIPTION_LENGTH} characters.`,
    );
  }
  return { name, description };
}
