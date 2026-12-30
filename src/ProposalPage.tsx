import { useQuery } from "convex/react";
import { useId, useState } from "react";
import { api } from "../convex/_generated/api";
import { AnswerProposal } from "./AnswerProposal";
import { ObjectSummary } from "./ObjectSummary";
import type { FamilyObject } from "./ObjectsOnTable";
import { OwnCheckCard, WouldAnyoneSwap } from "./ProposalCheck";
import type { Family } from "./useFamily";

type Props = Readonly<{
  secret: string;
  family: Family;
  /** Whether this phone has just counted down to it. */
  isReveal: boolean;
}>;

export function ProposalPage({ secret, family, isReveal }: Props) {
  const proposal = useQuery(api.proposals.current, { secret });
  const ownCheck = useQuery(api.proposals.ownCheck, { secret });
  const [isCheckShown, setIsCheckShown] = useState(false);
  const objects = useQuery(api.objects.list, { secret });

  // `null` means the link has just been replaced; the page around this one says so.
  if (!proposal || !objects) return null;
  const find = (ids: readonly string[]) => objects.filter((object) => ids.includes(object.id));

  return (
    <>
      {family.state === "settled" ? (
        <p>
          All of you have accepted this. It is an agreement within your family, not a legal
          decision.
        </p>
      ) : (
        <p>
          This is a suggestion to accept or to talk about, not a legal decision. It weighs what
          matters to each of you equally.
        </p>
      )}
      {family.hasReopened && (
        <p>
          This is your family’s second proposal. It replaced the first when{" "}
          {family.siblings.find(({ isStarter }) => isStarter)?.name} let everyone choose again.
        </p>
      )}
      {proposal.wasTieBroken && (
        <p className="note">
          More than one way of sharing was equally good, so a coin flip chose between them.
        </p>
      )}
      <div className={isReveal ? "share-list just-revealed" : "share-list"}>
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
            isUnchosen
            note="Nobody gave these any points. You could give them away, or decide together."
            objects={find(proposal.unchosenObjectIds)}
            secret={secret}
          />
        )}
      </div>
      <div className="sheet">
        <WouldAnyoneSwap proposal={proposal} objects={objects} />
        <OwnCheckCard
          proposal={proposal}
          objects={objects}
          ownCheck={ownCheck}
          isShown={isCheckShown}
          onToggle={() => setIsCheckShown(!isCheckShown)}
        />
        {family.state === "proposed" && (
          // The key drops a half-given answer when another Proposal takes this one's place.
          <AnswerProposal
            key={proposal.id}
            family={family}
            secret={secret}
            proposalId={proposal.id}
          />
        )}
      </div>
    </>
  );
}

type GroupProps = Readonly<{
  title: string;
  note?: string;
  isUnchosen?: boolean;
  objects: readonly FamilyObject[];
  secret: string;
}>;

function ObjectGroup({ title, note, isUnchosen = false, objects, secret }: GroupProps) {
  const headingId = useId();
  return (
    <section className={isUnchosen ? "share unchosen" : "share"} aria-labelledby={headingId}>
      <h2 id={headingId} className="luggage">
        {title}
      </h2>
      {note && <p>{note}</p>}
      <ul className="objects">
        {objects.map((object) => (
          <li className="card" key={object.id}>
            <ObjectSummary object={object} secret={secret} hasTag={false} />
          </li>
        ))}
      </ul>
    </section>
  );
}
