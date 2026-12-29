const INVITES_SENT = "private-links";
const OWN_PLACES = "own-places";

export type Links = Readonly<Record<string, string>>;
type LinkStorage = Pick<Storage, "getItem" | "setItem">;

/**
 * Takes a function because a browser that blocks storage throws as soon as
 * `window.sessionStorage` is read. Links then last until the page is refreshed.
 */
export function createLinkStore(openStorage: () => LinkStorage, storageKey: string) {
  let inMemory: Links = {};
  const listeners = new Set<() => void>();

  function recall(): Links {
    return { ...readSaved(openStorage, storageKey), ...inMemory };
  }

  function remember(links: Links): void {
    inMemory = { ...inMemory, ...links };
    try {
      openStorage().setItem(storageKey, JSON.stringify(recall()));
    } catch {
      // Blocked or full storage: the copy in memory still works.
    }
    listeners.forEach((notify) => notify());
  }

  /** Also hears changes made in other tabs. Returns a function that stops listening. */
  function subscribe(notify: () => void): () => void {
    listeners.add(notify);
    window.addEventListener("storage", notify);
    return () => {
      listeners.delete(notify);
      window.removeEventListener("storage", notify);
    };
  }

  return { recall, remember, subscribe };
}

/**
 * The invites this tab made, by Sibling. The server keeps only hashes, so it cannot show one
 * twice. They are forgotten with the tab; after that they can be replaced.
 */
export const sentInvites = createLinkStore(() => window.sessionStorage, INVITES_SENT);

/**
 * The places this phone can open. An accepted invite leads to the personal link it became,
 * because people tap the invite in their messages again. A personal link this phone made or
 * knows leads to itself.
 */
export const ownPlaces = createLinkStore(() => window.localStorage, OWN_PLACES);

function readSaved(openStorage: () => LinkStorage, storageKey: string): Links {
  try {
    const saved: unknown = JSON.parse(openStorage().getItem(storageKey) ?? "{}");
    return isLinks(saved) ? saved : {};
  } catch {
    // Blocked storage or damaged data: the starter can still make new links.
    return {};
  }
}

function isLinks(value: unknown): value is Links {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((secret) => typeof secret === "string")
  );
}
