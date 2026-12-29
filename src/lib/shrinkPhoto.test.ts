import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { fitWithin, shrinkPhoto } from "./shrinkPhoto";

describe("the size of a shrunk photo", () => {
  test.each([
    { from: [4000, 3000], to: [1000, 750] },
    { from: [3000, 4000], to: [750, 1000] },
    { from: [800, 600], to: [800, 600] },
    { from: [10000, 20], to: [1000, 2] },
    { from: [10000, 1], to: [1000, 1] },
  ])("turns $from into $to", ({ from, to }) => {
    const { width, height } = fitWithin({ width: from[0]!, height: from[1]! }, 1000);
    expect([width, height]).toEqual(to);
  });
});

describe("shrinking a photo", () => {
  const original = new Blob(["original, with its location"]);
  const image = { width: 4000, height: 3000, close: vi.fn() };
  const context = { fillStyle: "", fillRect: vi.fn(), drawImage: vi.fn() };
  const canvas = { width: 0, height: 0, getContext: () => context, toBlob: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(image));
    vi.stubGlobal("document", { createElement: () => canvas });
    canvas.toBlob.mockImplementation((done: BlobCallback, type: string) =>
      done(new Blob(["redrawn"], { type })),
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  test("sends a smaller redrawn JPEG, never the original file", async () => {
    const photo = await shrinkPhoto(original);

    expect(new TextDecoder().decode(photo)).toBe("redrawn");
    expect([canvas.width, canvas.height]).toEqual([1000, 750]);
    expect(context.drawImage).toHaveBeenCalledWith(image, 0, 0, 1000, 750);
    expect(canvas.toBlob.mock.calls[0]![1]).toBe("image/jpeg");
    expect(image.close).toHaveBeenCalledOnce();
  });

  test("fails, and frees the memory, when the browser cannot redraw it", async () => {
    canvas.toBlob.mockImplementation((done: BlobCallback) => done(null));

    await expect(shrinkPhoto(original)).rejects.toThrow();
    expect(image.close).toHaveBeenCalledOnce();
  });
});
