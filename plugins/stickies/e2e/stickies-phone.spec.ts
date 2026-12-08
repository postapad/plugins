import type { FrameLocator, Page } from "@playwright/test";
import { expect, stampsOff, test } from "./fixtures";

// Phone layout of the stickies plugin view: wall of pinned notes, tap opens the note, long press opens the sheet
// (unpin, colour), two columns at phone width, nothing wider than the viewport. Runs in Chromium and WebKit.

// App-specific selectors: adjust here when the Views menu or the permission dialog change.
const UI = {
  openViewsMenu: (page: Page) => page.getByTestId("menu-view").click(),
  stickiesItem: (page: Page) => page.getByRole("menuitem", { name: /stickies/i }),
  grant: (page: Page) => page.getByTestId("plugin-permission-allow"),
  pluginFrame: (page: Page): FrameLocator => page.frameLocator('iframe[data-plugin="stickies"]'),
};

type Hook = {
  setBody(id: string, body: string): Promise<void>;
  ids(): string[];
  pin(id: string, pinned: boolean): Promise<void>;
  text(id: string): Promise<string>;
};
const hook = <T>(page: Page, fn: (h: Hook, a: string[]) => Promise<T> | T, args: string[] = []) =>
  page.evaluate(
    ([src, a]) =>
      new Function("h", "a", `return (${src})(h, a)`)(
        (globalThis as unknown as { __postapadTest: Hook }).__postapadTest,
        a,
      ) as Promise<T>,
    [fn.toString(), args] as [string, string[]],
  );

async function openStickies(page: Page): Promise<FrameLocator> {
  await UI.openViewsMenu(page);
  await UI.stickiesItem(page).click();
  const allow = UI.grant(page);
  if (await allow.isVisible().catch(() => false)) await allow.click();
  return UI.pluginFrame(page);
}

for (const size of [
  { width: 390, height: 844 },
  { width: 320, height: 640 },
]) {
  test.describe(`stickies at ${size.width} px`, () => {
    test.use({ viewport: size, hasTouch: true, isMobile: true });

    test.beforeEach(async ({ page }) => {
      await stampsOff(page);
      await page.addInitScript(() => {
        (window as unknown as { __postapadE2E: boolean }).__postapadE2E = true;
      });
      await page.goto("/");
      await page.waitForFunction(() => "__postapadTest" in globalThis);
      for (const title of ["Alpha", "Beta", "Gamma"]) {
        await page.getByTestId("new-note").click();
        const ids = await hook(page, (h) => h.ids());
        const id = ids[ids.length - 1]!;
        await hook(page, (h, a) => h.setBody(a[0]!, a[1]!), [id, `${title}\n- [ ] first\n- [x] second\n`]);
        if (title !== "Gamma") await hook(page, (h, a) => h.pin(a[0]!, true), [id]);
      }
    });

    test("wall shows pinned notes in two columns without sideways scroll", async ({ page }) => {
      const frame = await openStickies(page);
      const cards = frame.getByTestId("sticky");
      await expect(cards).toHaveCount(2);
      await expect(cards.first()).toContainText("first");
      const boxes = await cards.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
      expect(boxes[0]!.top).toBeCloseTo(boxes[1]!.top, 0); // same row: two columns
      for (const b of boxes) {
        expect(b.left).toBeGreaterThanOrEqual(0);
        expect(b.right).toBeLessThanOrEqual(size.width);
        expect(b.height).toBeGreaterThanOrEqual(44);
      }
      const scrollW = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollW).toBeLessThanOrEqual(size.width);
    });

    test("tap opens the note in the app", async ({ page }) => {
      const frame = await openStickies(page);
      await frame.getByTestId("sticky").first().tap();
      await expect(page.getByTestId("editor")).toBeVisible();
    });

    test("long press opens the sheet: colour, then unpin removes the sticky", async ({ page }) => {
      const frame = await openStickies(page);
      const first = frame.getByTestId("sticky").first();
      const box = (await first.boundingBox())!;
      // A held touch: no touch-hold helper in Playwright, so dispatch the contextmenu a phone browser sends.
      await first.dispatchEvent("contextmenu", { clientX: box.x + 10, clientY: box.y + 10 });
      const sheet = frame.getByTestId("sheet");
      await expect(sheet).toBeVisible();
      const sheetBox = (await sheet.boundingBox())!;
      expect(sheetBox.y + sheetBox.height).toBeLessThanOrEqual(size.height + 1); // inside the viewport

      await frame.getByTestId("act-color").tap();
      await frame.getByTestId("color-blue").tap();
      await expect(first).toHaveAttribute("data-color", "blue");

      await frame.getByTestId("act-pin").tap();
      await expect(frame.getByTestId("sticky")).toHaveCount(1);
      await expect(frame.getByTestId("sheet")).toHaveCount(0);
    });

    test("filter shows all notes and the wall can be reordered", async ({ page }) => {
      const frame = await openStickies(page);
      await frame.getByTestId("filter").selectOption("all");
      await expect(frame.getByTestId("sticky")).toHaveCount(3);
      const firstId = await frame.getByTestId("sticky").first().getAttribute("data-note");
      const second = frame.getByTestId("sticky").nth(1);
      const secondId = await second.getAttribute("data-note");
      await second.dispatchEvent("contextmenu");
      await frame.getByTestId("act-earlier").tap();
      await frame.getByTestId("act-close").tap();
      await expect(frame.getByTestId("sticky").first()).toHaveAttribute("data-note", secondId!);
      expect(secondId).not.toBe(firstId);
    });
  });
}
