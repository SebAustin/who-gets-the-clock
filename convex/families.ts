import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import {
  findCaller,
  findInvited,
  hasJoined,
  isStarter,
  requireInvited,
  requireStarter,
  siblingsOf,
} from "./lib/access";
import { clearAnswer } from "./answers";
import { erasePoints } from "./lib/keptPoints";
import { MAX_NAME_LENGTH, MAX_SIBLINGS, MIN_SIBLINGS } from "./lib/limits";
import { nameKey, tidyText } from "./lib/names";
import { limitStarting } from "./lib/rateLimits";
import { refuse } from "./lib/refuse";
import { removeFamily } from "./lib/removeFamily";
import { hashSecret, newSecret } from "./lib/secrets";
import { familyState, siblingAnswer } from "./schema";

/**
 * Starts a Family. The first name is the starter's, who gets a personal link. The others get
 * one-time invites to pass on. Secrets are returned once, here only.
 */
export const start = mutation({
  args: { names: v.array(v.string()) },
  returns: v.array(
    v.object({ siblingId: v.id("siblings"), name: v.string(), secret: v.string() }),
  ),
  handler: async (ctx, args) => {
    const names = checkNames(args.names);
    await limitStarting(ctx);
    const familyId = await ctx.db.insert("families", {
      state: "gathering",
      activeAt: Date.now(),
    });

    return await Promise.all(
      names.map(async (name, position) => {
        const secret = newSecret();
        const siblingId = await ctx.db.insert("siblings", {
          familyId,
          name,
          position,
          linkHash: await hashSecret(secret),
          ...(position === 0 ? { joinedAt: Date.now() } : {}),
        });
        return { siblingId, name, secret };
      }),
    );
  },
});

const siblingView = v.object({
  id: v.id("siblings"),
  name: v.string(),
  isYou: v.boolean(),
  isStarter: v.boolean(),
  hasJoined: v.boolean(),
  hasSealed: v.boolean(),
  answer: v.union(v.null(), siblingAnswer),
  wasReplacedAfterJoining: v.boolean(),
});

/** What a link opens. Wrong, used and replaced links all give `null`, so none says more. */
export const view = query({
  args: { secret: v.string() },
  returns: v.union(
    v.null(),
    v.object({ kind: v.literal("invite"), name: v.string(), starterName: v.string() }),
    v.object({
      kind: v.literal("family"),
      state: familyState,
      isSample: v.boolean(),
      /** Only ever true of a sample: a real Family is never told what others want. */
      isContested: v.boolean(),
      hasReopened: v.boolean(),
      /** Whether everyone had accepted, now or before a link was replaced. */
      wasSettled: v.boolean(),
      siblings: v.array(siblingView),
    }),
  ),
  handler: async (ctx, { secret }) => {
    const invited = await findInvited(ctx, secret);
    if (invited) {
      const starter = (await siblingsOf(ctx, invited.familyId)).find(isStarter);
      return { kind: "invite" as const, name: invited.name, starterName: starter?.name ?? "" };
    }

    const caller = await findCaller(ctx, secret);
    const family = caller && (await ctx.db.get("families", caller.familyId));
    if (!family) return null;
    const siblings = await siblingsOf(ctx, caller.familyId);
    return {
      kind: "family" as const,
      state: family.state,
      isSample: family.isSample === true,
      isContested: family.isSample === true && family.isContested === true,
      hasReopened: family.reopenedAt !== undefined,
      wasSettled: family.settledAt !== undefined,
      siblings: siblings.map((sibling) => ({
        id: sibling._id,
        name: sibling.name,
        isYou: sibling._id === caller._id,
        isStarter: isStarter(sibling),
        hasJoined: hasJoined(sibling),
        hasSealed: sibling.sealedAt !== undefined,
        answer: sibling.answer ?? null,
        wasReplacedAfterJoining: sibling.linkReplacedAt !== undefined,
      })),
    };
  },
});

/** Accepts an invite: it stops working, and the Sibling gets a link only they have seen. */
export const join = mutation({
  args: { secret: v.string() },
  returns: v.object({ secret: v.string() }),
  handler: async (ctx, args) => {
    const invited = await requireInvited(ctx, args.secret);
    const secret = newSecret();
    await ctx.db.patch("siblings", invited._id, {
      linkHash: await hashSecret(secret),
      joinedAt: Date.now(),
    });
    return { secret };
  },
});

/**
 * Stops a Sibling's link at once, on every phone. The starter's own is swapped for a new
 * personal link. Anyone else gets a new invite and loses their answer, and their Points, which
 * the new link must never show. A Proposal already made stands. If they had joined, everyone
 * can see that it was replaced.
 */
export const replaceLink = mutation({
  args: { secret: v.string(), siblingId: v.id("siblings") },
  returns: v.object({ secret: v.string() }),
  handler: async (ctx, args) => {
    const starter = await requireStarter(ctx, args.secret);
    if ((await ctx.db.get("families", starter.familyId))?.isSample) {
      refuse("sample_links", "Links can’t be replaced in a sample, because you play everyone.");
    }
    const sibling = await ctx.db.get("siblings", args.siblingId);
    if (!sibling || sibling.familyId !== starter.familyId) {
      refuse("sibling_not_found", "That person isn't part of this family.");
    }

    const secret = newSecret();
    const isOwnLink = sibling._id === starter._id;
    if (!isOwnLink) {
      await erasePoints(ctx, sibling._id);
      await clearAnswer(ctx, sibling);
    }
    await ctx.db.patch("siblings", sibling._id, {
      linkHash: await hashSecret(secret),
      ...(isOwnLink ? {} : { joinedAt: undefined, sealedAt: undefined }),
      ...(!isOwnLink && hasJoined(sibling) ? { linkReplacedAt: Date.now() } : {}),
    });
    return { secret };
  },
});

/** Deletes everything about the Family at once, on every phone. There is no way back. */
export const remove = mutation({
  args: { secret: v.string() },
  returns: v.null(),
  handler: async (ctx, { secret }) => {
    const { familyId } = await requireStarter(ctx, secret);
    await removeFamily(ctx, familyId);
    return null;
  },
});

function checkNames(rawNames: readonly string[]): string[] {
  if (rawNames.length < MIN_SIBLINGS || rawNames.length > MAX_SIBLINGS) {
    refuse("family_size", "A family here is two to four people.");
  }
  const names = rawNames.map(tidyText);
  if (names.some((name) => nameKey(name) === "")) {
    refuse("name_missing", "Everyone needs a name.");
  }
  if (names.some((name) => name.length > MAX_NAME_LENGTH)) {
    refuse("name_too_long", `Names can be up to ${MAX_NAME_LENGTH} characters.`);
  }
  if (new Set(names.map(nameKey)).size < names.length) {
    refuse("name_repeated", "Two people have the same name. Add an initial to tell them apart.");
  }
  return names;
}
