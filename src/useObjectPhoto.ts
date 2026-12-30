import { useEffect, useState } from "react";
import { fetchPrivateFile } from "./lib/privateFiles";
import { reportProblem } from "./lib/reports";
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
    fetchPrivateFile({ kind: "photo", object: id }, secret, request.signal).then(
      (photo) => {
        if (request.signal.aborted) return;
        url = URL.createObjectURL(photo);
        setLoaded({ url, hasFailed: false });
      },
      (error: unknown) => {
        if (request.signal.aborted) return;
        reportProblem(error);
        setLoaded({ hasFailed: true });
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
