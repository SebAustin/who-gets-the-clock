import { v } from "convex/values";
import { internal } from "./_generated/api";
import { action, type ActionCtx, internalMutation } from "./_generated/server";
import { requireCaller } from "./lib/access";
import { waitToHearVoice } from "./lib/rateLimits";
import { refuse } from "./lib/refuse";
import { MAX_SESSION_SECONDS, OTHER_PRODUCTS, TOKEN_ADDRESS, TOKEN_LIFE_SECONDS } from "./lib/voice";

/**
 * A short-lived token that lets one phone send its sound straight to AssemblyAI. The key that
 * makes tokens stays here. Without a token, people can still record, and type the words.
 */
export const newToken = action({
  args: { secret: v.string() },
  returns: v.object({ token: v.string() }),
  handler: async (ctx, { secret }): Promise<{ token: string }> => {
    const isAllowed = await ctx.runMutation(internal.voice.claimSession, { secret });
    const token = isAllowed ? await askForToken(ctx) : null;
    if (token === null) {
      refuse("words_unavailable", "Words can’t appear right now. You can still record, and type them.");
    }
    return { token };
  },
});

export const claimSession = internalMutation({
  args: { secret: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { secret }) => {
    await requireCaller(ctx, secret);
    return (await waitToHearVoice(ctx)) === 0;
  },
});

/** Convex gives functions their settings here, and nothing else of Node. */
declare const process: { env: Readonly<Record<string, string | undefined>> };

/** `null` for any failure. The log says which kind, never the key or the answer itself. */
async function askForToken(ctx: ActionCtx): Promise<string | null> {
  const key = process.env.ASSEMBLYAI_API_KEY;
  if (!key) {
    console.error("ASSEMBLYAI_API_KEY is not set, so no words will appear");
    return null;
  }
  try {
    const response = await fetch(TOKEN_ADDRESS, {
      method: "POST",
      headers: { Authorization: key, "Content-Type": "application/json" },
      body: JSON.stringify({
        product: "streaming",
        expires_in_seconds: TOKEN_LIFE_SECONDS,
        max_session_duration_seconds: MAX_SESSION_SECONDS,
        // A token opens every product our account has, unless we say no to each.
        access: Object.fromEntries(
          OTHER_PRODUCTS.map((product) => [product, { enabled: false }] as const),
        ),
      }),
    });
    if (!response.ok) {
      return await failed(ctx, `AssemblyAI refused a token: ${response.status}`);
    }
    const answer: unknown = await response.json();
    return tokenIn(answer) ?? (await failed(ctx, "AssemblyAI gave no token"));
  } catch {
    return await failed(ctx, "AssemblyAI could not be reached");
  }
}

/** We hear about it, because on a phone it only looks like missing words. */
async function failed(ctx: ActionCtx, message: string): Promise<null> {
  console.error(message);
  await ctx.scheduler.runAfter(0, internal.problems.tellOwn, { message });
  return null;
}

function tokenIn(answer: unknown): string | null {
  if (typeof answer !== "object" || answer === null || !("token" in answer)) return null;
  return typeof answer.token === "string" && answer.token ? answer.token : null;
}
