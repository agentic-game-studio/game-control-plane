import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { exportVerifiedWeb } from "./factory-web-export.js";
import { publishFactoryRun, readFactoryPublication } from "./factory-publish.js";

vi.mock("./factory-web-export.js", () => ({ exportVerifiedWeb: vi.fn() }));

const dirs: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

it("publishes one verified export for concurrent requests and restores its immutable link and QR", async () => {
  const run = await mkdtemp(path.join(tmpdir(), "factory-publish-test-"));
  dirs.push(run);
  const cli = path.join(run, "wrangler");
  const url = "https://1234abcd.factory-test.pages.dev";
  await writeFile(cli, `#!/bin/sh\necho 'Deployment complete: ${url}'\n`, { mode: 0o700 });
  vi.stubEnv("CLOUDFLARE_PAGES_PROJECT", "factory-test");
  vi.stubEnv("WRANGLER_BIN", cli);
  vi.mocked(exportVerifiedWeb).mockImplementation(async (_, site) => {
    await mkdir(site);
    await writeFile(path.join(site, "index.pck"), "verified game");
  });
  const fetchPack = vi.fn(async (url: string) => {
    if (url.endsWith("index.wasm")) return new Response(null, { headers: { "content-type": "application/wasm" } });
    return new Response(url.endsWith("index.pck") ? "verified game" : "const GODOT_THREADS_ENABLED = false;");
  });
  vi.stubGlobal("fetch", fetchPack);
  expect(await readFactoryPublication(run)).toBeUndefined();

  const [first, second] = await Promise.all([publishFactoryRun(run, "godot"), publishFactoryRun(run, "godot")]);
  expect(first.url).toBe(url);
  expect(first.qrDataUrl).toMatch(/^data:image\/png;base64,iVBOR/);
  expect(second).toEqual(first);
  expect(await publishFactoryRun(run, "godot")).toEqual(first);
  expect(await readFactoryPublication(run)).toEqual(first);
  expect(await readFile(path.join(run, "1234abcd-web", "index.pck"), "utf8")).toBe("verified game");
  expect(exportVerifiedWeb).toHaveBeenCalledTimes(1);
  expect(fetchPack).toHaveBeenCalledTimes(3);
});

it("resumes an accepted deployment after interrupted local archival without deploying again", async () => {
  const run = await mkdtemp(path.join(tmpdir(), "factory-publish-retry-"));
  dirs.push(run);
  const cli = path.join(run, "wrangler");
  const url = "https://1234abcd.factory-test.pages.dev";
  await writeFile(cli, `#!/bin/sh\necho called >> "$0.calls"\necho '${url}'\n`, { mode: 0o700 });
  vi.stubEnv("CLOUDFLARE_PAGES_PROJECT", "factory-test");
  vi.stubEnv("WRANGLER_BIN", cli);
  vi.mocked(exportVerifiedWeb).mockImplementation(async (_, site) => {
    await mkdir(site);
    await writeFile(path.join(site, "index.pck"), "verified game");
  });
  const archive = path.join(run, "1234abcd-web");
  await writeFile(archive, "blocks archival");
  await expect(publishFactoryRun(run, "godot")).rejects.toThrow();
  expect(await readFactoryPublication(run)).toBeUndefined();
  const receipt = JSON.parse(await readFile(path.join(run, "pages-deployment.json"), "utf8"));
  expect(receipt).toMatchObject({ url, verified: false });
  expect(await readFile(path.join(run, receipt.stagedSite, "index.pck"), "utf8")).toBe("verified game");
  await rm(archive);
  vi.stubGlobal("fetch", async (url: string) => url.endsWith("index.wasm")
    ? new Response(null, { headers: { "content-type": "application/wasm" } })
    : new Response(url.endsWith("index.pck") ? "verified game" : "const GODOT_THREADS_ENABLED = false;"));
  expect((await publishFactoryRun(run, "godot")).url).toBe(url);
  expect(await readFile(path.join(archive, "index.pck"), "utf8")).toBe("verified game");
  expect(await readFile(cli + ".calls", "utf8")).toBe("called\n");
  expect(exportVerifiedWeb).toHaveBeenCalledTimes(1);
});
