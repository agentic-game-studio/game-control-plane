import path from "node:path";
import { z } from "zod";
import { createPlatformerSpec, platformerThemeSchema } from "@game-studio/config";
import type { BoothState } from "@game-studio/types";
import { loadConfig } from "../config.js";
import { logger } from "../utils/logger.js";
import { broadcastEvent, getOrCreateData, writeData } from "./data-store.js";
import { compileAndVerify, godotExecutable } from "./factory.js";
import { characterImageSchema } from "./factory-character.js";
import { FactoryPublishError, publishFactoryRun } from "./factory-publish.js";
import { InvalidSpriteError } from "./factory-sprites.js";
import { PhotoSegmentationError } from "./factory-photo.js";
import { factoryRunsDirectory } from "./factory-workspace.js";

export const boothRequestSchema = z.object({
  theme: platformerThemeSchema.default("space"),
  injectDemoBug: z.boolean().default(false),
  characterImage: characterImageSchema.optional(),
  share: z.literal(true),
}).strict();

const activeSchema = z.object({
  runId: z.string().regex(/^run-[0-9a-f-]{36}$/),
  url: z.string().regex(/^https:\/\/[0-9a-f]{8}\.[a-z0-9-]+\.pages\.dev$/),
  qrDataUrl: z.string().startsWith("data:image/png;base64,"),
}).nullable();
const activeFile = "factory-booth-active.json";
const projectId = "ces-booth";
let initialized: Promise<void> | undefined;
let busy = false;
let state: BoothState = { phase: "idle", demo: false, attempts: [], failureFrames: {}, active: null };

export async function readBooth(): Promise<BoothState> {
  initialized ??= getOrCreateData(activeFile, () => null).then(value => {
    const active = activeSchema.parse(value);
    if (active) state = { ...state, phase: "ready", active };
  }).catch(error => {
    initialized = undefined;
    throw error;
  });
  await initialized;
  return state;
}

type BoothRequest = z.infer<typeof boothRequestSchema>;

async function buildBooth({ theme, injectDemoBug, characterImage }: BoothRequest) {
  const binary = godotExecutable(loadConfig().GODOT_BIN);
  const directory = await factoryRunsDirectory(projectId);
  const image = characterImage ? Buffer.from(characterImage, "base64") : undefined;
  const result = await compileAndVerify(createPlatformerSpec(projectId, injectDemoBug, theme), directory, binary, image,
    (attempt, frame) => {
      const failureFrames = frame
        ? { ...state.failureFrames, [attempt.report.attempt]: "data:image/png;base64," + frame.toString("base64") }
        : state.failureFrames;
      state = { ...state, attempts: [...state.attempts, attempt], failureFrames };
      broadcastEvent({ type: "booth:attempt" });
    });
  if (!result.passed) {
    state = { ...state, phase: "failed", error: "Godot could not verify this level." };
    return;
  }
  state = { ...state, phase: "publishing" };
  const publication = await publishFactoryRun(path.dirname(result.projectPath), binary);
  const active = { runId: result.runId, ...publication };
  await writeData(activeFile, active);
  state = { ...state, phase: "ready", active };
}

export function startBooth(request: BoothRequest): Promise<BoothState> | undefined {
  if (busy) return;
  busy = true;
  return readBooth().then(previous => {
    state = { phase: "building", active: previous.active, attempts: [], failureFrames: {}, demo: request.injectDemoBug };
    void buildBooth(request).catch(error => {
      logger.error({ err: error }, "Booth run failed");
      const message = error instanceof InvalidSpriteError || error instanceof PhotoSegmentationError || error instanceof FactoryPublishError
        ? error.message : "The booth run failed. Check the API log for details.";
      state = { ...state, phase: "failed", error: message };
    }).finally(() => { busy = false; });
    return state;
  }, error => {
    busy = false;
    throw error;
  });
}
