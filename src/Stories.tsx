import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useRef } from "react";
import { api } from "../convex/_generated/api";
import type { FamilyObject } from "./ObjectsOnTable";
import { StoryCard } from "./StoryCard";
import { TellStory } from "./TellStory";

export type Story = NonNullable<FunctionReturnType<typeof api.stories.list>>[number];
type Props = Readonly<{ secret: string; objectId: FamilyObject["id"]; objectName: string }>;

/** What the Family remembers about one Object. */
export function Stories({ secret, objectId, objectName }: Props) {
  const all = useQuery(api.stories.list, { secret });
  /** What to give the keyboard next, because keeping or deleting removes the button used. */
  const focusNext = useRef<"story" | "button" | null>(null);
  if (!all) return null;

  const stories = all.filter((story) => story.objectId === objectId);
  const takeFocus = (wanted: "story" | "button") => {
    const isNext = focusNext.current === wanted;
    if (isNext) focusNext.current = null;
    return isNext;
  };
  return (
    <div className="stories">
      {stories.map((story) => (
        <StoryCard
          key={story.id}
          story={story}
          objectName={objectName}
          secret={secret}
          takeFocus={() => story.isYours && takeFocus("story")}
          onDeleting={() => (focusNext.current = "button")}
        />
      ))}
      {!stories.some((story) => story.isYours) && (
        <TellStory
          secret={secret}
          objectId={objectId}
          objectName={objectName}
          takeFocus={() => takeFocus("button")}
          onKeeping={() => (focusNext.current = "story")}
        />
      )}
    </div>
  );
}
