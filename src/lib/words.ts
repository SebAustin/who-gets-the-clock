export function countOf(points: number): string {
  return `${points} ${points === 1 ? "point" : "points"}`;
}

/** Families choose these names, so quotes work where "the" would not: “Mum's clock”. */
export function quoted(name: string): string {
  return `“${name}”`;
}

/** Seconds as minutes and seconds: `1:05`. */
export function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

type Person = Readonly<{ name: string; isYou: boolean }>;

/** Names, with the reader first and as "you". */
export function peopleOf(people: readonly Person[]): string[] {
  const others = people.filter(({ isYou }) => !isYou).map(({ name }) => name);
  return others.length < people.length ? ["you", ...others] : others;
}

/** At the start of a sentence: "You and Ben". */
export function listOf(words: readonly string[]): string {
  const list = new Intl.ListFormat("en").format(words);
  return words[0] === "you" ? `Y${list.slice(1)}` : list;
}
