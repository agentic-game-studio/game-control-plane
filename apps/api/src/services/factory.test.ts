import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createFactorySpec, createPlatformerSpec } from "@game-studio/config";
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
    const result = await compileAndVerify(createPlatformerSpec("broken", true), dir, binary, undefined, async (attempt, frame, repairFrame) => {
      observed.push(attempt.report.attempt);
      if (attempt.report.passed) {
        expect(repairFrame?.subarray(1, 4).toString()).toBe("PNG");
        return;
      }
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
    expect(first.report.failureCaptureStep).toBeGreaterThan(0);
    const comparison = await readFile(path.join(root, "attempt-1/qa_repair_frame.png"));
    expect(comparison.equals(frame)).toBe(false);
    const telemetry = await readFile(path.join(root, "attempt-2/telemetry.jsonl"), "utf8");
    expect(JSON.parse(telemetry.trim().split("\n").at(-1)!)).toMatchObject({ state: "goal" });
    const repaired = JSON.parse(await readFile(path.join(result.projectPath, "level_spec.json"), "utf8"));
    expect(repaired.level.platforms[0].width).toBe(first.patch!.value);
  });

  it("repairs an auto-runner gap and traverses two laps on the repaired course", async () => {
    const run = await verify(createFactorySpec("running", true, "space", "endless_runner"));
    expect(run.passed).toBe(true);
    expect(run.attempts.map(attempt => attempt.report.passed)).toEqual([false, true]);
    expect(run.attempts[0].patch?.path).toBe("/level/platforms/0/width");
    expect(run.attempts[1].report.telemetrySummary).toMatch(/Completed 2 runner laps/);
  });

  it("repairs a gap to a raised landing only when its height is reachable", async () => {
    const spec = createPlatformerSpec("raised-landing", true);
    spec.level.platforms[1].y = 280;
    const repaired = await verify(spec);
    expect(repaired.attempts.map(row => row.report.passed)).toEqual([false, true]);
    expect(repaired.attempts[0].patch).toMatchObject({ path: "/level/platforms/0/width", before: 120, value: 370 });

    spec.level.platforms[1].y = 200;
    const unreachable = await verify(spec);
    expect(unreachable.passed).toBe(false);
    expect(unreachable.attempts).toHaveLength(1);
    expect(unreachable.attempts[0].report.failureType).toBe("UNREACHABLE_GAP");
    expect(unreachable.attempts[0].patch).toBeUndefined();
  });

  it("runs past an early goal marker and jumps the gap between consecutive laps", async () => {
    const spec = createFactorySpec("runner-seam", false, "space", "endless_runner");
    spec.level.goalPoint.x = 150;
    spec.level.platforms[2].width = 265;
    const result = await verify(spec);
    expect(result.attempts).toHaveLength(1);
    expect(result.attempts[0].report).toMatchObject({
      passed: true, telemetrySummary: expect.stringContaining("Completed 2 runner laps"),
    });
  });

  it("lands on a short final ledge and repairs an unreachable jump into the next lap", async () => {
    const spec = createFactorySpec("runner-seam-repair", false, "space", "endless_runner");
    spec.level.goalPoint.x = 150;
    spec.level.platforms[2].width = 80;
    const result = await verify(spec);
    expect(result.attempts).toHaveLength(2);
    expect(result.attempts[0].report).toMatchObject({
      failureType: "UNREACHABLE_GAP", offendingPlatformIds: ["p3", "p1"],
    });
    expect(result.attempts[0].patch).toMatchObject({ path: "/level/platforms/2/width", before: 80 });
    expect(result.attempts[1].report.passed).toBe(true);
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
