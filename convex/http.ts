import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { type ActionCtx, httpAction } from "./_generated/server";
import type { FileClaim } from "./lib/files";
import { receive as receiveProblem } from "./problems";

/**
 * The app may be served from another address. Any site may ask, because the answer depends
 * on the secret it sends, never on cookies.
 */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization",
} as const;

const http = httpRouter();

/**
 * Checks the private link every time, unlike a storage URL, which works for anyone who has
 * it. The secret comes in a header, so it stays out of addresses and logs.
 */
function serveFile(claim: (ctx: ActionCtx, secret: string, id: string) => Promise<FileClaim>, idName: string) {
  return httpAction(async (ctx, request) => {
    const secret = request.headers.get("Authorization")?.replace(/^Bearer /, "") ?? "";
    const id = new URL(request.url).searchParams.get(idName) ?? "";
    const claimed = await claim(ctx, secret, id);
    if (claimed && "waitMs" in claimed) {
      const retryAfter = String(Math.ceil(claimed.waitMs / 1000));
      return new Response(null, { status: 429, headers: { ...CORS, "Retry-After": retryAfter } });
    }
    const file = claimed && (await ctx.storage.get(claimed.fileId));
    if (!file) return new Response(null, { status: 404, headers: CORS });

    return new Response(file, {
      headers: {
        ...CORS,
        // Decided by us from the file's first bytes when it was saved.
        "Content-Type": file.type,
        // Nothing stays behind on a phone whose link is replaced. Sample files show nobody's home.
        "Cache-Control": claimed.isShared ? "private, max-age=86400" : "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}

const allowOtherSites = httpAction(async () => new Response(null, { status: 204, headers: CORS }));

http.route({
  path: "/photo",
  method: "GET",
  handler: serveFile(
    (ctx, secret, id) => ctx.runMutation(internal.objects.claimPhoto, { secret, id }),
    "object",
  ),
});
http.route({ path: "/photo", method: "OPTIONS", handler: allowOtherSites });

http.route({
  path: "/recording",
  method: "GET",
  handler: serveFile(
    (ctx, secret, id) => ctx.runMutation(internal.stories.claimRecording, { secret, id }),
    "story",
  ),
});
http.route({ path: "/recording", method: "OPTIONS", handler: allowOtherSites });

http.route({ path: "/problem", method: "POST", handler: receiveProblem });

export default http;
