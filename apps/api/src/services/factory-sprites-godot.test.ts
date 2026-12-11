import { execFile, spawnSync } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { expect, it } from "vitest";
import { createPlatformerSpec } from "@game-studio/config";
import { compileAndVerify, godotExecutable } from "./factory.js";

const binary = godotExecutable(process.env.GODOT_BIN);
const installed = spawnSync(binary, ["--version"], { encoding: "utf8" }).stdout?.startsWith("4.");
const exec = promisify(execFile);

async function drawAsymmetricCharacter() {
  const robot = `<svg xmlns="http://www.w3.org/2000/svg" width="37" height="53" shape-rendering="crispEdges">
    <path fill="#ef9c34" d="M9 5h3v6h10v4h4v12h-5v3h3v5h9v5H19v-3h-3v9h4v4h-9V37H9v9h2v4H4v-5h2V34H3v-5h5v-2H5V15h3v-4h1z"/>
    <path fill="#872c31" d="M5 17h19v7H5z M9 30h9v5H9z"/>
    <path fill="#c6f9ed" d="M15 18h7v3h-7z M9 3h4v3H9z"/>
  </svg>`;
  return sharp(Buffer.from(robot)).png().toBuffer();
}

// Scan decoded alpha directly rather than calling the production hitbox calculator.
async function scanSheet(file: string) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  expect(info.height).toBe(64);
  expect(info.width).toBe(6 * 64);
  const frames = [];
  for (let start = 0; start < info.width; start += 64) {
    let left = 64, top = 64, right = -1, bottom = -1;
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        if (!data[(y * info.width + start + x) * 4 + 3]) continue;
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
    }
    expect(right).toBeGreaterThanOrEqual(left);
    frames.push({ offsetX: left, offsetY: top, width: right - left + 1, height: bottom - top + 1 });
  }
  const offsetX = Math.min(...frames.map(box => box.offsetX));
  const offsetY = Math.min(...frames.map(box => box.offsetY));
  const width = Math.max(...frames.map(box => box.offsetX + box.width)) - offsetX;
  const height = Math.max(...frames.map(box => box.offsetY + box.height)) - offsetY;
  return { frames, box: { offsetX, offsetY, width, height } };
}

it.skipIf(!installed && !process.env.GODOT_BIN)("plays and repairs a level with the uploaded sprite's actual physics bounds", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "factory-sprite-qa-"));
  try {
    const spec = createPlatformerSpec("sprite-probe", true);
    const result = await compileAndVerify(spec, dir, binary, await drawAsymmetricCharacter());
    expect(result.passed).toBe(true);
    expect(result.attempts.map(row => [row.report.passed, row.report.failureType])).toEqual([
      [false, "UNREACHABLE_GAP"], [true, undefined],
    ]);
    const { projectPath } = result;
    const repaired = JSON.parse(await readFile(path.join(projectPath, "level_spec.json"), "utf8"));
    const player = await scanSheet(path.join(projectPath, "assets/player.png"));
    const enemy = await scanSheet(path.join(projectPath, "assets/enemy.png"));
    expect(repaired.assets.playerSprite.hitbox).toEqual(player.box);
    expect(repaired.assets.enemySprite.hitbox).toEqual(enemy.box);
    const baseline = await compileAndVerify(createPlatformerSpec("sprite-control", false), dir, binary);
    expect(baseline.passed).toBe(true);
    const stock = await sharp(path.join(baseline.projectPath, "assets/player.png")).raw().toBuffer();
    const uploaded = await sharp(path.join(projectPath, "assets/player.png")).raw().toBuffer();
    expect(uploaded.equals(stock)).toBe(false);

    const probe = new URL("./fixtures/probe-sprite-physics.gd", import.meta.url);
    await copyFile(probe, path.join(projectPath, "probe.gd"));
    const { stdout } = await exec(binary, ["--headless", "--path", projectPath, "--fixed-fps", "60", "--script", "res://probe.gd"], { timeout: 15_000 });
    const record = stdout.split("\n").find(line => line.startsWith("SPRITE_PROBE="));
    expect(record).toBeDefined();
    const physics = JSON.parse(record!.slice("SPRITE_PROBE=".length));
    expect(physics.frames).toEqual(player.frames);
    const stage = await sharp(path.join(projectPath, "empty-stage.png")).removeAlpha().raw().toBuffer();
    const landed = await sharp(path.join(projectPath, "landed.png")).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const visibleRows = new Set<number>();
    for (let i = 0; i < stage.length; i += 3) {
      if (stage[i] !== landed.data[i] || stage[i + 1] !== landed.data[i + 1] || stage[i + 2] !== landed.data[i + 2]) {
        visibleRows.add(Math.floor(i / (3 * landed.info.width)));
      }
    }
    const [idleStart, idleEnd] = repaired.assets.playerSprite.animations.idle;
    const frameIndex = idleStart + Math.floor(physics.elapsed * 8) % (idleEnd - idleStart + 1);
    expect(Math.max(...visibleRows) - Math.min(...visibleRows) + 1).toBe(player.frames[frameIndex].height);
    expect(physics.size).toEqual([player.box.width, player.box.height]);
    expect(physics.center).toEqual([
      player.box.offsetX + player.box.width / 2 - 32,
      player.box.offsetY + player.box.height / 2 - 32,
    ]);
    expect(physics.enemyBox).toEqual([enemy.box.offsetX - 32, enemy.box.offsetY - 32, enemy.box.width, enemy.box.height]);
    expect(Math.abs(physics.worldFeetY - physics.floorY)).toBeLessThan(0.15);
    for (const frame of player.frames) {
      const visibleFeet = physics.playerY - 32 + frame.offsetY + frame.height;
      expect(Math.abs(visibleFeet - physics.floorY)).toBeLessThan(0.15);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 40_000);
