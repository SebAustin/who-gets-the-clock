import { useQuery } from "convex/react";
import { useId } from "react";
import { api } from "../convex/_generated/api";
import { ObjectSummary } from "./ObjectSummary";
import type { FamilyObject } from "./ObjectsOnTable";

export function ProposalPage({ secret }: { secret: string }) {
  const proposal = useQuery(api.proposals.current, { secret });
  const objects = useQuery(api.objects.list, { secret });

  // `null` means the link has just been replaced; the page around this one says so.
  if (!proposal || !objects) return null;
  const find = (ids: readonly string[]) => objects.filter((object) => ids.includes(object.id));

  return (
    <>
      <p>
        This is a suggestion to accept or to talk about, not a legal decision. It weighs what
        matters to each of you equally.
      </p>
      {proposal.wasTieBroken && (
        <p className="note">
          More than one way of sharing was equally good, so a coin flip chose between them.
        </p>
      )}
      {proposal.shares.map((share) => (
        <ObjectGroup
          key={share.siblingId}
          title={`For ${share.name}${share.isYou ? " (you)" : ""}`}
          objects={find(share.objectIds)}
          secret={secret}
        />
      ))}
      {proposal.unchosenObjectIds.length > 0 && (
        <ObjectGroup
          title="Nobody chose"
          note="Nobody gave these any points. You could give them away, or decide together."
          objects={find(proposal.unchosenObjectIds)}
          secret={secret}
        />
      )}
    </>
  );
}

type GroupProps = Readonly<{
  title: string;
  note?: string;
  objects: readonly FamilyObject[];
  secret: string;
}>;

function ObjectGroup({ title, note, objects, secret }: GroupProps) {
  const headingId = useId();
  return (
    <section className="share" aria-labelledby={headingId}>
      <h2 id={headingId}>{title}</h2>
      {note && <p>{note}</p>}
      <ul className="objects">
        {objects.map((object) => (
          <li className="card" key={object.id}>
            <ObjectSummary object={object} secret={secret} />
          </li>
        ))}
      </ul>
    </section>
  );
}
