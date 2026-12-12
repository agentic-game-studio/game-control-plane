import { crc32 } from "node:zlib";
import { expect, test } from "@playwright/test";
import type { BoothState } from "@game-studio/types";

test("the paired arena keeps the current visitor's game until the next publication succeeds", async ({ context, page }) => {
  const first = { runId: "run-first", url: "https://first.example.test", qrDataUrl: "data:image/png;base64,AA==" };
  const second = { runId: "run-second", url: "https://second.example.test", qrDataUrl: "data:image/png;base64,AQ==" };
  let booth: BoothState = { active: first, phase: "ready", demo: false, failureFrames: {}, attempts: [] };
  let submissions = 0;
  await context.route("**/api/factory/booth", route => route.fulfill({ json: { success: true, data: booth } }));
  await context.route("**/api/factory/booth/runs", async route => {
    expect(route.request().postDataJSON()).toMatchObject({ share: true, injectDemoBug: false, template: "platformer_2d" });
    submissions++;
    booth = { ...booth, phase: "building", requestId: route.request().postDataJSON().requestId };
    await route.fulfill({ status: 202, json: { success: true, data: booth } });
  });
  let retries = 0;
  await context.route("**/api/factory/booth/retry", async route => {
    expect(route.request().postDataJSON()).toEqual({ runId: second.runId });
    retries++;
    booth = { ...booth, phase: "publishing", error: undefined };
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

  booth = { ...booth, phase: "failed", pendingRunId: second.runId, error: "Publication failed for this visitor." };
  await expect(page.getByText("Publication failed for this visitor.", { exact: false })).toBeVisible();
  await expect(game).toHaveAttribute("src", first.url);
  expect(await original!.evaluate(element => element.isConnected)).toBe(true);

  await expect(page.getByAltText("Scan to play this game")).toHaveCount(0);
  await page.reload();
  const operator = await context.newPage();
  await operator.goto("/booth");
  await operator.getByRole("region", { name: "Shared booth build" }).getByRole("button", { name: "Retry publishing this booth game" }).click();
  await expect(start).toBeDisabled();
  expect(await original!.evaluate(element => element.isConnected)).toBe(true);
  expect(booth.requestId).toBeTruthy();
  booth = { ...booth, phase: "ready", pendingRunId: undefined, active: { ...second, requestId: booth.requestId } };
  const takeaway = page.getByRole("link", { name: "Open playable game" });
  await expect(takeaway).toHaveAttribute("href", second.url);
  await expect(operator.getByText("Verified playable · ready to play")).toBeVisible();
  await expect(operator.getByAltText("Scan to play this game")).toHaveCount(0);
  await expect(page.getByAltText("Scan to play this game")).toHaveAttribute("src", second.qrDataUrl);
  await expect(game).toHaveAttribute("src", second.url);
  await arena.reload();
  await expect(game).toHaveAttribute("src", second.url);
  await expect(arena.getByAltText("Scan to play the game on this screen")).toHaveAttribute("src", second.qrDataUrl);
  booth = { ...booth, active: first, requestId: undefined };
  await page.reload();
  await expect(takeaway).toHaveAttribute("href", second.url);
  await expect(game).toHaveAttribute("src", first.url);
  expect(submissions).toBe(1);
  expect(retries).toBe(1);
});

test("a rejected visitor never receives another visitor's takeaway after polling or refresh", async ({ context, page }) => {
  const publication = { runId: "run-winner", url: "https://winner.example.test", qrDataUrl: "data:image/png;base64,AQ==" };
  let booth: BoothState = { active: null, phase: "idle", demo: false, failureFrames: {}, attempts: [] };
  await context.route("**/api/factory/booth", route => route.fulfill({ json: { success: true, data: booth } }));
  await context.route("**/api/factory/booth/publications/*", route => route.fulfill({ json: { success: true, data: null } }));
  await context.route("**/api/factory/booth/runs", route => {
    booth = { ...booth, phase: "ready", active: publication };
    return route.fulfill({ status: 409, json: { success: false, error: "Another visitor started first." } });
  });
  await page.goto("/booth");
  await page.getByRole("button", { name: "Build and share my game" }).click();
  await expect(page.getByText("Another visitor started first.", { exact: true })).toBeVisible();
  for (const refresh of [false, true]) {
    if (refresh) await page.reload();
    await expect(page.getByText("Verified playable · ready to play")).toBeVisible();
    await expect(page.getByRole("link", { name: "Open playable game" })).toHaveCount(0);
    await expect(page.getByAltText("Scan to play this game")).toHaveCount(0);
  }
});

test("a lost submission response recovers the accepted visitor's result", async ({ context, page }) => {
  let booth: BoothState = { active: null, phase: "idle", demo: false, failureFrames: {}, attempts: [] };
  let submissions = 0;
  // LAN HTTP stations have getRandomValues but lack the secure-context randomUUID API.
  await page.addInitScript(() => Object.defineProperty(crypto, "randomUUID", { value: undefined }));
  await context.route("**/api/factory/booth", route => route.fulfill({ json: { success: true, data: booth } }));
  await context.route("**/api/factory/booth/runs", async route => {
    const { requestId } = route.request().postDataJSON();
    expect(requestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    submissions++;
    booth = { ...booth, phase: "ready", requestId, active: {
      runId: "run-accepted", url: "https://accepted.example.test", qrDataUrl: "data:image/png;base64,AQ==", requestId,
    } };
    await route.abort("connectionreset");
  });
  await page.goto("/booth");
  await page.getByRole("button", { name: "Build and share my game" }).click();
  await expect(page.getByRole("link", { name: "Open playable game" })).toHaveAttribute("href", "https://accepted.example.test");
  await expect(page.locator("form [role=alert]")).toHaveCount(0);
  expect(submissions).toBe(1);
});

test("a returning station recovers a publication it missed while a later game plays", async ({ context, page }) => {
  let booth: BoothState = { active: null, phase: "idle", demo: false, failureFrames: {}, attempts: [] };
  let visitorId = "";
  let lookups = 0;
  const missed = { runId: "run-missed", url: "https://missed.example.test", qrDataUrl: "data:image/png;base64,AQ==" };
  await context.route("**/api/factory/booth", route => route.fulfill({ json: { success: true, data: booth } }));
  await context.route("**/api/factory/booth/runs", route => {
    visitorId = route.request().postDataJSON().requestId;
    booth = { ...booth, requestId: visitorId, phase: "building" };
    return route.fulfill({ status: 202, json: { success: true, data: booth } });
  });
  await context.route("**/api/factory/booth/publications/*", route => {
    expect(new URL(route.request().url()).pathname).toBe(`/api/factory/booth/publications/${visitorId}`);
    lookups++;
    return route.fulfill({ json: { success: true, data: { ...missed, requestId: visitorId } } });
  });
  await page.goto("/booth");
  await page.getByRole("button", { name: "Build and share my game" }).click();
  await expect(page.getByText("Building and testing")).toBeVisible();
  await page.goto("about:blank");
  booth = { ...booth, phase: "ready", requestId: "later", active: {
    runId: "run-later", requestId: "later", url: "https://later.example.test", qrDataUrl: "data:image/png;base64,Ag==",
  } };
  await page.goto("/booth");
  const link = page.getByRole("link", { name: "Open playable game" });
  await expect(link).toHaveAttribute("href", missed.url);
  await expect(page.getByAltText("Scan to play this game")).toHaveAttribute("src", missed.qrDataUrl);
  await page.reload();
  await expect(link).toHaveAttribute("href", missed.url);
  await expect(page.getByText("Verified playable · ready to play")).toBeVisible();
  expect(lookups).toBe(1);
});

test("the booth preserves small artwork on a large canvas and strips PNG metadata", async ({ page }) => {
  const booth: BoothState = { active: null, phase: "idle", demo: false, failureFrames: {}, attempts: [] };
  await page.route("**/api/factory/booth", route => route.fulfill({ json: { success: true, data: booth } }));
  await page.route("**/api/factory/booth/runs", route => route.fulfill({ status: 202, json: { success: true, data: booth } }));
  await page.goto("/booth");
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 2400;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "white";
    context.fillRect(0, 0, 2400, 2400);
    context.fillStyle = "blue";
    context.fillRect(800, 1200, 3, 10);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const png = Buffer.from(base64, "base64");
  const metadata = Buffer.from("tEXtComment\0private-character-metadata");
  const length = Buffer.alloc(4), checksum = Buffer.alloc(4);
  length.writeUInt32BE(metadata.length - 4);
  checksum.writeUInt32BE(crc32(metadata));
  const buffer = Buffer.concat([png.subarray(0, -12), length, metadata, checksum, png.subarray(-12)]);
  await page.getByLabel(/Character photo/).setInputFiles({ name: "logo.png", mimeType: "image/png", buffer });

  const posted = page.waitForRequest("**/api/factory/booth/runs");
  await page.getByRole("button", { name: "Build and share my game" }).click();
  const uploaded = Buffer.from((await posted).postDataJSON().characterImage, "base64");
  expect(uploaded.includes(Buffer.from("private-character-metadata"))).toBe(false);
  expect([uploaded.readUInt32BE(16), uploaded.readUInt32BE(20)]).toEqual([2400, 2400]);
  const pixels = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = "data:image/png;base64," + data;
    await image.decode();
    const context = document.createElement("canvas").getContext("2d")!;
    context.drawImage(image, 799, 1200, 5, 1, 0, 0, 5, 1);
    return Array.from(context.getImageData(0, 0, 5, 1).data);
  }, uploaded.toString("base64"));
  const blue = [0, 0, 255, 255], white = [255, 255, 255, 255];
  expect(pixels).toEqual([...white, ...blue, ...blue, ...blue, ...white]);
});

test("the booth switches from the selfie picker to a runner with a character description", async ({ page }) => {
  const booth: BoothState = { active: null, phase: "idle", demo: false, failureFrames: {}, attempts: [] };
  await page.route("**/api/factory/booth", route => route.fulfill({ json: { success: true, data: booth } }));
  await page.route("**/api/factory/booth/runs", route => route.fulfill({
    status: 202, json: { success: true, data: { ...booth, phase: "building", requestId: route.request().postDataJSON().requestId } },
  }));
  await page.goto("/booth");
  await page.getByLabel("Game template").selectOption("endless_runner");
  const character = page.getByLabel("Player character");
  await character.selectOption("selfie");
  await expect(page.getByLabel(/^Selfie/)).toHaveAttribute("capture", "user");
  await character.selectOption("prompt");
  const start = page.getByRole("button", { name: "Build and share my game" });
  await expect(start).toBeDisabled();
  await page.getByLabel("Character description").fill(" A red fox in a silver flight suit ");
  const posted = page.waitForRequest("**/api/factory/booth/runs");
  await start.click();
  const body = (await posted).postDataJSON();
  expect(body).toMatchObject({ template: "endless_runner", characterPrompt: "A red fox in a silver flight suit" });
  expect(body.characterImage).toBeUndefined();
  await expect(character).toHaveValue("photo");
});

test("an archived publication clears private visitor input after the submission response is lost", async ({ page }) => {
  let booth: BoothState = { active: null, phase: "idle", demo: false, failureFrames: {}, attempts: [] };
  let requestId = "";
  const published = { runId: "run-visitor", url: "https://visitor.example.test", qrDataUrl: "data:image/png;base64,AQ==" };
  await page.route("**/api/factory/booth", route => route.fulfill({ json: { success: true, data: booth } }));
  await page.route("**/api/factory/booth/runs", route => {
    requestId = route.request().postDataJSON().requestId;
    booth = { ...booth, phase: "building", requestId: "another-visitor" };
    return route.abort("connectionreset");
  });
  await page.route("**/api/factory/booth/publications/*", route =>
    route.fulfill({ json: { success: true, data: { ...published, requestId } } }));
  await page.goto("/booth");
  const character = page.getByLabel("Player character");
  await character.selectOption("prompt");
  await page.getByLabel("Character description").fill("A visitor's private character description");
  await page.getByRole("button", { name: "Build and share my game" }).click();
  await expect(page.getByRole("link", { name: "Open playable game" })).toHaveAttribute("href", published.url);
  await expect(character).toHaveValue("photo");
  await expect(page.locator("form [role=alert]")).toHaveCount(0);
});

test("a new visitor's unreadable photo cannot leave the previous visitor's QR on the station", async ({ page }) => {
  let booth: BoothState = { active: null, phase: "idle", demo: false, failureFrames: {}, attempts: [] };
  let starts = 0;
  await page.route("**/api/factory/booth", route => route.fulfill({ json: { success: true, data: booth } }));
  await page.route("**/api/factory/booth/runs", route => {
    starts++;
    const { requestId } = route.request().postDataJSON();
    booth = { ...booth, phase: "ready", requestId, active: { requestId, runId: "run-first",
      url: "https://first.example.test", qrDataUrl: "data:image/png;base64,AQ==" } };
    return route.fulfill({ status: 202, json: { success: true, data: booth } });
  });
  await page.goto("/booth");
  const start = page.getByRole("button", { name: "Build and share my game" });
  const takeaway = page.getByRole("link", { name: "Open playable game" });
  await start.click();
  await expect(takeaway).toHaveAttribute("href", "https://first.example.test");
  await page.getByLabel(/Character photo/).setInputFiles({ name: "broken.jpg", mimeType: "image/jpeg", buffer: Buffer.from("broken") });
  await start.click();
  await expect(page.getByText("Could not read that image. Choose a PNG or JPEG.")).toBeVisible();
  await expect(takeaway).toHaveCount(0);
  await page.reload();
  await expect(start).toBeEnabled();
  await expect(page.getByAltText("Scan to play this game")).toHaveCount(0);
  expect(starts).toBe(1);
});
