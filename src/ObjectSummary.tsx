import type { FamilyObject } from "./ObjectsOnTable";
import { ObjectPhoto } from "./ObjectPhoto";
import { useObjectPhoto } from "./useObjectPhoto";

/** An Object's photo and name, wherever it can no longer be edited. */
export function ObjectSummary({ object, secret }: { object: FamilyObject; secret: string }) {
  return (
    <>
      <ObjectPhoto object={object} photo={useObjectPhoto(object, secret)} />
      <h3>{object.name}</h3>
    </>
  );
}
