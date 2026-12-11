import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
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
    const second = await start({ theme: "space", share: true });
    expect((await second.json()).data).toMatchObject({ phase: "building", demo: false, active });
    await vi.waitFor(async () => expect((await read()).phase).toBe("failed"), { timeout: 30000 });
    expect((await read()).active).toEqual(active);
    vi.resetModules();
    const { readBooth } = await import("./factory-booth.js");
    expect(await readBooth()).toMatchObject({ phase: "ready", active });
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  }
}, 75000);
