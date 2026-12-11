import { z } from "zod";

const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/);
export const factoryTemplateSchema = z.enum(["platformer_2d", "endless_runner"]);
export type FactoryTemplate = z.infer<typeof factoryTemplateSchema>;

export const platformerThemeSchema = z.enum(["cyberpunk", "dungeon", "space", "brand_custom"]);
export type PlatformerTheme = z.infer<typeof platformerThemeSchema>;

export const brandColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Choose a six-digit HTML color.");

const dimension = z.number().int().min(1).max(32768);
const coordinate = z.number().finite().min(0).max(32768);
const point = z.object({ x: coordinate, y: coordinate }).strict();

function jumpLimits(gravity: number, playerSpeed: number, jumpVelocity: number) {
  return {
    maxJumpDistancePx: Math.floor((-2 * jumpVelocity * playerSpeed) / gravity),
    maxJumpHeightPx: Math.floor((jumpVelocity * jumpVelocity) / (2 * gravity)),
  };
}

const physicsSchema = z.object({
  gravity: z.number().finite().positive().max(10000),
  playerSpeed: z.number().finite().positive().max(2000),
  jumpVelocity: z.number().finite().min(-2000).negative(),
  maxJumpDistancePx: dimension,
  maxJumpHeightPx: dimension,
}).strict().superRefine((physics, ctx) => {
  const derived = jumpLimits(physics.gravity, physics.playerSpeed, physics.jumpVelocity);
  for (const key of ["maxJumpDistancePx", "maxJumpHeightPx"] as const) {
    if (physics[key] !== derived[key]) {
      ctx.addIssue({ code: "custom", path: [key], message: `Physics parameters imply ${derived[key]} px` });
    }
  }
});

const platform = z.object({
  id,
  x: coordinate,
  y: coordinate,
  width: dimension,
  height: dimension,
  type: z.enum(["solid", "moving", "hazard"]),
}).strict();

const levelSchema = z.object({
  widthPx: dimension,
  heightPx: dimension,
  spawnPoint: point,
  goalPoint: point,
  platforms: z.array(platform).min(1).max(256),
  collectibles: z.array(point.extend({ id, points: z.number().int().positive().max(1000000) })).max(256),
  enemies: z.array(point.extend({ id, patrolRangePx: z.number().finite().min(0).max(32768) })).max(256),
}).strict().superRefine((level, ctx) => {
  const ids = new Set<string>();
  for (const [index, surface] of level.platforms.entries()) {
    const path = ["platforms", index];
    if (ids.has(surface.id)) {
      ctx.addIssue({ code: "custom", path: [...path, "id"], message: "Duplicate platform ID" });
    }
    ids.add(surface.id);
    if (surface.x + surface.width > level.widthPx || surface.y + surface.height > level.heightPx) {
      ctx.addIssue({ code: "custom", path, message: "Platform extends outside the level" });
    }
    const previous = level.platforms[index - 1];
    if (previous && previous.x + previous.width > surface.x) {
      ctx.addIssue({ code: "custom", path, message: "Platforms must run left to right without overlap" });
    }
  }
  for (const kind of ["collectibles", "enemies"] as const) {
    for (const [index, entity] of level[kind].entries()) {
      if (ids.has(entity.id)) ctx.addIssue({ code: "custom", path: [kind, index, "id"], message: "Duplicate entity ID" });
      ids.add(entity.id);
      if (entity.x >= level.widthPx || entity.y >= level.heightPx) {
        ctx.addIssue({ code: "custom", path: [kind, index], message: "Entity is outside the level" });
      }
    }
  }
  for (const key of ["spawnPoint", "goalPoint"] as const) {
    if (level[key].x >= level.widthPx || level[key].y >= level.heightPx) {
      ctx.addIssue({ code: "custom", path: [key], message: "Point is outside the level" });
    }
  }
  if (level.goalPoint.x <= level.spawnPoint.x) {
    ctx.addIssue({ code: "custom", path: ["goalPoint"], message: "Goal must be ahead of the spawn point" });
  }
});

const reportBase = z.object({
  attempt: z.number().int().min(1).max(4),
  telemetrySummary: z.string().trim().min(1).max(4096),
});

export const qaFailureReportSchema = z.discriminatedUnion("passed", [
  reportBase.extend({ passed: z.literal(true) }).strict(),
  reportBase.extend({
    passed: z.literal(false),
    failureType: z.enum(["UNREACHABLE_GAP", "CEILING_BLOCK", "SOFT_LOCK", "HAZARD_UNAVOIDABLE", "TIMEOUT"]),
    // A player can fall past the level boundary before the engine records the failure.
    failedAtCoords: z.object({ x: z.number().finite(), y: z.number().finite() }).strict().optional(),
    offendingPlatformIds: z.array(id).min(1).max(256).optional(),
    failureCaptureStep: z.number().int().positive().optional(),
    screenshotUrl: z.string().min(1).max(2048).optional(),
  }).strict(),
]);

export type QAFailureReport = z.infer<typeof qaFailureReportSchema>;

const frameIndex = z.number().int().min(0).max(5);
const frameRange = z.tuple([frameIndex, frameIndex]).refine(([start, end]) => start <= end, {
  message: "Animation frames must be ordered",
});
const hitbox = z.object({
  offsetX: z.number().int().min(0).max(63),
  offsetY: z.number().int().min(0).max(63),
  width: z.number().int().min(1).max(64),
  height: z.number().int().min(1).max(64),
}).strict().refine((box) => box.offsetX + box.width <= 64 && box.offsetY + box.height <= 64, {
  message: "Hitbox extends outside the sprite frame",
});

function templateSpriteSchema<Url extends string>(url: Url) {
  return z.object({
    url: z.literal(url),
    frameWidth: z.literal(64),
    frameHeight: z.literal(64),
    animations: z.object({ idle: frameRange, run: frameRange, jump: frameRange }).strict(),
    hitbox,
  }).strict();
}

const assetsSchema = z.object({
  playerSprite: templateSpriteSchema("res://assets/player.png"),
  enemySprite: templateSpriteSchema("res://assets/enemy.png"),
  tilesetUrl: z.literal("res://assets/tileset.png"),
  backgroundUrl: z.literal("res://assets/background.png"),
}).strict();

export const gameSpecSchema = z.object({
  version: z.literal("1.0"),
  projectId: id,
  template: factoryTemplateSchema,
  theme: platformerThemeSchema,
  branding: z.object({
    ctaText: z.string().trim().min(1).max(80),
    ctaUrl: z.string().url().regex(/^https:\/\//),
    primaryColorHex: brandColorSchema,
    logoAssetUrl: z.string().url().regex(/^https:\/\//).optional(),
  }).strict().or(z.object({ primaryColorHex: brandColorSchema }).strict()).optional(),
  physics: physicsSchema,
  assets: assetsSchema,
  level: levelSchema,
  qaConfig: z.object({
    maxPlaytestSeconds: z.number().int().min(1).max(120),
    requireGoalReached: z.literal(true),
    injectDemoBug: z.boolean().optional(),
  }).strict(),
}).strict();

export type GameSpecIR = z.infer<typeof gameSpecSchema>;

function templateSprite(url: string) {
  return {
    url,
    frameWidth: 64,
    frameHeight: 64,
    animations: { idle: [0, 1], run: [2, 4], jump: [5, 5] },
    hitbox: { offsetX: 20, offsetY: 16, width: 24, height: 48 },
  };
}

export function createPlatformerSpec(
  projectId: string,
  injectDemoBug: boolean,
  theme: PlatformerTheme = "space",
): GameSpecIR {
  return createFactorySpec(projectId, injectDemoBug, theme, "platformer_2d");
}

export function createFactorySpec(
  projectId: string,
  injectDemoBug = false,
  theme: PlatformerTheme = "space",
  template: FactoryTemplate = "platformer_2d",
  brandColor?: string,
): GameSpecIR {
  const gravity = 980;
  const playerSpeed = 260;
  const jumpVelocity = -480;
  return gameSpecSchema.parse({
    version: "1.0",
    projectId,
    template,
    theme,
    ...(brandColor ? { branding: { primaryColorHex: brandColor } } : {}),
    physics: { gravity, playerSpeed, jumpVelocity, ...jumpLimits(gravity, playerSpeed, jumpVelocity) },
    assets: {
      playerSprite: templateSprite("res://assets/player.png"),
      enemySprite: templateSprite("res://assets/enemy.png"),
      tilesetUrl: "res://assets/tileset.png",
      backgroundUrl: "res://assets/background.png",
    },
    level: {
      widthPx: 1200, heightPx: 540,
      spawnPoint: { x: 54, y: 320 },
      goalPoint: { x: 1110, y: 335 },
      platforms: [
        { id: "p1", type: "solid", x: 0, y: 360, width: injectDemoBug ? 120 : 400, height: 48 },
        { id: "p2", type: "solid", x: 500, y: 360, width: 240, height: 48 },
        { id: "p3", type: "solid", x: 840, y: 360, width: 360, height: 48 },
      ],
      collectibles: template === "endless_runner" ? [
        { id: "opening", x: 95, y: 340, points: 1 },
        { id: "landing", x: 670, y: 340, points: 1 },
        { id: "finish", x: 1040, y: 340, points: 1 },
      ] : [],
      enemies: [],
    },
    qaConfig: { maxPlaytestSeconds: 30, requireGoalReached: true, injectDemoBug },
  });
}
