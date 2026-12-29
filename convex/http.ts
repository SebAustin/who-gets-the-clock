import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";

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
http.route({
  path: "/photo",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const secret = request.headers.get("Authorization")?.replace(/^Bearer /, "") ?? "";
    const objectId = new URL(request.url).searchParams.get("object") ?? "";
    const claim = await ctx.runMutation(internal.objects.claimPhoto, { secret, objectId });
    if (claim?.waitMs !== undefined) {
      const retryAfter = String(Math.ceil(claim.waitMs / 1000));
      return new Response(null, { status: 429, headers: { ...CORS, "Retry-After": retryAfter } });
    }
    const photo = claim?.photoId && (await ctx.storage.get(claim.photoId));
    if (!photo) return new Response(null, { status: 404, headers: CORS });

    return new Response(photo, {
      headers: {
        ...CORS,
        "Content-Type": "image/jpeg",
        // Nothing stays behind on a phone whose link is replaced.
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }),
});

http.route({
  path: "/photo",
  method: "OPTIONS",
  handler: httpAction(async () => new Response(null, { status: 204, headers: CORS })),
});

export default http;
