import type { FunctionReturnType } from "convex/server";
import type { api } from "../convex/_generated/api";
import { countOf, quoted } from "./lib/words";
import type { FamilyObject } from "./ObjectsOnTable";

export type Proposal = NonNullable<FunctionReturnType<typeof api.proposals.current>>;
/** `undefined` while loading, `null` when your Points are gone. */
export type OwnCheck = FunctionReturnType<typeof api.proposals.ownCheck> | undefined;

type SharedProps = Readonly<{ proposal: Proposal; objects: readonly FamilyObject[] }>;

/**
 * Whether anyone would swap, in the same words for the whole Family. Never says whose Gap it
 * is. It can say that a swap was unavoidable only because the split proves it (ADR-0004).
 */
export function WouldAnyoneSwap({ proposal, objects }: SharedProps) {
  const { gapObjectIds, shares } = proposal;
  if (gapObjectIds === null) {
    return <p>We didn’t record whether anyone would swap for this proposal.</p>;
  }
  if (gapObjectIds.length === 0) {
    return (
      <section className="card" aria-labelledby="swap-heading">
        <h2 id="swap-heading">Nobody would swap</h2>
        <p>By the points each of you gave, nobody prefers another person’s share to their own.</p>
      </section>
    );
  }

  const names = objects.filter(({ id }) => gapObjectIds.includes(id)).map(({ name }) => name);
  const things = new Intl.ListFormat("en").format(names.map(quoted));
  return (
    <section className="card" aria-labelledby="swap-heading">
      <h2 id="swap-heading">Something to talk about</h2>
      <p>
        By the points each of you gave, at least one of you would rather have another person’s
        share. No way of sharing these things out would avoid that. Worth talking about: {things}.
      </p>
      <p className="note">
        {shares.length === 2
          ? "There are only two of you, so you can both tell who it is."
          : "We don’t say who it is, but others may be able to guess."}
      </p>
    </section>
  );
}

type OwnProps = SharedProps & Readonly<{ ownCheck: OwnCheck; isShown: boolean; onToggle: () => void }>;

/** Behind a button that looks the same for everyone: families may be sitting side by side. */
export function OwnCheckCard({ proposal, objects, ownCheck, isShown, onToggle }: OwnProps) {
  return (
    <section className="card" aria-labelledby="own-heading">
      <h2 id="own-heading">Your own check</h2>
      <p>
        See what each share is worth to you, by your own points. Nobody else in your family is shown
        this, so mind who can see your screen.
      </p>
      <button type="button" onClick={onToggle}>
        {isShown ? "Hide my own check" : "Show my own check"}
      </button>
      {isShown && ownCheck === null && (
        <p>
          Your points were erased when your link was replaced, so we can’t show what each share is
          worth to you.
        </p>
      )}
      {isShown && ownCheck && (
        <>
          <IsItYou proposal={proposal} objects={objects} ownCheck={ownCheck} />
          <ul className="worth">
            {proposal.shares.map(({ siblingId, name, isYou }) => (
              <li key={siblingId}>
                {isYou ? "Your" : `${name}’s`} share: {countOf(worthOf(ownCheck, siblingId))}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function worthOf({ scores }: NonNullable<OwnCheck>, siblingId: string): number {
  return scores.find((score) => score.siblingId === siblingId)?.points ?? 0;
}

type IsItYouProps = SharedProps & Readonly<{ ownCheck: NonNullable<OwnCheck> }>;

function IsItYou({ proposal, objects, ownCheck }: IsItYouProps) {
  const wanted = objects.find(({ id }) => id === ownCheck.gapObjectId);
  if (!wanted) {
    const hasGap = proposal.gapObjectIds !== null && proposal.gapObjectIds.length > 0;
    return (
      <p>
        {hasGap && <strong>Someone else would rather swap. </strong>}
        No other share is worth more to you than yours.
      </p>
    );
  }

  const theirs = proposal.shares.find(({ objectIds }) => objectIds.includes(wanted.id));
  const yours = proposal.shares.find(({ isYou }) => isYou);
  if (!theirs || !yours) return null;
  return (
    <p>
      <strong>This is about you.</strong> {theirs.name}’s share is worth{" "}
      {countOf(worthOf(ownCheck, theirs.siblingId))} to you, and yours {worthOf(ownCheck, yours.siblingId)}. What you want
      most in it is {quoted(wanted.name)}. It’s up to you whether to say so.
    </p>
  );
}
