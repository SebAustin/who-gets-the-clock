import { MAX_PHOTO_BYTES } from "./limits";
import { refuse } from "./refuse";

const JPEG_START = [0xff, 0xd8, 0xff];

/**
 * Checks what the file is from its own first bytes, not from what the phone says it is.
 * Phones turn every photo into a JPEG before sending it, so that is all we accept.
 */
export function checkPhoto(photo: ArrayBuffer): Blob {
  if (photo.byteLength > MAX_PHOTO_BYTES) {
    refuse("photo_size", "That photo is too big. Please try a smaller one.");
  }
  const start = new Uint8Array(photo.slice(0, JPEG_START.length));
  if (!JPEG_START.every((byte, i) => start[i] === byte)) {
    refuse("photo_type", "That file doesn't look like a photo. Please try another one.");
  }
  return new Blob([photo], { type: "image/jpeg" });
}
