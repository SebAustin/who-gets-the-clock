import { useMutation } from "convex/react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api } from "../convex/_generated/api";
import clock from "../samples/clock.svg?inline";
import piano from "../samples/piano.svg?inline";
import recipes from "../samples/recipes.svg?inline";
import { MAX_SIBLINGS, MIN_SIBLINGS } from "../convex/lib/limits";
import { messageFrom } from "./lib/errors";
import { hashFor } from "./lib/links";
import { ownPlaces, sentInvites } from "./lib/rememberedLinks";
import { NameField } from "./NameField";
import { PageHeading } from "./PageHeading";
import { TrySample } from "./TrySample";

/** The id keeps each field's place on screen when another one is removed. */
type Person = Readonly<{ id: number; name: string }>;

const FIRST_PEOPLE: readonly Person[] = [0, 1, 2].map((id) => ({ id, name: "" }));

/** `hasDeleted` when someone arrives here because they deleted their Family. */
export function StartPage({ hasDeleted = false }: { hasDeleted?: boolean }) {
  return (
    <>
      <div className="opening">
        <PageHeading>Who gets the clock?</PageHeading>
        <Shared />
        <div className="offer">
          {hasDeleted && <Deleted />}
          <p className="lead">
            A private, fair way to share out the things in a family home, when a parent has died or
            moved out.
          </p>
          <TrySample />
        </div>
      </div>
      <StartForm />
    </>
  );
}

/** How the sample ends when Ana wants the clock most. */
const SHARED = [
  { name: "Ana", picture: clock },
  { name: "Ben", picture: piano },
  { name: "Cleo", picture: recipes },
] as const;

/** The answer to the question above it: three things on the table, and their tags turning over. */
function Shared() {
  return (
    <div
      className="shared"
      role="img"
      aria-label="A clock with a tag for Ana, a piano with one for Ben, and a recipe book with one for Cleo."
    >
      {SHARED.map(({ name, picture }) => (
        <div key={name}>
          <div className="photo">
            <img src={picture} alt="" width="1000" height="750" />
          </div>
          <span className="luggage">For {name}</span>
        </div>
      ))}
    </div>
  );
}

/** Takes the keyboard from the heading, so that this is what a screen reader says. */
function Deleted() {
  const message = useRef<HTMLParagraphElement>(null);
  useEffect(() => message.current?.focus(), []);
  return (
    <p ref={message} tabIndex={-1}>
      Everything about your family has been deleted.
    </p>
  );
}

function StartForm() {
  const { start, isStarting, problem } = useStartFamily();
  const [people, setPeople] = useState(FIRST_PEOPLE);
  const nextId = useRef(FIRST_PEOPLE.length);
  const addButton = useRef<HTMLButtonElement>(null);

  function add() {
    setPeople([...people, { id: nextId.current, name: "" }]);
    nextId.current += 1;
  }

  function remove(id: number) {
    // Without this, focus could land on the next person's Remove button.
    flushSync(() => setPeople(people.filter((person) => person.id !== id)));
    addButton.current?.focus();
  }

  function rename(id: number, name: string) {
    setPeople(people.map((person) => (person.id === id ? { ...person, name } : person)));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void start(people.map((person) => person.name));
  }

  return (
    <form className="card start-form" onSubmit={submit}>
      <h2>Who is sharing?</h2>
      <p>Two to four people. Each gets their own private link. No accounts.</p>
      {people.map(({ id, name }, i) => (
        <NameField
          key={id}
          label={i === 0 ? "Your name" : `Person ${i + 1}`}
          name={name}
          takesFocus={id >= FIRST_PEOPLE.length}
          onChange={(value) => rename(id, value)}
          onRemove={i > 0 && people.length > MIN_SIBLINGS ? () => remove(id) : undefined}
        />
      ))}
      {people.length < MAX_SIBLINGS && (
        <button ref={addButton} type="button" className="quiet" onClick={add}>
          Add another person
        </button>
      )}
      {problem && <p role="alert">{problem}</p>}
      <button type="submit" disabled={isStarting}>
        {isStarting ? "Making your links…" : "Make our private links"}
      </button>
    </form>
  );
}

function useStartFamily() {
  const startFamily = useMutation(api.families.start);
  const [problem, setProblem] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);

  async function start(names: string[]) {
    setIsStarting(true);
    setProblem(null);
    try {
      const links = await startFamily({ names });
      const [own, ...invites] = links;
      sentInvites.remember(
        Object.fromEntries(invites.map((invite) => [invite.siblingId, invite.secret])),
      );
      if (!own) return;
      ownPlaces.remember({ [own.secret]: own.secret });
      window.location.hash = hashFor(own.secret);
    } catch (error) {
      setProblem(messageFrom(error));
      setIsStarting(false);
    }
  }

  return { start, isStarting, problem };
}
