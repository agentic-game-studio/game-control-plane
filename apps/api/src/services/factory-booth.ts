import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { brandColorSchema, createFactorySpec, factoryTemplateSchema, platformerThemeSchema, qaFailureReportSchema } from "@game-studio/config";
import type { BoothState } from "@game-studio/types";
import { loadConfig } from "../config.js";
import { logger } from "../utils/logger.js";
import { broadcastEvent, getOrCreateData, readData, withFileLock, writeData } from "./data-store.js";
import { compileAndVerify, godotExecutable } from "./factory.js";
import { characterImageSchema, characterPromptSchema, CharacterProviderError, resolveFactoryCharacter } from "./factory-character.js";
import { FactoryPublishError, publishFactoryRun, readFactoryPublication } from "./factory-publish.js";
import { InvalidSpriteError } from "./factory-sprites.js";
import { PhotoSegmentationError } from "./factory-photo.js";
import { resolveProjectWorkspace } from "../utils/workspace.js";
import { factoryRunsDirectory, readFactoryFrames } from "./factory-workspace.js";

export const boothRequestIdSchema = z.string().uuid();
export const boothRequestSchema = z.object({
  template: factoryTemplateSchema.optional(),
  theme: platformerThemeSchema.default("space"),
  injectDemoBug: z.boolean().default(false),
  characterImage: characterImageSchema.optional(),
  brandColor: brandColorSchema.optional(),
  characterPrompt: characterPromptSchema.optional(),
  share: z.literal(true),
  requestId: boothRequestIdSchema.optional(),
}).strict().refine(body => !(body.characterImage && body.characterPrompt), {
  message: "Choose a character image or a prompt.",
});

export const boothRetrySchema = z.object({ runId: z.string().regex(/^run-[0-9a-f-]{36}$/) }).strict();
const visitor = boothRetrySchema.extend({ requestId: boothRequestIdSchema.optional() });
const activeSchema = visitor.extend({
  url: z.string().regex(/^https:\/\/[0-9a-f]{8}\.[a-z0-9-]+\.pages\.dev$/),
  qrDataUrl: z.string().startsWith("data:image/png;base64,"),
}).nullable();
const checkpoint = z.object({
  active: activeSchema,
  demo: z.boolean().optional(),
  building: z.object({ requestId: boothRequestIdSchema.optional() }).optional(),
  pending: visitor.optional(),
  failed: z.object({ requestId: boothRequestIdSchema.optional(), runId: boothRetrySchema.shape.runId.optional(), error: z.string() }).optional(),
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

const attemptsSchema = z.array(z.object({
  report: qaFailureReportSchema,
  patch: z.object({
    op: z.literal("replace"), path: z.string(), before: z.number(), value: z.number(), description: z.string(),
  }).optional(),
})).min(1).max(4);

async function restoreEvidence(runId: string, passed: boolean) {
  try {
    const runDir = path.join(await factoryRunsDirectory(projectId), runId);
    const manifest = JSON.parse(await readFile(resolveProjectWorkspace(path.join(runDir, "result.json")), "utf8"));
    if (manifest.projectId !== projectId || manifest.runId !== runId || manifest.passed !== passed) return;
    const attempts = attemptsSchema.parse(manifest.attempts);
    const [failureFrames, repairFrames] = await Promise.all([
      readFactoryFrames(runDir, attempts, "qa_failure_frame.png"),
      readFactoryFrames(runDir, attempts, "qa_repair_frame.png"),
    ]);
    state = { ...state, attempts, failureFrames, repairFrames };
  } catch (error) {
    logger.warn({ err: error, runId }, "Could not restore booth verification evidence");
  }
}

export async function readBooth(): Promise<BoothState> {
  initialized ??= getOrCreateData<unknown>(activeFile, () => null).then(async value => {
    // Older installations saved the active publication directly.
    const { active, pending, building, failed, demo } = checkpoint.or(
      activeSchema.transform((active): z.infer<typeof checkpoint> => ({ active })),
    ).parse(value);
    state = { ...state, demo: demo ?? false };
    if (pending) {
      await restoreEvidence(pending.runId, true);
      state = { ...state, phase: "failed", active, requestId: pending.requestId, pendingRunId: pending.runId,
        error: "Publication was interrupted. Retry to recover this game." };
      try {
        const runDir = path.join(await factoryRunsDirectory(projectId), pending.runId);
        const published = await readFactoryPublication(runDir);
        if (published) await activate({ ...pending, ...published });
      } catch (error) {
        logger.error({ err: error, runId: pending.runId }, "Could not restore booth publication");
      }
    } else if (failed) {
      if (failed.runId) await restoreEvidence(failed.runId, false);
      state = { ...state, phase: "failed", active, requestId: failed.requestId, error: failed.error };
    } else if (building) {
      state = { ...state, phase: "failed", active, requestId: building.requestId,
        error: "This game did not finish verification. Select your photo again if you used one, then start a new build." };
    } else if (active) {
      await restoreEvidence(active.runId, true);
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

async function buildBooth(request: BoothRequest) {
  const { theme, injectDemoBug, template, requestId } = request;
  const binary = godotExecutable(loadConfig().GODOT_BIN);
  const directory = await factoryRunsDirectory(projectId);
  const image = await resolveFactoryCharacter(request);
  const result = await compileAndVerify(createFactorySpec(projectId, injectDemoBug, theme, template, request.brandColor), directory, binary, image,
    (attempt, frame, repairFrame) => {
      const failureFrames = frame
        ? { ...state.failureFrames, [attempt.report.attempt]: "data:image/png;base64," + frame.toString("base64") }
        : state.failureFrames;
      const repairFrames = repairFrame
        ? { ...state.repairFrames, [attempt.report.attempt - 1]: "data:image/png;base64," + repairFrame.toString("base64") }
        : state.repairFrames;
      state = { ...state, attempts: [...state.attempts, attempt], failureFrames, repairFrames };
      broadcastEvent({ type: "booth:attempt" });
    });
  if (!result.passed) {
    await failBuild("Godot could not verify this level.", result.runId);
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
  await writeData(activeFile, { active, demo: state.demo });
  state = { ...state, phase: "ready", active, pendingRunId: undefined, error: undefined };
}

async function publishBooth(pending: z.infer<typeof visitor>) {
  await writeData(activeFile, { active: state.active, pending, demo: state.demo });
  const directory = await factoryRunsDirectory(projectId);
  const publication = await publishFactoryRun(path.join(directory, pending.runId), godotExecutable(loadConfig().GODOT_BIN));
  await activate({ ...pending, ...publication });
}

async function failBuild(error: string, runId?: string) {
  const { active, demo, requestId } = state;
  try {
    await writeData(activeFile, { active, demo, failed: { requestId, runId, error } });
  } catch (cause) {
    logger.error({ err: cause, runId }, "Could not checkpoint failed booth build");
  }
  state = { ...state, phase: "failed", error };
}

function runInBackground(operation: Promise<void>) {
  void operation.catch(async error => {
    logger.error({ err: error }, "Booth run failed");
    const message = error instanceof InvalidSpriteError || error instanceof PhotoSegmentationError || error instanceof FactoryPublishError || error instanceof CharacterProviderError
      ? error.message : "The booth run failed. Check the API log for details.";
    if (state.pendingRunId) state = { ...state, phase: "failed", error: message };
    else await failBuild(message);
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
      await writeData(activeFile, { active: state.active, demo: request.injectDemoBug, building: { requestId: request.requestId } });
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
