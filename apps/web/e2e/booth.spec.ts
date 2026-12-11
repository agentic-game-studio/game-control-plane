import { expect, test } from "@playwright/test";
import type { BoothState } from "@game-studio/types";

test("the paired arena keeps the current visitor's game until the next publication succeeds", async ({ context, page }) => {
  const first = { runId: "run-first", url: "https://first.example.test", qrDataUrl: "data:image/png;base64,AA==" };
  const second = { ...first, runId: "run-second", url: "https://second.example.test" };
  let booth: BoothState = { active: first, phase: "ready", demo: false, failureFrames: {}, attempts: [] };
  let submissions = 0;
  await context.route("**/api/factory/booth", route => route.fulfill({ json: { success: true, data: booth } }));
  await context.route("**/api/factory/booth/runs", async route => {
    expect(route.request().postDataJSON()).toMatchObject({ share: true, injectDemoBug: false });
    submissions++;
    booth = { ...booth, phase: "building" };
    await route.fulfill({ status: 202, json: { success: true, data: booth } });
  });
  await context.route("https://*.example.test/**", route => route.fulfill({
    contentType: "text/html", body: "<title>Verified visitor game</title><canvas></canvas>",
  }));

  await page.goto("/booth");
  const arena = await context.newPage();
  await arena.goto("/arena");
  const game = arena.locator("iframe");
  await expect(game).toHaveAttribute("src", first.url);
  const original = await game.elementHandle();
  const start = page.getByRole("button", { name: "Build and share my game" });
  await start.click();
  await expect(start).toBeDisabled();
  expect(submissions).toBe(1);

  booth = { ...booth, phase: "failed", error: "Publication failed for this visitor." };
  await expect(page.getByText("Publication failed for this visitor.", { exact: false })).toBeVisible();
  await expect(game).toHaveAttribute("src", first.url);
  expect(await original!.evaluate(element => element.isConnected)).toBe(true);

  await start.click();
  await expect(start).toBeDisabled();
  booth = { ...booth, phase: "ready", active: second };
  await expect(game).toHaveAttribute("src", second.url);
  await arena.reload();
  await expect(game).toHaveAttribute("src", second.url);
  expect(submissions).toBe(2);
});
