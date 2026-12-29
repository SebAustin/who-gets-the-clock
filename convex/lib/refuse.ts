import { ConvexError } from "convex/values";

export type RefusalCode =
  | "family_size"
  | "name_missing"
  | "name_too_long"
  | "name_repeated"
  | "link_not_found"
  | "starter_only"
  | "sibling_not_found"
  | "object_limit"
  | "object_name_missing"
  | "object_name_too_long"
  | "description_too_long"
  | "photo_type"
  | "photo_size"
  | "object_not_found"
  | "object_not_yours"
  | "objects_fixed"
  | "too_few_objects"
  | "points_not_open"
  | "points_not_whole"
  | "points_too_many_on_one"
  | "points_over_total"
  | "points_left"
  | "points_too_narrow"
  | "already_sealed"
  | "no_proposal"
  | "proposal_replaced"
  | "already_settled"
  | "already_reopened"
  | "nobody_asked_to_talk"
  | "someone_missing"
  | "too_many_families"
  | "too_many_samples"
  | "sample_links"
  | "too_many_files"
  | "object_has_stories"
  | "story_exists"
  | "story_empty"
  | "story_too_long"
  | "story_not_found"
  | "story_not_yours"
  | "recording_type"
  | "recording_size"
  | "words_unavailable";

export type Refusal = Readonly<{ code: RefusalCode; message: string }>;

/** Stops a function with a message we are happy to show on screen. */
export function refuse(code: RefusalCode, message: string): never {
  throw new ConvexError({ code, message });
}
