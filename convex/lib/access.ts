import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { noteActivity } from "./activity";
import { MAX_OBJECTS, MAX_SIBLINGS } from "./limits";
import { refuse } from "./refuse";
import { hashSecret, looksLikeSecret } from "./secrets";

type Sibling = Doc<"siblings">;

/**
 * Works out who is calling from the secret in their personal link. Every function that
 * reads or changes a Family starts here; none accepts the caller's identity directly.
 * An invite is not enough: the starter has seen it (ADR-0003).
 */
export async function findCaller(ctx: QueryCtx, secret: string): Promise<Sibling | null> {
  const sibling = await findByLink(ctx, secret);
  return sibling && hasJoined(sibling) ? sibling : null;
}

/** The Sibling an unopened invite is for. */
export async function findInvited(ctx: QueryCtx, secret: string): Promise<Sibling | null> {
  const sibling = await findByLink(ctx, secret);
  return sibling && !hasJoined(sibling) ? sibling : null;
}

/** For everything that changes something, which also shows that the Family is still in use. */
export async function requireCaller(ctx: MutationCtx, secret: string): Promise<Sibling> {
  const caller = (await findCaller(ctx, secret)) ?? refuseLink();
  await noteActivity(ctx, caller.familyId);
  return caller;
}

export async function requireInvited(ctx: MutationCtx, secret: string): Promise<Sibling> {
  const invited = (await findInvited(ctx, secret)) ?? refuseLink();
  await noteActivity(ctx, invited.familyId);
  return invited;
}

export async function requireStarter(ctx: MutationCtx, secret: string): Promise<Sibling> {
  const caller = await requireCaller(ctx, secret);
  if (!isStarter(caller)) refuse("starter_only", "Only the person who started this can do that.");
  return caller;
}

export function isStarter(sibling: Sibling): boolean {
  return sibling.position === 0;
}

/** Before joining, a Sibling's link is an invite. After, it is a personal link. */
export function hasJoined(sibling: Sibling): boolean {
  return sibling.joinedAt !== undefined;
}

/** In the order the starter named them. */
export async function siblingsOf(ctx: QueryCtx, familyId: Id<"families">): Promise<Sibling[]> {
  return await ctx.db
    .query("siblings")
    .withIndex("by_family", (q) => q.eq("familyId", familyId))
    .take(MAX_SIBLINGS);
}

/** Oldest first. */
export async function objectsOf(
  ctx: QueryCtx,
  familyId: Id<"families">,
): Promise<Doc<"objects">[]> {
  return await ctx.db
    .query("objects")
    .withIndex("by_family", (q) => q.eq("familyId", familyId))
    .take(MAX_OBJECTS);
}

/** Objects change only while gathering, Points only while choosing. */
export async function requireState(
  ctx: QueryCtx,
  familyId: Id<"families">,
  state: Doc<"families">["state"],
): Promise<void> {
  const family = await ctx.db.get("families", familyId);
  if (family?.state === state) return;
  if (state === "gathering") {
    refuse("objects_fixed", "The choosing has started, so what is on the table can’t change.");
  }
  refuse("points_not_open", "Choosing isn’t open.");
}

async function findByLink(ctx: QueryCtx, secret: string): Promise<Sibling | null> {
  if (!looksLikeSecret(secret)) return null;
  const linkHash = await hashSecret(secret);
  return await ctx.db
    .query("siblings")
    .withIndex("by_link_hash", (q) => q.eq("linkHash", linkHash))
    .unique();
}

function refuseLink(): never {
  refuse("link_not_found", "This link doesn't open anything.");
}
