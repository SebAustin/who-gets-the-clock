import { createLinkStore } from "./rememberedLinks";

/** Which links belong to the same sample, because the server can't show a link twice. */
const store = createLinkStore(() => window.localStorage, "sample-seats");
/** Never part of a link. */
const BETWEEN = " ";

export function rememberSeats(secrets: readonly string[]): void {
  store.remember(Object.fromEntries(secrets.map((secret) => [secret, secrets.join(BETWEEN)])));
}

/** Every seat's link, in the order of the Siblings. Empty on a phone that didn't start it. */
export function seatsWith(secret: string): readonly string[] {
  return store.recall()[secret]?.split(BETWEEN) ?? [];
}
