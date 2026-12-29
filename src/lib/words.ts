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
