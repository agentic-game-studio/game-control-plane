import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPlatformerSpec, type GameSpecIR } from "@game-studio/config";
import { isolatePhotoSubject } from "./factory-photo.js";
import { InvalidSpriteError, MAX_SPRITE_BYTES, prepareFactorySprites } from "./factory-sprites.js";

vi.mock("./factory-photo.js", () => ({ isolatePhotoSubject: vi.fn() }));

const temp: string[] = [];
afterEach(async () => {
  vi.resetAllMocks();
  await Promise.all(temp.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

async function generate(source?: Buffer, theme: GameSpecIR["theme"] = "space") {
  const dir = await mkdtemp(path.join(tmpdir(), "sprite-test-"));
  temp.push(dir);
  await mkdir(path.join(dir, "assets"));
  const spec = createPlatformerSpec("test", false, theme);
  await prepareFactorySprites(dir, spec, source);
  return {
    spec,
    player: await readFile(path.join(dir, "assets/player.png")),
    enemy: await readFile(path.join(dir, "assets/enemy.png")),
  };
}

async function checkFrames(sheet: Buffer, box: GameSpecIR["assets"]["playerSprite"]["hitbox"]) {
  const frames = new Set<string>();
  expect(await sharp(sheet).metadata()).toMatchObject({ width: 384, height: 64, hasAlpha: true });
  for (let frame = 0; frame < 6; frame++) {
    const data = await sharp(sheet).extract({ left: frame * 64, top: 0, width: 64, height: 64 }).raw().toBuffer();
    frames.add(data.toString("base64"));
    const xs: number[] = [], ys: number[] = [];
    for (let i = 0; i < 64 * 64; i++) {
      if (!data[i * 4 + 3]) continue;
      xs.push(i % 64);
      ys.push(Math.floor(i / 64));
    }
    expect(Math.min(...xs)).toBe(box.offsetX);
    expect(Math.max(...xs)).toBe(box.offsetX + box.width - 1);
    expect(Math.min(...ys)).toBe(box.offsetY);
    expect(Math.max(...ys)).toBe(63);
    expect(box.offsetY + box.height).toBe(64);
  }
  expect(frames.size).toBe(6);
}

const raster = (width: number, height: number, color: string) =>
  sharp({ create: { width, height, channels: 4, background: color } }).png().toBuffer();

describe("factory sprite preparation", () => {
  it("derives a stable hitbox for each distinct player and enemy animation pose and themes both actors", async () => {
    const normal = await generate();
    await checkFrames(normal.player, normal.spec.assets.playerSprite.hitbox);
    await checkFrames(normal.enemy, normal.spec.assets.enemySprite.hitbox);
    const other = await generate(undefined, "dungeon");
    expect(normal.player.equals(other.player)).toBe(false);
    expect(normal.enemy.equals(other.enemy)).toBe(false);
    expect((await generate()).player.equals(normal.player)).toBe(true);
  });

  it("preserves a wide transparent logo, fits small opaque details and gives every pose feet", async () => {
    const logo = await raster(32, 2, "#10f030");
    const source = await sharp({ create: { width: 600, height: 600, channels: 4, background: "#00000000" } })
      .composite([{ input: logo, top: 400, left: 42 }]).png().toBuffer();
    const run = await generate(source);
    expect(isolatePhotoSubject).not.toHaveBeenCalled();
    await checkFrames(run.player, run.spec.assets.playerSprite.hitbox);
    expect(run.spec.assets.playerSprite.hitbox.width).toBeGreaterThan(35);
    expect(run.spec.assets.playerSprite.hitbox.height).toBeGreaterThan(25);
    const pixels = await sharp(run.player).raw().toBuffer();
    expect(pixels.some((_, i) => i % 4 === 0 && pixels[i] < 70 && pixels[i + 1] > 200 && pixels[i + 2] < 100)).toBe(true);
  });

  it("keeps a small opaque logo and its hitbox identical when the artwork has extra plain padding", async () => {
    const mark = await raster(3, 10, "#0000ff");
    const padded = (size: number) => sharp({ create: { width: size, height: size, channels: 3, background: "white" } })
      .composite([{ input: mark, left: Math.floor(size / 3), top: Math.floor(size / 2) }]).png().toBuffer();
    const tight = await generate(await padded(32));
    const large = await generate(await padded(2400));
    expect(large.spec.assets.playerSprite.hitbox).toEqual(tight.spec.assets.playerSprite.hitbox);
    expect(large.player.equals(tight.player)).toBe(true);
    expect(isolatePhotoSubject).not.toHaveBeenCalled();
  });

  it("removes a plain backdrop even when an RGBA photo contains slightly translucent pixels", async () => {
    const pixels = Buffer.alloc(80 * 80 * 4, 255);
    for (let y = 10; y < 70; y++) {
      for (let x = 33; x < 47; x++) pixels.set([15, 200, 30, 255], (y * 80 + x) * 4);
    }
    const png = () => sharp(pixels, { raw: { width: 80, height: 80, channels: 4 } }).png().toBuffer();
    const opaque = await generate(await png(), "brand_custom");
    pixels[3] = 254;
    const translucent = await generate(await png(), "brand_custom");
    expect(translucent.spec.assets.playerSprite.hitbox).toEqual(opaque.spec.assets.playerSprite.hitbox);
    expect(translucent.player).toEqual(opaque.player);
    expect(isolatePhotoSubject).not.toHaveBeenCalled();
  });

  it("preserves an upright cutout's feet, color and transparent interior across all six poses", async () => {
    const data = Buffer.alloc(16 * 32 * 4);
    // A hollow green character with two narrow legs. Any suit pixels would add a second color.
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 16; x++) {
        const ring = y < 20 && (x < 3 || x > 12 || y < 3 || y > 16);
        if (ring || (y >= 20 && (x <= 3 || x >= 12))) {
          data.set([15, 235, 31, 255], (y * 16 + x) * 4);
        }
      }
    }
    const input = await sharp(data, { raw: { width: 16, height: 32, channels: 4 } }).png().toBuffer();
    const { player, spec } = await generate(input);
    await checkFrames(player, spec.assets.playerSprite.hitbox);
    const pixels = await sharp(player).raw().toBuffer();
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] && (pixels[i + 1] < 150 || pixels[i] > 80 || pixels[i + 2] > 80)) {
        throw new Error("Upright sprite contains pixels from the template suit.");
      }
    }
    // First idle pose retains the center hole and gap between the feet.
    const alpha = (x: number, y: number) => pixels[(y * 384 + x) * 4 + 3];
    expect(alpha(32, 29)).toBe(0);
    expect(alpha(32, 63)).toBe(0);
    expect(isolatePhotoSubject).not.toHaveBeenCalled();
  });

  it("removes a plain border from an oriented JPEG while preserving the shape in the interior", async () => {
    const strip = await raster(14, 90, "#cf2020");
    const jpeg = await sharp({ create: { width: 50, height: 120, channels: 3, background: "white" } })
      .composite([{ input: strip, left: 18, top: 15 }]).withMetadata({ orientation: 6 }).jpeg({ quality: 100 }).toBuffer();
    const { spec, player } = await generate(jpeg);
    expect(isolatePhotoSubject).not.toHaveBeenCalled();
    expect(spec.assets.playerSprite.hitbox.width).toBeGreaterThan(spec.assets.playerSprite.hitbox.height);
    await checkFrames(player, spec.assets.playerSprite.hitbox);
  });

  it("delegates an opaque busy border to photo segmentation and uses the returned cutout", async () => {
    const halves = await raster(20, 40, "#e0294b");
    const busy = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#276bbe" } })
      .composite([{ input: halves, left: 0, top: 0 }]).jpeg().toBuffer();
    const cutout = await sharp({ create: { width: 40, height: 40, channels: 4, background: "#00000000" } })
      .composite([{ input: halves, left: 10, top: 0 }]).png().toBuffer();
    vi.mocked(isolatePhotoSubject).mockResolvedValue(cutout);
    const { player, spec } = await generate(busy);
    expect(isolatePhotoSubject).toHaveBeenCalledWith(busy);
    await checkFrames(player, spec.assets.playerSprite.hitbox);
  });

  it("rejects damaged, oversized, blank and entirely transparent inputs", async () => {
    const large = await raster(4001, 4000, "#fff");
    const inputs = [Buffer.from("bad"), Buffer.from([255, 216, 255]), Buffer.alloc(MAX_SPRITE_BYTES + 1),
      await raster(10, 10, "#00000000"), await raster(10, 10, "#eeeeee"), large];
    for (const source of inputs) await expect(generate(source)).rejects.toBeInstanceOf(InvalidSpriteError);
    expect(isolatePhotoSubject).not.toHaveBeenCalled();
  });
});
