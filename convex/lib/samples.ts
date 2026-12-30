/** What is already there when a visitor opens a sample Family. They become Ana. */
export type SampleKind = "different" | "contested";
export const SAMPLE_NAMES = ["Ana", "Ben", "Cleo"] as const;
export const SAMPLE_HOURS = 24;

type Object = Readonly<{
  name: string;
  /** Its picture, in `sampleFiles.ts`. */
  picture: string;
  description: string;
  /** The position of whoever put it on the table. */
  addedBy: number;
}>;

type Story = Readonly<{
  /** Positions of the Object and of the speaker. */
  object: number;
  speaker: 1 | 2;
  words: string;
  /** Its recording, in `sampleFiles.ts`. Without one, the Story has only words. */
  voice: string;
}>;

type Sample = Readonly<{
  objects: readonly Object[];
  stories: readonly Story[];
  /** What the others have Sealed, in the order of the Objects. */
  choices: Readonly<{ Ben: readonly number[]; Cleo: readonly number[] }>;
}>;

const OBJECTS: readonly Object[] = [
  {
    name: "Dad’s clock",
    picture: "clock",
    description: "A wooden mantel clock with a brass rim, showing five to five, beside its key.",
    addedBy: 0,
  },
  {
    name: "The piano",
    picture: "piano",
    description: "An upright piano with open sheet music and a vase of flowers on top.",
    addedBy: 1,
  },
  {
    name: "Mum’s ring",
    picture: "ring",
    description: "A gold ring with a clear stone, in a dark red box marked 1968.",
    addedBy: 2,
  },
  {
    name: "The recipe book",
    picture: "recipes",
    description: "A handwritten recipe book, open at apple cake, with a wooden spoon.",
    addedBy: 2,
  },
  {
    name: "The garden bench",
    picture: "bench",
    description: "A painted garden bench among flowers, with a red cushion and a mug on it.",
    addedBy: 1,
  },
];

const STORIES: readonly Story[] = [
  {
    object: 0,
    speaker: 1,
    words:
      "Dad wound this clock every Sunday after lunch. It was always five minutes late, and nobody was allowed to fix it.",
    voice: "ben-clock",
  },
  {
    object: 3,
    speaker: 2,
    words:
      "The apple cake page is the one with all the stains. Mum let me crack the eggs, and she never once mentioned the shells.",
    voice: "cleo-recipes",
  },
];

/** What a visitor in a hurry can give as Ana, in the order of the Objects. */
export const ANA_IN_A_HURRY: readonly number[] = [50, 30, 20, 0, 0];

/**
 * In `contested`, Ben and Cleo both give the clock 50, the most allowed, and everything else at
 * least a little. Whoever of them is without it could be content only with all the rest, which
 * would leave Ana with nothing. So someone always wants to swap, whatever Ana chooses.
 */
export const SAMPLES: Readonly<Record<SampleKind, Sample>> = {
  different: {
    objects: OBJECTS,
    stories: STORIES,
    choices: { Ben: [10, 45, 5, 15, 25], Cleo: [5, 5, 35, 40, 15] },
  },
  contested: {
    objects: OBJECTS,
    stories: STORIES,
    choices: { Ben: [50, 20, 5, 10, 15], Cleo: [50, 5, 20, 15, 10] },
  },
};
