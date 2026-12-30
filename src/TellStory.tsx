import { useMutation } from "convex/react";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api } from "../convex/_generated/api";
import { MAX_STORY_LENGTH } from "../convex/lib/limits";
import { MAX_STORY_SECONDS } from "../convex/lib/voice";
import { messageFrom } from "./lib/errors";
import type { Recording, RecordingTrouble, Telling } from "./lib/storyDesk";
import { clock } from "./lib/words";
import { hasAgreed, rememberAgreement } from "./lib/voiceConsent";
import type { FamilyObject } from "./ObjectsOnTable";
import { useTelling } from "./StoryDeskProvider";

type Props = Readonly<{
  secret: string;
  objectId: FamilyObject["id"];
  objectName: string;
  takeFocus: () => boolean;
  /** Called just before the Story is sent. */
  onKeeping: () => void;
}>;

export function TellStory({ secret, objectId, objectName, takeFocus, onKeeping }: Props) {
  const { telling, open, record, stop, write, clear } = useTelling(objectId);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (takeFocus()) button.current?.focus();
    // oxlint-disable-next-line react/exhaustive-deps -- Only when it appears.
  }, []);

  function close() {
    flushSync(clear);
    button.current?.focus();
  }

  if (!telling) {
    return (
      <button
        ref={button}
        type="button"
        className="quiet"
        aria-label={`Tell a story about ${objectName}`}
        onClick={open}
      >
        Tell a story
      </button>
    );
  }
  return (
    <div className="telling">
      {/* Always here, because screen readers miss news that arrives with its own container. */}
      <p className="only-spoken" role="status">
        {newsOf(telling)}
      </p>
      {telling.kind === "asking" && (
        <Invitation onRecord={record} onType={() => write("")} onCancel={close} />
      )}
      {telling.kind === "recording" && (
        <InProgress recording={telling} onStop={stop} onCancel={close} />
      )}
      {telling.kind === "draft" && (
        <StoryForm
          secret={secret}
          objectId={objectId}
          draft={telling}
          onWrite={write}
          onKeeping={onKeeping}
          onKept={clear}
          onCancel={close}
        />
      )}
    </div>
  );
}

function newsOf(telling: Telling): string {
  if (telling.kind === "asking") return "";
  if (telling.kind === "draft") return telling.recording ? "Your voice is recorded." : "";
  if (telling.stage === "opening") return "Asking for the microphone.";
  if (telling.stage === "finishing") return "Finishing.";
  return telling.areWordsLost
    ? "Still recording, but words can’t appear right now."
    : "Recording. Speak now.";
}

type InvitationProps = Readonly<{
  onRecord: () => void;
  onType: () => void;
  onCancel: () => void;
}>;

function Invitation({ onRecord, onType, onCancel }: InvitationProps) {
  const [needsConsent] = useState(() => !hasAgreed());
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  return (
    <>
      <h4 ref={heading} tabIndex={-1}>
        Tell its story
      </h4>
      <p>
        Where did it come from? What do you remember? You have {MAX_STORY_SECONDS / 60} minutes, and
        your family can hear it afterwards.
      </p>
      {needsConsent ? (
        <p>
          While you speak, your voice goes to a company called AssemblyAI, which turns it into
          words. We use its European servers, and it says it does not train its models on audio sent
          there. Your voice is sent as you speak, so deleting a story later removes it here, but
          can’t take back what was sent.
        </p>
      ) : (
        <p className="note">Your voice goes to AssemblyAI as you speak, to turn it into words.</p>
      )}
      <button
        type="button"
        onClick={() => {
          rememberAgreement();
          onRecord();
        }}
      >
        {needsConsent ? "I agree, start recording" : "Start recording"}
      </button>
      <div className="row">
        <button type="button" className="quiet" onClick={onType}>
          Type it instead
        </button>
        <button type="button" className="quiet" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </>
  );
}

type InProgressProps = Readonly<{
  recording: Recording;
  onStop: () => void;
  onCancel: () => void;
}>;

function InProgress({ recording, onStop, onCancel }: InProgressProps) {
  const { stage, seconds, words, areWordsLost } = recording;
  const isOpening = stage === "opening";
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => button.current?.focus(), [isOpening]);

  if (isOpening) {
    return (
      <>
        <p>Asking for the microphone…</p>
        <button ref={button} type="button" className="quiet" onClick={onCancel}>
          Cancel
        </button>
      </>
    );
  }
  return (
    <>
      <p aria-hidden="true">
        {stage === "finishing" ? "Finishing…" : "Recording"}{" "}
        <span className="note">
          {clock(seconds)} of {clock(MAX_STORY_SECONDS)}
        </span>
      </p>
      {/* Not read aloud: hearing yourself back while speaking is impossible to follow. */}
      <p className="words">{words || (areWordsLost ? "" : "Your words will appear here.")}</p>
      {areWordsLost && (
        <p>
          {words ? "The words have stopped" : "Words can’t appear right now"}, but your voice is still
          being recorded. You can type {words ? "the rest" : "them"} afterwards.
        </p>
      )}
      <button ref={button} type="button" aria-disabled={stage === "finishing"} onClick={onStop}>
        Stop recording
      </button>
    </>
  );
}

const TROUBLES: Readonly<Record<RecordingTrouble, string>> = {
  no_microphone:
    "We couldn’t use the microphone. You can allow it in your browser’s settings, or type here.",
  nothing_recorded:
    "Nothing was recorded. Your phone may have stopped the microphone. You can type here, or cancel and try again.",
  only_words: "Your voice couldn’t be saved, only the words. You can still keep them.",
};

type FormProps = Readonly<{
  secret: string;
  objectId: FamilyObject["id"];
  draft: Extract<Telling, { kind: "draft" }>;
  onWrite: (words: string) => void;
  onKeeping: () => void;
  onKept: () => void;
  onCancel: () => void;
}>;

/** The words can be corrected before anyone else sees them. */
function StoryForm({ secret, objectId, draft, onWrite, onKeeping, onKept, onCancel }: FormProps) {
  const id = useId();
  const tellStory = useMutation(api.stories.tell);
  const [isSaving, setIsSaving] = useState(false);
  const [problem, setProblem] = useState(draft.trouble && TROUBLES[draft.trouble]);
  const [hasFailed, setHasFailed] = useState(false);
  const { words, recording } = draft;

  async function keep(withRecording: boolean) {
    if (isSaving) return;
    setIsSaving(true);
    setProblem(null);
    onKeeping();
    const voice = withRecording && recording ? { recording } : {};
    try {
      await tellStory({ secret, objectId, words, ...voice });
      onKept();
    } catch (error) {
      setProblem(messageFrom(error));
      setHasFailed(true);
      setIsSaving(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void keep(true);
  }

  return (
    <form className="telling-form" onSubmit={submit}>
      {problem && <p role="alert">{problem}</p>}
      <div className="field">
        <label htmlFor={`${id}-words`}>Your story</label>
        <textarea
          id={`${id}-words`}
          value={words}
          rows={5}
          maxLength={MAX_STORY_LENGTH}
          autoFocus
          onChange={(event) => onWrite(event.target.value)}
        />
        {recording && (
          <p className="note">
            Your voice is recorded. You can {words ? "correct" : "add"} the words before anyone else
            sees them.
          </p>
        )}
      </div>
      <button type="submit" aria-disabled={isSaving}>
        {isSaving ? "Keeping…" : "Keep this story"}
      </button>
      <div className="row">
        {hasFailed && recording && words && (
          <button type="button" className="quiet" onClick={() => void keep(false)}>
            Keep only the words
          </button>
        )}
        <button type="button" className="quiet" onClick={() => !isSaving && onCancel()}>
          {recording ? "Throw it away" : "Cancel"}
        </button>
      </div>
    </form>
  );
}
