import { ConvexError } from "convex/values";

const UNEXPECTED = "Something went wrong. Please try again in a moment.";

/** The server's own words when it refused on purpose, a general message otherwise. */
export function messageFrom(error: unknown): string {
  if (!(error instanceof ConvexError)) return UNEXPECTED;
  const data: unknown = error.data;
  if (typeof data !== "object" || data === null || !("message" in data)) return UNEXPECTED;
  return typeof data.message === "string" ? data.message : UNEXPECTED;
}
