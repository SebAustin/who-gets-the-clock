import { useRef, useState } from "react";
import { reportProblem } from "./lib/reports";

export type SaveState = "saved" | "saving" | "failed";

/**
 * One save at a time, then only the newest value, so dragging a slider does not send every
 * step. `unsaved` is what to show until everything has arrived.
 */
export function useLatestSave<T>(send: (value: T) => Promise<unknown>) {
  const [unsaved, setUnsaved] = useState<T | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const running = useRef<Promise<void> | null>(null);
  const newest = useRef<T | null>(null);

  function save(value: T): void {
    setUnsaved(value);
    setHasFailed(false);
    newest.current = value;
    running.current ??= sendNewest();
  }

  async function sendNewest(): Promise<void> {
    try {
      while (newest.current !== null) {
        const next: T = newest.current;
        newest.current = null;
        await send(next);
      }
      setUnsaved(null);
    } catch (error) {
      reportProblem(error);
      setHasFailed(true);
    } finally {
      running.current = null;
    }
  }

  /** Resolves when nothing is on its way, whether or not it worked. */
  const finished = async () => {
    await running.current;
  };
  const state: SaveState = hasFailed ? "failed" : unsaved === null ? "saved" : "saving";
  return { unsaved, state, save, finished };
}
