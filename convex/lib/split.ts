import { MAX_OBJECTS, MAX_SIBLINGS, MIN_SIBLINGS, TOTAL_POINTS } from "./limits";
import { bestWithoutSwaps, type FoundSplit, worthOfSets } from "./noSwaps";

/**
 * Splits a Family's Objects: a split where nobody would swap if there is one (ADR-0004), and
 * among those that qualify, exactly the one with the highest product (ADR-0001).
 *
 * Every set of Objects is a bitmask, so bit `j` set means Object `j` is in the set.
 * When a swap cannot be avoided, instead of trying every way to hand out the Objects, we find the best product two
 * groups of Siblings can reach together for each set, and join the groups. Running time
 * depends on the number of Siblings and Objects, never on their Points.
 */

/** `S` and `O` are the kinds of Sibling and Object id, so callers get back what they gave. */
export type SiblingPoints<S extends string = string> = Readonly<{
  siblingId: S;
  points: Readonly<Record<string, number>>;
}>;

export type SplitInput<S extends string = string, O extends string = string> = Readonly<{
  siblings: readonly SiblingPoints<S>[];
  objectIds: readonly O[];
  /** Any 32-bit whole number. Store it with the Proposal to reproduce the result. */
  seed: number;
}>;

export type Share<S extends string = string, O extends string = string> = Readonly<{
  siblingId: S;
  objectIds: O[];
}>;

/** How one Sibling values every Share, by their own Points. Private to that Sibling. */
export type OwnScores<S extends string = string> = Readonly<{
  siblingId: S;
  shares: { siblingId: S; points: number }[];
}>;

/** The Sibling prefers another Share; the Object is what they want most in it. */
export type Gap<S extends string = string, O extends string = string> = Readonly<{
  siblingId: S;
  objectId: O;
}>;

export type Split<S extends string = string, O extends string = string> = Readonly<{
  shares: Share<S, O>[];
  unchosenObjectIds: O[];
  wasTieBroken: boolean;
  scores: OwnScores<S>[];
  gaps: Gap<S, O>[];
}>;

export function proposeSplit<S extends string, O extends string>({
  siblings,
  objectIds,
  seed,
}: SplitInput<S, O>): Split<S, O> {
  checkInput(siblings, objectIds);

  const chosen = objectIds.filter((id) => siblings.some((sibling) => pointsOn(sibling, id) > 0));
  const rows = siblings.map((sibling) => chosen.map((id) => pointsOn(sibling, id)));
  const random = randomFrom(seed);
  const { sets, ways } = bestWithoutSwaps(rows, random) ?? bestSplit(rows, random);
  const shares = siblings.map(({ siblingId }, i) => ({
    siblingId,
    objectIds: chosen.filter((_, j) => ((sets[i] ?? 0) >> j) & 1),
  }));

  return {
    shares,
    unchosenObjectIds: objectIds.filter((id) => !chosen.includes(id)),
    wasTieBroken: ways > 1,
    scores: siblings.map((sibling) => ({
      siblingId: sibling.siblingId,
      shares: scoreShares(sibling, shares),
    })),
    gaps: siblings.flatMap((sibling) => findGap(sibling, shares)),
  };
}

/** What every Share is worth to one Sibling. */
export function scoreShares<S extends string, O extends string>(
  sibling: SiblingPoints<S>,
  shares: readonly Share<S, O>[],
): { siblingId: S; points: number }[] {
  return shares.map((share) => ({ siblingId: share.siblingId, points: worthOf(sibling, share) }));
}

function checkInput(siblings: readonly SiblingPoints[], objectIds: readonly string[]): void {
  if (siblings.length < MIN_SIBLINGS || siblings.length > MAX_SIBLINGS) {
    throw new RangeError(`A split needs ${MIN_SIBLINGS} to ${MAX_SIBLINGS} Siblings`);
  }
  if (objectIds.length > MAX_OBJECTS) {
    throw new RangeError(`A split has at most ${MAX_OBJECTS} Objects`);
  }
  const ids = [...objectIds, ...siblings.map(({ siblingId }) => siblingId)];
  if (new Set(ids).size < ids.length) {
    throw new RangeError("Each Object and Sibling can appear only once");
  }
  const rows = siblings.map((sibling) => objectIds.map((id) => pointsOn(sibling, id)));
  if (rows.flat().some((points) => !Number.isInteger(points) || points < 0)) {
    throw new RangeError("Points must be whole numbers, zero or more");
  }
  // Also keeps every product small enough for the 32-bit arrays below.
  if (rows.some((row) => row.reduce((sum, points) => sum + points, 0) > TOTAL_POINTS)) {
    throw new RangeError(`Each Sibling has at most ${TOTAL_POINTS} Points`);
  }
}

function pointsOn(sibling: SiblingPoints, objectId: string): number {
  return sibling.points[objectId] ?? 0;
}

function worthOf(sibling: SiblingPoints, share: Share): number {
  return share.objectIds.reduce((sum, id) => sum + pointsOn(sibling, id), 0);
}

/** Empty when the Sibling prefers no other Share. */
export function findGap<S extends string, O extends string>(
  sibling: SiblingPoints<S>,
  shares: readonly Share<S, O>[],
): Gap<S, O>[] {
  const own = shares.find((share) => share.siblingId === sibling.siblingId);
  if (!own) return [];
  const preferred = shares.reduce(
    (best, share) => (worthOf(sibling, share) > worthOf(sibling, best) ? share : best),
    own,
  );
  if (preferred === own) return [];
  const objectId = preferred.objectIds.reduce((most, id) =>
    pointsOn(sibling, id) > pointsOn(sibling, most) ? id : most,
  );
  return [{ siblingId: sibling.siblingId, objectId }];
}

/** The best product for every set of Objects, and how many splits reach it. */
type Group = Readonly<{
  best: Int32Array;
  ways: Int32Array;
  /** Hands out `set` using the best split with this index, one set per Sibling. */
  handOut: (set: number, index: number) => number[];
}>;

function bestSplit(rows: readonly number[][], random: () => number): FoundSplit {
  const everything = (1 << (rows[0]?.length ?? 0)) - 1;
  const people = rows.map(onePerson);
  const [left, right] = intoTwoGroups(people, everything);
  const { best, ways } = bestJoin(left, right, everything);
  if (best === 0) {
    throw new RangeError("These Points would leave a Sibling with nothing they chose");
  }
  const index = Math.floor(random() * ways);
  return { sets: handOutJoin(left, right, everything, best, index), ways };
}

/** Two people are compared directly; three or four are joined in pairs first. */
function intoTwoGroups(people: readonly Group[], everything: number): [Group, Group] {
  const [a, b, c, d] = people;
  if (!a || !b) throw new RangeError("A split needs two groups");
  if (!c) return [a, b];
  return [join(a, b, everything), d ? join(c, d, everything) : c];
}

function onePerson(points: readonly number[]): Group {
  const best = worthOfSets(points);
  return { best, ways: new Int32Array(best.length).fill(1), handOut: (set) => [set] };
}

function join(left: Group, right: Group, everything: number): Group {
  const best = new Int32Array(everything + 1);
  const ways = new Int32Array(everything + 1);
  for (let set = 0; set <= everything; set++) {
    const joined = bestJoin(left, right, set);
    best[set] = joined.best;
    ways[set] = joined.ways;
  }
  return {
    best,
    ways,
    handOut: (set, index) => handOutJoin(left, right, set, best[set]!, index),
  };
}

function bestJoin(left: Group, right: Group, set: number): { best: number; ways: number } {
  let best = 0;
  let ways = 0;
  for (let part = set; ; part = (part - 1) & set) {
    const product = left.best[part]! * right.best[set ^ part]!;
    if (product > best) {
      best = product;
      ways = 0;
    }
    if (product === best && product > 0) ways += left.ways[part]! * right.ways[set ^ part]!;
    if (part === 0) return { best, ways };
  }
}

function handOutJoin(
  left: Group,
  right: Group,
  set: number,
  best: number,
  index: number,
): number[] {
  let remaining = index;
  for (let part = set; ; part = (part - 1) & set) {
    const rest = set ^ part;
    if (left.best[part]! * right.best[rest]! === best) {
      const rightWays = right.ways[rest]!;
      const waysHere = left.ways[part]! * rightWays;
      if (remaining < waysHere) {
        return [
          ...left.handOut(part, Math.floor(remaining / rightWays)),
          ...right.handOut(rest, remaining % rightWays),
        ];
      }
      remaining -= waysHere;
    }
    if (part === 0) throw new Error("No split matches this index");
  }
}

/** Mulberry32: a small generator that gives the same numbers for the same seed. */
function randomFrom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}
