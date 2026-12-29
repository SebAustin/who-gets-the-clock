// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from "vitest";
import { gatherMemories, type Memory, memoriesPage } from "./memories";
import { fetchPrivateFile } from "./privateFiles";

vi.mock("./privateFiles", () => ({ fetchPrivateFile: vi.fn() }));

const CLOCK: Memory = {
  name: "Mum's clock",
  description: "A wooden clock",
  addedBy: "Ana",
  photo: "data:image/jpeg;base64,AAAA",
  stories: [
    { speaker: "Ben", words: "It was always late.\nNobody fixed it.", voice: "data:audio/mp4;base64,BBBB" },
    { speaker: "Ana", words: "", voice: "data:audio/mp4;base64,CCCC" },
  ],
};
const LAMP: Memory = { ...CLOCK, name: "Lamp", stories: [] };

function open(memories: readonly Memory[]) {
  const html = memoriesPage(memories, new Date(2026, 11, 29)).join("");
  return { html, page: new DOMParser().parseFromString(html, "text/html") };
}

describe("the page of memories", () => {
  test("holds every photo, name, voice and word, and when it was made", () => {
    const { page } = open([CLOCK, LAMP]);
    expect([...page.querySelectorAll("h2")].map((h) => h.textContent)).toEqual(["Mum's clock", "Lamp"]);
    const photo = page.querySelector("img")!;
    expect(photo.getAttribute("src")).toBe(CLOCK.photo);
    expect(photo.alt).toBe("A wooden clock");
    expect(page.body.textContent).toMatch(/Ben’s story/);
    expect(page.body.textContent).toMatch(/It was always late\.\nNobody fixed it\./);
    expect([...page.querySelectorAll("audio")].map((a) => a.getAttribute("src"))).toEqual([
      "data:audio/mp4;base64,BBBB",
      "data:audio/mp4;base64,CCCC",
    ]);
    expect(page.body.textContent).toMatch(/29 December 2026/);
  });

  test("needs nothing from anywhere else, and may not ask", () => {
    const { html, page } = open([CLOCK]);
    expect(page.querySelector("script, link, iframe")).toBeNull();
    expect(html).not.toMatch(/https?:/);
    const policy = page.querySelector("meta[http-equiv='Content-Security-Policy']")!;
    expect(policy.getAttribute("content")).toMatch(/^default-src 'none'/);
  });

  test("shows what people typed as text, never as part of the page", () => {
    const nasty = `<img src=x onerror=alert(1)>"'&<script>alert(1)</script>`;
    const { page } = open([
      { ...CLOCK, name: nasty, description: nasty, addedBy: nasty, stories: [{ speaker: nasty, words: nasty, voice: null }] },
    ]);
    expect(page.querySelectorAll("img")).toHaveLength(1);
    expect(page.querySelector("script")).toBeNull();
    expect(page.querySelector("h2")!.textContent).toBe(nasty);
    expect(page.querySelector("img")!.alt).toBe(nasty);
    expect(page.querySelector("img")!.hasAttribute("onerror")).toBe(false);
  });
});

describe("gathering the memories", () => {
  const objects = Array.from({ length: 12 }, (_, i) => ({
    id: `o${i}`,
    name: `Thing ${i}`,
    description: "",
    photoVersion: `v${i}`,
    addedBy: "Ana",
  }));
  const stories = objects.map(({ id }) => ({
    id: `s-${id}`,
    objectId: id,
    speaker: "Ben",
    words: "",
    hasRecording: true,
  }));

  beforeEach(() => void vi.mocked(fetchPrivateFile).mockReset());

  test("asks for a few files at a time, and keeps each with its own Object", async () => {
    let now = 0;
    let most = 0;
    vi.mocked(fetchPrivateFile).mockImplementation(async (file) => {
      most = Math.max(most, ++now);
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 5));
      now--;
      const id = file.kind === "photo" ? file.object : file.story;
      const bytes = new TextEncoder().encode(id);
      return { type: "image/jpeg", arrayBuffer: async () => bytes.buffer } as Blob;
    });
    const memories = await gatherMemories(objects, stories, "secret");
    expect(most).toBeLessThanOrEqual(3);
    memories.forEach(({ name, photo, stories: [story] }, i) => {
      expect(name).toBe(`Thing ${i}`);
      expect(atob(photo.split(",")[1]!)).toBe(`o${i}`);
      expect(atob(story!.voice!.split(",")[1]!)).toBe(`s-o${i}`);
    });
  });

  test("asks again only for what is still missing, or has changed", async () => {
    let isBusy = false;
    vi.mocked(fetchPrivateFile).mockImplementation(async (file) => {
      if (isBusy && file.kind === "recording") throw new Error("429");
      return { type: "image/jpeg", arrayBuffer: async () => new ArrayBuffer(1) } as Blob;
    });
    const loaded = new Map<string, string>();
    isBusy = true;
    await expect(gatherMemories(objects, stories, "secret", loaded)).rejects.toThrow("429");
    isBusy = false;
    vi.mocked(fetchPrivateFile).mockClear();
    const changed = objects.map((object, i) => (i === 0 ? { ...object, photoVersion: "new" } : object));
    await gatherMemories(changed, stories, "secret", loaded);
    const photos = vi.mocked(fetchPrivateFile).mock.calls.filter(([file]) => file.kind === "photo");
    expect(photos.map(([file]) => file)).toEqual([{ kind: "photo", object: "o0" }]);
  });

  test("fails as a whole when one file is missing, and stops asking for more", async () => {
    vi.mocked(fetchPrivateFile).mockRejectedValue(new Error("429"));
    await expect(gatherMemories(objects, stories, "secret")).rejects.toThrow("429");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(vi.mocked(fetchPrivateFile).mock.calls.length).toBeLessThanOrEqual(3);
  });
});
