import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { SAMPLE_FILES } from "../convex/lib/sampleFiles";

/**
 * Every screen, at phone and laptop size: no failure of WCAG 2.2 AA that a machine can find, and
 * nothing that sticks out sideways, even with text twice as large. LOOKS=1 keeps pictures.
 */
const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const clock = {
  name: "clock.jpg",
  mimeType: "image/jpeg",
  buffer: Buffer.from(SAMPLE_FILES.clock!.base64, "base64"),
};

async function check(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  if (process.env.LOOKS) {
    const path = `test-results/looks/${test.info().project.name}-${name}.png`;
    await page.screenshot({ path, fullPage: true });
  }
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  const found = violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target).join(" | ")}`);
  expect.soft(found, `${name}: accessibility`).toEqual([]);

  const tooWide = await page.evaluate(async () => {
    const root = document.documentElement;
    const sticksOut = () => {
      const width = root.clientWidth;
      return [...document.querySelectorAll("main *")]
        .filter((element) => element.getBoundingClientRect().right > width + 1)
        .map((element) => `${element.tagName}.${element.className}`);
    };
    const usual = sticksOut();
    root.style.fontSize = "200%";
    const large = sticksOut();
    root.style.fontSize = "";
    return { usual, large };
  });
  expect.soft(tooWide, `${name}: nothing sticks out`).toEqual({ usual: [], large: [] });
}

const press = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).first().click();

test.use({ contextOptions: { reducedMotion: "reduce" } });

test("starting, inviting and filling the table", async ({ page }) => {
  await page.goto("/");
  await check(page, "01-start");
  await page.getByLabel("Your name").fill("Marguerite");
  await page.getByRole("textbox", { name: "Person 2" }).fill("Jean-François");
  await press(page, "Remove person 3");
  await press(page, "Make our private links");
  await page.getByText("Nothing is on the table yet").waitFor();
  await check(page, "02-empty-table");
  const invite = await page.getByRole("textbox", { name: /’s invite$/ }).inputValue();

  await press(page, "Add something");
  await check(page, "03-add-form");
  await page.getByLabel("Photo", { exact: true }).setInputFiles(clock);
  await page.getByLabel("What is it?").fill("The grandfather clock from the upstairs landing");
  await page.getByRole("form").or(page.locator("form")).getByRole("button", { name: /^(Add|Put)/ }).click();
  await page.locator(".photo img").waitFor();
  await press(page, /^Tell a story about/);
  await check(page, "04-tell-story");
  await press(page, "Type it instead");
  await page.getByLabel("Your story").fill("It struck thirteen on New Year’s Eve.\nNobody ever knew why.");
  await check(page, "05-type-story");
  await press(page, "Keep this story");
  await page.getByRole("heading", { name: "Your story" }).waitFor();
  await press(page, /^Remove The grandfather/);
  await press(page, /new link for Marguerite/);
  await press(page, "Delete everything");
  await check(page, "06-table-with-questions");

  await page.goto("about:blank");
  await page.goto(invite);
  await page.getByRole("button", { name: "Open my place" }).waitFor();
  await check(page, "07-invite");
  await page.goto("/#/family/nothing-here");
  await page.getByRole("heading", { name: /doesn’t open anything/ }).waitFor();
  await check(page, "08-dead-link");
  await page.goto("/#/deleted");
  await page.getByText("has been deleted").waitFor();
  await check(page, "09-deleted");
});

test("choosing, the Reveal and everyone's answers", async ({ page }) => {
  await page.goto("/");
  await press(page, "Try one where everyone wants the clock");
  await expect(page.locator(".photo img")).toHaveCount(5);
  await check(page, "10-choosing");
  for (const [name, points] of [["Dad’s clock", 50], ["The piano", 30], ["Mum’s ring", 20]] as const) {
    await page.getByRole("slider", { name: `Points for ${name}` }).fill(String(points));
  }
  await press(page, "Seal my points");
  await check(page, "11-sealing");
  await press(page, "Yes, seal them");
  await page.locator(".countdown").waitFor();
  await check(page, "12-countdown");
  await page.getByRole("heading", { name: "Something to talk about" }).waitFor({ timeout: 15_000 });
  await expect(page.locator(".photo img")).toHaveCount(5);
  await press(page, "Show my own check");
  await check(page, "13-proposal");
  await press(page, "I’d like to talk");
  await press(page, "Let everyone choose again");
  await check(page, "14-time-to-talk");
  await press(page, "I accept this");
  for (const name of ["Ben", "Cleo"]) {
    await page.getByRole("link", { name, exact: true }).click();
    await page.getByRole("heading", { name: `Hello, ${name}` }).waitFor();
    await press(page, "I accept this");
  }
  await press(page, "Yes, settle it");
  await page.getByText("Everyone has accepted. It’s settled.").waitFor();
  await expect(page.locator(".photo img")).toHaveCount(5);
  await check(page, "15-settled");
});

test("with forced colours, it still shows whose seat you are in", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  await page.goto("/");
  await press(page, "Try the sample");
  const lineUnder = (name: string) =>
    page
      .getByRole("link", { name, exact: true })
      .evaluate((link) => getComputedStyle(link).textDecorationLine);
  expect(await lineUnder("Ana")).toBe("underline");
  expect(await lineUnder("Ben")).toBe("none");
  await page.getByRole("link", { name: "Ben", exact: true }).click();
  await page.getByRole("heading", { name: "Hello, Ben" }).waitFor();
  expect(await lineUnder("Ben")).toBe("underline");
});
