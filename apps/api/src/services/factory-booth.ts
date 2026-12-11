import path from "node:path";
import { z } from "zod";
import { createPlatformerSpec, platformerThemeSchema } from "@game-studio/config";
import type { BoothState } from "@game-studio/types";
import { loadConfig } from "../config.js";
import { logger } from "../utils/logger.js";
import { broadcastEvent, getOrCreateData, readData, withFileLock, writeData } from "./data-store.js";
import { compileAndVerify, godotExecutable } from "./factory.js";
import { characterImageSchema } from "./factory-character.js";
import { FactoryPublishError, publishFactoryRun, readFactoryPublication } from "./factory-publish.js";
import { InvalidSpriteError } from "./factory-sprites.js";
import { PhotoSegmentationError } from "./factory-photo.js";
import { factoryRunsDirectory } from "./factory-workspace.js";

export const boothRequestIdSchema = z.string().uuid();
export const boothRequestSchema = z.object({
  theme: platformerThemeSchema.default("space"),
  injectDemoBug: z.boolean().default(false),
  characterImage: characterImageSchema.optional(),
  share: z.literal(true),
  requestId: boothRequestIdSchema.optional(),
}).strict();

export const boothRetrySchema = z.object({ runId: z.string().regex(/^run-[0-9a-f-]{36}$/) }).strict();
const visitor = boothRetrySchema.extend({ requestId: boothRequestIdSchema.optional() });
const activeSchema = visitor.extend({
  url: z.string().regex(/^https:\/\/[0-9a-f]{8}\.[a-z0-9-]+\.pages\.dev$/),
  qrDataUrl: z.string().startsWith("data:image/png;base64,"),
}).nullable();
const checkpoint = z.object({
  active: activeSchema,
  building: z.object({ requestId: boothRequestIdSchema.optional() }).optional(),
  pending: visitor.optional(),
});
const activeFile = "factory-booth-active.json";
const projectId = "ces-booth";
let initialized: Promise<void> | undefined;
let busy = false;
let state: BoothState = { phase: "idle", demo: false, attempts: [], failureFrames: {}, active: null };

function visitorFile(requestId: string) {
  return "factory-booth-visitor-" + boothRequestIdSchema.parse(requestId) + ".json";
}

// A historical record is null for a request that never published. The current request lives in the booth checkpoint.
async function readVisitorRecord(requestId: string) {
  try {
    return activeSchema.parse(await readData(visitorFile(requestId)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export async function readBoothPublication(requestId: string): Promise<BoothState["active"]> {
  const current = await readBooth();
  if (current.active?.requestId === requestId) return current.active;
  return await readVisitorRecord(requestId) ?? null;
}

export async function readBooth(): Promise<BoothState> {
  initialized ??= getOrCreateData<unknown>(activeFile, () => null).then(async value => {
    // Older installations saved the active publication directly.
    const { active, pending, building } = checkpoint.or(activeSchema.transform(active => ({ active, pending: undefined, building: undefined }))).parse(value);
    if (pending) {
      state = { ...state, phase: "failed", active, requestId: pending.requestId, pendingRunId: pending.runId,
        error: "Publication was interrupted. Retry to recover this game." };
      try {
        const runDir = path.join(await factoryRunsDirectory(projectId), pending.runId);
        const published = await readFactoryPublication(runDir);
        if (published) await activate({ ...pending, ...published });
      } catch (error) {
        logger.error({ err: error, runId: pending.runId }, "Could not restore booth publication");
      }
    } else if (building) {
      state = { ...state, phase: "failed", active, requestId: building.requestId,
        error: "This game did not finish verification. Select your photo again if you used one, then start a new build." };
    } else if (active) {
      state = { ...state, phase: "ready", active, requestId: active.requestId };
    }
  }).catch(error => {
    initialized = undefined;
    throw error;
  });
  await initialized;
  return state;
}

type BoothRequest = z.infer<typeof boothRequestSchema>;

async function buildBooth({ theme, injectDemoBug, characterImage, requestId }: BoothRequest) {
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
  const pending = { runId: result.runId, requestId };
  state = { ...state, phase: "publishing", pendingRunId: result.runId };
  await publishBooth(pending);
}

async function activate(active: NonNullable<BoothState["active"]>) {
  // Backfill the previous active receipt for installations upgrading from the single-game checkpoint.
  const previous = state.active;
  if (previous?.requestId) await getOrCreateData(visitorFile(previous.requestId), () => previous);
  if (active.requestId) await writeData(visitorFile(active.requestId), active);
  await writeData(activeFile, { active });
  state = { ...state, phase: "ready", active, pendingRunId: undefined, error: undefined };
}

async function publishBooth(pending: z.infer<typeof visitor>) {
  await writeData(activeFile, { active: state.active, pending });
  const directory = await factoryRunsDirectory(projectId);
  const publication = await publishFactoryRun(path.join(directory, pending.runId), godotExecutable(loadConfig().GODOT_BIN));
  await activate({ ...pending, ...publication });
}

function runInBackground(operation: Promise<void>) {
  void operation.catch(error => {
    logger.error({ err: error }, "Booth run failed");
    const message = error instanceof InvalidSpriteError || error instanceof PhotoSegmentationError || error instanceof FactoryPublishError
      ? error.message : "The booth run failed. Check the API log for details.";
    state = { ...state, phase: "failed", error: message };
  }).finally(() => { busy = false; });
}

export async function startBooth(request: BoothRequest): Promise<BoothState | undefined> {
  await readBooth();
  return withFileLock("factory-booth-admission", async () => {
    if (request.requestId && (state.requestId === request.requestId || state.active?.requestId === request.requestId)) return state;
    if (busy) return;
    busy = true;
    try {
      if (request.requestId && await readVisitorRecord(request.requestId) !== undefined) {
        busy = false;
        return state;
      }
      // Archive the outgoing request before replacing its checkpoint. A failed write leaves the incoming ID free to retry.
      if (state.requestId && state.requestId !== state.active?.requestId) {
        await getOrCreateData(visitorFile(state.requestId), () => null);
      }
      await writeData(activeFile, { active: state.active, building: { requestId: request.requestId } });
      state = { phase: "building", active: state.active, requestId: request.requestId, attempts: [], failureFrames: {}, demo: request.injectDemoBug };
      runInBackground(buildBooth(request));
      return state;
    } catch (error) {
      busy = false;
      throw error;
    }
  });
}

export async function retryBooth(runId: string): Promise<BoothState | undefined> {
  await readBooth();
  if (busy || state.phase !== "failed" || state.pendingRunId !== runId) return;
  busy = true;
  state = { ...state, phase: "publishing", error: undefined };
  runInBackground(publishBooth({ runId, requestId: state.requestId }));
  return state;
}
