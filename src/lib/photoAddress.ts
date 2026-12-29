/**
 * Where to ask for a photo. Online, one server gives out both the website and the photos, so we
 * ask where the page came from. During development they are apart, and the setting says where.
 */
export function photoAddress(
  objectId: string,
  server: string = import.meta.env.DEV ? import.meta.env.VITE_CONVEX_SITE_URL : location.origin,
): string {
  const url = new URL("/api/photo", server);
  url.searchParams.set("object", objectId);
  return url.href;
}
