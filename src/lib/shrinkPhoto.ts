/** Sharp enough to recognise an Object on a phone, small enough for a slow connection. */
const LONGEST_SIDE = 1000;
const JPEG_QUALITY = 0.8;

type Size = Readonly<{ width: number; height: number }>;

/**
 * Redraws a photo as a smaller JPEG. This also drops the hidden details phones add,
 * such as where the photo was taken. Rejects if the browser cannot open the file.
 */
export async function shrinkPhoto(file: Blob): Promise<ArrayBuffer> {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const { width, height } = fitWithin(image, LONGEST_SIDE);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser cannot draw photos");
    // JPEG has no transparency; without this, see-through areas turn black.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    return await (await toJpeg(canvas)).arrayBuffer();
  } finally {
    image.close();
  }
}

export function fitWithin({ width, height }: Size, longestSide: number): Size {
  const scale = Math.min(1, longestSide / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("The photo could not be saved"))),
      "image/jpeg",
      JPEG_QUALITY,
    );
  });
}
