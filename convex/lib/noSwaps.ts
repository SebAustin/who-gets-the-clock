/**
 * Finds the best split in which nobody would swap (ADR-0004), or proves that there is none.
 *
 * It hands a set of Objects to one person at a time and skips a branch only when no split in it
 * can count: someone would already swap, or even the best way to finish has a lower product than
 * one already found. The last two people are the bulk of the work, so the best way to share each
 * possible remainder between them is worked out first. Sets are bitmasks, as in `split.ts`.
 */

/** One set of Objects per person, and how many splits are equally good. */
export type FoundSplit = Readonly<{ sets: number[]; ways: number }>;

export function bestWithoutSwaps(
  rows: readonly (readonly number[])[],
  random: () => number,
): FoundSplit | null {
  const everything = (1 << (rows[0]?.length ?? 0)) - 1;
  const worth = rows.map(worthOfSets);
  const [secondLast, last] = [worth.length - 2, worth.length - 1];
  const bestForLastTwo = bestBetweenTwo(worth[secondLast]!, worth[last]!);
  const sets = worth.map(() => 0);
  let found: FoundSplit | null = null;
  let best = 0;

  /** Ties are kept with equal chance, without having to remember them all. */
  function keep(product: number): void {
    const ways = found && product === best ? found.ways + 1 : 1;
    best = product;
    found = { sets: ways === 1 || random() * ways < 1 ? [...sets] : found!.sets, ways };
  }

  /** Would anyone up to `person` swap with, or be envied by, the set `person` just got? */
  function isSettled(person: number): boolean {
    const own = worth[person]!;
    const mine = sets[person]!;
    for (let other = 0; other < person; other++) {
      const theirs = sets[other]!;
      if (own[theirs]! > own[mine]! || worth[other]![mine]! > worth[other]![theirs]!) return false;
    }
    return true;
  }

  /** If what is left is worth too much to someone, whoever gets the best part is envied. */
  function canStaySettled(person: number, rest: number): boolean {
    const peopleLeft = last - person;
    for (let i = 0; i <= person; i++) {
      if (worth[i]![rest]! > peopleLeft * worth[i]![sets[i]!]!) return false;
    }
    return true;
  }

  function shareBetweenLastTwo(rest: number, product: number): void {
    const left = worth[secondLast]!;
    const right = worth[last]!;
    const bestPossible = product * bestForLastTwo[rest]!;
    if (bestPossible === 0 || bestPossible < best) return;
    for (let part = rest; part > 0; part = (part - 1) & rest) {
      const other = rest ^ part;
      // The quickest checks come first, because this is where the time goes.
      if (left[part]! < left[other]! || right[other]! < right[part]!) continue;
      const total = product * left[part]! * right[other]!;
      if (total === 0 || total < best) continue;
      sets[secondLast] = part;
      sets[last] = other;
      if (isSettled(secondLast) && isSettled(last)) keep(total);
    }
  }

  function handOut(person: number, rest: number, product: number): void {
    if (person === secondLast) return shareBetweenLastTwo(rest, product);
    for (let part = rest; part > 0; part = (part - 1) & rest) {
      sets[person] = part;
      if (!isSettled(person) || !canStaySettled(person, rest ^ part)) continue;
      handOut(person + 1, rest ^ part, product * worth[person]![part]!);
    }
  }

  handOut(0, everything, 1);
  return found;
}

/** What every set of Objects is worth to one person. */
export function worthOfSets(points: readonly number[]): Int32Array {
  const worth = new Int32Array(1 << points.length);
  for (let set = 1; set < worth.length; set++) {
    const lowest = 31 - Math.clz32(set & -set);
    worth[set] = worth[set & (set - 1)]! + points[lowest]!;
  }
  return worth;
}

/** For every set, the best product two people can reach without wanting each other's part. */
function bestBetweenTwo(left: Int32Array, right: Int32Array): Int32Array {
  const best = new Int32Array(left.length);
  for (let set = 1; set < best.length; set++) {
    for (let part = set; part > 0; part = (part - 1) & set) {
      const rest = set ^ part;
      if (left[part]! < left[rest]! || right[rest]! < right[part]!) continue;
      const product = left[part]! * right[rest]!;
      if (product > best[set]!) best[set] = product;
    }
  }
  return best;
}
