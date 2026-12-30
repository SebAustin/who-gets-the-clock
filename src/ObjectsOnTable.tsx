import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api } from "../convex/_generated/api";
import { MAX_OBJECTS } from "../convex/lib/limits";
import { ObjectCard } from "./ObjectCard";
import { type ObjectDraft, ObjectForm } from "./ObjectForm";

export type FamilyObject = NonNullable<FunctionReturnType<typeof api.objects.list>>[number];

export function ObjectsOnTable({ secret }: { secret: string }) {
  const objects = useQuery(api.objects.list, { secret });
  const heading = useRef<HTMLHeadingElement>(null);
  const [news, setNews] = useState("");

  // `null` means the link has just been replaced; the page around this one says so.
  if (!objects) return null;

  function onRemoved(name: string) {
    setNews(`${name} was removed.`);
    heading.current?.focus();
  }

  return (
    <section aria-labelledby="table-heading">
      <h2 id="table-heading" ref={heading} tabIndex={-1}>
        On the table{" "}
        <span className="note">
          {objects.length} of {MAX_OBJECTS}
        </span>
      </h2>
      {objects.length === 0 && (
        <div className="empty">
          <p>Nothing is on the table yet. Start with something that has a story.</p>
        </div>
      )}
      <ul className="objects">
        {objects.map((object) => (
          <li className="card" key={object.id}>
            <ObjectCard object={object} secret={secret} onRemoved={() => onRemoved(object.name)} />
          </li>
        ))}
      </ul>
      <p role="status">{news}</p>
      <AddObject
        secret={secret}
        isFull={objects.length >= MAX_OBJECTS}
        onNews={setNews}
        onNoButton={() => heading.current?.focus()}
      />
    </section>
  );
}

type AddProps = Readonly<{
  secret: string;
  isFull: boolean;
  onNews: (news: string) => void;
  /** Called on closing the form when the table is full, so there is no button to return to. */
  onNoButton: () => void;
}>;

function AddObject({ secret, isFull, onNews, onNoButton }: AddProps) {
  const addObject = useMutation(api.objects.add);
  const [isAdding, setIsAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);

  function close() {
    flushSync(() => setIsAdding(false));
    if (addButton.current) addButton.current.focus();
    else onNoButton();
  }

  async function save({ name, description, photo }: ObjectDraft) {
    if (!photo) return;
    await addObject({ secret, name, description, photo });
    onNews(`${name.trim()} is on the table.`);
    close();
  }

  if (isAdding) {
    return (
      <div className="card">
        <ObjectForm saveLabel="Put it on the table" onSave={save} onCancel={close} />
      </div>
    );
  }
  if (isFull) {
    return (
      <p>
        Twelve is the most we can share out fairly. To add something else, someone can remove a
        thing they added.
      </p>
    );
  }
  return (
    <button
      ref={addButton}
      type="button"
      onClick={() => {
        onNews("");
        setIsAdding(true);
      }}
    >
      Add something
    </button>
  );
}
