import { ConvexError } from "convex/values";
import { reportProblem } from "./reports";

const UNEXPECTED = "Something went wrong. Please try again in a moment.";

/** The server's own words when it refused on purpose. Otherwise a general message, and a report. */
export function messageFrom(error: unknown): string {
  if (!(error instanceof ConvexError)) {
    reportProblem(error);
    return UNEXPECTED;
  }
  const data: unknown = error.data;
  if (typeof data !== "object" || data === null || !("message" in data)) return UNEXPECTED;
  return typeof data.message === "string" ? data.message : UNEXPECTED;
}
