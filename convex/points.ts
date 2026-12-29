import { type Infer, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import {
  findCaller,
  objectsOf,
  requireCaller,
  requireStarter,
  requireState,
  siblingsOf,
} from "./lib/access";
import { pointsOf } from "./lib/keptPoints";
import { problemKeeping, problemSealing, withoutZeros } from "./lib/points";
import { refuse } from "./lib/refuse";
import { proposeOnceAllSealed } from "./proposals";

const pointsByObject = v.record(v.id("objects"), v.number());
type ObjectPoints = Infer<typeof pointsByObject>;

/** The caller's own Points. No function returns anyone else's (ADR-0002). */
export const mine = query({
  args: { secret: v.string() },
  returns: v.union(v.null(), v.object({ points: pointsByObject, isSealed: v.boolean() })),
  handler: async (ctx, { secret }) => {
    const caller = await findCaller(ctx, secret);
    if (!caller) return null;
    const kept = await pointsOf(ctx, caller._id);
    return { points: kept?.points ?? {}, isSealed: caller.sealedAt !== undefined };
  },
});

/** The starter fixes the Objects, and everyone can start choosing. Safe to tap twice. */
export const open = mutation({
  args: { secret: v.string() },
  returns: v.null(),
  handler: async (ctx, { secret }) => {
    const { familyId } = await requireStarter(ctx, secret);
    const family = await ctx.db.get("families", familyId);
    if (family?.state !== "gathering") return null;

    const [siblings, objects] = await Promise.all([
      siblingsOf(ctx, familyId),
      objectsOf(ctx, familyId),
    ]);
    if (objects.length < siblings.length) {
      refuse(
        "too_few_objects",
        `Put at least ${siblings.length} things on the table first, one for each person.`,
      );
    }
    await ctx.db.patch("families", familyId, { state: "choosing" });
    return null;
  },
});

/** Keeps unfinished Points. Always takes the full set, so a lost save is healed by the next. */
export const save = mutation({
  args: { secret: v.string(), points: pointsByObject },
  returns: v.null(),
  handler: async (ctx, args) => {
    const caller = await requireChoosing(ctx, args.secret);
    await requireOnTable(ctx, caller.familyId, args.points);
    const problem = problemKeeping(args.points);
    if (problem) refuse(problem.code, problem.message);
    await keep(ctx, caller._id, args.points);
    return null;
  },
});

/**
 * Commits the Points given, for good. They are what the Sibling had on screen. The last Sibling
 * to seal also starts the Reveal.
 */
export const seal = mutation({
  args: { secret: v.string(), points: pointsByObject },
  returns: v.null(),
  handler: async (ctx, args) => {
    const caller = await requireChoosing(ctx, args.secret);
    await requireOnTable(ctx, caller.familyId, args.points);
    const siblings = await siblingsOf(ctx, caller.familyId);
    const problem = problemSealing(args.points, siblings.length);
    if (problem) refuse(problem.code, problem.message);
    await keep(ctx, caller._id, args.points);
    await ctx.db.patch("siblings", caller._id, { sealedAt: Date.now() });
    await proposeOnceAllSealed(ctx, caller.familyId);
    return null;
  },
});

async function requireChoosing(ctx: MutationCtx, secret: string): Promise<Doc<"siblings">> {
  const caller = await requireCaller(ctx, secret);
  await requireState(ctx, caller.familyId, "choosing");
  if (caller.sealedAt !== undefined) {
    refuse("already_sealed", "Your points are sealed, so they can’t change now.");
  }
  return caller;
}

/** Also keeps what is stored small: a set can never name more Objects than the table holds. */
async function requireOnTable(
  ctx: MutationCtx,
  familyId: Id<"families">,
  points: ObjectPoints,
): Promise<void> {
  const onTable = new Set<string>((await objectsOf(ctx, familyId)).map((object) => object._id));
  if (Object.keys(points).some((objectId) => !onTable.has(objectId))) {
    refuse("object_not_found", "This is no longer on the table.");
  }
}

async function keep(
  ctx: MutationCtx,
  siblingId: Id<"siblings">,
  points: ObjectPoints,
): Promise<void> {
  const kept = await pointsOf(ctx, siblingId);
  const chosen = withoutZeros(points);
  if (kept) await ctx.db.patch("points", kept._id, { points: chosen });
  else await ctx.db.insert("points", { siblingId, points: chosen });
}
