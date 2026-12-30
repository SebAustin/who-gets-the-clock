/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as answers from "../answers.js";
import type * as cleanup from "../cleanup.js";
import type * as crons from "../crons.js";
import type * as families from "../families.js";
import type * as http from "../http.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_activity from "../lib/activity.js";
import type * as lib_files from "../lib/files.js";
import type * as lib_keptPoints from "../lib/keptPoints.js";
import type * as lib_keptProposals from "../lib/keptProposals.js";
import type * as lib_limits from "../lib/limits.js";
import type * as lib_names from "../lib/names.js";
import type * as lib_noSwaps from "../lib/noSwaps.js";
import type * as lib_photos from "../lib/photos.js";
import type * as lib_points from "../lib/points.js";
import type * as lib_problems from "../lib/problems.js";
import type * as lib_rateLimits from "../lib/rateLimits.js";
import type * as lib_recordings from "../lib/recordings.js";
import type * as lib_refuse from "../lib/refuse.js";
import type * as lib_removeFamily from "../lib/removeFamily.js";
import type * as lib_sampleFiles from "../lib/sampleFiles.js";
import type * as lib_samples from "../lib/samples.js";
import type * as lib_secrets from "../lib/secrets.js";
import type * as lib_sentry from "../lib/sentry.js";
import type * as lib_split from "../lib/split.js";
import type * as lib_voice from "../lib/voice.js";
import type * as objects from "../objects.js";
import type * as points from "../points.js";
import type * as problems from "../problems.js";
import type * as proposals from "../proposals.js";
import type * as samples from "../samples.js";
import type * as stories from "../stories.js";
import type * as voice from "../voice.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  answers: typeof answers;
  cleanup: typeof cleanup;
  crons: typeof crons;
  families: typeof families;
  http: typeof http;
  "lib/access": typeof lib_access;
  "lib/activity": typeof lib_activity;
  "lib/files": typeof lib_files;
  "lib/keptPoints": typeof lib_keptPoints;
  "lib/keptProposals": typeof lib_keptProposals;
  "lib/limits": typeof lib_limits;
  "lib/names": typeof lib_names;
  "lib/noSwaps": typeof lib_noSwaps;
  "lib/photos": typeof lib_photos;
  "lib/points": typeof lib_points;
  "lib/problems": typeof lib_problems;
  "lib/rateLimits": typeof lib_rateLimits;
  "lib/recordings": typeof lib_recordings;
  "lib/refuse": typeof lib_refuse;
  "lib/removeFamily": typeof lib_removeFamily;
  "lib/sampleFiles": typeof lib_sampleFiles;
  "lib/samples": typeof lib_samples;
  "lib/secrets": typeof lib_secrets;
  "lib/sentry": typeof lib_sentry;
  "lib/split": typeof lib_split;
  "lib/voice": typeof lib_voice;
  objects: typeof objects;
  points: typeof points;
  problems: typeof problems;
  proposals: typeof proposals;
  samples: typeof samples;
  stories: typeof stories;
  voice: typeof voice;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  staticHosting: import("@convex-dev/static-hosting/_generated/component.js").ComponentApi<"staticHosting">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
