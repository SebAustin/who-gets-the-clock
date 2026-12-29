/** The limits of a Family, shared by the server and the screens. */
export const MIN_SIBLINGS = 2;
export const MAX_SIBLINGS = 4;
/** A Family that nobody uses for this long is deleted. */
export const QUIET_DAYS = 30;
export const MAX_OBJECTS = 12;
export const TOTAL_POINTS = 100;
export const MAX_POINTS_ON_ONE = 50;
export const MAX_NAME_LENGTH = 40;
export const MAX_OBJECT_NAME_LENGTH = 60;
export const MAX_DESCRIPTION_LENGTH = 200;
/** Between the last seal and the Reveal, so that everyone can look up. */
export const REVEAL_SECONDS = 5;
/** Phones shrink photos well below this before sending them. */
export const MAX_PHOTO_BYTES = 1024 * 1024;
export const MAX_STORY_LENGTH = 3000;
/** Two minutes take about 0.5 MB, but some phones record at a higher quality than we ask for. */
export const MAX_RECORDING_BYTES = 2.5 * 1024 * 1024;
