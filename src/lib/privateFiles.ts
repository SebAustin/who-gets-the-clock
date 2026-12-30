export type PrivateFile = Readonly<{ kind: "photo"; object: string } | { kind: "recording"; story: string }>;

/**
 * Online, one server gives out both the website and the files, so we ask where the page came
 * from. During development they are apart, and the setting says where.
 */
export function serverAddress(): string {
  return import.meta.env.DEV ? import.meta.env.VITE_CONVEX_SITE_URL : location.origin;
}

export function addressOf(
  file: PrivateFile,
  server: string = serverAddress(),
): string {
  const url = new URL(`/api/${file.kind}`, server);
  if (file.kind === "photo") url.searchParams.set("object", file.object);
  else url.searchParams.set("story", file.story);
  return url.href;
}

/** The private link goes in a header, so it stays out of addresses and is checked every time. */
export async function fetchPrivateFile(
  file: PrivateFile,
  secret: string,
  signal?: AbortSignal,
): Promise<Blob> {
  const response = await fetch(addressOf(file), {
    headers: { Authorization: `Bearer ${secret}` },
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) throw new Error(`Asking for a ${file.kind} failed: ${response.status}`);
  return await response.blob();
}
