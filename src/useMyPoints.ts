import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";
import { api } from "../convex/_generated/api";
import { messageFrom } from "./lib/errors";
import { useLatestSave } from "./useLatestSave";

export type MyPoints = NonNullable<FunctionReturnType<typeof api.points.mine>>["points"];

export type Sealing = Readonly<{
  isPending: boolean;
  problem: string | null;
  /** Resolves to whether they are Sealed now. */
  seal: () => Promise<boolean>;
}>;

/** Your own Points: what is on screen, saved as you go, until you seal them. */
export function useMyPoints(secret: string) {
  const kept = useQuery(api.points.mine, { secret });
  const savePoints = useMutation(api.points.save);
  const sealPoints = useMutation(api.points.seal);
  const saving = useLatestSave((points: MyPoints) => savePoints({ secret, points }));
  const [isPending, setIsPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const isSealed = kept?.isSealed ?? false;
  // Once Sealed, perhaps on another device, only what the server kept counts.
  const points = kept && ((isSealed ? null : saving.unsaved) ?? kept.points);

  /** Does nothing while sealing: the Points on their way must stay the ones on screen. */
  function change(changed: MyPoints): void {
    if (isPending) return;
    setProblem(null);
    saving.save(changed);
  }

  async function seal(): Promise<boolean> {
    if (isPending || !points) return false;
    setIsPending(true);
    setProblem(null);
    try {
      // Otherwise a save still on its way could arrive after the seal and be refused.
      await saving.finished();
      await sealPoints({ secret, points });
      return true;
    } catch (error) {
      setProblem(messageFrom(error));
      return false;
    } finally {
      setIsPending(false);
    }
  }

  const sealing: Sealing = { isPending, problem, seal };
  return { points, isSealed, saveState: saving.state, change, sealing };
}
