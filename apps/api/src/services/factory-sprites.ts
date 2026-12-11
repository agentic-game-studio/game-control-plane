import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { GameSpecIR } from "@game-studio/config";
import sharp from "sharp";
import { isolatePhotoSubject } from "./factory-photo.js";

const SIZE = 64;
const FRAMES = 6;
const MAX_PIXELS = 16_000_000;
export const MAX_SPRITE_BYTES = 3 * 1024 * 1024;
const templateAssets = fileURLToPath(new URL("../../../../templates/platformer_2d/assets/", import.meta.url));
type Hitbox = GameSpecIR["assets"]["playerSprite"]["hitbox"];
type Raster = { data: Buffer; width: number; height: number };
type RGB = [number, number, number];

export class InvalidSpriteError extends Error {}

// Coordinates in a sprite sheet are always local to one frame.
export function alphaBounds(image: Raster, left = 0, width = image.width): Hitbox | undefined {
  let x0 = width, x1 = -1, y0 = image.height, y1 = -1;
  for (let y = 0; y < image.height; y++) {
    let pixel = (y * image.width + left) * 4;
    for (let x = 0; x < width; x++, pixel += 4) {
      if (image.data[pixel + 3] === 0) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = y;
    }
  }
  if (x1 < 0) return;
  return { offsetX: x0, offsetY: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

function raw(image: Raster) {
  return sharp(image.data, { raw: { width: image.width, height: image.height, channels: 4 } });
}

async function rgba(pipeline: ReturnType<typeof sharp>): Promise<Raster> {
  const { data, info } = await pipeline.toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

function borderPixels({ width, height }: Raster) {
  const border: number[] = [];
  for (let x = 0; x < width; x++) border.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y++) border.push(y * width, (y + 1) * width - 1);

  return border;
}

const backgroundTolerance = 24;

function matchesBackground(data: Buffer, pixel: number, color: number[]) {
  return color.every((value, c) => Math.abs(data[pixel * 4 + c] - value) <= backgroundTolerance);
}

function plainBackground(preview: Raster) {
  const { data } = preview;
  const border = borderPixels(preview);
  const colors = [0, 1, 2].map(channel => {
    const values = border.map(pixel => data[pixel * 4 + channel]).sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)];
  });
  return border.filter(pixel => matchesBackground(data, pixel, colors)).length >= border.length * 0.7 ? colors : undefined;
}

/** Remove only edge-connected background, keeping enclosed details in the artwork. */
function removePlainBackground(image: Raster, color: number[]) {
  const { data, width, height } = image;
  const queue = new Int32Array(width * height);
  let count = 0;
  function enqueue(pixel: number) {
    if (data[pixel * 4 + 3] && matchesBackground(data, pixel, color)) {
      data[pixel * 4 + 3] = 0;
      queue[count++] = pixel;
    }
  }
  for (const pixel of borderPixels(image)) enqueue(pixel);
  for (let i = 0; i < count; i++) {
    const pixel = queue[i];
    if (pixel >= width) enqueue(pixel - width);
    if (pixel + width < queue.length) enqueue(pixel + width);
    if (pixel % width > 0) enqueue(pixel - 1);
    if (pixel % width < width - 1) enqueue(pixel + 1);
  }
}

async function decodeUpload(source: Buffer): Promise<Raster> {
  if (!source.length || source.length > MAX_SPRITE_BYTES) throw new InvalidSpriteError("Upload a PNG or JPEG up to 3 MiB.");
  const isPng = source.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (!isPng && !(source[0] === 255 && source[1] === 216 && source[2] === 255)) {
    throw new InvalidSpriteError("Upload a PNG or JPEG image.");
  }
  try {
    const decoder = sharp(source, { limitInputPixels: MAX_PIXELS, failOn: "warning" });
    const metadata = await decoder.metadata();
    if ((metadata.pages ?? 1) > 1) throw new InvalidSpriteError("Upload a single still image.");
    return await rgba(decoder.rotate());
  } catch (error) {
    if (error instanceof InvalidSpriteError) throw error;
    throw new InvalidSpriteError("Could not decode this image. Use a PNG or JPEG up to 16 megapixels.");
  }
}

// Alpha defines a cutout only when it actually excludes pixels from the collision silhouette.
function hasClearPixels(image: Raster) {
  for (let i = 3; i < image.data.length; i += 4) if (image.data[i] === 0) return true;
  return false;
}

async function readSubject(source: Buffer): Promise<Raster> {
  let image = await decodeUpload(source);
  if (!hasClearPixels(image)) {
    const preview = await rgba(raw(image).resize({ width: 384, height: 384, fit: "inside", withoutEnlargement: true }));
    const background = plainBackground(preview);
    if (background) {
      // Trim large plain margins at source resolution so sampling cannot erase a small logo.
      if ((image.width > 384 || image.height > 384) && Math.min(image.width, image.height) >= 3) {
        const [r, g, b] = background;
        image = await rgba(raw(image).trim({ background: { r, g, b }, threshold: backgroundTolerance, lineArt: true })
          .resize({ width: 384, height: 384, fit: "inside", withoutEnlargement: true }));
      } else {
        image = preview;
      }
      removePlainBackground(image, background);
    } else {
      image = await rgba(sharp(await isolatePhotoSubject(source), { limitInputPixels: MAX_PIXELS }));
      if (!hasClearPixels(image)) throw new InvalidSpriteError("Could not separate the subject from its background.");
    }
  }
  // Crop before sampling, so even a small transparent sticker on a large canvas survives.
  const box = alphaBounds(image);
  if (!box) throw new InvalidSpriteError("The image has no visible subject after background removal.");
  const portrait = await rgba(raw(image).extract({ left: box.offsetX, top: box.offsetY, width: box.width, height: box.height })
    .resize({ width: 22, height: 25, fit: "inside" }));
  return rgba(raw(portrait).resize(portrait.width * 2, portrait.height * 2, { kernel: "nearest" }));
}

function colorFor(spec: GameSpecIR): RGB {
  const accents = { cyberpunk: "ec54bc", dungeon: "e69a46", space: "58c8c2", brand_custom: "899cef" };
  const hex = spec.branding?.primaryColorHex.slice(1) ?? accents[spec.theme];
  return [0, 2, 4].map(i => Number.parseInt(hex.slice(i, i + 2), 16)) as RGB;
}

function tint(data: Buffer, accent: RGB, strength: number) {
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    for (let c = 0; c < 3; c++) {
      const mixed = data[i + c] * (1 - strength) + accent[c] * strength;
      data[i + c] = Math.min(255, Math.round(mixed / 12) * 12);
    }
  }
}

// Horizontal offsets at the head, waist, knees and soles, sampled along the silhouette.
const BODY_POSES = [
  [0, 0, 0, 0], [0, 1, 1, 0], [2, 1, -2, -1],
  [2, -1, 1, 2], [-2, 0, 2, 1], [2, 2, -1, -3],
];

function characterPose(subject: Raster, frame: number): Raster {
  const output = { width: SIZE, height: SIZE, data: Buffer.alloc(SIZE * SIZE * 4) };
  const joints = BODY_POSES[frame];
  for (let y = 0; y < subject.height; y++) {
    const t = 3 * y / (subject.height - 1);
    const section = Math.min(2, Math.floor(t));
    const shift = Math.round(joints[section] + (joints[section + 1] - joints[section]) * (t - section));
    const x = Math.floor((SIZE - subject.width) / 2) + shift;
    const dest = ((SIZE - subject.height + y) * SIZE + x) * 4;
    subject.data.copy(output.data, dest, y * subject.width * 4, (y + 1) * subject.width * 4);
  }
  return output;
}

function pose(template: Raster, frame: number, subject?: Raster): Raster {
  // A wide wordmark needs a runner body to stand tall enough to interact with the goal.
  // Upright artwork keeps its own body, feet and transparent silhouette in every pose.
  if (subject && subject.height >= 32) return characterPose(subject, frame);
  const output = { width: SIZE, height: SIZE, data: Buffer.alloc(SIZE * SIZE * 4) };
  const lean = [0, -1, 1, 2, -2, 1][frame];
  const stride = [0, 0, -2, 2, 0, 2][frame];
  for (let y = subject ? 35 : 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const src = (y * template.width + frame * SIZE + x) * 4;
      if (!template.data[src + 3]) continue;
      const shift = y < 39 ? lean : y > 49 ? (x < 32 ? stride : -stride) : 0;
      const dx = x + shift;
      if (dx < 0 || dx >= SIZE) continue;
      const dest = (y * SIZE + dx) * 4;
      template.data.copy(output.data, dest, src, src + 4);
    }
  }
  if (subject) {
    const left = Math.floor((SIZE - subject.width) / 2) + lean;
    const top = 37 - subject.height;
    for (let y = 0; y < subject.height; y++) {
      for (let x = 0; x < subject.width; x++) {
        const src = (y * subject.width + x) * 4;
        if (!subject.data[src + 3]) continue;
        const dest = ((y + top) * SIZE + x + left) * 4;
        subject.data.copy(output.data, dest, src, src + 4);
      }
    }
  }
  return output;
}

async function makeSheet(actor: "player" | "enemy", accent: RGB, subject?: Raster) {
  const template = await rgba(sharp(path.join(templateAssets, actor + ".png")));
  if (template.width !== SIZE * FRAMES || template.height !== SIZE) throw new Error("Invalid platformer template sprite dimensions.");
  tint(template.data, accent, actor === "enemy" ? 0.16 : 0.24);
  const poses = Array.from({ length: FRAMES }, (_, i) => pose(template, i, subject));
  const boxes = poses.map(image => {
    const box = alphaBounds(image);
    if (!box) throw new Error("The platformer template contains an empty frame.");
    return box;
  });
  const width = Math.max(...boxes.map(box => box.width));
  const height = Math.max(...boxes.map(box => box.height));
  const sheet: Raster = { width: SIZE * FRAMES, height: SIZE, data: Buffer.alloc(SIZE * SIZE * FRAMES * 4) };
  // Fit every pose into one foot-aligned envelope. No frame can shrink away from the collider.
  poses.forEach((image, frame) => {
    const box = boxes[frame];
    const left = frame * SIZE + Math.floor((SIZE - width) / 2);
    for (let y = 0; y < height; y++) {
      const sy = box.offsetY + Math.floor(y * box.height / height);
      for (let x = 0; x < width; x++) {
        const sx = box.offsetX + Math.floor(x * box.width / width);
        const src = (sy * SIZE + sx) * 4;
        const dest = ((SIZE - height + y) * sheet.width + left + x) * 4;
        image.data.copy(sheet.data, dest, src, src + 4);
      }
    }
  });
  // Scan the actual final RGBA bytes that will be encoded, in frame-local coordinates.
  const measured = Array.from({ length: FRAMES }, (_, i) => {
    const box = alphaBounds(sheet, i * SIZE, SIZE);
    if (!box) throw new Error("Generated an empty animation frame.");
    return box;
  });
  const offsetX = Math.min(...measured.map(b => b.offsetX));
  const offsetY = Math.min(...measured.map(b => b.offsetY));
  const hitbox = {
    offsetX, offsetY, width: Math.max(...measured.map(b => b.offsetX + b.width)) - offsetX,
    height: Math.max(...measured.map(b => b.offsetY + b.height)) - offsetY,
  };
  return { png: await raw(sheet).png().toBuffer(), hitbox };
}

export async function prepareFactorySprites(projectPath: string, spec: GameSpecIR, source?: Buffer): Promise<void> {
  const accent = colorFor(spec);
  const subject = source === undefined ? undefined : await readSubject(source);
  if (subject && spec.theme !== "brand_custom") tint(subject.data, accent, 0.06);
  const [player, enemy] = await Promise.all([makeSheet("player", accent, subject), makeSheet("enemy", accent)]);
  const assets = path.join(projectPath, "assets");
  await Promise.all([writeFile(path.join(assets, "player.png"), player.png), writeFile(path.join(assets, "enemy.png"), enemy.png)]);
  spec.assets.playerSprite.hitbox = player.hitbox;
  spec.assets.enemySprite.hitbox = enemy.hitbox;
}
