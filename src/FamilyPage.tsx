import { type ReactNode, useState } from "react";
import { QUIET_DAYS } from "../convex/lib/limits";
import { SAMPLE_HOURS } from "../convex/lib/samples";
import { ChoosePoints } from "./ChoosePoints";
import { Countdown } from "./Countdown";
import { KeepOrDelete } from "./KeepOrDelete";
import { listOf, peopleOf } from "./lib/words";
import { ObjectsOnTable } from "./ObjectsOnTable";
import { focusPageHeading, PageHeading } from "./PageHeading";
import { PrivateLink } from "./PrivateLink";
import { ProposalPage } from "./ProposalPage";
import { SampleBar } from "./SampleBar";
import { StartChoosing } from "./StartChoosing";
import { StoryDeskProvider } from "./StoryDeskProvider";
import { type Family, type Invite, type Sibling, useFamily } from "./useFamily";

export function FamilyPage({ secret }: { secret: string }) {
  const page = useFamily(secret);
  const { seen, invites, problem, isMoving, accept, replace } = page;

  if (page.isOpening) return <p role="status">Opening your link…</p>;
  if (!seen) return <BrokenLink />;
  const alert = problem && <p role="alert">{problem}</p>;
  if (seen.kind === "invite") {
    return (
      <>
        <InvitePage invite={seen} isOpening={isMoving} onAccept={accept} />
        {alert}
      </>
    );
  }
  return (
    <>
      <Welcome family={seen} />
      {seen.isSample && <SampleBar family={seen} secret={secret} />}
      {alert}
      <StoryDeskProvider secret={secret}>
        <Stage family={seen} secret={secret} isOwnPlace={page.isOwnPlace} onClaim={page.claimPlace}>
          <People family={seen} secret={secret} invites={invites} onReplace={replace} />
        </Stage>
        {seen.state !== "revealing" && <KeepOrDelete family={seen} secret={secret} />}
      </StoryDeskProvider>
    </>
  );
}

type StageProps = Readonly<{
  family: Family;
  secret: string;
  isOwnPlace: boolean;
  onClaim: () => void;
  /** The people and their links, placed where each stage has room for them. */
  children: ReactNode;
}>;

/** What the Family is doing now. */
function Stage({ family, secret, isOwnPlace, onClaim, children: people }: StageProps) {
  // Only someone who watched the countdown sees the tags turn over.
  const [hasCountedDown, setHasCountedDown] = useState(false);
  if (family.state === "revealing" && !hasCountedDown) setHasCountedDown(true);
  // Anyone may look at a sample from any seat, such as with the code for a second phone.
  const warning = !isOwnPlace && !family.isSample && (
    <SentLinkWarning isChoiceAhead={isChoiceAhead(family)} onClaim={onClaim} />
  );
  switch (family.state) {
    case "gathering":
      return (
        <>
          {warning}
          {people}
          <ObjectsOnTable secret={secret} />
          <StartChoosing family={family} secret={secret} />
        </>
      );
    case "choosing":
      // Whoever sent the link could read the Points, so nothing goes in before the answer.
      return (
        <>
          {warning || <ChoosePoints secret={secret} family={family} />}
          {people}
        </>
      );
    case "revealing":
      return <Countdown />;
    case "proposed":
    case "settled":
      return (
        <>
          {warning}
          <ProposalPage secret={secret} family={family} isReveal={hasCountedDown} />
          {people}
        </>
      );
  }
}

/** Read aloud when it changes, so everyone hears that the Family has moved on. */
function leadFor(family: Family): string {
  switch (family.state) {
    case "gathering":
      return whoIsMissing(family);
    case "choosing":
      return whoIsChoosing(family);
    case "revealing":
      return "Everyone has sealed their points. The proposal opens in a few seconds.";
    case "proposed":
      return whoHasAnswered(family);
    case "settled":
      return "Everyone has accepted. It’s settled.";
  }
}

function isChoiceAhead({ state }: Family): boolean {
  return state === "gathering" || state === "choosing";
}

function whoIsMissing({ siblings }: Family): string {
  const absent = siblings.filter((sibling) => !sibling.hasJoined);
  return absent.length === 0 ? "Everyone is here." : `Waiting for ${namesOf(absent)}.`;
}

function whoIsChoosing({ siblings, hasReopened }: Family): string {
  const choosing = siblings.filter((sibling) => !sibling.hasSealed);
  if (choosing.some((sibling) => sibling.isYou)) {
    const starter = siblings.find((sibling) => sibling.isStarter);
    return hasReopened
      ? `${starter?.name} has let everyone choose again. It’s time to choose, in private.`
      : "It’s time to choose, in private.";
  }
  return `Waiting for ${namesOf(choosing)} to seal.`;
}

function whoHasAnswered({ siblings }: Family): string {
  const asking = siblings.filter(({ answer }) => answer === "talk");
  if (asking.length > 0) return `${listOf(peopleOf(asking))} would like to talk.`;
  const missing = siblings.filter(({ answer }) => answer === null);
  if (missing.length === siblings.length) return "Here is one way to share things out.";
  return `Waiting for ${new Intl.ListFormat("en").format(peopleOf(missing))} to answer.`;
}

function namesOf(siblings: readonly Sibling[]): string {
  return new Intl.ListFormat("en").format(siblings.map(({ name }) => name));
}

type InviteProps = Readonly<{ invite: Invite; isOpening: boolean; onAccept: () => Promise<void> }>;

function InvitePage({ invite, isOpening, onAccept }: InviteProps) {
  return (
    <>
      <PageHeading>Hello, {invite.name}</PageHeading>
      <p className="lead">
        {invite.starterName} has made a private place for your family to share out the things in the
        home.
      </p>
      <p>
        This invite opens once. You will then have a link of your own that nobody else has seen, not
        even {invite.starterName}.
      </p>
      <p>Open it on your own phone, because that phone will remember your place.</p>
      <button type="button" disabled={isOpening} onClick={() => void onAccept()}>
        Open my place
      </button>
      <p className="note">Not {invite.name}? Please leave this for them.</p>
    </>
  );
}

type WarningProps = Readonly<{ isChoiceAhead: boolean; onClaim: () => void }>;

/** Someone who accepts another person's invite could pass on the link it became (ADR-0003). */
function SentLinkWarning({ isChoiceAhead, onClaim }: WarningProps) {
  function claim() {
    onClaim();
    focusPageHeading();
  }

  return (
    <section className="card" aria-label="Is this link yours?">
      <p>
        <strong>Did someone send you this link?</strong> Then they can open your place too, and see
        what you choose.{" "}
        {isChoiceAhead
          ? "Ask for a new invite before you choose anything."
          : "Ask for a new invite, which erases your points and answer but keeps the proposal."}
      </p>
      <button type="button" className="quiet" onClick={claim}>
        I saved it myself
      </button>
    </section>
  );
}

function Welcome({ family }: { family: Family }) {
  const you = family.siblings.find((sibling) => sibling.isYou);

  // The key makes it a new heading when the Family moves on, so everyone starts at its top.
  return (
    <>
      <PageHeading key={family.state}>Hello, {you?.name}</PageHeading>
      <p className="lead" role="status">
        {leadFor(family)}
      </p>
    </>
  );
}

type PeopleProps = Readonly<{
  family: Family;
  secret: string;
  invites: Readonly<Record<string, string>>;
  onReplace: (sibling: Sibling) => Promise<boolean>;
}>;

function People({ family, secret, invites, onReplace }: PeopleProps) {
  const starter = family.siblings.find((sibling) => sibling.isStarter);
  const youAreStarter = starter?.isYou ?? false;

  /** Your own link, or an invite this tab made that is still waiting to be opened. */
  function linkOf(sibling: Sibling): string | undefined {
    if (sibling.isYou) return secret;
    return sibling.hasJoined ? undefined : invites[sibling.id];
  }

  return (
    <ul className="people">
      {family.siblings.map((sibling) => (
        <li className="card" key={sibling.id}>
          <Person sibling={sibling} state={family.state} />
          {sibling.wasReplacedAfterJoining && (
            <p className="note">
              {starter?.name} replaced this link after {sibling.name} had joined.
              {sibling.answer && " This answer came from the new link."}
            </p>
          )}
          {!family.isSample && (sibling.isYou || youAreStarter) && (
            <PrivateLink
              sibling={sibling}
              secret={linkOf(sibling)}
              familyState={family.state}
              onReplace={youAreStarter ? () => onReplace(sibling) : undefined}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

function statusOf(sibling: Sibling, state: Family["state"]): string {
  if (!sibling.hasJoined) return "Not here yet";
  if (state === "choosing") return sibling.hasSealed ? "Sealed" : "Choosing";
  if (state !== "proposed" && state !== "settled") return "Joined";
  if (sibling.answer === null) return "No answer yet";
  return sibling.answer === "accepted" ? "Accepted" : "Would like to talk";
}

function isDone(sibling: Sibling, state: Family["state"]): boolean {
  if (state === "choosing") return sibling.hasSealed;
  if (state === "proposed" || state === "settled") return sibling.answer === "accepted";
  return sibling.hasJoined;
}

function Person({ sibling, state }: { sibling: Sibling; state: Family["state"] }) {
  return (
    <div className="row">
      <h2>
        {sibling.name}
        {sibling.isYou && <span className="note"> (you)</span>}
      </h2>
      <span className={isDone(sibling, state) ? "status done" : "status"}>
        {statusOf(sibling, state)}
      </span>
    </div>
  );
}

function BrokenLink() {
  return (
    <>
      <PageHeading>This link doesn’t open anything</PageHeading>
      <p className="lead">
        An invite opens only once, and links can be replaced. If you have opened your place before,
        use the link you saved. Otherwise, ask the person who invited you for a new one.
      </p>
      <p>
        If this used to be your family’s place, it may have been deleted: by the person who started
        it, or because nobody had used it for {QUIET_DAYS} days. Samples go after {SAMPLE_HOURS} hours.
      </p>
      <p>
        <a href="#/">Go to the start page</a>
      </p>
    </>
  );
}
