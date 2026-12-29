import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { type Backend, joinedFamily, newBackend, siblingId, startFamily } from "./testkit.helpers";

const PHOTO = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 7, 8, 9]);

async function addClock(t: Backend, secret: string) {
  const photo = PHOTO.slice().buffer;
  return await t.mutation(api.objects.add, { secret, name: "Clock", description: "", photo });
}

function fetchPhoto(t: Backend, objectId: string, secret?: string) {
  const headers = secret === undefined ? undefined : { Authorization: `Bearer ${secret}` };
  return t.fetch(`/photo?object=${objectId}`, { headers });
}

describe("fetching a photo", () => {
  test("gives it to every Sibling, and tells browsers not to keep or reinterpret it", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);
    const objectId = await addClock(t, secrets.Ben!);

    for (const secret of Object.values(secrets)) {
      const response = await fetchPhoto(t, objectId, secret);
      expect(response.status).toBe(200);
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(PHOTO);
      expect(response.headers.get("Content-Type")).toBe("image/jpeg");
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    }
  });

  test("answers everyone else the same way, whatever they got wrong", async () => {
    const t = newBackend();
    const invites = await startFamily(t);
    const others = await joinedFamily(t, ["Xan", "Yui"]);
    const objectId = await addClock(t, invites.Ana!);

    const answers = await Promise.all([
      fetchPhoto(t, objectId),
      fetchPhoto(t, objectId, "A".repeat(43)),
      fetchPhoto(t, objectId, invites.Ben),
      fetchPhoto(t, objectId, others.Xan),
      fetchPhoto(t, "not-an-id", invites.Ana),
      t.fetch("/photo", { headers: { Authorization: `Bearer ${invites.Ana}` } }),
    ]);

    for (const answer of answers) {
      expect(answer.status).toBe(404);
      expect(await answer.text()).toBe("");
    }
  });

  test("stops as soon as a link is replaced", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);
    const objectId = await addClock(t, secrets.Ana!);
    await t.mutation(api.families.replaceLink, {
      secret: secrets.Ana!,
      siblingId: await siblingId(t, secrets.Ana!, "Ben"),
    });

    expect((await fetchPhoto(t, objectId, secrets.Ben)).status).toBe(404);
    expect((await fetchPhoto(t, objectId, secrets.Cleo)).status).toBe(200);
  });

  test("lets the app ask from its own address", async () => {
    const t = newBackend();
    const answer = await t.fetch("/photo", { method: "OPTIONS" });
    expect(answer.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(answer.headers.get("Access-Control-Allow-Headers")).toBe("Authorization");
  });
});
