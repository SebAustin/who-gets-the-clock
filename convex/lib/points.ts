import { MAX_POINTS_ON_ONE, TOTAL_POINTS } from "./limits";
import type { Refusal } from "./refuse";

/** Points by Object id. An Object that is missing has none. */
export type Points = Readonly<Record<string, number>>;

export function sumOf(points: Points): number {
  return Object.values(points).reduce((sum, value) => sum + value, 0);
}

/** Leaves out Objects with no Points, so the same choice is always written the same way. */
export function withoutZeros<T extends Points>(points: T): T {
  return Object.fromEntries(Object.entries(points).filter(([, value]) => value !== 0)) as T;
}

/** Why these Points cannot even be kept as unfinished. `null` when they can. */
export function problemKeeping(points: Points): Refusal | null {
  const values = Object.values(points);
  if (values.some((value) => !Number.isInteger(value) || value < 0)) {
    return { code: "points_not_whole", message: "Points are whole numbers, from 0 up." };
  }
  if (values.some((value) => value > MAX_POINTS_ON_ONE)) {
    return {
      code: "points_too_many_on_one",
      message: `One thing can have ${MAX_POINTS_ON_ONE} points at most.`,
    };
  }
  if (sumOf(points) > TOTAL_POINTS) {
    return { code: "points_over_total", message: `You have ${TOTAL_POINTS} points in all.` };
  }
  return null;
}

/** Why these Points cannot be Sealed yet, in words for the screen. `null` when they can. */
export function problemSealing(points: Points, siblingCount: number): Refusal | null {
  const problem = problemKeeping(points);
  if (problem) return problem;

  const left = TOTAL_POINTS - sumOf(points);
  if (left > 0) {
    return {
      code: "points_left",
      message: `You still have ${left} ${left === 1 ? "point" : "points"} to place.`,
    };
  }
  if (Object.keys(withoutZeros(points)).length < siblingCount) {
    return {
      code: "points_too_narrow",
      message: `Spread your points over at least ${siblingCount} things, one for each person.`,
    };
  }
  return null;
}
