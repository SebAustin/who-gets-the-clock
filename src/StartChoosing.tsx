import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../convex/_generated/api";
import { messageFrom } from "./lib/errors";
import type { Family } from "./useFamily";

/** Below the table while gathering: the starter moves everyone on, the others wait. */
export function StartChoosing({ family, secret }: { family: Family; secret: string }) {
  const objects = useQuery(api.objects.list, { secret });
  const starter = family.siblings.find((sibling) => sibling.isStarter);
  if (!objects) return null;

  const needed = family.siblings.length;
  return (
    <section className="next-step" aria-labelledby="next-heading">
      <h2 id="next-heading">Next: choosing</h2>
      <p>Each of you will spread 100 points, in private, over the things that matter to you.</p>
      {!starter?.isYou && <p>{starter?.name} will start the choosing when the table is ready.</p>}
      {starter?.isYou && objects.length < needed && (
        <p>You can start with at least {needed} things on the table, one for each person.</p>
      )}
      {starter?.isYou && objects.length >= needed && (
        <StartButton family={family} secret={secret} />
      )}
    </section>
  );
}

function StartButton({ family, secret }: { family: Family; secret: string }) {
  const openPoints = useMutation(api.points.open);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isOpening, setIsOpening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function open() {
    if (isOpening) return;
    setIsOpening(true);
    setProblem(null);
    try {
      await openPoints({ secret });
    } catch (error) {
      setProblem(messageFrom(error));
    }
    setIsOpening(false);
  }

  return (
    <div className="confirm">
      <button
        type="button"
        aria-expanded={isConfirming}
        onClick={() => setIsConfirming(!isConfirming)}
      >
        Start choosing
      </button>
      {isConfirming && (
        <>
          <p>After this, nobody can add, change or remove anything on the table.</p>
          <NotHereYet family={family} />
          <button type="button" aria-disabled={isOpening} onClick={() => void open()}>
            {isOpening ? "Starting…" : "Yes, start choosing"}
          </button>
          {problem && <p role="alert">{problem}</p>}
        </>
      )}
    </div>
  );
}

function NotHereYet({ family }: { family: Family }) {
  const absent = family.siblings.filter((sibling) => !sibling.hasJoined).map(({ name }) => name);
  if (absent.length === 0) return null;
  const names = new Intl.ListFormat("en").format(absent);
  return (
    <p>
      {names} {absent.length === 1 ? "hasn’t" : "haven’t"} joined yet. They can still choose later,
      but can’t add anything.
    </p>
  );
}
