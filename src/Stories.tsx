import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { type ReactNode, type ToggleEvent, useRef, useState } from "react";
import { api } from "../convex/_generated/api";
import type { FamilyObject } from "./ObjectsOnTable";
import { StoryCard } from "./StoryCard";
import { TellStory } from "./TellStory";

export type Story = NonNullable<FunctionReturnType<typeof api.stories.list>>[number];
type Props = Readonly<{
  secret: string;
  objectId: FamilyObject["id"];
  objectName: string;
  /** Whether told Stories wait behind their title, where many things must fit on one screen. */
  isFolded?: boolean;
}>;

/** What the Family remembers about one Object. */
export function Stories({ secret, objectId, objectName, isFolded = false }: Props) {
  const all = useQuery(api.stories.list, { secret });
  /** What to give the keyboard next, because keeping or deleting removes the button used. */
  const focusNext = useRef<"story" | "button" | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  if (!all) return null;

  const stories = all.filter((story) => story.objectId === objectId);
  const takeFocus = (wanted: "story" | "button") => {
    const isNext = focusNext.current === wanted;
    if (isNext) focusNext.current = null;
    return isNext;
  };
  const told = stories.map((story) => (
    <StoryCard
      key={story.id}
      story={story}
      objectName={objectName}
      secret={secret}
      takeFocus={() => story.isYours && takeFocus("story")}
      onDeleting={() => (focusNext.current = "button")}
    />
  ));
  return (
    <div className="stories">
      {isFolded ? (
        <Fold stories={stories} isOpen={isOpen} onToggle={setIsOpen}>
          {told}
        </Fold>
      ) : (
        told
      )}
      {!stories.some((story) => story.isYours) && (
        <TellStory
          secret={secret}
          objectId={objectId}
          objectName={objectName}
          takeFocus={() => takeFocus("button")}
          onKeeping={() => {
            focusNext.current = "story";
            setIsOpen(true);
          }}
        />
      )}
    </div>
  );
}

type FoldProps = Readonly<{
  stories: readonly Story[];
  isOpen: boolean;
  onToggle: (isOpen: boolean) => void;
  children: ReactNode;
}>;

function Fold({ stories, isOpen, onToggle, children }: FoldProps) {
  const [first] = stories;
  if (!first) return null;

  function toggle({ currentTarget: fold }: ToggleEvent<HTMLDetailsElement>) {
    // Otherwise a voice would go on with nothing in sight to stop it.
    if (!fold.open) fold.querySelectorAll("audio").forEach((voice) => voice.pause());
    onToggle(fold.open);
  }

  const whose = first.isYours ? "Your story" : `${first.speaker}’s story`;
  return (
    <details open={isOpen} onToggle={toggle}>
      <summary>{stories.length === 1 ? whose : `${stories.length} stories`}</summary>
      {children}
    </details>
  );
}
