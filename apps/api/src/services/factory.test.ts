import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createPlatformerSpec } from "@game-studio/config";
import { compileAndVerify, godotExecutable } from "./factory.js";

const binary = godotExecutable(process.env.GODOT_BIN);
const installed = spawnSync(binary, ["--version"], { encoding: "utf8" }).stdout?.startsWith("4.");
const temporary: string[] = [];

async function verify(spec: ReturnType<typeof createPlatformerSpec>) {
  const dir = await mkdtemp(path.join(tmpdir(), "factory-test-"));
  temporary.push(dir);
  return compileAndVerify(spec, dir, binary);
}

afterEach(async () => {
  await Promise.all(temporary.splice(0).map(dir => rm(dir, { force: true, recursive: true })));
});

describe.skipIf(!process.env.GODOT_BIN && !installed)("Godot platformer factory", () => {
  it("captures the failed jump and reaches the goal after one recorded geometry edit", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "factory-test-"));
    temporary.push(dir);
    const observed: number[] = [];
    const result = await compileAndVerify(createPlatformerSpec("broken", true), dir, binary, undefined, async (attempt, frame) => {
      observed.push(attempt.report.attempt);
      if (attempt.report.passed) return;
      expect(frame?.subarray(1, 4).toString()).toBe("PNG");
      expect(attempt.patch?.op).toBe("replace");
      const [runId] = await readdir(dir);
      expect(await readdir(path.join(dir, runId))).not.toContain("attempt-2");
    });
    expect(observed).toEqual([1, 2]);
    expect(result.passed).toBe(true);
    expect(result.attempts.map(({ report }) => report.passed)).toEqual([false, true]);
    const [first] = result.attempts;
    expect(first.report.failureType).toBe("UNREACHABLE_GAP");
    expect(first.patch).toMatchObject({ path: "/level/platforms/0/width", before: 120, value: 334 });
    const root = path.dirname(result.projectPath);
    const frame = await readFile(path.join(root, first.report.screenshotUrl!));
    expect(frame.subarray(1, 4).toString()).toBe("PNG");
    const telemetry = await readFile(path.join(root, "attempt-2/telemetry.jsonl"), "utf8");
    expect(JSON.parse(telemetry.trim().split("\n").at(-1)!)).toMatchObject({ state: "goal" });
    const repaired = JSON.parse(await readFile(path.join(result.projectPath, "level_spec.json"), "utf8"));
    expect(repaired.level.platforms[0].width).toBe(first.patch!.value);
  });

  it("stops after three repairs and preserves the last failed input", async () => {
    const spec = createPlatformerSpec("retry-limit", false);
    spec.level.widthPx = 2600;
    spec.level.platforms = Array.from({ length: 5 }, (_, i) => ({
      id: `p${i + 1}`, type: "solid", x: i * 520, y: 360, width: 120, height: 48,
    }));
    spec.level.goalPoint.x = 2150;
    const run = await verify(spec);
    expect(run.passed).toBe(false);
    expect(run.attempts).toHaveLength(4);
    expect(run.attempts.filter(row => row.patch)).toHaveLength(3);
    expect(run.attempts[3].patch).toBeUndefined();
  });

  it("reports a timeout without applying an unrelated gap repair", async () => {
    const spec = createPlatformerSpec("timeout", false);
    spec.qaConfig.maxPlaytestSeconds = 1;
    const run = await verify(spec);
    expect(run.passed).toBe(false);
    expect(run.attempts).toHaveLength(1);
    expect(run.attempts[0].report.failureType).toBe("TIMEOUT");
    expect(run.attempts[0].patch).toBeUndefined();
  });
});
