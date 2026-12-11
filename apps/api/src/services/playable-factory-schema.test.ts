import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createPlatformerSpec, gameSpecSchema, qaFailureReportSchema } from "@game-studio/config";

describe("platformer spec", () => {
  it("ships the same editable default project that the compiler creates", () => {
    const path = new URL("../../../../templates/platformer_2d/level_spec.json", import.meta.url);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual(createPlatformerSpec("platformer-demo", false));
  });

  it("injects a reachable spawn and an unreachable first gap", () => {
    const { level, physics } = createPlatformerSpec("demo", true);
    const [start, destination] = level.platforms;
    expect(level.spawnPoint.x).toBeLessThan(start.x + start.width);
    expect(destination.x - start.x - start.width).toBeGreaterThan(physics.maxJumpDistancePx);
  });

  it("requires physics-derived jump limits even when callers edit a valid spec", () => {
    const spec = createPlatformerSpec("demo", false);
    spec.physics.playerSpeed *= 2;
    expect(gameSpecSchema.safeParse(spec).success).toBe(false);
  });

  it("rejects references to assets outside the trusted template", () => {
    const spec = createPlatformerSpec("demo", false);
    const playerSprite = { ...spec.assets.playerSprite, url: "file:///unrelated/file.png" };
    expect(gameSpecSchema.safeParse({ ...spec, assets: { ...spec.assets, playerSprite } }).success).toBe(false);
  });

  it("rejects ambiguous platform IDs and out-of-bounds geometry", () => {
    const spec = createPlatformerSpec("demo", false);
    const { level } = spec;
    spec.level.platforms[1].id = level.platforms[0].id;
    spec.level.platforms[2].width = level.widthPx;
    const result = gameSpecSchema.safeParse(spec);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map(issue => issue.path)).toEqual([
        ["level", "platforms", 1, "id"],
        ["level", "platforms", 2],
      ]);
    }
  });

  it("rejects unsupported templates and malformed gameplay elements", () => {
    const spec = createPlatformerSpec("demo", false);
    expect(gameSpecSchema.safeParse({ ...spec, template: "endless_runner" }).success).toBe(false);
    expect(gameSpecSchema.safeParse({ ...spec, level: { ...spec.level, enemies: [{}] } }).success).toBe(false);
  });
});

describe("QA failure report", () => {
  const pass = { attempt: 1, passed: true, telemetrySummary: "Goal reached" };
  it("requires a failure category for a failed attempt and forbids one on success", () => {
    expect(qaFailureReportSchema.safeParse(pass).success).toBe(true);
    expect(qaFailureReportSchema.safeParse({ ...pass, passed: false }).success).toBe(false);
    expect(qaFailureReportSchema.safeParse({ ...pass, failureType: "TIMEOUT" }).success).toBe(false);
    expect(qaFailureReportSchema.safeParse({
      ...pass, passed: false, failureType: "UNREACHABLE_GAP", failedAtCoords: { x: 312, y: 621 },
    }).success).toBe(true);
  });
});
