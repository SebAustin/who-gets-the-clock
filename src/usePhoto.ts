import { useEffect, useRef, useState } from "react";
import { shrinkPhoto } from "./lib/shrinkPhoto";

type Chosen = Readonly<{ photo: ArrayBuffer; previewUrl: string }>;

/** Shrinks the photo as soon as it is chosen, so problems show before anything is sent. */
export function usePhoto(onProblem: (problem: string | null) => void) {
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [isPreparing, setIsPreparing] = useState(false);
  const latest = useRef(0);

  const previewUrl = chosen?.previewUrl;
  useEffect(() => {
    if (previewUrl) return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  // Closing the form abandons a photo that is still being prepared.
  useEffect(
    () => () => {
      latest.current += 1;
    },
    [],
  );

  async function choose(file: File | undefined): Promise<void> {
    latest.current += 1;
    const turn = latest.current;
    setChosen(null);
    onProblem(null);
    if (!file) {
      setIsPreparing(false);
      return;
    }
    setIsPreparing(true);
    try {
      const photo = await shrinkPhoto(file);
      // Someone may have chosen another photo while this one was being prepared.
      if (turn !== latest.current) return;
      const previewUrl = URL.createObjectURL(new Blob([photo], { type: "image/jpeg" }));
      setChosen({ photo, previewUrl });
    } catch {
      if (turn !== latest.current) return;
      onProblem("We couldn’t open that as a photo. Please try another one.");
    }
    setIsPreparing(false);
  }

  return { photo: chosen?.photo, previewUrl, isPreparing, choose };
}
