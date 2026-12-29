import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  addObject,
  type Backend,
  joinedFamily,
  jpeg,
  newBackend,
  refusal,
  startFamily,
} from "./testkit.helpers";

async function namesSeen(t: Backend, secret: string) {
  return (await t.query(api.objects.list, { secret }))!.map((object) => object.name);
}

async function storedPhotos(t: Backend) {
  return await t.run((ctx) => ctx.db.system.query("_storage").collect());
}

describe("adding an Object", () => {
  test("shows it to every Sibling, with its photo and who added it", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);

    await t.mutation(api.objects.add, {
      secret: secrets.Ben!,
      name: "  Mum's   clock ",
      description: "Brass, with a cracked face",
      photo: jpeg(),
    });

    const [seen] = (await t.query(api.objects.list, { secret: secrets.Ana! }))!;
    expect(seen).toMatchObject({
      name: "Mum's clock",
      description: "Brass, with a cracked face",
      addedBy: "Ben",
      isYours: false,
    });
    expect(JSON.stringify(seen)).not.toMatch(/https?:/);
    const [own] = (await t.query(api.objects.list, { secret: secrets.Ben! }))!;
    expect(own!.isYours).toBe(true);
  });

  test("keeps them in the order they were added", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);
    await addObject(t, secrets.Ana!, "Clock");
    await addObject(t, secrets.Ben!, "Piano");
    await addObject(t, secrets.Ana!, "Ring");

    expect(await namesSeen(t, secrets.Cleo!)).toEqual(["Clock", "Piano", "Ring"]);
  });

  test("refuses a thirteenth kindly, and stores nothing for it", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);
    for (let i = 1; i <= 12; i++) await addObject(t, secrets.Ana!, `Object ${i}`);

    const { code, message } = await refusal(addObject(t, secrets.Ben!, "One more"));

    expect(code).toBe("object_limit");
    expect(message).toMatch(/twelve/i);
    expect(await namesSeen(t, secrets.Ana!)).toHaveLength(12);
    expect(await storedPhotos(t)).toHaveLength(12);
  });

  test("still accepts exactly one when two phones add the twelfth together", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);
    for (let i = 1; i <= 11; i++) await addObject(t, secrets.Ana!, `Object ${i}`);

    const results = await Promise.allSettled([
      addObject(t, secrets.Ana!, "Piano"),
      addObject(t, secrets.Ben!, "Ring"),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  test.each([
    { problem: "no name", change: { name: " \u200B " }, code: "object_name_missing" },
    { problem: "a very long name", change: { name: "x".repeat(61) }, code: "object_name_too_long" },
    {
      problem: "a very long description",
      change: { description: "x".repeat(201) },
      code: "description_too_long",
    },
    { problem: "an empty photo", change: { photo: new ArrayBuffer(0) }, code: "photo_type" },
    {
      problem: "a file that is not a JPEG",
      change: { photo: new TextEncoder().encode("<svg onload=alert(1)>").buffer as ArrayBuffer },
      code: "photo_type",
    },
    {
      problem: "an oversized photo",
      change: { photo: jpeg(1024 * 1024 + 1) },
      code: "photo_size",
    },
  ])("refuses $problem and stores nothing", async ({ change, code }) => {
    const t = newBackend();
    const secrets = await joinedFamily(t);
    const good = { secret: secrets.Ana!, name: "Clock", description: "", photo: jpeg() };

    const attempt = t.mutation(api.objects.add, { ...good, ...change });

    expect((await refusal(attempt)).code).toBe(code);
    expect(await namesSeen(t, secrets.Ana!)).toEqual([]);
    expect(await storedPhotos(t)).toEqual([]);
  });

  test("always serves photos as JPEG", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);
    await addObject(t, secrets.Ana!);

    expect((await storedPhotos(t)).map((file) => file.contentType)).toEqual(["image/jpeg"]);
  });
});

describe("changing an Object", () => {
  test("lets the Sibling who added it correct the words and keep the photo", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);
    const objectId = await addObject(t, secrets.Ben!, "Clok");
    const [before] = (await t.query(api.objects.list, { secret: secrets.Ben! }))!;

    await t.mutation(api.objects.edit, {
      secret: secrets.Ben!,
      objectId,
      name: "Clock",
      description: "From the hall",
    });

    const [after] = (await t.query(api.objects.list, { secret: secrets.Ana! }))!;
    expect(after).toMatchObject({ name: "Clock", description: "From the hall" });
    expect(after!.photoVersion).toBe(before!.photoVersion);
  });

  test("replaces the photo and deletes the old one", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);
    const objectId = await addObject(t, secrets.Ben!, "Clock", jpeg(64, 1));
    const [old] = await storedPhotos(t);

    await t.mutation(api.objects.edit, {
      secret: secrets.Ben!,
      objectId,
      name: "Clock",
      description: "",
      photo: jpeg(64, 2),
    });

    const left = await storedPhotos(t);
    expect(left).toHaveLength(1);
    expect(left[0]!._id).not.toBe(old!._id);
  });

  test("keeps everything as it was when the new photo is refused", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);
    const objectId = await addObject(t, secrets.Ben!, "Clock");

    const attempt = t.mutation(api.objects.edit, {
      secret: secrets.Ben!,
      objectId,
      name: "Changed",
      description: "",
      photo: new ArrayBuffer(8),
    });

    expect((await refusal(attempt)).code).toBe("photo_type");
    expect(await namesSeen(t, secrets.Ben!)).toEqual(["Clock"]);
    expect(await storedPhotos(t)).toHaveLength(1);
  });

  test("removes it from every phone, photo included, and frees its place", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);
    const objectId = await addObject(t, secrets.Ben!);

    await t.mutation(api.objects.remove, { secret: secrets.Ben!, objectId });

    expect(await namesSeen(t, secrets.Ana!)).toEqual([]);
    expect(await storedPhotos(t)).toEqual([]);
  });

  test("refuses an Object that is already gone", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);
    const objectId = await addObject(t, secrets.Ben!);
    await t.mutation(api.objects.remove, { secret: secrets.Ben!, objectId });

    const again = t.mutation(api.objects.remove, { secret: secrets.Ben!, objectId });

    expect((await refusal(again)).code).toBe("object_not_found");
  });
});

describe("who may touch an Object", () => {
  function edit(t: Backend, secret: string, objectId: Id<"objects">) {
    return t.mutation(api.objects.edit, { secret, objectId, name: "Mine now", description: "" });
  }

  test("nobody but the Sibling who added it, not even the starter", async () => {
    const t = newBackend();
    const secrets = await joinedFamily(t);
    const objectId = await addObject(t, secrets.Ben!);

    for (const secret of [secrets.Ana!, secrets.Cleo!]) {
      expect((await refusal(edit(t, secret, objectId))).code).toBe("object_not_yours");
      const removal = t.mutation(api.objects.remove, { secret, objectId });
      expect((await refusal(removal)).code).toBe("object_not_yours");
    }
    expect(await namesSeen(t, secrets.Ben!)).toEqual(["Clock"]);
  });

  test("another Family cannot tell that it exists", async () => {
    const t = newBackend();
    const ours = await joinedFamily(t);
    const theirs = await joinedFamily(t, ["Xan", "Yui"]);
    const objectId = await addObject(t, ours.Ana!);

    expect((await refusal(edit(t, theirs.Xan!, objectId))).code).toBe("object_not_found");
    expect(await namesSeen(t, theirs.Xan!)).toEqual([]);
  });

  test("an unopened invite or a wrong link sees and changes nothing", async () => {
    const t = newBackend();
    const invites = await startFamily(t);
    const objectId = await addObject(t, invites.Ana!);

    for (const secret of [invites.Ben!, "A".repeat(43)]) {
      expect(await t.query(api.objects.list, { secret })).toBeNull();
      expect((await refusal(addObject(t, secret))).code).toBe("link_not_found");
      expect((await refusal(edit(t, secret, objectId))).code).toBe("link_not_found");
    }
  });
});
