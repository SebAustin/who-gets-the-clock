const SECRET_BYTES = 32;

/** 32 random bytes as base64url: 43 characters that are safe in a link. */
const SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function newSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(SECRET_BYTES));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

export function looksLikeSecret(value: string): boolean {
  return SECRET_PATTERN.test(value);
}

/** A plain hash is enough here: 256 random bits cannot be guessed, unlike a password. */
export async function hashSecret(secret: string): Promise<string> {
  return await hashText(secret);
}

/** SHA-256 as hex. */
export async function hashText(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A fair coin for equal splits: any 32-bit whole number, equally likely. */
export function newSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}
