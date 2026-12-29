const FAMILY_ROUTE = "#/family/";

/** The secret goes after the `#`, which browsers leave out of page requests. */
export function linkFor(secret: string, pageUrl: string): string {
  const { origin, pathname } = new URL(pageUrl);
  return `${origin}${pathname}${hashFor(secret)}`;
}

export function hashFor(secret: string): string {
  return `${FAMILY_ROUTE}${secret}`;
}

export function secretFromHash(hash: string): string | null {
  return hash.startsWith(FAMILY_ROUTE) ? hash.slice(FAMILY_ROUTE.length) : null;
}
