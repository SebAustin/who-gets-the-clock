import { expect, test } from "vitest";
import { photoAddress } from "./photoAddress";

test("asks the server under /api, with the id made safe for an address", () => {
  expect(photoAddress("a&b=c", "https://app.example")).toBe(
    "https://app.example/api/photo?object=a%26b%3Dc",
  );
});
