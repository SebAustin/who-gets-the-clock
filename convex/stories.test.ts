import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { addressKey, LIMITS, rateLimiter } from "./lib/rateLimits";
import {
  addObject,
  type Backend,
  joinedFamily,
  newBackend,
  refusal,
  siblingId,
  startFamily,
} from "./testkit.helpers";

const MP4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 1, 2, 3, 4]);
const WEBM = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4, 5, 6, 7, 8]);
const OGG = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 1, 2, 3, 4, 5, 6, 7, 8]);
const IP = "203.0.113.7";

async function tableWithClock(names?: string[]) {
  const t = newBackend();
  const secrets = await joinedFamily(t, names);
  const objectId = await addObject(t, secrets.Ana!);
  return { t, secrets, objectId };
}

async function list(t: Backend, secret: string) {
  return (await t.query(api.stories.list, { secret }))!;
}

async function files(t: Backend) {
  return (await t.run((ctx) => ctx.db.system.query("_storage").collect())).length;
}

function fetchRecording(t: Pick<Backend, "fetch">, storyId: string, secret?: string) {
  const headers = secret === undefined ? undefined : { Authorization: `Bearer ${secret}` };
  return t.fetch(`/recording?story=${storyId}`, { headers });
}

describe("telling a Story", () => {
  test("keeps the words and the recording for the whole Family", async () => {
    const { t, secrets, objectId } = await tableWithClock();

    await t.mutation(api.stories.tell, {
      secret: secrets.Ben!,
      objectId,
      words: "  Dad wound it every Sunday.\n\nIt was always late. ",
      recording: MP4.slice().buffer,
    });

    const [seen] = await list(t, secrets.Cleo!);
    expect(seen).toEqual({
      id: expect.any(String),
      objectId,
      speaker: "Ben",
      isYours: false,
      words: "Dad wound it every Sunday.\n\nIt was always late.",
      hasRecording: true,
    });
    expect((await list(t, secrets.Ben!))[0]!.isYours).toBe(true);
  });

  test("can be typed, with no recording", async () => {
    const { t, secrets, objectId } = await tableWithClock();
    await t.mutation(api.stories.tell, { secret: secrets.Ana!, objectId, words: "It chimes." });
    expect((await list(t, secrets.Ana!))[0]).toMatchObject({ hasRecording: false });
  });

  test("can be a recording without words, for when the words didn't arrive", async () => {
    const { t, secrets, objectId } = await tableWithClock();
    const recording = MP4.slice().buffer;
    await t.mutation(api.stories.tell, { secret: secrets.Ana!, objectId, words: "", recording });
    expect((await list(t, secrets.Ana!))[0]).toMatchObject({ words: "", hasRecording: true });
  });

  test("is once per Sibling for each Object", async () => {
    const { t, secrets, objectId } = await tableWithClock();
    const args = { objectId, words: "It chimes." };
    await t.mutation(api.stories.tell, { ...args, secret: secrets.Ana! });
    await t.mutation(api.stories.tell, { ...args, secret: secrets.Ben! });

    const again = t.mutation(api.stories.tell, { ...args, secret: secrets.Ana! });

    expect((await refusal(again)).code).toBe("story_exists");
    expect(await list(t, secrets.Ana!)).toHaveLength(2);
  });

  test("still works once the choosing has started", async () => {
    const { t, secrets, objectId } = await tableWithClock(["Ana", "Ben"]);
    await addObject(t, secrets.Ana!, "Piano");
    await t.mutation(api.points.open, { secret: secrets.Ana! });
    await t.mutation(api.stories.tell, { secret: secrets.Ben!, objectId, words: "It chimes." });
    expect(await list(t, secrets.Ana!)).toHaveLength(1);
  });

  test.each([
    { problem: "nothing at all", change: { words: " \u200B " }, code: "story_empty" },
    { problem: "too many words", change: { words: "x".repeat(3001) }, code: "story_too_long" },
    {
      problem: "a file that is not a recording",
      change: { recording: new TextEncoder().encode("<script>alert(1)</script>").buffer },
      code: "recording_type",
    },
    {
      problem: "a huge recording",
      change: {
        recording: (() => {
          const big = new Uint8Array(2.5 * 1024 * 1024 + 1);
          big.set(MP4);
          return big.buffer;
        })(),
      },
      code: "recording_size",
    },
  ])("is refused for $problem, and stores nothing", async ({ change, code }) => {
    const { t, secrets, objectId } = await tableWithClock();
    const before = await files(t);
    const args = { secret: secrets.Ben!, objectId, words: "It chimes.", ...change };
    expect((await refusal(t.mutation(api.stories.tell, args))).code).toBe(code);
    expect(await list(t, secrets.Ben!)).toEqual([]);
    expect(await files(t)).toBe(before);
  });

  test("needs a personal link to the Object's own Family", async () => {
    const { t, objectId } = await tableWithClock();
    const others = await startFamily(t, ["Dan", "Eve"]);
    const tell = (secret: string) =>
      refusal(t.mutation(api.stories.tell, { secret, objectId, words: "Mine." }));
    expect((await tell(others.Dan!)).code).toBe("object_not_found");
    expect((await tell(others.Eve!)).code).toBe("link_not_found");
    expect(await t.query(api.stories.list, { secret: others.Eve! })).toBeNull();
    expect(await list(t, others.Dan!)).toEqual([]);
  });
});

describe("deleting a Story", () => {
  async function toldByBen() {
    const family = await tableWithClock();
    const { t, secrets, objectId } = family;
    const args = { secret: secrets.Ben!, objectId, words: "Mine.", recording: MP4.slice().buffer };
    const storyId = await t.mutation(api.stories.tell, args);
    return { ...family, storyId };
  }

  test("removes the recording and the words", async () => {
    const { t, secrets, storyId } = await toldByBen();
    expect(await files(t)).toBe(2);
    await t.mutation(api.stories.remove, { secret: secrets.Ben!, storyId });
    expect(await list(t, secrets.Ana!)).toEqual([]);
    expect(await files(t)).toBe(1);
    expect((await fetchRecording(t, storyId, secrets.Ben)).status).toBe(404);
  });

  test("is only for its speaker, not even the starter", async () => {
    const { t, secrets, storyId } = await toldByBen();
    const others = await joinedFamily(t, ["Dan", "Eve"]);
    const remove = (secret: string) => refusal(t.mutation(api.stories.remove, { secret, storyId }));
    expect((await remove(secrets.Ana!)).code).toBe("story_not_yours");
    expect((await remove(others.Dan!)).code).toBe("story_not_found");
    expect(await list(t, secrets.Ana!)).toHaveLength(1);
  });

  test("cannot be done by removing the Object it belongs to", async () => {
    const { t, secrets, objectId, storyId } = await toldByBen();
    const remove = () => t.mutation(api.objects.remove, { secret: secrets.Ana!, objectId });

    const refused = await refusal(remove());
    expect(refused.code).toBe("object_has_stories");
    expect(refused.message).toMatch(/Ben/);

    await t.mutation(api.stories.remove, { secret: secrets.Ben!, storyId });
    await t.mutation(api.stories.tell, {
      secret: secrets.Ana!,
      objectId,
      words: "My own goes with it.",
      recording: MP4.slice().buffer,
    });
    await remove();
    expect(await list(t, secrets.Ana!)).toEqual([]);
    expect(await files(t)).toBe(0);
  });
});

describe("listening to a Story", () => {
  test.each([
    { bytes: MP4, type: "audio/mp4" },
    { bytes: WEBM, type: "audio/webm" },
    { bytes: OGG, type: "audio/ogg" },
  ])("gives the Family the recording as $type, whatever the phone called it", async ({ bytes, type }) => {
    const { t, secrets, objectId } = await tableWithClock();
    const args = { secret: secrets.Ben!, objectId, words: "", recording: bytes.slice().buffer };
    const storyId = await t.mutation(api.stories.tell, args);

    const response = await fetchRecording(t, storyId, secrets.Cleo);

    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
    expect(response.headers.get("Content-Type")).toBe(type);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  test("answers everyone else the same way", async () => {
    const { t, secrets, objectId } = await tableWithClock();
    const others = await joinedFamily(t, ["Dan", "Eve"]);
    const typed = await t.mutation(api.stories.tell, { secret: secrets.Ana!, objectId, words: "x" });
    const recording = MP4.slice().buffer;
    const spoken = await t.mutation(api.stories.tell, {
      secret: secrets.Ben!,
      objectId,
      words: "",
      recording,
    });
    const answers = await Promise.all([
      fetchRecording(t, spoken),
      fetchRecording(t, spoken, "A".repeat(43)),
      fetchRecording(t, spoken, others.Dan),
      fetchRecording(t, typed, secrets.Ana),
      fetchRecording(t, objectId, secrets.Ana),
    ]);
    for (const answer of answers) {
      expect(answer.status).toBe(404);
      expect(await answer.text()).toBe("");
    }
  });
});

describe("a token for live words", () => {
  const answer = (body: object, status = 200) =>
    vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(body), { status }));

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  test("comes from the European server, is short-lived, and never carries the key", async () => {
    const { t, secrets } = await tableWithClock();
    const fetch = answer({ token: "short-lived", expires_in_seconds: 10 });
    vi.stubEnv("ASSEMBLYAI_API_KEY", "the-real-key");
    vi.stubGlobal("fetch", fetch);

    const given = await t.action(api.voice.newToken, { secret: secrets.Ben! });

    expect(given).toEqual({ token: "short-lived" });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("https://token.eu.assemblyai.com/v1/token");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("Authorization")).toBe("the-real-key");
    expect(JSON.parse(init.body as string)).toEqual({
      product: "streaming",
      expires_in_seconds: 10,
      max_session_duration_seconds: 130,
      // Left out, each of these could be opened and paid for with the same token.
      access: {
        speech_to_speech: { enabled: false },
        sync: { enabled: false },
        dictation: { enabled: false },
        tts: { enabled: false },
        llm_gateway: { enabled: false },
      },
    });
  });

  test("is refused, without asking for one, to a link that opens nothing", async () => {
    const t = newBackend();
    const invites = await startFamily(t);
    const fetch = answer({ token: "x" });
    vi.stubEnv("ASSEMBLYAI_API_KEY", "the-real-key");
    vi.stubGlobal("fetch", fetch);
    const refused = await refusal(t.action(api.voice.newToken, { secret: invites.Ben! }));
    expect(refused.code).toBe("link_not_found");
    expect(fetch).not.toHaveBeenCalled();
  });

  test.each([
    { problem: "there is no key", key: "", fetch: answer({ token: "x" }) },
    { problem: "AssemblyAI refuses", key: "bad", fetch: answer({ error: "bad key: bad" }, 401) },
    { problem: "the answer makes no sense", key: "k", fetch: answer({ nothing: true }) },
    {
      problem: "AssemblyAI cannot be reached",
      key: "k",
      fetch: vi.fn(async () => {
        throw new Error("network: k");
      }),
    },
  ])("says calmly that words are unavailable when $problem", async ({ key, fetch }) => {
    const { t, secrets } = await tableWithClock();
    vi.stubEnv("ASSEMBLYAI_API_KEY", key);
    vi.stubGlobal("fetch", fetch);
    const refused = await refusal(t.action(api.voice.newToken, { secret: secrets.Ben! }));
    expect(refused).toEqual({ code: "words_unavailable", message: expect.stringMatching(/type/) });
  });

  test("is limited for one address and overall, because each one costs money", async () => {
    const { t, secrets } = await tableWithClock();
    vi.stubEnv("ASSEMBLYAI_API_KEY", "k");
    vi.stubGlobal("fetch", answer({ token: "short-lived" }));
    const key = await addressKey(IP);
    await t.run(async (ctx) => {
      const count = LIMITS.voicePerAddress.capacity;
      await rateLimiter.limit(ctx, "voicePerAddress", { key, count });
    });
    const from = (ip: string) => t.withRequestMetadata({ ip, userAgent: null });
    const args = { secret: secrets.Ben! };

    const refused = await refusal(from(IP).action(api.voice.newToken, args));
    expect(refused.code).toBe("words_unavailable");
    expect(await from("203.0.113.8").action(api.voice.newToken, args)).toBeTruthy();

    // 2 minutes and 10 seconds each at $0.30 an hour: under $3 a day when each is used once.
    const { rate, capacity } = LIMITS.voice;
    expect((Math.max(rate, capacity) * 130 * 0.3) / 3600).toBeLessThan(3);
  });

  test("replacing a link leaves the Stories in place", async () => {
    const { t, secrets, objectId } = await tableWithClock();
    await t.mutation(api.stories.tell, { secret: secrets.Ben!, objectId, words: "Mine." });
    await t.mutation(api.families.replaceLink, {
      secret: secrets.Ana!,
      siblingId: await siblingId(t, secrets.Ana!, "Ben"),
    });
    expect(await list(t, secrets.Ana!)).toHaveLength(1);
    expect(await t.query(api.stories.list, { secret: secrets.Ben! })).toBeNull();
  });
});
