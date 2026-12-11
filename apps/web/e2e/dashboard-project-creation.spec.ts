import { test, expect, type Locator } from "@playwright/test";
import fs from "fs";
import path from "path";
import { workspaceDir } from "./workspace";

/**
 * E2E tests for dashboard project creation with workspace path support.
 * Tests absolute path input, relative path input, path validation, and error cases.
 * Requires backend (port 3001) and frontend (port 3000) running.
 */

// Pulled from env so CI / dev can pass `E2E_API_KEY=...` without editing.
// The fallback is the same placeholder the auth middleware uses for the
// default `.env.example` — it satisfies the type check but a running API
// configured with a real secret will reject the request, which is the
// desired behavior (the test should be re-run with the right env).
const API_KEY = process.env.E2E_API_KEY ?? "e2e-test-only-not-a-secret";
const BASE_URL = "http://localhost:3001";

interface ApiResponse<T> {
  success: boolean;
  data: T;
}

interface Project {
  id: string;
  name: string;
  workspacePath: string | null;
  engine: string | null;
  workflow?: "playable-factory";
  latestFactoryRunId?: string;
}

// The PNG encodes the fixture URL and is served inline just like a published run's QR.
const publishedGame = {
  url: "https://factory-test.pages.dev/",
  qrDataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACUAAAAlAQMAAAD/ULJAAAAABlBMVEX///8AAABVwtN+AAAACXBIWXMAAAsSAAALEgHS3X78AAAAuklEQVQImWNgwAH4n83e38DAodSk0MDAvVJDr4GBe03POhD787oGBg79GoUGBv5Xq/Y3MDDwBDYwMHA/NLVjYGC+N7uigYEhiUGDgYHDe8VeBgauLzzTGBh45Ap3NDDw6f27xsDA7n4xk4GBQ3lbGwMDv+D8XQ0MXG9afjEwcLZodTIwcGe3/G5gYOD/1N/AwP+och0DA4eOd0cDA/c6lV8gNxxyY2DgXmNYDzJh5VIGBv5XslK4/MAAAD1QNHxyhkkHAAAAAElFTkSuQmCC",
};

async function expectSharingLinks(section: Locator) {
  await expect(section.getByRole("link", { name: "Open playable game" })).toHaveAttribute("href", publishedGame.url);
  const qr = section.getByRole("img", { name: "Scan to play this game on your phone" });
  await expect(qr).toBeVisible();
  await expect(qr).toHaveAttribute("src", publishedGame.qrDataUrl);
  await expect(qr).toHaveJSProperty("naturalWidth", 37);
  await expect(section.getByRole("link", { name: "Download QR code" })).toHaveAttribute("href", publishedGame.qrDataUrl);
  await expect(section.getByRole("button", { name: "Publish game to Cloudflare" })).toHaveCount(0);
}

const createdProjectIds: string[] = [];

async function cleanupProjects(request: import("@playwright/test").APIRequestContext) {
  try {
    for (const id of createdProjectIds) {
      await request.delete(`${BASE_URL}/api/dashboard/projects/${id}`, {
        headers: { "x-api-key": API_KEY },
      });
    }
  } catch {
    // Ignore cleanup errors
  }
  createdProjectIds.length = 0;
}

// ─── API-level tests (no browser needed) ───

test.describe("API: Path Validation", () => {
  test("returns valid for existing directory", async ({ request }) => {
    const resp = await request.post(`${BASE_URL}/api/dashboard/validate-path`, {
      headers: { "x-api-key": API_KEY },
      data: { path: workspaceDir },
    });
    expect(resp.ok()).toBe(true);
    const result = await resp.json();
    expect(result.success).toBe(true);
    expect(result.data.valid).toBe(true);
    expect(result.data.exists).toBe(true);
    expect(result.data.isDirectory).toBe(true);
    expect(result.data.resolved).toBe(workspaceDir);
  });

  test("returns invalid for non-existent directory", async ({ request }) => {
    const resp = await request.post(`${BASE_URL}/api/dashboard/validate-path`, {
      headers: { "x-api-key": API_KEY },
      data: { path: "/absolutely/does/not/exist" },
    });
    expect(resp.ok()).toBe(true);
    const result = await resp.json();
    expect(result.success).toBe(true);
    expect(result.data.valid).toBe(false);
    expect(result.data.exists).toBe(false);
  });

  test("returns invalid for path traversal", async ({ request }) => {
    const resp = await request.post(`${BASE_URL}/api/dashboard/validate-path`, {
      headers: { "x-api-key": API_KEY },
      data: { path: "../../etc/passwd" },
    });
    expect(resp.ok()).toBe(true);
    const result = await resp.json();
    expect(result.success).toBe(true);
    expect(result.data.valid).toBe(false);
  });

  test("returns error for missing path", async ({ request }) => {
    const resp = await request.post(`${BASE_URL}/api/dashboard/validate-path`, {
      headers: { "x-api-key": API_KEY },
      data: {},
    });
    expect(resp.status()).toBe(400);
  });
});

test.describe("API: Project Creation Validation", () => {
  test.afterEach(async ({ request }) => {
    await cleanupProjects(request);
  });

  test("blocks path traversal in workspacePath", async ({ request }) => {
    const response = await request.post(`${BASE_URL}/api/dashboard/projects`, {
      headers: { "x-api-key": API_KEY },
      data: { name: "Traversal Project", workspacePath: "../../etc" },
    });
    expect(response.ok()).toBe(false);
    expect(response.status()).toBe(400);
    const result = await response.json();
    expect(result.error).toContain("traversal");
  });

  test("blocks non-existent absolute path", async ({ request }) => {
    const response = await request.post(`${BASE_URL}/api/dashboard/projects`, {
      headers: { "x-api-key": API_KEY },
      data: { name: "Bad Path", workspacePath: "/this/directory/does/not/exist" },
    });
    expect(response.ok()).toBe(false);
    expect(response.status()).toBe(400);
    const result = await response.json();
    expect(result.error).toContain("does not exist");
  });

  test("allows relative path without existence check", async ({ request }) => {
    const response = await request.post(`${BASE_URL}/api/dashboard/projects`, {
      headers: { "x-api-key": API_KEY },
      data: { name: "Future Project", workspacePath: "future-game-dir" },
    });
    expect(response.ok()).toBe(true);
    const result: ApiResponse<Project> = await response.json();
    expect(result.success).toBe(true);
    expect(result.data.workspacePath).toBe("future-game-dir");
    createdProjectIds.push(result.data.id);
  });

  test("keeps same-name factory runs independent from each other and manual projects", async ({ request }) => {
    const name = `Shared name ${Date.now()}`;
    const ids = new Set<string>();
    for (const workflow of [undefined, "playable-factory", "playable-factory"]) {
      const response = await request.post(`${BASE_URL}/api/dashboard/projects`, {
        headers: { "x-api-key": API_KEY },
        data: { name, workflow, latestFactoryRunId: "client-supplied" },
      });
      expect(response.ok()).toBe(true);
      const { data }: ApiResponse<Project> = await response.json();
      createdProjectIds.push(data.id);
      ids.add(data.id);
      expect(data.workspacePath).toBeNull();
      expect(data.workflow).toBe(workflow);
      expect(data.latestFactoryRunId).toBeUndefined();
    }
    expect(ids.size).toBe(3);
  });

  test("allows project without workspace path", async ({ request }) => {
    const response = await request.post(`${BASE_URL}/api/dashboard/projects`, {
      headers: { "x-api-key": API_KEY },
      data: { name: "No Workspace Project" },
    });
    expect(response.ok()).toBe(true);
    const result: ApiResponse<Project> = await response.json();
    expect(result.success).toBe(true);
    expect(result.data.workspacePath).toBeNull();
    createdProjectIds.push(result.data.id);
  });

  test("creates project with valid absolute workspace path", async ({ request }) => {
    const tmpDir = fs.mkdtempSync(path.join(workspaceDir, "e2e-abs-"));
    try {
      const response = await request.post(`${BASE_URL}/api/dashboard/projects`, {
        headers: { "x-api-key": API_KEY },
        data: { name: "Abs Path Project", workspacePath: tmpDir },
      });
      expect(response.ok()).toBe(true);
      const result: ApiResponse<Project> = await response.json();
      expect(result.success).toBe(true);
      expect(result.data.workspacePath).toBe(tmpDir);
      createdProjectIds.push(result.data.id);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

// ─── UI tests ───

test.describe("UI: Dashboard Project Creation", () => {
  test.afterEach(async ({ request }) => {
    await cleanupProjects(request);
  });

  test.beforeEach(async ({ page }) => {
    await page.goto("/dashboard");
    // Wait for dashboard to fully load
    await page.waitForSelector("text=ACTIVE_DIRECTORIES", { timeout: 15_000 });
  });

  test("restores repair frames and switches downloads when another build finishes", async ({ page, request }) => {
    test.skip(!process.env.GODOT_BIN, "Set GODOT_BIN to run the native compiler in this browser test.");
    await page.getByRole("button", { name: /NEW_PROJ/ }).click();
    const dialog = page.getByRole("dialog", { name: "Playable Factory" });
    await dialog.getByLabel("Project name").fill(`Repair evidence ${Date.now()}`);
    await dialog.getByRole("checkbox").check();
    const finished = page.waitForResponse(response =>
      response.request().method() === "POST" && response.url().endsWith("/api/factory/runs"));
    await dialog.getByRole("button", { name: "Build and verify" }).click();
    const response = await finished;
    createdProjectIds.push(response.request().postDataJSON().projectId);
    expect(response.status()).toBe(201);
    const { data: run } = await response.json();
    const png = fs.readFileSync(path.join(workspaceDir, "playable-factory", run.projectId, run.runId,
      "attempt-1", "qa_failure_frame.png"));
    const frame = page.getByRole("region", { name: "Factory run result" }).getByAltText("Failure frame from attempt 1");
    const expected = "data:image/png;base64," + png.toString("base64");
    const repair = page.getByAltText("After repair of attempt 1");
    const repairedPng = fs.readFileSync(path.join(workspaceDir, "playable-factory", run.projectId, run.runId,
      "attempt-1", "qa_repair_frame.png"));
    const expectedRepair = "data:image/png;base64," + repairedPng.toString("base64");
    expect(expectedRepair).not.toBe(expected);
    await expect(frame).toHaveAttribute("src", expected);
    await expect(repair).toHaveAttribute("src", expectedRepair);
    await expect(dialog.getByText("Attempt 2 · Passed")).toBeVisible();
    await dialog.getByRole("button", { name: "Done" }).click();
    await page.reload();
    await expect(frame).toHaveAttribute("src", expected);
    await expect(repair).toHaveAttribute("src", expectedRepair);

    const response2 = await request.post(`${BASE_URL}/api/factory/runs`, {
      headers: { "x-api-key": API_KEY },
      data: { projectId: run.projectId, template: "endless_runner" },
    });
    expect(response2.status()).toBe(201);
    const { data: nextRun } = await response2.json();
    const evidence = page.getByRole("region", { name: "Factory run result" });
    await expect(evidence.getByText(nextRun.projectPath, { exact: true })).toBeVisible();
    await expect(repair).toHaveCount(0);
    const download = page.waitForResponse(`**/runs/${run.projectId}/${nextRun.runId}/downloads/godot`);
    await evidence.getByRole("button", { name: "Download editable Godot project ZIP" }).click();
    expect((await download).status()).toBe(200);
  });

  for (const verified of [true, false]) {
    test(verified ? "closing during publication preserves progress and delivers the playable link and QR after reload" : "failed factory keeps publishing hidden after close and reload", async ({ page }) => {
      const projectName = `Factory UI ${Date.now()}`;
      let publication: typeof publishedGame | undefined;
      let publishCalls = 0;
      let finishPublish!: () => void;
      const publicationGate = new Promise<void>(resolve => { finishPublish = resolve; });
      const result = {
        runId: "run-1",
        projectId: "",
        passed: verified,
        projectPath: "/workspace/factory-runs/run-1/game",
        attempts: [{
          report: { attempt: 1, passed: false, failureType: "unreachable_goal", telemetrySummary: "Goal was out of reach" },
          ...(verified ? { patch: { description: "Moved the goal into reach" } } : {}),
        }, ...(verified ? [{ report: { attempt: 2, passed: true, telemetrySummary: "Goal reached" } }] : [])],
      };
      await page.route("**/api/factory/runs", async (route) => {
        const body = route.request().postDataJSON();
        expect(body.theme).toBe("space");
        expect(body.injectDemoBug).toBe(true);
        expect(body.characterImage).toBeUndefined();
        expect(body.characterPrompt).toBeUndefined();
        expect(route.request().headers()["x-api-key"]).toBe(API_KEY);
        result.projectId = body.projectId;
        createdProjectIds.push(body.projectId);
        await route.fulfill({ json: { success: true, data: result } });
      });
      await page.route("**/api/factory/runs/*/*/downloads/*", async route => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith("/mraid")) expect(url.searchParams.get("clickUrl")).toBe(publishedGame.url);
        expect(route.request().headers()["x-api-key"]).toBe(API_KEY);
        await route.fulfill({ contentType: "application/zip", body: Buffer.from("test archive") });
      });
      await page.route("**/api/factory/runs/*/*/publish", async (route) => {
        expect(route.request().method()).toBe("POST");
        expect(new URL(route.request().url()).pathname).toBe(`/api/factory/runs/${result.projectId}/${result.runId}/publish`);
        expect(route.request().headers()["x-api-key"]).toBe(API_KEY);
        publishCalls++;
        await publicationGate;
        publication = publishedGame;
        await route.fulfill({ json: { success: true, data: publication } });
      });
      await page.route("**/api/factory/projects/*/latest", (route) =>
        route.fulfill({ json: { success: true, data: result.projectId && route.request().url().includes(result.projectId)
          ? { ...result, publication } : null } })
      );

      await page.getByRole("button", { name: /NEW_PROJ/ }).click();
      const dialog = page.getByRole("dialog", { name: "Playable Factory" });
      await dialog.getByLabel("Project name").fill(projectName);
      await dialog.getByLabel("Theme").selectOption("space");
      await dialog.getByRole("checkbox").check();
      await dialog.getByRole("button", { name: "Build and verify" }).click();
      const heading = verified ? "Verified prototype" : "Prototype failed verification";
      await expect(dialog.getByRole("heading", { name: heading })).toBeVisible();
      await expect(dialog.getByText(result.projectPath)).toBeVisible();
      const publishButton = dialog.getByRole("button", { name: "Publish game to Cloudflare" });
      if (verified) {
        await expect(dialog.getByText(/Moved the goal/)).toBeVisible();
        await dialog.getByLabel("Ad click-through URL").fill(publishedGame.url);
        for (const [format, label] of [["html5", "Download HTML5 ZIP"], ["godot", "Download editable Godot project ZIP"], ["mraid", "Download MRAID ad ZIP"]]) {
          const pending = page.waitForEvent("download");
          await dialog.getByRole("button", { name: label }).click();
          const file = await pending;
          expect(file.suggestedFilename()).toBe(`${result.projectId}-${format}.zip`);
          expect(fs.readFileSync((await file.path())!, "utf8")).toBe("test archive");
        }
        await publishButton.click();
        await expect(dialog.getByRole("button", { name: "Exporting and publishing…" })).toBeDisabled();
        await dialog.getByRole("button", { name: "Done" }).click();
        const evidence = page.getByRole("region", { name: "Factory run result" });
        await expect(evidence.getByRole("button", { name: "Exporting and publishing…" })).toBeDisabled();
        finishPublish();
        await expectSharingLinks(evidence);
        const downloading = page.waitForEvent("download");
        await evidence.getByRole("link", { name: "Download QR code" }).click();
        const download = await downloading;
        expect(download.suggestedFilename()).toBe("play-on-mobile.png");
        const downloadedPath = await download.path();
        expect(fs.readFileSync(downloadedPath!)).toEqual(Buffer.from(publishedGame.qrDataUrl.split(",")[1], "base64"));
      } else {
        await expect(dialog.getByRole("button", { name: /Download .*ZIP/ })).toHaveCount(0);
        await expect(publishButton).toHaveCount(0);
        await expect(dialog.getByRole("link", { name: "Download QR code" })).toHaveCount(0);
      }
      if (!verified) await dialog.getByRole("button", { name: "Done" }).click();
      const latest = page.getByRole("region", { name: "Factory run result" });
      for (const reload of [false, true]) {
        if (reload) await page.reload();
        await expect(latest.getByRole("heading", { name: heading })).toBeVisible();
        if (verified) await expectSharingLinks(latest);
        else {
          await expect(latest.getByRole("button", { name: "Publish game to Cloudflare" })).toHaveCount(0);
          await expect(latest.getByRole("link", { name: "Open playable game" })).toHaveCount(0);
        }
      }
      expect(publishCalls).toBe(verified ? 1 : 0);
    });
  }

  for (const character of ["upload", "prompt"]) {
    test(`submits the selected character ${character} input`, async ({ page }) => {
      await page.getByRole("button", { name: /NEW_PROJ/ }).click();
      const dialog = page.getByRole("dialog", { name: "Playable Factory" });
      await dialog.getByLabel("Project name").fill(`Character ${Date.now()}`);
      await dialog.getByLabel("Game template").selectOption("endless_runner");
      const mode = dialog.getByLabel("Player character");
      const submit = dialog.getByRole("button", { name: "Build and verify" });
      await mode.selectOption("prompt");
      await expect(submit).toBeDisabled();
      await dialog.getByLabel("Character description").fill("A fox with a moon helmet");
      if (character === "upload") {
        await mode.selectOption("upload");
        await expect(submit).toBeDisabled();
        const largePng = await page.evaluate(() => {
          const canvas = document.createElement("canvas");
          canvas.width = 1200;
          canvas.height = 900;
          const ctx = canvas.getContext("2d")!;
          const pixels = ctx.createImageData(1200, 900);
          for (let start = 0; start < pixels.data.length; start += 65536) {
            crypto.getRandomValues(pixels.data.subarray(start, start + 65536));
          }
          ctx.putImageData(pixels, 0, 0);
          return canvas.toDataURL("image/png").split(",")[1];
        });
        const buffer = Buffer.from(largePng, "base64");
        expect(buffer.length).toBeGreaterThan(3 * 1024 * 1024);
        await dialog.getByLabel(/Character image/).setInputFiles({ name: "photo.png", mimeType: "image/png", buffer });
      }
      const requestPromise = page.waitForRequest("**/api/factory/runs");
      await page.route("**/api/factory/runs", (route) => route.fulfill({ status: 503, json: { error: "Test provider offline" } }));
      await submit.click();
      const body = (await requestPromise).postDataJSON();
      createdProjectIds.push(body.projectId);
      expect(body.template).toBe("endless_runner");
      if (character === "upload") {
        expect(body.characterPrompt).toBeUndefined();
        expect(body.characterImage).not.toContain("data:");
        const png = Buffer.from(body.characterImage, "base64");
        expect(png.length).toBeLessThanOrEqual(3 * 1024 * 1024);
        expect(png.readUInt32BE(16)).toBe(768);
        expect(png.readUInt32BE(20)).toBe(576);
      } else {
        expect(body.characterImage).toBeUndefined();
        expect(body.characterPrompt).toBe("A fox with a moon helmet");
      }
      await expect(dialog.getByRole("alert")).toContainText("Test provider offline");
    });
  }

  test("can create a project with relative workspace path via UI", async ({ page, request }) => {
    // Click + NEW_PROJ button to open modal
    await page.click('button:has-text("NEW_PROJ")');
    await page.getByRole("button", { name: "Set up a workspace manually" }).click();
    await expect(page.getByRole("heading", { name: "NEW PROJECT", exact: true })).toBeVisible();

    // Fill in project details
    const projectName = `E2E Relative ${Date.now()}`;
    await page.fill('input[placeholder="Enter project name..."]', projectName);
    await page.fill('input[placeholder*="my-game"]', "e2e-test-project");

    // Submit the modal form (CREATE button is inside the modal overlay)
    await page.locator('.fixed.z-50 button:has-text("CREATE")').click();

    // Modal should close and project should appear
    await expect(page.getByText(projectName).first()).toBeVisible({ timeout: 10_000 });

    // Verify via API
    const listResp = await request.get(`${BASE_URL}/api/dashboard/projects`, {
      headers: { "x-api-key": API_KEY },
    });
    const result: ApiResponse<Project[]> = await listResp.json();
    const created = result.data.find((p) => p.name === projectName);
    expect(created).toBeDefined();
    if (created) {
      expect(created.workspacePath).toBe("e2e-test-project");
      createdProjectIds.push(created.id);
    }
  });

  test("can create a project with absolute workspace path via UI", async ({ page, request }) => {
    const tmpDir = fs.mkdtempSync(path.join(workspaceDir, "e2e-ui-abs-"));

    try {
      // Click + NEW_PROJ button
      await page.click('button:has-text("NEW_PROJ")');
      await page.getByRole("button", { name: "Set up a workspace manually" }).click();
      await expect(page.getByRole("heading", { name: "NEW PROJECT", exact: true })).toBeVisible();

      const projectName = `E2E Absolute ${Date.now()}`;
      await page.fill('input[placeholder="Enter project name..."]', projectName);
      await page.fill('input[placeholder*="my-game"]', tmpDir);

      // Click CHECK to validate the path
      await page.click('button:has-text("CHECK")');

      await expect(page.locator(".fixed.z-50").getByText(tmpDir, { exact: true })).toBeVisible();

      // Submit
      await page.locator('.fixed.z-50 button:has-text("CREATE")').click();

      // Project should appear in grid
      await expect(page.getByText(projectName).first()).toBeVisible({ timeout: 10_000 });

      // Verify via API
      const listResp = await request.get(`${BASE_URL}/api/dashboard/projects`, {
        headers: { "x-api-key": API_KEY },
      });
      const result: ApiResponse<Project[]> = await listResp.json();
      const created = result.data.find((p) => p.name === projectName);
      expect(created).toBeDefined();
      if (created) {
        expect(created.workspacePath).toBe(tmpDir);
        createdProjectIds.push(created.id);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("shows red validation for non-existent absolute path", async ({ page }) => {
    // Click + NEW_PROJ button
    await page.click('button:has-text("NEW_PROJ")');
    await page.getByRole("button", { name: "Set up a workspace manually" }).click();
    await expect(page.getByRole("heading", { name: "NEW PROJECT", exact: true })).toBeVisible();

    // Fill in a non-existent absolute path
    await page.fill('input[placeholder="Enter project name..."]', "Bad Path");
    await page.fill('input[placeholder*="my-game"]', "/nonexistent/path/that/does/not/exist");

    // Click CHECK to validate
    await page.click('button:has-text("CHECK")');

    // Should show red cancel icon
    await expect(page.locator(".fixed.z-50").getByText("cancel", { exact: true })).toBeVisible({ timeout: 5_000 });
  });
});
