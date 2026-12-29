import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import {
  type Backend,
  EASY,
  joinedFamily,
  on,
  openFamily,
  refusal,
  revealedFamily,
  seal,
  sealedFamily,
  type Secrets,
  siblingId,
  waitForReveal,
} from "./testkit.helpers";

type Answer = "accepted" | "talk";

async function proposalId(t: Backend, secret: string) {
  return (await t.query(api.proposals.current, { secret }))!.id;
}

async function answer(t: Backend, secret: string, given: Answer) {
  const args = { secret, proposalId: await proposalId(t, secret), answer: given };
  await t.mutation(api.answers.give, args);
}

async function allAccept(t: Backend, secrets: Secrets) {
  for (const secret of Object.values(secrets)) await answer(t, secret, "accepted");
}

/** What one Sibling sees of everyone's answers. */
async function answersSeen(t: Backend, secret: string) {
  const { siblings } = await openFamily(t, secret);
  return Object.fromEntries(siblings.map(({ name, answer: given }) => [name, given]));
}

async function stateOf(t: Backend, secret: string) {
  return (await openFamily(t, secret)).state;
}

async function replaceLinkOf(t: Backend, secrets: Secrets, name: string) {
  const { secret: invite } = await t.mutation(api.families.replaceLink, {
    secret: secrets.Ana!,
    siblingId: await siblingId(t, secrets.Ana!, name),
  });
  return invite;
}

async function reopenedFamily() {
  const family = await revealedFamily();
  await answer(family.t, family.secrets.Ben!, "talk");
  await family.t.mutation(api.answers.reopen, { secret: family.secrets.Ana! });
  return family;
}

async function myPoints(t: Backend, secret: string) {
  return await t.query(api.points.mine, { secret });
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("answering the Proposal", () => {
  test("shows everyone who accepted and who asked to talk", async () => {
    const { t, secrets } = await revealedFamily();
    expect(await answersSeen(t, secrets.Cleo!)).toEqual({ Ana: null, Ben: null, Cleo: null });
    await answer(t, secrets.Ana!, "accepted");
    await answer(t, secrets.Ben!, "talk");
    for (const secret of Object.values(secrets)) {
      expect(await answersSeen(t, secret)).toEqual({ Ana: "accepted", Ben: "talk", Cleo: null });
    }
  });

  test("settles the Family only when every Sibling has accepted", async () => {
    const { t, secrets } = await revealedFamily();
    await answer(t, secrets.Ana!, "accepted");
    await answer(t, secrets.Ben!, "talk");
    await answer(t, secrets.Cleo!, "accepted");
    expect(await stateOf(t, secrets.Ana!)).toBe("proposed");

    await answer(t, secrets.Ben!, "accepted");
    expect(await stateOf(t, secrets.Ana!)).toBe("settled");
  });

  test("can be changed until everyone has accepted, and not after", async () => {
    const { t, secrets } = await revealedFamily();
    await answer(t, secrets.Ana!, "accepted");
    await answer(t, secrets.Ana!, "talk");
    expect((await answersSeen(t, secrets.Ben!)).Ana).toBe("talk");

    await allAccept(t, secrets);
    const late = refusal(answer(t, secrets.Ana!, "talk"));
    expect((await late).code).toBe("already_settled");
    expect((await answersSeen(t, secrets.Ben!)).Ana).toBe("accepted");
  });

  test("leaves the Proposal and own checks open once settled", async () => {
    const { t, secrets } = await revealedFamily();
    const before = await t.query(api.proposals.current, { secret: secrets.Ben! });
    await allAccept(t, secrets);
    expect(await t.query(api.proposals.current, { secret: secrets.Ben! })).toEqual(before);
    expect(await t.query(api.proposals.ownCheck, { secret: secrets.Ben! })).not.toBeNull();
  });

  test("is refused before the Reveal, for another Family, and for a link that opens nothing", async () => {
    const { t, secrets } = await sealedFamily();
    const [kept] = await t.run((ctx) => ctx.db.query("proposals").collect());
    const args = { proposalId: kept!._id, answer: "accepted" as const };
    const give = (secret: string) => refusal(t.mutation(api.answers.give, { ...args, secret }));
    expect((await give(secrets.Ana!)).code).toBe("no_proposal");
    await waitForReveal(t);
    const others = await joinedFamily(t, ["Dan", "Eve"]);
    expect((await give(others.Dan!)).code).toBe("no_proposal");
    expect((await give("nonsense")).code).toBe("link_not_found");
  });
});

describe("a Reopening", () => {
  test("needs the starter, and someone who is asking to talk", async () => {
    const { t, secrets } = await revealedFamily();
    const reopen = (name: string) => t.mutation(api.answers.reopen, { secret: secrets[name]! });
    expect((await refusal(reopen("Ana"))).code).toBe("nobody_asked_to_talk");

    await answer(t, secrets.Ben!, "talk");
    expect((await refusal(reopen("Ben"))).code).toBe("starter_only");
    await answer(t, secrets.Ben!, "accepted");
    expect((await refusal(reopen("Ana"))).code).toBe("nobody_asked_to_talk");

    await answer(t, secrets.Ben!, "talk");
    await reopen("Ana");
    expect(await stateOf(t, secrets.Cleo!)).toBe("choosing");
  });

  test("clears the Proposal and all answers, and starts from each Sibling's own Points", async () => {
    const { t, secrets, ids } = await reopenedFamily();
    expect(await t.run((ctx) => ctx.db.query("proposals").collect())).toEqual([]);
    expect(await answersSeen(t, secrets.Ana!)).toEqual({ Ana: null, Ben: null, Cleo: null });
    for (const [name, points] of Object.entries(EASY)) {
      const mine = { points: on(ids, points), isSealed: false };
      expect(await myPoints(t, secrets[name]!)).toEqual(mine);
    }
  });

  test("needs everyone to seal again before the new Proposal", async () => {
    const { t, secrets, ids } = await reopenedFamily();
    await seal(t, secrets, ids, "Ana", EASY.Ben);
    await seal(t, secrets, ids, "Ben", EASY.Ana);
    expect(await stateOf(t, secrets.Ana!)).toBe("choosing");
    await seal(t, secrets, ids, "Cleo", EASY.Cleo);
    await waitForReveal(t);

    const second = (await t.query(api.proposals.current, { secret: secrets.Ana! }))!;
    expect(second.shares.map(({ objectIds }) => objectIds)).toEqual([
      [ids.Piano],
      [ids.Clock],
      [ids.Ring],
    ]);
    expect(await answersSeen(t, secrets.Ana!)).toEqual({ Ana: null, Ben: null, Cleo: null });
  });

  test("is seen by everyone, in every later stage", async () => {
    const { t, secrets, ids } = await revealedFamily();
    const seenBy = async () =>
      await Promise.all(
        Object.values(secrets).map(async (secret) => (await openFamily(t, secret)).hasReopened),
      );
    expect(await seenBy()).toEqual([false, false, false]);
    await answer(t, secrets.Ben!, "talk");
    await t.mutation(api.answers.reopen, { secret: secrets.Ana! });
    expect(await seenBy()).toEqual([true, true, true]);
    for (const [name, points] of Object.entries(EASY)) await seal(t, secrets, ids, name, points);
    await waitForReveal(t);
    await allAccept(t, secrets);
    expect(await stateOf(t, secrets.Ana!)).toBe("settled");
    expect(await seenBy()).toEqual([true, true, true]);
  });

  test("happens only once, though tapping twice does no harm", async () => {
    const { t, secrets, ids } = await reopenedFamily();
    await t.mutation(api.answers.reopen, { secret: secrets.Ana! });
    expect(await stateOf(t, secrets.Ana!)).toBe("choosing");

    for (const [name, points] of Object.entries(EASY)) await seal(t, secrets, ids, name, points);
    await waitForReveal(t);
    await answer(t, secrets.Cleo!, "talk");
    const again = t.mutation(api.answers.reopen, { secret: secrets.Ana! });
    expect((await refusal(again)).code).toBe("already_reopened");
    expect(await stateOf(t, secrets.Ana!)).toBe("proposed");
  });

  test("is refused while gathering, during the countdown and once settled", async () => {
    const { t, secrets } = await sealedFamily();
    const reopen = () => refusal(t.mutation(api.answers.reopen, { secret: secrets.Ana! }));
    expect((await reopen()).code).toBe("no_proposal");
    await waitForReveal(t);
    await allAccept(t, secrets);
    expect((await reopen()).code).toBe("already_settled");
    const others = await joinedFamily(t, ["Dan", "Eve"]);
    const early = t.mutation(api.answers.reopen, { secret: others.Dan! });
    expect((await refusal(early)).code).toBe("no_proposal");
  });

  test("refuses an answer meant for the Proposal it replaced", async () => {
    const { t, secrets, ids } = await revealedFamily();
    const first = await proposalId(t, secrets.Cleo!);
    await answer(t, secrets.Ben!, "talk");
    await t.mutation(api.answers.reopen, { secret: secrets.Ana! });
    for (const [name, points] of Object.entries(EASY)) await seal(t, secrets, ids, name, points);
    await waitForReveal(t);

    // A phone that was offline sends what was tapped as soon as it is back.
    const args = { secret: secrets.Cleo!, proposalId: first, answer: "accepted" as const };
    expect((await refusal(t.mutation(api.answers.give, args))).code).toBe("proposal_replaced");
    expect((await answersSeen(t, secrets.Ana!)).Cleo).toBeNull();
  });

  test("ignores a Reveal scheduled for the Proposal it replaced", async () => {
    const { t, secrets, ids } = await revealedFamily();
    const familyId = await t.run(async (ctx) => (await ctx.db.query("families").first())!._id);
    const first = await proposalId(t, secrets.Ana!);
    await answer(t, secrets.Ben!, "talk");
    await t.mutation(api.answers.reopen, { secret: secrets.Ana! });
    for (const [name, points] of Object.entries(EASY)) await seal(t, secrets, ids, name, points);

    await t.mutation(internal.proposals.reveal, { familyId, proposalId: first });

    expect(await stateOf(t, secrets.Ana!)).toBe("revealing");
    await waitForReveal(t);
    expect(await stateOf(t, secrets.Ana!)).toBe("proposed");
  });

  test("copes with a Sibling whose Points were erased", async () => {
    const { t, secrets, ids } = await revealedFamily();
    const invite = await replaceLinkOf(t, secrets, "Cleo");
    await answer(t, secrets.Ben!, "talk");
    const { secret } = await t.mutation(api.families.join, { secret: invite });
    await t.mutation(api.answers.reopen, { secret: secrets.Ana! });
    await seal(t, secrets, ids, "Ana", EASY.Ana);
    await seal(t, secrets, ids, "Ben", EASY.Ben);
    expect(await stateOf(t, secrets.Ana!)).toBe("choosing");

    expect(await myPoints(t, secret)).toEqual({ points: {}, isSealed: false });
    await seal(t, { Cleo: secret }, ids, "Cleo", EASY.Cleo);
    await waitForReveal(t);
    expect(await stateOf(t, secrets.Ana!)).toBe("proposed");
  });
});

describe("replacing a link after someone has answered", () => {
  test("holds up a Reopening until the new link is opened", async () => {
    const { t, secrets } = await revealedFamily();
    const invite = await replaceLinkOf(t, secrets, "Cleo");
    await answer(t, secrets.Ben!, "talk");
    const reopen = () => t.mutation(api.answers.reopen, { secret: secrets.Ana! });
    expect((await refusal(reopen())).code).toBe("someone_missing");
    expect(await stateOf(t, secrets.Ana!)).toBe("proposed");

    await t.mutation(api.families.join, { secret: invite });
    await reopen();
    expect(await stateOf(t, secrets.Ana!)).toBe("choosing");
  });

  test("never lets the starter undo what everyone had accepted", async () => {
    const { t, secrets } = await revealedFamily();
    expect((await openFamily(t, secrets.Ana!)).wasSettled).toBe(false);
    await allAccept(t, secrets);
    const invite = await replaceLinkOf(t, secrets, "Ben");
    await t.mutation(api.families.join, { secret: invite });
    await answer(t, secrets.Ana!, "talk");

    const again = t.mutation(api.answers.reopen, { secret: secrets.Ana! });
    expect((await refusal(again)).code).toBe("already_settled");
    expect((await openFamily(t, secrets.Cleo!)).wasSettled).toBe(true);
    expect(await t.query(api.proposals.current, { secret: secrets.Cleo! })).not.toBeNull();
  });

  test("clears that answer only, and shows an answer from the new link as such", async () => {
    const { t, secrets } = await revealedFamily();
    await answer(t, secrets.Ana!, "accepted");
    await answer(t, secrets.Ben!, "talk");
    const invite = await replaceLinkOf(t, secrets, "Ben");
    expect(await answersSeen(t, secrets.Cleo!)).toEqual({ Ana: "accepted", Ben: null, Cleo: null });

    const { secret } = await t.mutation(api.families.join, { secret: invite });
    await answer(t, secret, "accepted");
    const { siblings } = await openFamily(t, secrets.Cleo!);
    const ben = siblings.find(({ name }) => name === "Ben")!;
    expect(ben).toMatchObject({ answer: "accepted", wasReplacedAfterJoining: true });
  });

  test("means the Family is no longer settled, until that person accepts again", async () => {
    const { t, secrets } = await revealedFamily();
    await allAccept(t, secrets);
    const invite = await replaceLinkOf(t, secrets, "Ben");
    expect(await stateOf(t, secrets.Ana!)).toBe("proposed");
    const { secret } = await t.mutation(api.families.join, { secret: invite });
    await answer(t, secret, "accepted");
    expect(await stateOf(t, secrets.Ana!)).toBe("settled");
  });

  test("changes nothing when the starter replaces their own", async () => {
    const { t, secrets } = await revealedFamily();
    await allAccept(t, secrets);
    await replaceLinkOf(t, secrets, "Ana");
    expect(await stateOf(t, secrets.Ben!)).toBe("settled");
    expect((await answersSeen(t, secrets.Ben!)).Ana).toBe("accepted");
  });
});
