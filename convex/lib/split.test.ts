import { describe, expect, test } from "vitest";
import { proposeSplit, type SiblingPoints } from "./split";

const TOTAL_POINTS = 100;
const MAX_ON_ONE_OBJECT = 50;

/** Small seeded generator, so a failing Family can be reproduced. */
function randomFrom(seed: number) {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

function objectNames(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `object-${i}`);
}

function family(objectIds: string[], rows: number[][]): SiblingPoints[] {
  return rows.map((row, i) => ({
    siblingId: `sibling-${i}`,
    points: Object.fromEntries(objectIds.map((id, j) => [id, row[j] ?? 0])),
  }));
}

/** Points that respect the limits: total 100, at most 50 each, on enough Objects. */
function randomPoints(random: () => number, siblings: number, objects: number, step: number) {
  for (;;) {
    const row = new Array<number>(objects).fill(0);
    for (let left = TOTAL_POINTS; left > 0; left -= step) {
      row[Math.floor(random() * objects)]! += step;
    }
    const chosen = row.filter((points) => points > 0).length;
    if (Math.max(...row) <= MAX_ON_ONE_OBJECT && chosen >= siblings) return row;
  }
}

/** Tries every way to hand out the Objects anyone gave Points to. */
function bruteForce(rows: number[][]) {
  const objects = rows[0]!.map((_, j) => j).filter((j) => rows.some((row) => row[j]! > 0));
  let best = 0;
  let ways = 0;
  const worth = rows.map(() => 0);
  const visit = (depth: number) => {
    if (depth === objects.length) {
      const product = worth.reduce((a, b) => a * b, 1);
      if (product > best) [best, ways] = [product, 1];
      else if (product === best) ways += 1;
      return;
    }
    rows.forEach((row, i) => {
      const points = row[objects[depth]!]!;
      worth[i]! += points;
      visit(depth + 1);
      worth[i]! -= points;
    });
  };
  visit(0);
  return { best, ways };
}

/** Worked out from the Points and Shares alone, not from the module's own scores. */
function productOf(split: ReturnType<typeof proposeSplit>, siblings: SiblingPoints[]): number {
  return siblings.reduce(
    (product, { siblingId, points }) =>
      product * shareOf(split, siblingId).reduce((sum, id) => sum + points[id]!, 0),
    1,
  );
}

function shareOf(split: ReturnType<typeof proposeSplit>, siblingId: string): string[] {
  return split.shares.find((share) => share.siblingId === siblingId)!.objectIds;
}

const STORYBOARD_OBJECTS = ["clock", "piano", "ring", "tools"];
const STORYBOARD_FAMILY = family(STORYBOARD_OBJECTS, [
  [50, 20, 20, 10],
  [30, 40, 10, 20],
  [40, 10, 45, 5],
]);

describe("the best split", () => {
  test("gives the storyboard Family the Shares we promised", () => {
    const split = proposeSplit({
      siblings: STORYBOARD_FAMILY,
      objectIds: STORYBOARD_OBJECTS,
      seed: 1,
    });

    expect(split.shares).toEqual([
      { siblingId: "sibling-0", objectIds: ["clock"] },
      { siblingId: "sibling-1", objectIds: ["piano", "tools"] },
      { siblingId: "sibling-2", objectIds: ["ring"] },
    ]);
    expect(split.wasTieBroken).toBe(false);
    expect(split.gaps).toEqual([]);
  });

  // Steps of 10 make ties common; steps of 1 make them rare.
  test.each([
    { siblings: 2, objects: 8, step: 1 },
    { siblings: 2, objects: 6, step: 10 },
    { siblings: 3, objects: 7, step: 1 },
    { siblings: 3, objects: 6, step: 10 },
    { siblings: 4, objects: 6, step: 1 },
    { siblings: 4, objects: 6, step: 10 },
  ])(
    "matches brute force for $siblings Siblings, $objects Objects, steps of $step",
    ({ siblings, objects, step }) => {
      const random = randomFrom(siblings * 1000 + objects * 10 + step);
      const objectIds = objectNames(objects);

      for (let i = 0; i < 100; i++) {
        const rows = Array.from({ length: siblings }, () =>
          randomPoints(random, siblings, objects, step),
        );
        const expected = bruteForce(rows);
        const people = family(objectIds, rows);
        const split = proposeSplit({ siblings: people, objectIds, seed: i });

        expect(productOf(split, people), JSON.stringify(rows)).toBe(expected.best);
        expect(split.wasTieBroken, JSON.stringify(rows)).toBe(expected.ways > 1);
        expect(
          [...split.shares.flatMap((share) => share.objectIds), ...split.unchosenObjectIds].sort(),
        ).toEqual([...objectIds].sort());
      }
    },
  );

  test("gives every Sibling something they chose, whenever the limits are met", () => {
    const random = randomFrom(7);
    for (let i = 0; i < 200; i++) {
      const siblings = 2 + (i % 3);
      const objects = siblings + Math.floor(random() * 5);
      const objectIds = objectNames(objects);
      const rows = Array.from({ length: siblings }, () =>
        randomPoints(random, siblings, objects, 5),
      );
      const people = family(objectIds, rows);

      const split = proposeSplit({ siblings: people, objectIds, seed: i });

      for (const person of people) {
        const liked = shareOf(split, person.siblingId).filter((id) => person.points[id]! > 0);
        expect(liked.length, JSON.stringify(rows)).toBeGreaterThan(0);
      }
    }
  });

  test("still works when everyone wants the same few Objects", () => {
    const objectIds = objectNames(4);
    const rows = Array.from({ length: 4 }, () => [50, 48, 1, 1]);

    const split = proposeSplit({ siblings: family(objectIds, rows), objectIds, seed: 3 });

    expect(split.shares.map((share) => share.objectIds.length)).toEqual([1, 1, 1, 1]);
  });
});

describe("Objects nobody chose", () => {
  test("are listed separately and given to nobody", () => {
    const objectIds = ["clock", "lamp", "piano"];
    const split = proposeSplit({
      siblings: family(objectIds, [
        [50, 0, 50],
        [50, 0, 50],
      ]),
      objectIds,
      seed: 1,
    });

    expect(split.unchosenObjectIds).toEqual(["lamp"]);
    expect(split.shares.flatMap((share) => share.objectIds)).not.toContain("lamp");
  });
});

describe("ties", () => {
  const objectIds = ["clock", "piano", "ring"];

  test("are settled the same way for the same seed", () => {
    const siblings = family(objectIds, [
      [50, 30, 20],
      [50, 30, 20],
    ]);
    const input = { siblings, objectIds, seed: 42 };

    expect(proposeSplit(input)).toEqual(proposeSplit(input));
    expect(proposeSplit(input).wasTieBroken).toBe(true);
  });

  test.each([2, 3, 4])("treat %i identical Siblings alike over many seeds", (count) => {
    const ids = objectNames(4);
    const siblings = family(
      ids,
      Array.from({ length: count }, () => [40, 30, 20, 10]),
    );
    const flips = 4000;
    const favourites = new Map<string, number>();

    for (let seed = 0; seed < flips; seed++) {
      const split = proposeSplit({ siblings, objectIds: ids, seed });
      const lucky = split.shares.find((share) => share.objectIds.includes(ids[0]!))!.siblingId;
      favourites.set(lucky, (favourites.get(lucky) ?? 0) + 1);
    }

    for (const { siblingId } of siblings) {
      expect(Math.abs((favourites.get(siblingId) ?? 0) / flips - 1 / count)).toBeLessThan(0.04);
    }
  });

  test("give every equally good split the same chance, even for different Points", () => {
    // Giving Ana the clock (50 x 60) or the clock and ring (75 x 40) is worth 3000 either way.
    const siblings = family(objectIds, [
      [50, 25, 25],
      [40, 40, 20],
    ]);
    const flips = 3000;
    let anaGetsRing = 0;
    for (let seed = 0; seed < flips; seed++) {
      const split = proposeSplit({ siblings, objectIds, seed });
      if (shareOf(split, "sibling-0").includes("ring")) anaGetsRing += 1;
    }

    expect(anaGetsRing / flips).toBeCloseTo(1 / 2, 1);
  });
});

describe("each Sibling's own view", () => {
  test("scores every Share with their own Points only", () => {
    const split = proposeSplit({
      siblings: STORYBOARD_FAMILY,
      objectIds: STORYBOARD_OBJECTS,
      seed: 1,
    });

    expect(split.scores[1]).toEqual({
      siblingId: "sibling-1",
      shares: [
        { siblingId: "sibling-0", points: 30 },
        { siblingId: "sibling-1", points: 60 },
        { siblingId: "sibling-2", points: 10 },
      ],
    });
  });

  test("names the Sibling and the Object behind a Gap", () => {
    const objectIds = ["clock", "piano", "ring"];
    // Clock/piano/ring: Ana 50/30/20, Ben 50/40/10, Cleo 45/5/50.
    const siblings = family(objectIds, [
      [50, 30, 20],
      [50, 40, 10],
      [45, 5, 50],
    ]);

    const split = proposeSplit({ siblings, objectIds, seed: 1 });

    // Ana clock, Ben piano, Cleo ring is the best split (50 x 40 x 50). Ben prefers the clock.
    expect(split.gaps).toEqual([{ siblingId: "sibling-1", objectId: "clock" }]);
  });

  test("follows the Share a Sibling prefers most when they envy two", () => {
    const objectIds = ["clock", "piano", "ring", "tools"];
    // The best split gives each Sibling one Object, in this order. Dev has 10 on the tools
    // and would rather have the ring (30), but most of all the piano (40).
    const siblings = family(objectIds, [
      [50, 20, 30, 0],
      [0, 50, 50, 0],
      [30, 20, 50, 0],
      [20, 40, 30, 10],
    ]);

    const split = proposeSplit({ siblings, objectIds, seed: 1 });

    expect(split.shares.map((share) => share.objectIds)).toEqual([
      ["clock"],
      ["piano"],
      ["ring"],
      ["tools"],
    ]);
    expect(split.gaps).toEqual([{ siblingId: "sibling-3", objectId: "piano" }]);
  });

  test("names the most wanted Object when the preferred Share holds several", () => {
    const random = randomFrom(99);
    const objectIds = objectNames(6);
    let gapsSeen = 0;

    for (let i = 0; i < 200; i++) {
      const rows = Array.from({ length: 3 }, () => randomPoints(random, 3, 6, 10));
      const siblings = family(objectIds, rows);
      const split = proposeSplit({ siblings, objectIds, seed: i });

      for (const person of siblings) {
        const worth = (ids: string[]) => ids.reduce((sum, id) => sum + person.points[id]!, 0);
        const own = worth(shareOf(split, person.siblingId));
        const best = Math.max(...split.shares.map((share) => worth(share.objectIds)));
        const gap = split.gaps.find((candidate) => candidate.siblingId === person.siblingId);

        expect(gap !== undefined).toBe(best > own);
        if (!gap) continue;
        gapsSeen += 1;
        const holder = split.shares.find((share) => share.objectIds.includes(gap.objectId))!;
        expect(worth(holder.objectIds)).toBe(best);
        expect(person.points[gap.objectId]).toBe(
          Math.max(...holder.objectIds.map((id) => person.points[id]!)),
        );
      }
    }
    expect(gapsSeen).toBeGreaterThan(0);
  });
});

describe("the largest Family", () => {
  const objectIds = objectNames(12);
  const even = [9, 9, 9, 9, 8, 8, 8, 8, 8, 8, 8, 8];
  const steep = [23, 19, 15, 12, 9, 7, 5, 4, 3, 1, 1, 1];
  const nudge = (row: number[], from: number, to: number) =>
    row.map((points, i) => points + (i === to ? 1 : 0) - (i === from ? 1 : 0));

  test.each([
    { name: "identical, even", rows: [even, even, even, even] },
    { name: "identical, steep", rows: [steep, steep, steep, steep] },
    { name: "near-identical", rows: [even, nudge(even, 0, 5), nudge(even, 1, 6), nudge(even, 2, 7)] },
  ])("finishes in under 250 ms: $name", ({ rows }) => {
    const siblings = family(objectIds, rows);
    const time = () => {
      const started = performance.now();
      proposeSplit({ siblings, objectIds, seed: 5 });
      return performance.now() - started;
    };
    // The best of several tries measures the code, not whatever else the computer is doing.
    const elapsed = Math.min(...Array.from({ length: 5 }, time));

    expect(proposeSplit({ siblings, objectIds, seed: 5 }).shares).toHaveLength(4);
    expect(elapsed).toBeLessThan(250);
  });
});

describe("input that cannot be split", () => {
  test.each([
    { name: "one Sibling", rows: [[50, 50]] },
    { name: "five Siblings", rows: Array.from({ length: 5 }, () => [50, 50]) },
  ])("refuses $name", ({ rows }) => {
    const objectIds = objectNames(2);
    expect(() => proposeSplit({ siblings: family(objectIds, rows), objectIds, seed: 1 })).toThrow(
      /2 to 4 Siblings/,
    );
  });

  test("refuses the same Object or Sibling twice", () => {
    const [ana, ben] = family(["clock", "piano"], [
      [50, 50],
      [50, 50],
    ]);
    const twiceTheClock = ["clock", "clock", "piano"];
    expect(() =>
      proposeSplit({ siblings: [ana!, ben!], objectIds: twiceTheClock, seed: 1 }),
    ).toThrow(/only once/);
    expect(() =>
      proposeSplit({ siblings: [ana!, ana!], objectIds: ["clock", "piano"], seed: 1 }),
    ).toThrow(/only once/);
  });

  test("refuses more than twelve Objects", () => {
    const objectIds = objectNames(13);
    const rows = [Array(13).fill(1), Array(13).fill(1)];
    expect(() => proposeSplit({ siblings: family(objectIds, rows), objectIds, seed: 1 })).toThrow(
      /12 Objects/,
    );
  });

  test("refuses Points that would leave a Sibling with nothing", () => {
    const objectIds = ["clock", "piano"];
    const rows = [
      [100, 0],
      [100, 0],
    ];
    expect(() => proposeSplit({ siblings: family(objectIds, rows), objectIds, seed: 1 })).toThrow(
      /leave a Sibling with nothing/,
    );
  });

  test("refuses a Sibling with more than 100 Points", () => {
    const objectIds = ["clock", "piano"];
    const rows = [
      [51, 50],
      [50, 50],
    ];
    expect(() => proposeSplit({ siblings: family(objectIds, rows), objectIds, seed: 1 })).toThrow(
      /at most 100 Points/,
    );
  });

  test.each([-1, 1.5, Number.NaN])("refuses %s as a number of Points", (points) => {
    const objectIds = ["clock", "piano"];
    const rows = [
      [points, 50],
      [50, 50],
    ];
    expect(() => proposeSplit({ siblings: family(objectIds, rows), objectIds, seed: 1 })).toThrow(
      /whole numbers/,
    );
  });
});
