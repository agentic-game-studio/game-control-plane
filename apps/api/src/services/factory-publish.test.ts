import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { exportVerifiedWeb } from "./factory-web-export.js";
import { publishFactoryRun, readFactoryPublication } from "./factory-publish.js";

vi.mock("./factory-web-export.js", () => ({ exportVerifiedWeb: vi.fn() }));

const files = {
  "/": "const GODOT_THREADS_ENABLED = false;",
  "/index.js": "game loader",
  "/index.pck": "verified game",
  "/index.wasm": "runtime payload",
};

async function writeSite(_: string, site: string) {
  await mkdir(site);
  await Promise.all(Object.entries(files).map(([url, body]) => {
    if (url === "/index.wasm") return writeFile(path.join(site, "index.wasm.gz"), gzipSync(body));
    return writeFile(path.join(site, url === "/" ? "index.html" : url.slice(1)), body);
  }));
}

function hostedFile(url: string) {
  const pathname = new URL(url).pathname as keyof typeof files;
  const contentTypes = {
    "/": "text/html; charset=utf-8",
    "/index.js": "application/javascript",
    "/index.pck": "application/octet-stream",
    "/index.wasm": "application/wasm",
  };
  return new Response(files[pathname], { headers: { "content-type": contentTypes[pathname] } });
}

const dirs: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

it("publishes once for concurrent requests and waits for the matching runtime before returning a QR", async () => {
  const run = await mkdtemp(path.join(tmpdir(), "factory-publish-test-"));
  dirs.push(run);
  const cli = path.join(run, "wrangler");
  const url = "https://1234abcd.factory-test.pages.dev";
  await writeFile(cli, `#!/bin/sh\necho 'Deployment complete: ${url}'\n`, { mode: 0o700 });
  vi.stubEnv("CLOUDFLARE_PAGES_PROJECT", "factory-test");
  vi.stubEnv("WRANGLER_BIN", cli);
  vi.mocked(exportVerifiedWeb).mockImplementation(writeSite);
  let staleRuntime = true;
  const fetchAsset = vi.fn(async (url: string) => {
    if (url.endsWith("index.wasm") && staleRuntime) {
      staleRuntime = false;
      return new Response("truncated", { headers: { "content-type": "application/wasm" } });
    }
    return hostedFile(url);
  });
  vi.stubGlobal("fetch", fetchAsset);
  expect(await readFactoryPublication(run)).toBeUndefined();

  const [first, second] = await Promise.all([publishFactoryRun(run, "godot"), publishFactoryRun(run, "godot")]);
  expect(first.url).toBe(url);
  expect(first.qrDataUrl).toMatch(/^data:image\/png;base64,iVBOR/);
  expect(second).toEqual(first);
  expect(await publishFactoryRun(run, "godot")).toEqual(first);
  expect(await readFactoryPublication(run)).toEqual(first);
  expect(await readFile(path.join(run, "1234abcd-web", "index.pck"), "utf8")).toBe("verified game");
  expect(exportVerifiedWeb).toHaveBeenCalledTimes(1);
  expect(fetchAsset.mock.calls.filter(([url]) => url.endsWith("index.wasm"))).toHaveLength(2);
  expect(fetchAsset.mock.calls.some(([url]) => url.endsWith("index.js"))).toBe(true);
});

it("resumes an accepted deployment after interrupted local archival without deploying again", async () => {
  const run = await mkdtemp(path.join(tmpdir(), "factory-publish-retry-"));
  dirs.push(run);
  const cli = path.join(run, "wrangler");
  const url = "https://1234abcd.factory-test.pages.dev";
  await writeFile(cli, `#!/bin/sh\necho called >> "$0.calls"\necho '${url}'\n`, { mode: 0o700 });
  vi.stubEnv("CLOUDFLARE_PAGES_PROJECT", "factory-test");
  vi.stubEnv("WRANGLER_BIN", cli);
  vi.mocked(exportVerifiedWeb).mockImplementation(writeSite);
  const archive = path.join(run, "1234abcd-web");
  await writeFile(archive, "blocks archival");
  await expect(publishFactoryRun(run, "godot")).rejects.toThrow();
  expect(await readFactoryPublication(run)).toBeUndefined();
  const receipt = JSON.parse(await readFile(path.join(run, "pages-deployment.json"), "utf8"));
  expect(receipt).toMatchObject({ url, verified: false });
  expect(await readFile(path.join(run, receipt.stagedSite, "index.pck"), "utf8")).toBe("verified game");
  await rm(archive);
  vi.stubGlobal("fetch", hostedFile);
  expect((await publishFactoryRun(run, "godot")).url).toBe(url);
  expect(await readFile(path.join(archive, "index.pck"), "utf8")).toBe("verified game");
  expect(await readFile(cli + ".calls", "utf8")).toBe("called\n");
  expect(exportVerifiedWeb).toHaveBeenCalledTimes(1);
});

it("waits for a navigable page and executable loader before issuing the QR", async () => {
  const run = await mkdtemp(path.join(tmpdir(), "factory-publish-mime-"));
  dirs.push(run);
  const cli = path.join(run, "wrangler");
  const url = "https://abc123ef.factory-test.pages.dev";
  await writeFile(cli, `#!/bin/sh\necho '${url}'\n`, { mode: 0o700 });
  vi.stubEnv("CLOUDFLARE_PAGES_PROJECT", "factory-test");
  vi.stubEnv("WRANGLER_BIN", cli);
  vi.mocked(exportVerifiedWeb).mockImplementation(writeSite);
  const pageHeaders: Record<string, string>[] = [
    { "content-type": "text/plain" },
    { "content-type": "text/html", "content-disposition": "attachment; filename=index.html" },
  ];
  let pageRequests = 0;
  let scriptRequests = 0;
  let wasmRequests = 0;
  vi.stubGlobal("fetch", async (address: string) => {
    const resource = new URL(address).pathname;
    if (resource === "/") {
      const headers = pageHeaders[pageRequests++];
      if (headers) return new Response(files["/"], { headers });
    }
    if (resource === "/index.js" && ++scriptRequests === 1) {
      return new Response(files["/index.js"], { headers: { "content-type": "text/plain", "x-content-type-options": "nosniff" } });
    }
    if (resource === "/index.wasm" && ++wasmRequests === 1) {
      return new Response(files[resource], { headers: { "content-type": "application/wasm; charset=utf-8" } });
    }
    return hostedFile(address);
  });

  expect((await publishFactoryRun(run, "godot")).url).toBe(url);
  expect(pageRequests).toBe(3);
  expect(scriptRequests).toBe(2);
  expect(wasmRequests).toBe(2);
  expect((await readFactoryPublication(run))?.url).toBe(url);
}, 12_000);
