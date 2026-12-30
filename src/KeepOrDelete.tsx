import { useMutation, useQuery } from "convex/react";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api } from "../convex/_generated/api";
import { QUIET_DAYS } from "../convex/lib/limits";
import { SAMPLE_HOURS } from "../convex/lib/samples";
import { messageFrom } from "./lib/errors";
import { DELETED_ROUTE } from "./lib/links";
import { gatherMemories, type Loaded, MEMORIES_FILE, memoriesPage, saveMemories } from "./lib/memories";
import { reportProblem } from "./lib/reports";
import type { Family } from "./useFamily";

type Props = Readonly<{ family: Family; secret: string }>;

/** At the bottom of every page: what a Family can take with it, and how it ends. */
export function KeepOrDelete({ family, secret }: Props) {
  const starter = family.siblings.find((sibling) => sibling.isStarter);
  return (
    <section className="next-step checks" aria-label="Keep or delete">
      <Download secret={secret} />
      <div className="card">
        <h2>Deleting</h2>
        <p>
          {family.isSample
            ? `This sample deletes itself after ${SAMPLE_HOURS} hours.`
            : `Everything here is deleted by itself, ${QUIET_DAYS} days after anyone last uses it.`}
          {!starter?.isYou && ` ${starter?.name} can delete everything sooner, for all of you.`}
        </p>
        {starter?.isYou && <DeleteEverything secret={secret} />}
      </div>
    </section>
  );
}

function Download({ secret }: { secret: string }) {
  const objects = useQuery(api.objects.list, { secret });
  const stories = useQuery(api.stories.list, { secret });
  const [state, setState] = useState<"ready" | "gathering" | "saved" | "failed">("ready");
  /** Kept only between tries, so that a failed one doesn't have to start over. */
  const loaded = useRef<Loaded>(new Map());
  if (!objects?.length || !stories) return null;

  async function download() {
    if (state === "gathering" || !objects || !stories) return;
    setState("gathering");
    try {
      const memories = await gatherMemories(objects, stories, secret, loaded.current);
      saveMemories(memoriesPage(memories, new Date()));
      loaded.current = new Map();
      setState("saved");
    } catch (error) {
      reportProblem(error);
      setState("failed");
    }
  }

  return (
    <div className="card">
      <h2>Keep the memories</h2>
      <p>
        Save every photo, story and voice as one file on this phone. It opens without this app, and
        nobody’s points are in it.
      </p>
      <button type="button" aria-disabled={state === "gathering"} onClick={() => void download()}>
        {state === "gathering" ? "Gathering everything…" : "Download the memories"}
      </button>
      <p className="note" role="status">
        {state === "saved" && `Look for ${MEMORIES_FILE} in your downloads, and open it once to be sure you have it.`}
      </p>
      {state === "failed" && (
        <p role="alert">A photo or voice didn’t load, so nothing was saved. Keep this page open and try again later.</p>
      )}
    </div>
  );
}

function DeleteEverything({ secret }: { secret: string }) {
  const removeFamily = useMutation(api.families.remove);
  const askButton = useRef<HTMLButtonElement>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function remove() {
    if (isDeleting) return;
    setIsDeleting(true);
    setProblem(null);
    try {
      await removeFamily({ secret });
      // Leaves the dead link out of the browser's history.
      window.location.replace(DELETED_ROUTE);
    } catch (error) {
      setProblem(messageFrom(error));
      setIsDeleting(false);
    }
  }

  function keep() {
    flushSync(() => setIsConfirming(false));
    askButton.current?.focus();
  }

  return (
    <div className="confirm">
      <button
        ref={askButton}
        type="button"
        className="quiet"
        aria-expanded={isConfirming}
        onClick={() => setIsConfirming(!isConfirming)}
      >
        Delete everything
      </button>
      {isConfirming && (
        <>
          <p>
            This removes everyone’s photos, stories and voices, all points and the proposal, on every
            phone at once. It can’t be undone. Ask the others whether they have downloaded the
            memories.
          </p>
          <div className="row">
            <button type="button" aria-disabled={isDeleting} onClick={() => void remove()}>
              {isDeleting ? "Deleting…" : "Yes, delete it for everyone"}
            </button>
            <button type="button" className="quiet" onClick={() => !isDeleting && keep()}>
              Keep it
            </button>
          </div>
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
    </div>
  );
}
