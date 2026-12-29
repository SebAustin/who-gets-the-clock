import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState, useSyncExternalStore } from "react";
import { api } from "../convex/_generated/api";
import { messageFrom } from "./lib/errors";
import { hashFor } from "./lib/links";
import { ownPlaces, sentInvites } from "./lib/rememberedLinks";

type Seen = NonNullable<FunctionReturnType<typeof api.families.view>>;
export type Invite = Extract<Seen, { kind: "invite" }>;
export type Family = Extract<Seen, { kind: "family" }>;
export type Sibling = Family["siblings"][number];

/** Everything a private link's page needs: what it opens, accepting it, and replacing links. */
export function useFamily(secret: string) {
  const seen = useQuery(api.families.view, { secret });
  const joinFamily = useMutation(api.families.join);
  const replaceLink = useMutation(api.families.replaceLink);
  const [invites, setInvites] = useState(() => sentInvites.recall());
  const [problem, setProblem] = useState<string | null>(null);
  const [isMoving, setIsMoving] = useState(false);

  // This phone may have accepted this invite before, or in another tab.
  const ownPlace = useSyncExternalStore(ownPlaces.subscribe, () => ownPlaces.recall()[secret]);
  const isElsewhere = ownPlace !== undefined && ownPlace !== secret;
  useEffect(() => {
    if (isElsewhere) moveTo(ownPlace);
  }, [isElsewhere, ownPlace]);

  /** Accepts the invite and moves to the personal link it becomes. */
  async function accept(): Promise<void> {
    setProblem(null);
    setIsMoving(true);
    try {
      const joined = await joinFamily({ secret });
      ownPlaces.remember({ [secret]: joined.secret, [joined.secret]: joined.secret });
      moveTo(joined.secret);
    } catch (error) {
      setIsMoving(false);
      setProblem(messageFrom(error));
    }
  }

  /** Resolves to whether it worked, so the button can say so. */
  async function replace(sibling: Sibling): Promise<boolean> {
    setProblem(null);
    setIsMoving(sibling.isYou);
    try {
      const replaced = await replaceLink({ secret, siblingId: sibling.id });
      if (sibling.isYou) {
        ownPlaces.remember({ [replaced.secret]: replaced.secret });
        moveTo(replaced.secret);
        return true;
      }
      sentInvites.remember({ [sibling.id]: replaced.secret });
      setInvites(sentInvites.recall());
      return true;
    } catch (error) {
      setIsMoving(false);
      setProblem(messageFrom(error));
      return false;
    }
  }

  // A link stops working a moment before the one that follows it arrives.
  const isOpening = seen === undefined || (seen === null && (isMoving || isElsewhere));
  const isOwnPlace = ownPlace === secret;
  const claimPlace = () => ownPlaces.remember({ [secret]: secret });
  return { seen, invites, problem, isOpening, isMoving, isOwnPlace, accept, replace, claimPlace };
}

/** Leaves the old link out of the browser's history. */
function moveTo(secret: string): void {
  window.location.replace(hashFor(secret));
}
