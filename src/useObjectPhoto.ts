import { useEffect, useState } from "react";
import { photoAddress } from "./lib/photoAddress";
import type { FamilyObject } from "./ObjectsOnTable";

type Loaded = Readonly<{ url?: string; hasFailed: boolean }>;

export type ObjectPhotoState = Loaded & Readonly<{ retry: () => void }>;

const LOADING: Loaded = { hasFailed: false };

/**
 * Fetches a photo with the private link in a header, which an `<img>` cannot do. That keeps
 * the secret out of addresses and lets the server check it every time.
 */
export function useObjectPhoto({ id, photoVersion }: FamilyObject, secret: string): ObjectPhotoState {
  const [loaded, setLoaded] = useState(LOADING);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    let url: string | undefined;
    fetchPhoto(id, secret, request.signal).then(
      (photo) => {
        if (request.signal.aborted) return;
        url = URL.createObjectURL(photo);
        setLoaded({ url, hasFailed: false });
      },
      () => {
        if (!request.signal.aborted) setLoaded({ hasFailed: true });
      },
    );
    return () => {
      request.abort();
      if (url) URL.revokeObjectURL(url);
      setLoaded(LOADING);
    };
  }, [id, photoVersion, secret, attempt]);

  return { ...loaded, retry: () => setAttempt(attempt + 1) };
}

async function fetchPhoto(objectId: string, secret: string, signal: AbortSignal): Promise<Blob> {
  const response = await fetch(photoAddress(objectId), {
    headers: { Authorization: `Bearer ${secret}` },
    signal,
  });
  if (!response.ok) throw new Error(`Photo request failed with status ${response.status}`);
  return await response.blob();
}
