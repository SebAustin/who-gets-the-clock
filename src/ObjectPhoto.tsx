import { useRef } from "react";
import type { FamilyObject } from "./ObjectsOnTable";
import type { ObjectPhotoState } from "./useObjectPhoto";

export function ObjectPhoto({ object, photo }: { object: FamilyObject; photo: ObjectPhotoState }) {
  const frame = useRef<HTMLDivElement>(null);

  function retry() {
    // The button is about to go, so keep the keyboard where the photo will appear.
    frame.current?.focus();
    photo.retry();
  }

  return (
    <div className={photo.url ? "photo" : "photo no-photo"} ref={frame} tabIndex={-1}>
      {photo.url && <img src={photo.url} alt={object.description || object.name} />}
      <p role="status">{!photo.url && (photo.hasFailed ? "The photo didn’t load." : "Loading the photo…")}</p>
      {photo.hasFailed && (
        <button
          type="button"
          className="quiet"
          aria-label={`Load the photo of ${object.name} again`}
          onClick={retry}
        >
          Try again
        </button>
      )}
    </div>
  );
}
