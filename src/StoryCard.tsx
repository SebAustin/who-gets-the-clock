import { useMutation } from "convex/react";
import { type SyntheticEvent, useEffect, useRef, useState } from "react";
import { api } from "../convex/_generated/api";
import { messageFrom } from "./lib/errors";
import { fetchPrivateFile } from "./lib/privateFiles";
import { reportProblem } from "./lib/reports";
import type { Story } from "./Stories";

type Props = Readonly<{
  story: Story;
  objectName: string;
  secret: string;
  /** Whether the keyboard should come here now. */
  takeFocus: () => boolean;
  onDeleting: () => void;
}>;

export function StoryCard({ story, objectName, secret, takeFocus, onDeleting }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (takeFocus()) heading.current?.focus();
    // oxlint-disable-next-line react/exhaustive-deps -- Only when it appears.
  }, []);

  return (
    <article className="story">
      <h4 ref={heading} tabIndex={-1}>
        {story.isYours ? "Your story" : `${story.speaker}’s story`}
      </h4>
      {story.words ? (
        <p className="words">{story.words}</p>
      ) : (
        <p className="note">This one has no words, only the voice.</p>
      )}
      {story.hasRecording && <Voice story={story} secret={secret} />}
      {story.isYours && (
        <DeleteStory
          story={story}
          objectName={objectName}
          secret={secret}
          onDeleting={onDeleting}
        />
      )}
    </article>
  );
}

/** Two voices at once would be hard to listen to. */
function stopOthers({ currentTarget }: SyntheticEvent<HTMLAudioElement>) {
  for (const other of document.querySelectorAll("audio")) {
    if (other !== currentTarget) other.pause();
  }
}

/** Fetched only when someone wants to listen, because recordings are large. */
function Voice({ story, secret }: { story: Story; secret: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<"waiting" | "loading" | "failed">("waiting");
  const player = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    if (!url) return;
    player.current?.focus();
    // They have already asked to listen, unless they folded the Story away meanwhile. Some phones
    // want another tap, and the controls are there.
    if (!player.current?.closest("details:not([open])")) player.current?.play()?.catch(() => {});
    return () => URL.revokeObjectURL(url);
  }, [url]);

  async function listen() {
    if (state === "loading") return;
    setState("loading");
    try {
      const voice = await fetchPrivateFile({ kind: "recording", story: story.id }, secret);
      setUrl(URL.createObjectURL(voice));
    } catch (error) {
      reportProblem(error);
      setState("failed");
    }
  }

  const whose = story.isYours ? "your" : `${story.speaker}’s`;
  if (url) {
    const label = story.isYours ? "Your voice" : `${story.speaker}’s voice`;
    return <audio ref={player} controls src={url} aria-label={label} tabIndex={0} onPlay={stopOthers} />;
  }
  return (
    <>
      <button type="button" className="quiet" aria-label={`Listen to ${whose} story`} onClick={() => void listen()}>
        {state === "loading" ? "Loading the voice…" : "Listen"}
      </button>
      {state === "failed" && <p role="alert">The recording didn’t load. Please try again.</p>}
    </>
  );
}

type DeleteProps = Readonly<{
  story: Story;
  objectName: string;
  secret: string;
  onDeleting: () => void;
}>;

function DeleteStory({ story, objectName, secret, onDeleting }: DeleteProps) {
  const removeStory = useMutation(api.stories.remove);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function remove() {
    if (isDeleting) return;
    setIsDeleting(true);
    setProblem(null);
    onDeleting();
    try {
      await removeStory({ secret, storyId: story.id });
    } catch (error) {
      setProblem(messageFrom(error));
      setIsDeleting(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="quiet"
        aria-expanded={isConfirming}
        aria-label={`Delete your story about ${objectName}`}
        onClick={() => setIsConfirming(!isConfirming)}
      >
        Delete
      </button>
      {isConfirming && (
        <div className="confirm">
          <p>This removes the recording and the words for everyone.</p>
          <button type="button" aria-disabled={isDeleting} onClick={() => void remove()}>
            {isDeleting ? "Deleting…" : "Yes, delete it"}
          </button>
          {problem && <p role="alert">{problem}</p>}
        </div>
      )}
    </>
  );
}
