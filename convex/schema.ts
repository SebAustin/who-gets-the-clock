import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/** In this order, except that one Reopening leads from `proposed` back to `choosing`. */
export const familyState = v.union(
  v.literal("gathering"),
  v.literal("choosing"),
  v.literal("revealing"),
  v.literal("proposed"),
  v.literal("settled"),
);

/** Asking to talk is the gentle way to say no. */
export const siblingAnswer = v.union(v.literal("accepted"), v.literal("talk"));

export default defineSchema({
  families: defineTable({
    state: familyState,
    /** Made up for a visitor to try, and deleted after a day. */
    isSample: v.optional(v.literal(true)),
    /** The sample in which everyone wants the same thing most. */
    isContested: v.optional(v.literal(true)),
    /** Set for good by the one Reopening. */
    reopenedAt: v.optional(v.number()),
    /** Set for good when everyone has accepted, even if a replaced link opens it again. */
    settledAt: v.optional(v.number()),
    /** Roughly when someone last used it, to within a day. */
    activeAt: v.optional(v.number()),
  })
    .index("by_activity", ["activeAt"])
    .index("by_sample", ["isSample"]),
  siblings: defineTable({
    familyId: v.id("families"),
    name: v.string(),
    /** The order the starter named them in. The starter is always 0. */
    position: v.number(),
    /** SHA-256 of the secret in this Sibling's private link. Never the secret itself. */
    linkHash: v.string(),
    /** Set when they accept their invite. Until then `linkHash` belongs to an invite. */
    joinedAt: v.optional(v.number()),
    /** Set for good if the starter replaces their link after they joined. */
    linkReplacedAt: v.optional(v.number()),
    /** Set when they seal their Points. All that others ever learn about them. */
    sealedAt: v.optional(v.number()),
    /** To the current Proposal. Everyone sees it. */
    answer: v.optional(siblingAnswer),
  })
    .index("by_family", ["familyId", "position"])
    .index("by_link_hash", ["linkHash"]),
  objects: defineTable({
    familyId: v.id("families"),
    addedBy: v.id("siblings"),
    name: v.string(),
    /** Read aloud in place of the photo. May be empty. */
    description: v.string(),
    photoId: v.id("_storage"),
  }).index("by_family", ["familyId"]),
  stories: defineTable({
    familyId: v.id("families"),
    objectId: v.id("objects"),
    speakerId: v.id("siblings"),
    words: v.string(),
    recordingId: v.optional(v.id("_storage")),
  })
    .index("by_family", ["familyId"])
    .index("by_object", ["objectId"]),
  /** Apart from `siblings`, so code that shows a Sibling to others never holds their Points. */
  points: defineTable({
    siblingId: v.id("siblings"),
    points: v.record(v.id("objects"), v.number()),
  }).index("by_sibling", ["siblingId"]),
  /** Pictures and recordings that every sample Family uses, so each is stored only once. */
  sampleFiles: defineTable({ key: v.string(), fileId: v.id("_storage") })
    .index("by_key", ["key"])
    .index("by_file", ["fileId"]),
  /** Holds only what the whole Family sees after the Reveal. Nobody's Points or own scores. */
  proposals: defineTable({
    familyId: v.id("families"),
    shares: v.array(
      v.object({ siblingId: v.id("siblings"), objectIds: v.array(v.id("objects")) }),
    ),
    unchosenObjectIds: v.array(v.id("objects")),
    wasTieBroken: v.boolean(),
    /**
     * What to talk about when someone prefers another Share: never whose Gap it is. Kept here,
     * because working it out later would change when a link is replaced, and so name someone.
     * Missing on the first Proposals ever made.
     */
    gapObjectIds: v.optional(v.array(v.id("objects"))),
    /** With the Points, reproduces the same split. */
    seed: v.number(),
  }).index("by_family", ["familyId"]),
});
