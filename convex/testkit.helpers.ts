/// <reference types="vite/client" />
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { convexTest, type TestConvex } from "convex-test";
import { ConvexError } from "convex/values";
import { expect, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

// Convex skips files with two dots in their name, so this never reaches the server.
const modules = import.meta.glob(["./**/*.{ts,js}", "!./**/*.*.ts"]);

export type Backend = TestConvex<typeof schema>;
export type Secrets = Record<string, string>;

export function newBackend(): Backend {
  const t = convexTest(schema, modules);
  registerRateLimiter(t);
  return t;
}

/** The starter's personal link, and an invite for everyone else. */
export async function startFamily(t: Backend, names = ["Ana", "Ben", "Cleo"]): Promise<Secrets> {
  const links = await t.mutation(api.families.start, { names });
  return Object.fromEntries(links.map((link) => [link.name, link.secret]));
}

/** A Family in which everyone has opened their invite and holds a personal link. */
export async function joinedFamily(t: Backend, names?: string[]): Promise<Secrets> {
  const [starter, ...invited] = Object.entries(await startFamily(t, names));
  const joined = await Promise.all(
    invited.map(async ([name, invite]) => {
      const { secret } = await t.mutation(api.families.join, { secret: invite });
      return [name, secret] as const;
    }),
  );
  return Object.fromEntries([starter!, ...joined]);
}

export async function openFamily(t: Backend, secret: string) {
  const seen = await t.query(api.families.view, { secret });
  if (seen?.kind !== "family") throw new Error(`Expected a Family, saw ${seen?.kind ?? "nothing"}`);
  return seen;
}

export async function siblingId(t: Backend, secret: string, name: string) {
  return (await openFamily(t, secret)).siblings.find((sibling) => sibling.name === name)!.id;
}

export function jpeg(size = 64, mark = 0): ArrayBuffer {
  const bytes = new Uint8Array(size);
  bytes.set([0xff, 0xd8, 0xff, 0xe0]);
  bytes[size - 1] = mark;
  return bytes.buffer;
}

export async function addObject(t: Backend, secret: string, name = "Clock", photo = jpeg()) {
  return await t.mutation(api.objects.add, { secret, name, description: "", photo });
}

export const OBJECT_NAMES = ["Clock", "Piano", "Ring", "Lamp"] as const;
type ObjectName = (typeof OBJECT_NAMES)[number];
export type ObjectIds = Record<ObjectName, Id<"objects">>;

/** A Family with four Objects, whose starter has opened the Points. */
export async function choosingFamily(names?: string[]) {
  const t = newBackend();
  const secrets = await joinedFamily(t, names);
  const ids = await fillTable(t, secrets.Ana!);
  await t.mutation(api.points.open, { secret: secrets.Ana! });
  return { t, secrets, ids };
}

export async function fillTable(t: Backend, secret: string): Promise<ObjectIds> {
  const ids: Partial<ObjectIds> = {};
  for (const name of OBJECT_NAMES) ids[name] = await addObject(t, secret, name);
  return ids as ObjectIds;
}

export function on(ids: ObjectIds, points: Partial<Record<ObjectName, number>>) {
  return Object.fromEntries(
    Object.entries(points).map(([name, value]) => [ids[name as ObjectName], value]),
  ) as Record<Id<"objects">, number>;
}

type Kept = Parameters<typeof on>[1];

/** Everyone wants something different, and nobody wants the lamp. */
export const EASY = {
  Ana: { Clock: 50, Piano: 30, Ring: 20 },
  Ben: { Clock: 30, Piano: 50, Ring: 20 },
  Cleo: { Clock: 25, Piano: 25, Ring: 50 },
};

export async function seal(t: Backend, secrets: Secrets, ids: ObjectIds, name: string, points: Kept) {
  await t.mutation(api.points.seal, { secret: secrets[name]!, points: on(ids, points) });
}

export async function sealedFamily(choices: Record<string, Kept> = EASY) {
  const family = await choosingFamily(Object.keys(choices));
  for (const [name, points] of Object.entries(choices)) {
    await seal(family.t, family.secrets, family.ids, name, points);
  }
  return family;
}

/** Needs fake timers. */
export async function waitForReveal(t: Backend) {
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

export async function revealedFamily(choices: Record<string, Kept> = EASY) {
  const family = await sealedFamily(choices);
  await waitForReveal(family.t);
  return family;
}

type PublicQuery = { isQuery?: boolean; isPublic?: boolean };

/** Found by looking, so a query added later is tested without anyone remembering to. */
export async function publicQueries() {
  const found: string[] = [];
  for (const [path, load] of Object.entries(modules)) {
    if (path.includes("_generated")) continue;
    const exported = Object.entries((await load()) as Record<string, PublicQuery>);
    const module = path.replace(/^\.\//, "").replace(/\.\w+$/, "");
    for (const [name, fn] of exported) {
      if (fn?.isQuery && fn.isPublic) found.push(`${module}:${name}`);
    }
  }
  return found.sort();
}

/** Everything a link can be told. A new query that needs more than `secret` fails here. */
export async function everythingSeen(t: Backend, secret: string) {
  const names = await publicQueries();
  const ask = t.query as unknown as (name: string, args: object) => Promise<unknown>;
  const answers = await Promise.all(names.map((name) => ask(name, { secret })));
  return Object.fromEntries(names.map((name, i) => [name, answers[i]]));
}

/** Expects a refusal we wrote ourselves, and returns what it says. */
export async function refusal(attempt: Promise<unknown>) {
  const error = await attempt.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(ConvexError);
  const { data } = error as ConvexError<string | { code: string; message: string }>;
  // convex-test hands the data back as JSON text; the real client parses it.
  return typeof data === "string" ? (JSON.parse(data) as { code: string; message: string }) : data;
}
