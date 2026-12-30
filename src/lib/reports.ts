import { ConvexError } from "convex/values";
import { describeError } from "../../convex/lib/problems";
import { serverAddress } from "./privateFiles";

/** One broken page can fail over and over. A few reports say as much as hundreds. */
const MAX_REPORTS = 10;

export function createReporter(send: (body: string) => void): (error: unknown) => void {
  const told = new Set<string>();
  return (error) => {
    if (isNormal(error) || told.size >= MAX_REPORTS) return;
    try {
      const problem = describeError(error, window.location.origin);
      const body = JSON.stringify(problem);
      if (!problem || told.has(body)) return;
      told.add(body);
      send(body);
    } catch {
      // Something is already wrong, and a report about it must not add to that.
    }
  };
}

/** Refusals we wrote to be read by people, no connection, and files of a link just replaced. */
function isNormal(error: unknown): boolean {
  if (error instanceof ConvexError || navigator.onLine === false) return true;
  return error instanceof Error && /^Asking for a \w+ failed: 404$/.test(error.message);
}

/** Tells our server that something broke: what kind of error and where, never what it said. */
export const reportProblem = createReporter((body) => {
  // Unlike `fetch`, it still arrives when the page is closing, and nobody waits for it.
  navigator.sendBeacon?.(`${serverAddress()}/api/problem`, body);
});

/** For what no part of the page caught. */
export function reportUncaught(): void {
  // Notices about resizing, and what extensions throw, often come without a real error.
  const tell = (error: unknown) => error instanceof Error && reportProblem(error);
  window.addEventListener("error", ({ error }) => tell(error));
  window.addEventListener("unhandledrejection", ({ reason }) => tell(reason));
}

/** For React, which stops writing its errors to the console once someone else handles them. */
export function logAndReport(error: unknown): void {
  console.error(error);
  reportProblem(error);
}
