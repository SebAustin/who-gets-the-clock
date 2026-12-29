import { useEffect, useState } from "react";
import { REVEAL_SECONDS } from "../convex/lib/limits";

/**
 * Only for show. The server opens the Proposal on every phone at once, so this counts from
 * when the news arrived, never reads the phone's clock, and rests at one if it gets there first.
 */
export function Countdown() {
  const [seconds, setSeconds] = useState(REVEAL_SECONDS);

  useEffect(() => {
    const timer = setInterval(() => setSeconds((left) => Math.max(1, left - 1)), 1000);
    return () => clearInterval(timer);
  }, []);

  // Screen readers hear the page's status instead of every number.
  return (
    <p className="countdown" aria-hidden="true">
      {/* The key restarts the gentle fade for each number. */}
      <span key={seconds}>{seconds}</span>
    </p>
  );
}
