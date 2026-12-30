import { SAMPLE_HOURS } from "../convex/lib/samples";
import { hashFor, linkFor } from "./lib/links";
import { seatsWith } from "./lib/sampleSeats";
import { PhoneCode } from "./PhoneCode";
import type { Family } from "./useFamily";

/** Says that this Family is made up, what to do next, and lets one visitor play everyone. */
export function SampleBar({ family, secret }: { family: Family; secret: string }) {
  const seats = seatsWith(secret);
  const hasSeats = seats.length === family.siblings.length;
  return (
    <section className="card sample" aria-label="Sample family">
      <p>
        <strong>This is a sample.</strong> The people, things and voices are made up, and it is
        deleted after {SAMPLE_HOURS} hours.
      </p>
      <p>{hintFor(family, hasSeats)}</p>
      {hasSeats && (
        <nav aria-label="Switch seats">
          <ul className="seats">
            {family.siblings.map(({ id, name, isYou }, i) => (
              <li key={id}>
                <a href={hashFor(seats[i]!)} aria-current={isYou ? "page" : undefined}>
                  {name}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {hasSeats && isAnaChoosing(family) && <OnYourPhone secret={seats[1]!} />}
      {family.state === "settled" && <a href="#/">Start one for your own family</a>}
    </section>
  );
}

/** Ana is the one who starts every sample. */
export function isAnaChoosing({ state, siblings, hasReopened }: Family): boolean {
  const ana = siblings.find(({ isStarter }) => isStarter);
  return state === "choosing" && !hasReopened && ana?.isYou === true && !ana.hasSealed;
}

/** Lets one visitor see two phones open the Proposal together. Phones can't scan themselves,
    so the styles show it only on wider screens. */
function OnYourPhone({ secret }: { secret: string }) {
  return (
    <div className="on-your-phone">
      <PhoneCode link={linkFor(secret, window.location.href)} label="Code that opens Ben’s place" />
      <p>
        <strong>Got your phone?</strong> Scan this to be Ben. Both screens open the proposal together.
      </p>
    </div>
  );
}

/** Only mentions other seats if this phone can open them. */
function hintFor({ state, siblings, hasReopened, isContested }: Family, hasSeats: boolean): string {
  const you = siblings.find(({ isYou }) => isYou);
  if (state === "choosing" && hasReopened) {
    return `Everyone has to seal again.${hasSeats ? " Switch seats to do it for all three." : ""}`;
  }
  if (state === "choosing" && you?.hasSealed) {
    const next = hasSeats ? " Go back to Ana to choose." : " The proposal opens here as soon as Ana has sealed.";
    return `You are looking as ${you.name}, whose points are sealed.${next}`;
  }
  if (state === "choosing") {
    const warning = isContested ? "Here, everyone wants the clock. " : "";
    return `${warning}You are Ana. Ben and Cleo have sealed already. Once you have sealed your 100 points too, the proposal opens.`;
  }
  if (state === "revealing") return "In a real family, every phone is counting down right now.";
  if (state === "proposed" && !hasSeats) {
    return "Open your own check to see what each share is worth to you.";
  }
  if (state === "proposed") {
    return "Look at your own check, then switch seats. Everyone sees the same proposal and only their own points. You can answer for each of them.";
  }
  return "This family has agreed. That is where the app’s part ends.";
}
