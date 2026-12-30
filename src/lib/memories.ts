import { fetchPrivateFile, type PrivateFile } from "./privateFiles";

export const MEMORIES_FILE = "family-memories.html";

export type Memory = Readonly<{
  name: string;
  description: string;
  addedBy: string;
  /** Photos and voices are `data:` addresses, so that the page holds them itself. */
  photo: string;
  stories: readonly Readonly<{ speaker: string; words: string; voice: string | null }>[];
}>;

type KnownObject = Readonly<{ id: string; name: string; description: string; addedBy: string; photoVersion: string }>;
type KnownStory = Readonly<{
  id: string;
  objectId: string;
  speaker: string;
  words: string;
  hasRecording: boolean;
}>;

/** Files already here, as data, by what never changes about them. */
export type Loaded = Map<string, string>;

/** Phones have little memory, and the server counts each file it sends. */
const FILES_AT_ONCE = 3;

/**
 * Fetches every photo and voice, a few at a time. Fails if any is missing, because a file that quietly leaves
 * something out is worse than none when the Family is about to be deleted. Give the same `loaded` again to go on where that stopped.
 */
export async function gatherMemories(
  objects: readonly KnownObject[],
  stories: readonly KnownStory[],
  secret: string,
  loaded: Loaded = new Map(),
): Promise<Memory[]> {
  const files = [
    ...objects.map(({ id, photoVersion }) => ({
      key: photoVersion,
      file: { kind: "photo" as const, object: id },
    })),
    ...stories
      .filter(({ hasRecording }) => hasRecording)
      .map(({ id }) => ({ key: id, file: { kind: "recording" as const, story: id } })),
  ];
  await loadAll(files.filter(({ key }) => !loaded.has(key)), secret, loaded);
  return objects.map(({ id, name, description, addedBy, photoVersion }) => ({
    name,
    description,
    addedBy,
    photo: loaded.get(photoVersion) ?? "",
    stories: stories
      .filter(({ objectId }) => objectId === id)
      .map((story) => ({
        speaker: story.speaker,
        words: story.words,
        voice: loaded.get(story.id) ?? null,
      })),
  }));
}

/** The first failure ends it. */
async function loadAll(
  files: readonly Readonly<{ key: string; file: PrivateFile }>[],
  secret: string,
  loaded: Loaded,
): Promise<void> {
  const waiting = [...files];
  async function work(): Promise<void> {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      try {
        loaded.set(next.key, await asData(await fetchPrivateFile(next.file, secret)));
      } catch (error) {
        waiting.length = 0;
        throw error;
      }
    }
  }
  await Promise.all(Array.from({ length: FILES_AT_ONCE }, work));
}

async function asData(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const pieces: string[] = [];
  // All at once would be too many arguments for one call.
  for (let i = 0; i < bytes.length; i += 0x8000) {
    pieces.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
  }
  return `data:${blob.type};base64,${btoa(pieces.join(""))}`;
}

const STYLE = `
body { max-width: 40rem; margin: 0 auto; padding: 2rem 1.25rem 4rem; font: 1.0625rem/1.5 "Atkinson Hyperlegible", system-ui, sans-serif; color: #1e2a44; background: #e6ecea; }
h1, h2, h3 { font-family: Kalam, "Bradley Hand", "Segoe Print", cursive; line-height: 1.2; overflow-wrap: anywhere; }
section { margin: 2.5rem 0; padding: .5rem .5rem 1rem; background: #fff; border: 1px solid #a9b9bf; }
section > :not(img) { margin-inline: .5rem; }
img { display: block; width: 100%; }
article { margin-top: 1rem; padding: .25rem 1rem 1rem; border: 1px solid #a9b9bf; }
audio { width: 100%; }
.words { white-space: pre-line; overflow-wrap: anywhere; }
.note { color: #495873; }`;

/**
 * One page with everything inside it, so it opens anywhere, without this app or a connection.
 * In pieces, because joining them would need all that memory twice.
 */
export function memoriesPage(memories: readonly Memory[], madeOn: Date): string[] {
  const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "long" }).format(madeOn);
  const start = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src data:; style-src 'unsafe-inline'">
<title>Our family’s memories</title>
<style>${STYLE}</style>
</head>
<body>
<h1>Our family’s memories</h1>
<p class="note">Saved from Who Gets the Clock on ${text(date)}.</p>
`;
  return [start, ...memories.map(objectPart), "</body>\n</html>\n"];
}

function objectPart({ name, description, addedBy, photo, stories }: Memory): string {
  return `<section>
<img src="${text(photo)}" alt="${text(description || name)}">
<h2>${text(name)}</h2>
<p class="note">Added by ${text(addedBy)}</p>
${stories.map(storyPart).join("\n")}
</section>
`;
}

function storyPart({ speaker, words, voice }: Memory["stories"][number]): string {
  return `<article>
<h3>${text(speaker)}’s story</h3>
${words ? `<p class="words">${text(words)}</p>` : ""}
${voice ? `<audio controls src="${text(voice)}"></audio>` : ""}
</article>`;
}

/** People type these, so nothing in them may become part of the page. */
function text(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** Hands the page to the browser as a download. */
export function saveMemories(page: string[]): void {
  const url = URL.createObjectURL(new Blob(page, { type: "text/html" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = MEMORIES_FILE;
  link.click();
  // Some browsers start reading only after this has returned.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
