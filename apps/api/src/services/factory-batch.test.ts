import { hash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gameSpecSchema } from "@game-studio/config";
import { factoryTemplateDirectory, isFactoryProjectSource } from "./factory.js";
import { expect, it } from "vitest";
import { createBatchVariants, reuseBatchVariant } from "./factory-batch.js";

it("generates 50 distinct playable layouts with a consistent character theme and physics", () => {
  const variants = createBatchVariants(50);
  const levels = new Set<string>();
  for (const { spec } of variants) {
    gameSpecSchema.parse(spec);
    expect(spec.theme).toBe("space");
    expect(spec.physics).toEqual(variants[0].spec.physics);
    levels.add(JSON.stringify(spec.level));
  }
  expect(levels.size).toBe(50);
  expect(createBatchVariants(10)).toEqual(variants.slice(0, 10));
});

it("rejects unsupported batch sizes", () => {
  for (const count of [9, 51, NaN, 10.5]) expect(() => createBatchVariants(count)).toThrow();
});

it("keeps the selected brand color across every layout", () => {
  for (const { spec } of createBatchVariants(10, "#127f77")) {
    expect(spec.theme).toBe("brand_custom");
    expect(spec.branding?.primaryColorHex).toBe("#127f77");
  }
  expect(() => createBatchVariants(10, "green")).toThrow();
});

it("resumes matching branded archives with relocatable QA evidence and regenerates changed inputs", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "factory-batch-"));
  try {
    const { name, spec } = createBatchVariants(10, "#127f77")[0];
    const runId = "run-960f7f5d-5ab2-4502-88d4-9f3a64af3404";
    const run = path.join(root, "runs", runId);
    const output = path.join(root, "resumed");
    await mkdir(path.join(run, "game", "assets"), { recursive: true });
    await mkdir(path.join(run, "attempt-1"));
    for (const file of (await readdir(factoryTemplateDirectory)).filter(isFactoryProjectSource)) {
      await copyFile(path.join(factoryTemplateDirectory, file), path.join(run, "game", file));
    }
    const telemetryFile = path.join(run, "attempt-1", "telemetry.jsonl");
    const sceneFile = path.join(run, "game", "Main.tscn");
    await writeFile(telemetryFile, '{"state":"ground"}\n{"state":"goal"}\n');
    const report = { attempt: 1, passed: true, telemetrySummary: "Goal reached" };
    const digest = hash("sha256", "sample");
    const assetDigests: Record<string, string> = {};
    for (const asset of ["player", "enemy", "background", "tileset"]) {
      await writeFile(path.join(run, "game", "assets", asset + ".png"), "sample");
      assetDigests[asset] = digest;
    }
    for (const dir of ["attempt-1", "game"]) await writeFile(path.join(run, dir, "level_spec.json"), JSON.stringify(spec));
    await writeFile(path.join(run, "attempt-1", "qa_report.json"), JSON.stringify(report));
    await writeFile(path.join(run, "result.json"), JSON.stringify({
      runId, projectId: name, passed: true, attempts: [{ report }], assetDigests,
    }));
    const row = { name, passed: true, runId, file: name + ".zip", bytes: 6, sha256: digest };
    await writeFile(path.join(root, row.file), "sample");
    expect(await reuseBatchVariant(root, output, row, createBatchVariants(10)[0].spec)).toBe(false);
    expect(await reuseBatchVariant(root, output, row, spec)).toBe(true);
    const copied = JSON.parse(await readFile(path.join(output, "runs", runId, "result.json"), "utf8"));
    expect(copied.projectPath).toBe(path.join(output, "runs", runId, "game"));
    expect(await readFile(path.join(output, row.file), "utf8")).toBe("sample");
    const scene = await readFile(sceneFile);
    await writeFile(sceneFile, "broken");
    expect(await reuseBatchVariant(root, output, row, spec)).toBe(false);
    await writeFile(sceneFile, scene);
    await writeFile(telemetryFile, '{"state":"ground"}\n');
    expect(await reuseBatchVariant(root, output, row, spec)).toBe(false);
    await rm(telemetryFile);
    expect(await reuseBatchVariant(root, output, row, spec)).toBe(false);
    await writeFile(telemetryFile, '{"state":"goal"}\n');
    await writeFile(path.join(root, row.file), "broken");
    expect(await reuseBatchVariant(root, output, row, spec)).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
