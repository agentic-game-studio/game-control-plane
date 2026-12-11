import { defineConfig } from "@playwright/test";
import path from "path";
import { workspaceDir } from "./e2e/workspace";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  retries: 0,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: "http://localhost:3000",
    headless: true,
    viewport: { width: 1280, height: 720 },
    actionTimeout: 10_000,
  },
  // 16-C-ci-e2e-missing-api: e2e tests call http://localhost:3001/api/*
  // for setup/teardown (create projects, delete chat sessions, etc.).
  // The previous config only started the Next.js dev server — every
  // spec that hit the API silently got ECONNREFUSED and the suite
  // would fail at the first request. Two webServer entries start
  // both processes in parallel before tests run; Playwright waits
  // for both ports to be reachable.
  //
  // The API env vars match what the e2e CI step sets on the runner
  // (see .github/workflows/ci.yml). Locally, developers can set
  // these in their shell or .env. The auth secret defaults to the
  // dev value baked into the API config when E2E_API_KEY is unset.
  webServer: [
    {
      command: "pnpm exec next dev",
      port: 3000,
      reuseExistingServer: true,
      timeout: 30_000,
      cwd: path.resolve(__dirname),
    },
    {
      command: "pnpm --filter @game-studio/api dev",
      port: 3001,
      reuseExistingServer: true,
      timeout: 30_000,
      cwd: path.resolve(__dirname, "../.."),
      env: {
        ENABLE_TEST_ENDPOINTS: "true",
        E2E_API_KEY: process.env.E2E_API_KEY || "e2e-test-only-not-a-secret",
        API_PORT: "3001",
        WORKSPACE_DIR: workspaceDir,
        // The full pipeline e2e suite issues >10 POST /api/pipeline/start calls
        // within 60s (each spec starts a run; /make-game + the collision test add
        // more). The production default rate limit is 10/min/IP (config.ts) — the
        // suite trips it and later /start calls 429. Raise the limit for the TEST
        // server only; production keeps the 10/min default. Legitimate because the
        // test server is single-user on localhost.
        RATE_LIMIT_REQUESTS: "120",
      },
    },
  ],
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium" },
    },
  ],
});
