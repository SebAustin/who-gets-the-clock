import { type FormEvent, type ReactNode, useId, useState } from "react";
import { MAX_DESCRIPTION_LENGTH, MAX_OBJECT_NAME_LENGTH } from "../convex/lib/limits";
import { messageFrom } from "./lib/errors";
import type { FamilyObject } from "./ObjectsOnTable";
import { usePhoto } from "./usePhoto";

export type ObjectDraft = Readonly<{
  name: string;
  description: string;
  /** Missing when an edit keeps the photo it has. */
  photo: ArrayBuffer | undefined;
}>;

type Props = Readonly<{
  /** The Object being changed. Missing when adding a new one. */
  object?: FamilyObject;
  /** The photo it has now, shown until another is chosen. */
  currentPhoto?: ReactNode;
  saveLabel: string;
  onSave: (draft: ObjectDraft) => Promise<void>;
  onCancel: () => void;
}>;

export function ObjectForm({ object, currentPhoto, saveLabel, onSave, onCancel }: Props) {
  const id = useId();
  const [name, setName] = useState(object?.name ?? "");
  const [description, setDescription] = useState(object?.description ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { photo, previewUrl, isPreparing, choose } = usePhoto(setProblem);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!photo && !object) {
      setProblem("Please add a photo first.");
      return;
    }
    setIsSaving(true);
    setProblem(null);
    try {
      await onSave({ name, description, photo });
    } catch (error) {
      setProblem(messageFrom(error));
      setIsSaving(false);
    }
  }

  return (
    <form className="object-form" onSubmit={(event) => void submit(event)}>
      {previewUrl ? <img src={previewUrl} alt="The photo you chose" /> : currentPhoto}
      <div className="field">
        <label htmlFor={`${id}-photo`}>{object ? "Change the photo" : "Photo"}</label>
        <input
          id={`${id}-photo`}
          type="file"
          accept="image/*"
          autoFocus
          onChange={(event) => void choose(event.target.files?.[0])}
        />
        <p className="note" role="status">
          {isPreparing && "Preparing the photo…"}
        </p>
      </div>
      <div className="field">
        <label htmlFor={`${id}-name`}>What is it?</label>
        <input
          id={`${id}-name`}
          value={name}
          required
          maxLength={MAX_OBJECT_NAME_LENGTH}
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor={`${id}-description`}>
          Describe the photo for someone who can’t see it <span className="note">(optional)</span>
        </label>
        <textarea
          id={`${id}-description`}
          value={description}
          rows={2}
          maxLength={MAX_DESCRIPTION_LENGTH}
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>
      {problem && <p role="alert">{problem}</p>}
      <div className="row">
        <button type="submit" disabled={isSaving || isPreparing}>
          {isSaving ? "Saving…" : saveLabel}
        </button>
        <button type="button" className="quiet" disabled={isSaving} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
