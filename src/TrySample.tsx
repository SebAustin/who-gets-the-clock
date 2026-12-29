import { useMutation } from "convex/react";
import { useState } from "react";
import { api } from "../convex/_generated/api";
import type { SampleKind } from "../convex/lib/samples";
import { messageFrom } from "./lib/errors";
import { hashFor } from "./lib/links";
import { ownPlaces } from "./lib/rememberedLinks";
import { rememberSeats } from "./lib/sampleSeats";

/** One click makes a visitor Ana, in a Family of their own. No account and no microphone. */
export function TrySample() {
  const startSample = useMutation(api.samples.start);
  const [opening, setOpening] = useState<SampleKind | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function open(kind: SampleKind) {
    if (opening) return;
    setOpening(kind);
    setProblem(null);
    try {
      const secrets = (await startSample({ kind })).map(({ secret }) => secret);
      ownPlaces.remember(Object.fromEntries(secrets.map((secret) => [secret, secret])));
      rememberSeats(secrets);
      window.location.hash = hashFor(secrets[0]!);
    } catch (error) {
      setProblem(messageFrom(error));
      setOpening(null);
    }
  }

  return (
    <section className="card" aria-labelledby="sample-heading">
      <h2 id="sample-heading">See how it works, in a minute</h2>
      <p>
        Be Ana. Her brother Ben and sister Cleo have already chosen, so the proposal opens as soon
        as you have too. No account needed.
      </p>
      <button type="button" aria-disabled={opening !== null} onClick={() => void open("different")}>
        {opening === "different" ? "Opening…" : "Try the sample"}
      </button>
      <button
        type="button"
        className="quiet"
        aria-disabled={opening !== null}
        onClick={() => void open("contested")}
      >
        {opening === "contested" ? "Opening…" : "Try one where everyone wants the clock"}
      </button>
      {problem && <p role="alert">{problem}</p>}
    </section>
  );
}
