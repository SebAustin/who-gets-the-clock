export function countOf(points: number): string {
  return `${points} ${points === 1 ? "point" : "points"}`;
}

/** Families choose these names, so quotes work where "the" would not: “Mum's clock”. */
export function quoted(name: string): string {
  return `“${name}”`;
}
