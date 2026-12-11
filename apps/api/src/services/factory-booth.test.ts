import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import express from "express";
import { expect, it, vi } from "vitest";
import type { BoothState, FactoryPublication } from "@game-studio/types";
import { godotExecutable } from "./factory.js";

const publish = vi.hoisted(() => vi.fn());
vi.mock("./factory-publish.js", async importOriginal => ({
  ...await importOriginal<typeof import("./factory-publish.js")>(),
  publishFactoryRun: publish,
}));

const binary = godotExecutable(process.env.GODOT_BIN);
const installed = spawnSync(binary, ["--version"], { encoding: "utf8" }).stdout?.startsWith("4.");

it.skipIf(!process.env.GODOT_BIN && !installed)("serializes booth runs and keeps the last verified publication across failure and restart", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "factory-booth-test-"));
  vi.stubEnv("DATA_DIR", path.join(dir, "data"));
  vi.stubEnv("WORKSPACE_DIR", path.join(dir, "workspace"));
  vi.stubEnv("API_SECRET", "booth-test-api-secret");
  vi.stubEnv("ZAI_API_KEY", "test");
  vi.resetModules();
  const { factoryRouter } = await import("../routes/factory.js");
  const app = express().use(express.json()).use("/api/factory", factoryRouter);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/factory/booth`;
  const start = (body: unknown) => fetch(endpoint + "/runs", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const read = async (): Promise<BoothState> => (await (await fetch(endpoint)).json()).data;
  const publication = { url: "https://1234abcd.booth.pages.dev", qrDataUrl: "data:image/png;base64,dGVzdA==" };
  let finishPublication!: (value: FactoryPublication) => void;
  publish.mockImplementationOnce(() => new Promise(resolve => { finishPublication = resolve; }))
    .mockRejectedValueOnce(new Error("Publish failed"));
  try {
    expect((await read()).phase).toBe("idle");
    expect((await start({ theme: "space", share: false })).status).toBe(400);
    expect((await start({ theme: "space", share: true, url: "https://example.org" })).status).toBe(400);
    expect((await start({ theme: "space", share: true, template: "unknown" })).status).toBe(400);
    expect((await start({ theme: "space", share: true, characterPrompt: "fox", characterImage: "AAAA" })).status).toBe(400);
    const payload = { theme: "space", injectDemoBug: true, share: true };
    const starts = await Promise.all([start(payload), start(payload)]);
    expect(starts.map(r => r.status).sort()).toEqual([202, 409]);
    expect((await starts.find(r => r.status === 202)!.json()).data).toMatchObject({ phase: "building", demo: true, active: null });
    await vi.waitFor(async () => expect((await read()).phase).toBe("publishing"), { timeout: 30000 });
    const repairing = await read();
    expect(repairing.attempts.map(a => a.report.passed)).toEqual([false, true]);
    expect(repairing.attempts[0].patch?.op).toBe("replace");
    expect(repairing.failureFrames["1"]).toMatch(/^data:image\/png;base64,iVBOR/);
    expect(repairing.active).toBeNull();
    expect((await start(payload)).status).toBe(409);
    finishPublication(publication);
    await vi.waitFor(async () => expect((await read()).phase).toBe("ready"));
    const { active } = await read();
    expect(active).toMatchObject(publication);
    const requestId = "b12b2dc1-638a-48db-9814-34563dbff949";
    const second = await start({ theme: "space", injectDemoBug: true, share: true, requestId });
    expect((await second.json()).data).toMatchObject({ phase: "building", demo: true, active });
    await vi.waitFor(async () => expect((await read()).phase).toBe("failed"), { timeout: 30000 });
    expect((await read()).active).toEqual(active);
    const retry = (body: unknown) => fetch(endpoint + "/retry", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    expect((await retry({})).status).toBe(400);
    expect((await retry({ runId: active!.runId })).status).toBe(409);
    const failed = await read();
    const pendingRunId = failed.pendingRunId!;
    expect(failed.requestId).toBe(requestId);
    expect(path.basename(publish.mock.calls[1][0])).toBe(pendingRunId);
    vi.resetModules();
    const { readBooth, retryBooth } = await import("./factory-booth.js");
    const evidence = { demo: true, attempts: failed.attempts, failureFrames: failed.failureFrames, repairFrames: failed.repairFrames };
    expect(evidence.repairFrames?.["1"]).toMatch(/^data:image\/png;base64,iVBOR/);
    expect(await readBooth()).toMatchObject({ phase: "failed", active, pendingRunId, requestId, ...evidence });
    expect(await retryBooth(active!.runId)).toBeUndefined();
    publish.mockImplementationOnce(() => new Promise(resolve => { finishPublication = resolve; }));
    const retries = await Promise.all([retryBooth(pendingRunId), retryBooth(pendingRunId)]);
    expect(retries.filter(Boolean)).toHaveLength(1);
    expect(await readBooth()).toMatchObject({ phase: "publishing", active, pendingRunId, requestId });
    await vi.waitFor(() => expect(publish).toHaveBeenCalledTimes(3));
    expect(publish.mock.calls[2][0]).toBe(publish.mock.calls[1][0]);
    const next = { ...publication, url: "https://abcdef12.booth.pages.dev" };
    finishPublication(next);
    await vi.waitFor(async () => expect((await readBooth()).phase).toBe("ready"));
    expect((await readBooth()).active).toEqual({ ...next, runId: pendingRunId, requestId });
    expect(await retryBooth(pendingRunId)).toBeUndefined();

    vi.resetModules();
    expect(await (await import("./factory-booth.js")).readBooth()).toMatchObject({ phase: "ready", ...evidence });

    // A process can stop after recording cloud verification but before updating the booth.
    await writeFile(path.join(dir, "data", "factory-booth-active.json"),
      JSON.stringify({ active, pending: { runId: pendingRunId, requestId } }));
    await writeFile(path.join(publish.mock.calls[2][0], "pages-deployment.json"),
      JSON.stringify({ url: next.url, verified: true, packDigest: "0".repeat(64) }));
    vi.resetModules();
    const rebooted = await import("./factory-booth.js");
    const restored = await rebooted.readBooth();
    expect(restored).toMatchObject({ phase: "ready", requestId, active: { runId: pendingRunId, requestId, url: next.url } });
    expect(restored.active?.qrDataUrl).toMatch(/^data:image\/png;base64,iVBOR/);
    const thirdId = "309df1f1-c753-4b3b-a126-e5a12e77584f";
    const third = { theme: "space" as const, share: true as const, injectDemoBug: false, requestId: thirdId };
    publish.mockResolvedValueOnce({ ...publication, url: "https://abcd4321.booth.pages.dev" });
    const replayed = await Promise.all([rebooted.startBooth(third), rebooted.startBooth(third)]);
    expect(replayed.map(s => s?.requestId)).toEqual([thirdId, thirdId]);
    await vi.waitFor(async () => expect((await rebooted.readBooth()).phase).toBe("ready"), { timeout: 30000 });
    vi.resetModules();
    const reconnected = await import("./factory-booth.js");
    expect((await reconnected.readBooth()).active?.requestId).toBe(thirdId);
    const lookup = (id: string) => fetch(endpoint + "/publications/" + id);
    expect((await lookup("invalid")).status).toBe(400);
    expect(await (await lookup("d90cf13a-5cc9-40db-9fd7-81f7c998d69d")).json()).toEqual({ success: true, data: null });
    expect((await (await lookup(requestId)).json()).data).toEqual(restored.active);
    expect(await reconnected.readBoothPublication(requestId)).toEqual(restored.active);
    expect((await reconnected.startBooth({ ...third, requestId }))?.active?.requestId).toBe(thirdId);
    expect(publish).toHaveBeenCalledTimes(4);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
}, 75000);

it("reports an admitted build interrupted before verification after restarting the API process", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "factory-booth-interrupted-"));
  const dataDir = path.join(dir, "data");
  vi.stubEnv("DATA_DIR", dataDir);
  vi.stubEnv("WORKSPACE_DIR", path.join(dir, "workspace"));
  vi.stubEnv("API_SECRET", "booth-test-api-secret");
  vi.stubEnv("ZAI_API_KEY", "test");
  const requestId = "490d8575-ed01-40c5-8156-15c6568aa5c3";
  const active = { runId: "run-a555ec14-a627-46da-b75b-f0f7cd88eb14",
    url: "https://1234abcd.booth.pages.dev", qrDataUrl: "data:image/png;base64,dGVzdA==" };
  try {
    await mkdir(dataDir);
    await writeFile(path.join(dataDir, "factory-booth-active.json"), JSON.stringify({ active }));
    const stopped = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
      import { startBooth } from "./src/services/factory-booth.ts";
      const state = await startBooth({ theme: "space", share: true, injectDemoBug: false, requestId: "${requestId}" });
      process.exit(state?.phase === "building" ? 0 : 1);
    `], { cwd: new URL("../../", import.meta.url), encoding: "utf8", timeout: 15000 });
    expect(stopped.status, stopped.stderr).toBe(0);
    vi.resetModules();
    const { readBooth, readBoothPublication } = await import("./factory-booth.js");
    expect(await readBooth()).toMatchObject({ phase: "failed", requestId, active, error: expect.stringMatching(/start a new build/i) });
    expect(await readBoothPublication(requestId)).toBeNull();
  } finally {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
});

it("admits the same visitor after a failed checkpoint write and keeps already admitted requests idempotent", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "factory-booth-admission-"));
  const dataDir = path.join(dir, "data");
  vi.stubEnv("DATA_DIR", dataDir);
  vi.stubEnv("WORKSPACE_DIR", path.join(dir, "workspace"));
  vi.stubEnv("API_SECRET", "booth-test-api-secret");
  vi.stubEnv("ZAI_API_KEY", "test");
  vi.resetModules();
  const { readBooth, startBooth } = await import("./factory-booth.js");
  const request = { theme: "space", share: true, injectDemoBug: false, characterImage: Buffer.from("invalid photo").toString("base64"),
    requestId: "0afa79a8-8b3d-4a3c-b2a6-a552a2bb89e5" } as const;
  try {
    expect((await readBooth()).phase).toBe("idle");
    const tempFile = path.join(dataDir, "factory-booth-active.json.tmp");
    await mkdir(tempFile);
    await expect(startBooth(request)).rejects.toMatchObject({ code: "EISDIR" });
    await rm(tempFile, { recursive: true });
    expect(await startBooth(request)).toMatchObject({ phase: "building", requestId: request.requestId });
    await vi.waitFor(async () => expect((await readBooth()).phase).toBe("failed"));
    const nextId = "625d47b1-403a-4af9-a743-13e6ee7403ef";
    expect(await startBooth({ ...request, requestId: nextId })).toMatchObject({ phase: "building", requestId: nextId });
    await vi.waitFor(async () => expect((await readBooth()).phase).toBe("failed"));
    vi.resetModules();
    const rebooted = await import("./factory-booth.js");
    expect(await rebooted.startBooth(request)).toMatchObject({ phase: "failed", requestId: nextId, error: "Upload a PNG or JPEG image." });
  } finally {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
});

it.skipIf(!process.env.GODOT_BIN && !installed)("restores the last failed Godot playtest and its screenshot without offering publication", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "factory-booth-qa-failure-"));
  vi.stubEnv("DATA_DIR", path.join(dir, "data"));
  vi.stubEnv("WORKSPACE_DIR", path.join(dir, "workspace"));
  vi.stubEnv("API_SECRET", "booth-test-api-secret");
  vi.stubEnv("ZAI_API_KEY", "test");
  vi.resetModules();
  try {
    const factory = await import("./factory.js");
    const { gameSpecSchema } = await import("@game-studio/config");
    const compile = factory.compileAndVerify;
    vi.spyOn(factory, "compileAndVerify").mockImplementationOnce((input, ...args) => {
      const spec = gameSpecSchema.parse(input);
      spec.qaConfig.maxPlaytestSeconds = 1;
      return compile(spec, ...args);
    });
    const booth = await import("./factory-booth.js");
    const requestId = "500d66dd-e7b3-4550-86c7-1dcfbb6eff59";
    await booth.startBooth({ theme: "space", share: true, injectDemoBug: false, requestId });
    await vi.waitFor(async () => expect((await booth.readBooth()).phase).toBe("failed"), { timeout: 30_000 });
    const before = await booth.readBooth();
    expect(before.attempts[0].report.failureType).toBe("TIMEOUT");
    expect(before.failureFrames["1"]).toMatch(/^data:image\/png;base64,iVBOR/);
    vi.resetModules();
    const restored = await (await import("./factory-booth.js")).readBooth();
    expect(restored).toMatchObject({ phase: "failed", active: null, requestId, attempts: [{ report: before.attempts[0].report }],
      error: before.error, failureFrames: before.failureFrames });
    expect(restored.pendingRunId).toBeUndefined();
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
});
