import { useMutation } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { api } from "../convex/_generated/api";
import { messageFrom } from "./lib/errors";
import { listOf, peopleOf } from "./lib/words";
import type { Family, Sibling } from "./useFamily";
import type { Proposal } from "./ProposalCheck";

type Answer = NonNullable<Sibling["answer"]>;
type Props = Readonly<{ family: Family; secret: string; proposalId: Proposal["id"] }>;

/** Accept or ask to talk, below the Proposal. Everyone's answers show beside their names. */
export function AnswerProposal({ family, secret, proposalId }: Props) {
  return (
    <>
      <YourAnswer family={family} secret={secret} proposalId={proposalId} />
      <TimeToTalk family={family} secret={secret} />
    </>
  );
}

function YourAnswer({ family, secret, proposalId }: Props) {
  const giveAnswer = useMutation(api.answers.give);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const answer = family.siblings.find(({ isYou }) => isYou)?.answer ?? null;
  const isLast = family.siblings.every((sibling) => sibling.isYou || sibling.answer === "accepted");

  const acceptButton = useRef<HTMLButtonElement>(null);
  const question = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (isConfirming) question.current?.focus();
  }, [isConfirming]);
  // Someone changed their mind, so the question went away. It must not come back by itself.
  useEffect(() => {
    if (isLast || !isConfirming) return;
    // oxlint-disable-next-line react/set-state-in-effect -- The keyboard has to move along with it.
    setIsConfirming(false);
    if (document.activeElement === document.body) acceptButton.current?.focus();
  }, [isLast, isConfirming]);

  async function give(given: Answer) {
    if (isSending) return;
    if (isConfirming) acceptButton.current?.focus();
    setIsConfirming(false);
    setIsSending(true);
    setProblem(null);
    try {
      await giveAnswer({ secret, proposalId, answer: given });
    } catch (error) {
      setProblem(messageFrom(error));
    }
    setIsSending(false);
  }

  function accept() {
    // Only the last one cannot be taken back.
    if (isLast) setIsConfirming(!isConfirming);
    else void give("accepted");
  }

  // Both buttons stay, so that changing your mind doesn't lose the keyboard's place.
  return (
    <section aria-labelledby="answer-heading">
      <h2 id="answer-heading">Your answer</h2>
      <p>
        Accept if you can be at peace with this. If not, ask to talk: it is a gentle way to say no,
        and the app doesn’t tell anyone why. Your family sees your answer, and you can change it
        until all of you have accepted.
      </p>
      <div className="row answers">
        <button
          ref={acceptButton}
          type="button"
          aria-pressed={answer === "accepted"}
          aria-disabled={isSending}
          onClick={accept}
        >
          I accept this
        </button>
        <button
          type="button"
          aria-pressed={answer === "talk"}
          aria-disabled={isSending}
          onClick={() => void give("talk")}
        >
          I’d like to talk
        </button>
      </div>
      {isConfirming && isLast && (
        <div className="confirm">
          <p ref={question} tabIndex={-1}>
            Everyone else has accepted. If you accept too, this is settled, and answers can’t change
            after that.
          </p>
          <button type="button" onClick={() => void give("accepted")}>
            Yes, settle it
          </button>
        </div>
      )}
      {problem && <p role="alert">{problem}</p>}
    </section>
  );
}

/** The app stays out of the conversation. It only offers the one chance to choose again. */
function TimeToTalk({ family, secret }: Omit<Props, "proposalId">) {
  const asking = family.siblings.filter((sibling) => sibling.answer === "talk");
  if (asking.length === 0) return null;
  return (
    <section aria-labelledby="talk-heading">
      <h2 id="talk-heading">Time to talk</h2>
      <p>
        {listOf(peopleOf(asking))} asked for this. Call, or sit down together. You can still agree
        on this proposal, or share things out in your own way.
      </p>
      <WhetherToChooseAgain family={family} secret={secret} />
    </section>
  );
}

function WhetherToChooseAgain({ family, secret }: Omit<Props, "proposalId">) {
  if (family.wasSettled) {
    return <p>All of you had accepted this proposal, so it stays, and nobody can replace it here.</p>;
  }
  if (family.hasReopened) {
    return <p>Your family has already chosen again once, so this is the last proposal here.</p>;
  }
  const starter = family.siblings.find((sibling) => sibling.isStarter);
  if (!starter?.isYou) {
    return (
      <p>
        If talking changes what matters to you, {starter?.name} can let everyone choose again, once.
      </p>
    );
  }
  const missing = family.siblings.filter((sibling) => !sibling.hasJoined);
  if (missing.length === 0) return <ChooseAgain secret={secret} />;
  return (
    <p>
      You can let everyone choose again, once. First, {listOf(peopleOf(missing))}{" "}
      {missing.length === 1 ? "needs" : "need"} to open their new link.
    </p>
  );
}

function ChooseAgain({ secret }: { secret: string }) {
  const reopen = useMutation(api.answers.reopen);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isOpening, setIsOpening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function chooseAgain() {
    if (isOpening) return;
    setIsOpening(true);
    setProblem(null);
    try {
      await reopen({ secret });
    } catch (error) {
      setProblem(messageFrom(error));
    }
    setIsOpening(false);
  }

  return (
    <div className="confirm">
      <p>If talking changes what matters to any of you, you can let everyone choose again.</p>
      <button
        type="button"
        className="outline"
        aria-expanded={isConfirming}
        onClick={() => setIsConfirming(!isConfirming)}
      >
        Let everyone choose again
      </button>
      {isConfirming && (
        <>
          <p>
            This proposal and all answers will go. Each of you starts from the points you gave
            before, unless your link was replaced since, and all of you must seal again. You can do this only once.
          </p>
          <p>
            Anyone who compares the two proposals may guess more about what others’ points were.
          </p>
          <button type="button" aria-disabled={isOpening} onClick={() => void chooseAgain()}>
            {isOpening ? "Opening…" : "Yes, choose again"}
          </button>
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
    </div>
  );
}
