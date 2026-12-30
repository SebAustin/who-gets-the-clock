import { useMutation } from "convex/react";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api } from "../convex/_generated/api";
import { messageFrom } from "./lib/errors";
import { type ObjectDraft, ObjectForm } from "./ObjectForm";
import { ObjectPhoto } from "./ObjectPhoto";
import type { FamilyObject } from "./ObjectsOnTable";
import { Stories } from "./Stories";
import { useObjectPhoto } from "./useObjectPhoto";

type Props = Readonly<{ object: FamilyObject; secret: string; onRemoved: () => void }>;

export function ObjectCard({ object, secret, onRemoved }: Props) {
  const editObject = useMutation(api.objects.edit);
  const [isEditing, setIsEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);

  function close() {
    flushSync(() => setIsEditing(false));
    editButton.current?.focus();
  }

  async function save({ name, description, photo }: ObjectDraft) {
    const changes = { name, description, ...(photo ? { photo } : {}) };
    await editObject({ secret, objectId: object.id, ...changes });
    close();
  }

  // Fetched here, not in each view, so switching to the form does not download it again.
  const photo = <ObjectPhoto object={object} photo={useObjectPhoto(object, secret)} />;
  if (isEditing) {
    return (
      <ObjectForm
        object={object}
        currentPhoto={photo}
        saveLabel="Save"
        onSave={save}
        onCancel={close}
      />
    );
  }
  return (
    <>
      {photo}
      <h3 className="luggage">{object.name}</h3>
      <p className="note">Added by {object.isYours ? "you" : object.addedBy}</p>
      <Stories secret={secret} objectId={object.id} objectName={object.name} />
      {object.isYours && (
        <div className="row">
          <button
            ref={editButton}
            type="button"
            className="quiet"
            aria-label={`Edit ${object.name}`}
            onClick={() => setIsEditing(true)}
          >
            Edit
          </button>
          <RemoveObject object={object} secret={secret} onRemoved={onRemoved} />
        </div>
      )}
    </>
  );
}

function RemoveObject({ object, secret, onRemoved }: Props) {
  const removeObject = useMutation(api.objects.remove);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function remove() {
    setIsRemoving(true);
    setProblem(null);
    try {
      await removeObject({ secret, objectId: object.id });
      onRemoved();
    } catch (error) {
      setProblem(messageFrom(error));
      setIsRemoving(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="quiet"
        aria-expanded={isConfirming}
        aria-label={`Remove ${object.name}`}
        onClick={() => setIsConfirming(!isConfirming)}
      >
        Remove
      </button>
      {isConfirming && (
        <div className="confirm">
          <p>This takes it, its photo and any story you told about it off everyone’s table.</p>
          <button type="button" disabled={isRemoving} onClick={() => void remove()}>
            {isRemoving ? "Removing…" : `Yes, remove ${object.name}`}
          </button>
          {problem && <p role="alert">{problem}</p>}
        </div>
      )}
    </>
  );
}
