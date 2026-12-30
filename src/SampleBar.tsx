import { SAMPLE_HOURS } from "../convex/lib/samples";
import { hashFor } from "./lib/links";
import { seatsWith } from "./lib/sampleSeats";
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
      {family.state === "settled" && <a href="#/">Start one for your own family</a>}
    </section>
  );
}

/** Only mentions other seats if this phone can open them. */
function hintFor({ state, siblings, hasReopened, isContested }: Family, hasSeats: boolean): string {
  const you = siblings.find(({ isYou }) => isYou);
  if (state === "choosing" && hasReopened) {
    return `Everyone has to seal again.${hasSeats ? " Switch seats to do it for all three." : ""}`;
  }
  if (state === "choosing" && you?.hasSealed) {
    const next = hasSeats ? " Go back to Ana to choose." : "";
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
