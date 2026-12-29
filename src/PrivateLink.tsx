import { useEffect, useId, useRef, useState } from "react";
import { linkFor } from "./lib/links";
import type { Family, Sibling } from "./useFamily";

type Props = Readonly<{
  sibling: Sibling;
  /** Missing when it was used, or made in another tab: the server only keeps a hash. */
  secret: string | undefined;
  familyState: Family["state"];
  /** Resolves to whether the link was replaced. Missing for anyone but the starter. */
  onReplace: (() => Promise<boolean>) | undefined;
}>;

type Note = "copied" | "copyFailed" | "replaced";

const NOTES: Readonly<Record<Note, string>> = {
  copied: "Copied.",
  copyFailed: "Copying didn’t work here. Select the link and copy it.",
  replaced: "New link ready.",
};

const REPLACE_LABEL = "Lost or leaked? Make a new link";

export function PrivateLink({ sibling, secret, familyState, onReplace }: Props) {
  const [note, setNote] = useState<Note | null>(null);
  return (
    <div className="link">
      {secret !== undefined && (
        <LinkToCopy sibling={sibling} secret={secret} note={note} onNote={setNote} />
      )}
      <p className="note" role="status">
        {note && NOTES[note]}
      </p>
      {onReplace && (
        <ReplaceLink
          sibling={sibling}
          familyState={familyState}
          onReplace={onReplace}
          onNote={setNote}
        />
      )}
    </div>
  );
}

type OnNote = (note: Note | null) => void;
type LinkProps = Readonly<{ sibling: Sibling; secret: string; note: Note | null; onNote: OnNote }>;

function LinkToCopy({ sibling, secret, note, onNote }: LinkProps) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const link = linkFor(secret, window.location.href);
  const label = sibling.isYou ? "Your own link" : `${sibling.name}’s invite`;

  // The "Replace it" button is gone by now, so move on to the link it made.
  useEffect(() => {
    if (note === "replaced") input.current?.focus();
  }, [note, link]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      onNote("copied");
    } catch {
      onNote("copyFailed");
    }
  }

  return (
    <>
      <label htmlFor={inputId}>{label}</label>
      <div className="row">
        <input
          ref={input}
          id={inputId}
          readOnly
          value={link}
          aria-describedby={`${inputId}-hint`}
          onFocus={(event) => event.target.select()}
        />
        <button
          type="button"
          aria-label={`Copy ${sibling.isYou ? "your link" : label}`}
          onClick={() => void copy()}
        >
          Copy
        </button>
      </div>
      <p className="note" id={`${inputId}-hint`}>
        {sibling.isYou
          ? "Save this link. It is the only way back from another phone, and anyone who has it can act as you."
          : `Send it to ${sibling.name} only. It opens once.`}
      </p>
    </>
  );
}

type ReplaceProps = Readonly<{
  sibling: Sibling;
  familyState: Family["state"];
  onReplace: () => Promise<boolean>;
  onNote: OnNote;
}>;

function ReplaceLink({ sibling, familyState, onReplace, onNote }: ReplaceProps) {
  const [isConfirming, setIsConfirming] = useState(false);
  const [isReplacing, setIsReplacing] = useState(false);

  const pointsErased = whatHappensToPoints(sibling, familyState);

  function ask() {
    onNote(null);
    setIsConfirming(!isConfirming);
  }

  async function replace() {
    setIsReplacing(true);
    const isReplaced = await onReplace();
    setIsReplacing(false);
    if (!isReplaced) return;
    setIsConfirming(false);
    onNote("replaced");
  }

  return (
    <>
      <button
        type="button"
        className="quiet"
        aria-expanded={isConfirming}
        aria-label={`${REPLACE_LABEL} for ${sibling.name}`}
        onClick={ask}
      >
        {REPLACE_LABEL}
      </button>
      {isConfirming && (
        <div className="confirm">
          <p>{whatReplacingDoes(sibling)}</p>
          {pointsErased && <p>{pointsErased}</p>}
          <button type="button" disabled={isReplacing} onClick={() => void replace()}>
            {isReplacing ? "Replacing…" : "Replace it"}
          </button>
        </div>
      )}
    </>
  );
}

function whatReplacingDoes({ name, isYou, hasJoined }: Sibling): string {
  if (isYou) return "Your old link will stop working straight away.";
  const effect = `${name}’s old link will stop working straight away.`;
  return hasJoined
    ? `${effect} Everyone will see that you replaced it. Whoever opens the new link takes over ${name}’s stories, and can delete them.`
    : effect;
}

function whatHappensToPoints({ name, isYou, hasJoined }: Sibling, state: Family["state"]) {
  if (isYou || !hasJoined || state === "gathering") return null;
  if (state === "choosing") {
    return `${name}’s points will be erased, so they will need to choose again.`;
  }
  const effect = `${name}’s points and answer will be erased. The proposal stays as it is.`;
  return state === "settled"
    ? `${effect} It will no longer be settled until ${name} accepts again, but nobody can replace it.`
    : effect;
}
