import { expect, test } from "@playwright/test";
import path from "node:path";

test.use({ hasTouch: true });

test("an ad interruption releases held directions and discards hidden taps", async ({ page }) => {
  await page.setContent("<body></body>");
  await page.addScriptTag({ path: path.resolve(__dirname, "../../../templates/platformer_2d/web-touch.js") });
  await page.evaluate(() => {
    const game = window as typeof window & {
      studioPlayableAd: { visible: boolean };
      installPlatformerTouch: (callback: (action: string, value: number) => void) => void;
    };
    game.studioPlayableAd = { visible: true };
    game.installPlatformerTouch((action, value) => {
      document.body.dataset[action] = String(value);
    });
  });

  const right = page.getByRole("button", { name: "Move right" });
  const jump = page.getByRole("button", { name: "Jump" });
  const point = async (button: typeof right, id: number) => {
    const box = (await button.boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2, id };
  };
  const moveFinger = await point(right, 1);
  const jumpFinger = await point(jump, 2);
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [moveFinger] });
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [moveFinger, jumpFinger] });
  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-move", "1");
  await expect(body).toHaveAttribute("data-jump", "1");

  await page.evaluate(() => {
    (window as typeof window & { studioPlayableAd: { visible: boolean } }).studioPlayableAd.visible = false;
    window.dispatchEvent(new Event("platformer-ad-hidden"));
    delete document.body.dataset.jump;
  });
  await expect(body).toHaveAttribute("data-move", "0");
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await jump.tap();
  await page.getByRole("button", { name: "Restart" }).press("Enter");
  await expect(body).not.toHaveAttribute("data-jump", "1");
  await expect(body).not.toHaveAttribute("data-restart", "1");

  await page.evaluate(() => {
    (window as typeof window & { studioPlayableAd: { visible: boolean } }).studioPlayableAd.visible = true;
  });
  await jump.tap();
  await expect(body).toHaveAttribute("data-jump", "1");
});
