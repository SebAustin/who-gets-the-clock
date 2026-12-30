import { expect, type Page, test } from "@playwright/test";

/** What a judge does, on a phone, with the real server: from the first click to the Reveal. */
async function give(page: Page, name: string, points: number) {
  await page.getByRole("slider", { name: `Points for ${name}` }).fill(String(points));
}

async function sealAsAna(page: Page) {
  await expect(page.getByRole("heading", { name: "Hello, Ana" })).toBeVisible();
  await give(page, "Dad’s clock", 50);
  await give(page, "The piano", 30);
  await give(page, "Mum’s ring", 20);
  await page.getByRole("button", { name: "Seal my points" }).click();
  await page.getByRole("button", { name: "Yes, seal them" }).click();
}

let problems: string[];
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  await page.goto("/");
});
test.afterEach(async ({ page }) => {
  const isTooWide = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(isTooWide, "nothing sticks out sideways").toBe(false);
  expect(problems).toEqual([]);
});

test("from first click to the Reveal, then through every seat", async ({ page }) => {
  await page.getByRole("button", { name: "Try the sample" }).click();
  await expect(page.getByText(/Dad wound this clock every Sunday/)).toBeVisible();
  await expect(page.locator(".photo img")).toHaveCount(5);
  await sealAsAna(page);

  const anas = page.getByRole("region", { name: "For Ana (you)" });
  await expect(anas.getByRole("heading", { name: "Dad’s clock" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Nobody would swap" })).toBeVisible();

  for (const name of ["Ben", "Cleo"]) {
    await page.getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("heading", { name: `Hello, ${name}` })).toBeVisible();
    await expect(page.getByRole("region", { name: `For ${name} (you)` })).toBeVisible();
  }
});

test("one tap fills in the points, and a second phone opens the proposal at the same moment", async ({
  page,
  browser,
}) => {
  await page.getByRole("button", { name: "Try the sample" }).click();
  const ben = await page.getByRole("link", { name: "Ben", exact: true }).getAttribute("href");
  // A phone that has never seen this sample, as when someone scans the code.
  const phone = await (await browser.newContext()).newPage();
  await phone.goto(new URL(ben!, page.url()).href);
  await expect(phone.getByText("The proposal opens here as soon as Ana has sealed.")).toBeVisible();

  await page.getByRole("button", { name: "Fill in Ana’s points for me" }).click();
  await expect(page.getByRole("slider", { name: "Points for Dad’s clock" })).toHaveValue("50");
  await page.getByRole("button", { name: "Seal my points" }).click();
  await page.getByRole("button", { name: "Yes, seal them" }).click();
  await expect(phone.getByRole("region", { name: "For Ben (you)" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("region", { name: "For Ana (you)" })).toBeVisible();
});

test("where everyone wants the clock, there is something to talk about", async ({ page }) => {
  await page.getByRole("button", { name: "Try one where everyone wants the clock" }).click();
  await expect(page.getByRole("region", { name: "Sample family" })).toContainText("Here, everyone wants the clock.");
  await sealAsAna(page);
  const talk = page.getByRole("region", { name: "Something to talk about" });
  await expect(talk).toContainText("Dad’s clock", { timeout: 15_000 });
});

test("one tap plays a voice, and another voice stops the first", async ({ page }) => {
  await page.getByRole("button", { name: "Try the sample" }).click();
  const stateOf = (whose: string) =>
    page.getByLabel(`${whose}’s voice`).evaluate((voice: HTMLAudioElement) => {
      if (voice.ended) return "ended by itself";
      return voice.paused ? "stopped" : voice.currentTime > 0 ? "playing" : "starting";
    });
  const soon = { timeout: 15_000 };

  await page.getByRole("button", { name: "Listen to Ben’s story" }).click();
  await expect.poll(() => stateOf("Ben"), soon).toBe("playing");
  // Over and over, so that Ben can't finish by himself while Cleo's voice is on its way.
  await page.getByLabel("Ben’s voice").evaluate((voice: HTMLAudioElement) => (voice.loop = true));
  await page.getByRole("button", { name: "Listen to Cleo’s story" }).click();
  await expect.poll(() => stateOf("Cleo"), soon).toBe("playing");
  expect(await stateOf("Ben")).toBe("stopped");
});
