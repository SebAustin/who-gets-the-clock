import type { FamilyObject } from "./ObjectsOnTable";
import { ObjectPhoto } from "./ObjectPhoto";
import { Stories } from "./Stories";
import { useObjectPhoto } from "./useObjectPhoto";

type Props = Readonly<{
  object: FamilyObject;
  secret: string;
  /**
   * Whether its name is on a tag. In the Proposal, the tags say who each thing is for, and its
   * Stories are folded away, so that all Shares fit on a screen or two.
   */
  hasTag: boolean;
}>;

/** An Object's photo, name and Stories, wherever it can no longer be edited. */
export function ObjectSummary({ object, secret, hasTag }: Props) {
  return (
    <>
      <ObjectPhoto object={object} photo={useObjectPhoto(object, secret)} />
      <h3 className={hasTag ? "luggage" : undefined}>{object.name}</h3>
      <Stories secret={secret} objectId={object.id} objectName={object.name} isFolded={!hasTag} />
    </>
  );
}
