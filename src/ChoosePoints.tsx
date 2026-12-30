import { useQuery } from "convex/react";
import { type RefObject, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api } from "../convex/_generated/api";
import { MAX_POINTS_ON_ONE, TOTAL_POINTS } from "../convex/lib/limits";
import { problemSealing, sumOf } from "../convex/lib/points";
import { ANA_IN_A_HURRY } from "../convex/lib/samples";
import { countOf } from "./lib/words";
import type { FamilyObject } from "./ObjectsOnTable";
import { ObjectSummary } from "./ObjectSummary";
import { isAnaChoosing } from "./SampleBar";
import type { SaveState } from "./useLatestSave";
import { type Sealing, useMyPoints } from "./useMyPoints";
import type { Family } from "./useFamily";
import { useSettled } from "./useSettled";

const ANNOUNCE_AFTER_MS = 800;
/** What one tap of a button gives or takes. The slider is there for anything in between. */
const STEP = 5;

type Props = Readonly<{ secret: string; family: Family }>;

export function ChoosePoints({ secret, family }: Props) {
  const siblingCount = family.siblings.length;
  const objects = useQuery(api.objects.list, { secret });
  const { points, isSealed, saveState, change, sealing } = useMyPoints(secret);
  const heading = useRef<HTMLHeadingElement>(null);
  const sealButton = useRef<HTMLButtonElement>(null);

  // `null` means the link has just been replaced; the page around this one says so.
  if (!objects || !points) return null;
  const left = TOTAL_POINTS - sumOf(points);
  const reasonNotToSeal = problemSealing(points, siblingCount)?.message ?? null;
  const valueOf = (object: FamilyObject) => points[object.id] ?? 0;

  async function sealAndTell() {
    if (await sealing.seal()) heading.current?.focus();
  }

  /** Goes on to the one thing left to do, which is off the screen on a phone. */
  function fillIn(shown: readonly FamilyObject[]) {
    flushSync(() => change(Object.fromEntries(shown.map(({ id }, i) => [id, ANA_IN_A_HURRY[i] ?? 0]))));
    sealButton.current?.focus();
  }

  return (
    <section className="choosing" aria-labelledby="points-heading">
      <h2 id="points-heading" ref={heading} tabIndex={-1}>
        {isSealed ? "Your points are sealed" : "Your points"}
      </h2>
      {isSealed ? (
        <p>They can’t change now, and nobody else in your family is shown them.</p>
      ) : (
        <>
          {family.hasReopened && (
            <p>
              This is the second and last time. You start from the points you gave before, unless
              your link was replaced since. Everyone must seal again, even if nothing changes.
            </p>
          )}
          <HowItWorks siblingCount={siblingCount} />
          {family.isSample && isAnaChoosing(family) && (
            <div className="in-a-hurry">
              <button
                type="button"
                className="outline"
                aria-disabled={sealing.isPending}
                onClick={() => fillIn(objects)}
              >
                Fill in Ana’s points for me
              </button>
              <p className="note">You can still change them before you seal.</p>
            </div>
          )}
          <PointsLeft
            left={left}
            isReady={reasonNotToSeal === null}
            saveState={saveState}
            onRetry={() => change(points)}
          />
        </>
      )}
      <ul className="objects">
        {objects.map((object) => (
          <li className="card" key={object.id}>
            <ObjectSummary object={object} secret={secret} hasTag />
            {isSealed ? (
              <p>{countOf(valueOf(object))}</p>
            ) : (
              <PointsControl
                name={object.name}
                value={valueOf(object)}
                left={left}
                isHeld={sealing.isPending}
                onChange={(value) => change({ ...points, [object.id]: value })}
              />
            )}
          </li>
        ))}
      </ul>
      {!isSealed && (
        // The key takes the question back when the Points it was about have changed.
        <SealPoints
          key={objects.map(valueOf).join()}
          reasonNotTo={reasonNotToSeal}
          sealing={sealing}
          button={sealButton}
          onSeal={sealAndTell}
        />
      )}
    </section>
  );
}

function HowItWorks({ siblingCount }: { siblingCount: number }) {
  return (
    <>
      <p>
        Give the most to what matters most to you, however small it is. Nobody else
        in your family is shown your points, now or later.
      </p>
      <p className="note">
        One thing can have {MAX_POINTS_ON_ONE} at most, and you need to choose at least{" "}
        {siblingCount} things. That way there can be something for everyone, even if you all want the
        same one.
      </p>
    </>
  );
}

type LeftProps = Readonly<{
  left: number;
  /** Whether these Points could be Sealed now. */
  isReady: boolean;
  saveState: SaveState;
  onRetry: () => void;
}>;

/** Always in sight. Read aloud only after a pause, because the slider already speaks. */
function PointsLeft({ left, isReady, saveState, onRetry }: LeftProps) {
  const count = useRef<HTMLParagraphElement>(null);
  const settledLeft = useSettled(left, ANNOUNCE_AFTER_MS);

  function retry() {
    // The button is about to go, so keep the keyboard next to where it was.
    count.current?.focus();
    onRetry();
  }

  return (
    <div className="points-left">
      <p className="count" ref={count} tabIndex={-1}>
        {countOf(left)} left
      </p>
      <p className="only-spoken" role="status">
        You have {countOf(settledLeft)} left.
      </p>
      {saveState === "failed" ? (
        <div className="row">
          <p role="alert">Your last change isn’t saved yet.</p>
          <button type="button" className="quiet" onClick={retry}>
            Save again
          </button>
        </div>
      ) : (
        <p className="note">
          {saveState === "saving"
            ? "Saving…"
            : `Saved. ${isReady ? "Seal them below when you’re ready." : "Only you can see them."}`}
        </p>
      )}
    </div>
  );
}

type ControlProps = Readonly<{
  name: string;
  value: number;
  left: number;
  /** While sealing, nothing may change. */
  isHeld: boolean;
  onChange: (value: number) => void;
}>;

/** Two buttons for quick steps and a slider for anything in between. Both stop at what can be spent. */
function PointsControl({ name, value, left, isHeld, onChange }: ControlProps) {
  const most = Math.min(MAX_POINTS_ON_ONE, value + left);

  function set(wanted: number) {
    const next = Math.max(0, Math.min(most, wanted));
    if (next !== value) onChange(next);
  }

  // `aria-disabled` rather than `disabled`, which would drop the keyboard's place.
  return (
    <div className="points-control">
      <p aria-hidden="true">{countOf(value)}</p>
      <button
        type="button"
        aria-label={`Five fewer for ${name}`}
        aria-disabled={isHeld || value === 0}
        onClick={() => set(value - STEP)}
      >
        −
      </button>
      <input
        type="range"
        min={0}
        max={MAX_POINTS_ON_ONE}
        step={1}
        value={value}
        aria-label={`Points for ${name}`}
        aria-valuetext={countOf(value)}
        aria-disabled={isHeld}
        onChange={(event) => set(event.target.valueAsNumber)}
      />
      <button
        type="button"
        aria-label={`Five more for ${name}`}
        aria-disabled={isHeld || value === most}
        onClick={() => set(value + STEP)}
      >
        +
      </button>
    </div>
  );
}

type SealProps = Readonly<{
  /** Why these Points cannot be Sealed yet. */
  reasonNotTo: string | null;
  sealing: Sealing;
  button: RefObject<HTMLButtonElement | null>;
  onSeal: () => Promise<void>;
}>;

function SealPoints({ reasonNotTo, sealing, button, onSeal }: SealProps) {
  const [hasAsked, setHasAsked] = useState(false);
  const isConfirming = sealing.isPending || (hasAsked && reasonNotTo === null);
  const problem = (hasAsked && reasonNotTo) || sealing.problem;

  return (
    <div className="confirm">
      <button
        ref={button}
        type="button"
        aria-expanded={isConfirming}
        onClick={() => setHasAsked(reasonNotTo !== null || !hasAsked)}
      >
        Seal my points
      </button>
      {isConfirming && (
        <>
          <p>You can’t change them afterwards. Your family will see only that you have sealed.</p>
          <button type="button" aria-disabled={sealing.isPending} onClick={() => void onSeal()}>
            {sealing.isPending ? "Sealing…" : "Yes, seal them"}
          </button>
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
    </div>
  );
}
