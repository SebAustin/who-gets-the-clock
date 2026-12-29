import type { FamilyObject } from "./ObjectsOnTable";
import { ObjectPhoto } from "./ObjectPhoto";
import { Stories } from "./Stories";
import { useObjectPhoto } from "./useObjectPhoto";

/** An Object's photo, name and Stories, wherever it can no longer be edited. */
export function ObjectSummary({ object, secret }: { object: FamilyObject; secret: string }) {
  return (
    <>
      <ObjectPhoto object={object} photo={useObjectPhoto(object, secret)} />
      <h3>{object.name}</h3>
      <Stories secret={secret} objectId={object.id} objectName={object.name} />
    </>
  );
}
