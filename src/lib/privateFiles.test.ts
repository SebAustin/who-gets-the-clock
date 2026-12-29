import { expect, test } from "vitest";
import { addressOf } from "./privateFiles";

test("asks the server under /api, with the id made safe for an address", () => {
  const server = "https://app.example";
  expect(addressOf({ kind: "photo", object: "a&b=c" }, server)).toBe(
    "https://app.example/api/photo?object=a%26b%3Dc",
  );
  expect(addressOf({ kind: "recording", story: "s1" }, server)).toBe(
    "https://app.example/api/recording?story=s1",
  );
});
