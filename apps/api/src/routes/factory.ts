import { Router, type RequestHandler } from "express";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { brandColorSchema, createFactorySpec, factoryTemplateSchema, platformerThemeSchema } from "@game-studio/config";
import type { DashboardData, FactoryRunResult } from "@game-studio/types";
import { loadConfig } from "../config.js";
import { broadcastEvent, readData, updateData } from "../services/data-store.js";
import { boothRequestIdSchema, boothRequestSchema, boothRetrySchema, readBooth, readBoothPublication, retryBooth, startBooth } from "../services/factory-booth.js";
import { factoryRunsDirectory, readFactoryFrames } from "../services/factory-workspace.js";
import { compileAndVerify, godotExecutable } from "../services/factory.js";
import { characterImageSchema, characterPromptSchema, CharacterProviderError, resolveFactoryCharacter } from "../services/factory-character.js";
import { AdPackageError, exportFactoryArchive, FactorySnapshotChangedError } from "../services/factory-web-export.js";
import { FactoryPublishError, publishFactoryRun, readFactoryPublication } from "../services/factory-publish.js";
import { PhotoSegmentationError } from "../services/factory-photo.js";
import { InvalidSpriteError } from "../services/factory-sprites.js";
import { ProjectNotFoundError } from "../utils/errors.js";
import { resolveProjectWorkspace } from "../utils/workspace.js";

const projectId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/);
const requestSchema = z.object({
  template: factoryTemplateSchema.optional(),
  projectId, theme: platformerThemeSchema.default("space"), injectDemoBug: z.boolean().default(false),
  characterImage: characterImageSchema.optional(),
  brandColor: brandColorSchema.optional(),
  characterPrompt: characterPromptSchema.optional(),
}).strict().refine(body => !(body.characterImage && body.characterPrompt), {
  message: "Choose a character image or a prompt.",
});

export const factoryRouter: Router = Router();

factoryRouter.get("/booth", async (_req, res, next) => {
  try {
    res.set("Cache-Control", "no-store").json({ success: true, data: await readBooth() });
  } catch (error) {
    next(error);
  }
});

factoryRouter.get("/booth/publications/:requestId", async (req, res, next) => {
  const id = boothRequestIdSchema.safeParse(req.params.requestId);
  if (!id.success) {
    res.status(400).json({ success: false, error: "Invalid visitor request ID." });
    return;
  }
  try {
    res.set("Cache-Control", "no-store").json({ success: true, data: await readBoothPublication(id.data) });
  } catch (error) {
    next(error);
  }
});

factoryRouter.post("/booth/runs", async (req, res, next) => {
  const parsed = boothRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: parsed.error.issues[0].message });
    return;
  }
  try {
    const started = await startBooth(parsed.data);
    if (!started) {
      res.status(409).json({ success: false, error: "A booth run is already in progress." });
      return;
    }
    res.status(202).json({ success: true, data: started });
  } catch (error) {
    next(error);
  }
});

factoryRouter.post("/booth/retry", async (req, res, next) => {
  const parsed = boothRetrySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: "A verified booth run ID is required." });
    return;
  }
  try {
    const started = await retryBooth(parsed.data.runId);
    if (!started) {
      res.status(409).json({ success: false, error: "This booth run is no longer waiting for publication." });
      return;
    }
    res.status(202).json({ success: true, data: started });
  } catch (error) {
    next(error);
  }
});

factoryRouter.post("/runs", async (req, res, next) => {
  const parsed = requestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: parsed.error.issues[0].message });
    return;
  }
  const { projectId: id, theme, injectDemoBug, template, characterPrompt } = parsed.data;
  try {
    const { projects } = await readData<DashboardData>("dashboard.json");
    const project = projects.find(entry => entry.id === id);
    if (!project) {
      res.status(404).json({ success: false, error: "Project not found" });
      return;
    }
    if (project.workflow !== "playable-factory") {
      res.status(409).json({ success: false, error: "Create a Playable Factory project to run the compiler." });
      return;
    }
    const source = await resolveFactoryCharacter(parsed.data);
    const output = await factoryRunsDirectory(id);
    const result = await compileAndVerify(createFactorySpec(id, injectDemoBug, theme, template, parsed.data.brandColor), output,
      godotExecutable(loadConfig().GODOT_BIN), source);
    const dashboard = await updateData<DashboardData>("dashboard.json", data => {
      const current = data.projects.find(entry => entry.id === id);
      if (!current) throw new ProjectNotFoundError(id);
      current.latestFactoryRunId = result.runId;
      if (result.passed) current.workspacePath = path.relative(loadConfig().WORKSPACE_DIR, result.projectPath);
      current.updatedAt = new Date().toISOString();
      return data;
    });
    broadcastEvent({ type: "project:updated", project: dashboard.projects.find(entry => entry.id === id)! });
    [result.failureFrames, result.repairFrames] = await Promise.all([
      readFactoryFrames(path.join(output, result.runId), result.attempts, "qa_failure_frame.png"),
      readFactoryFrames(path.join(output, result.runId), result.attempts, "qa_repair_frame.png"),
    ]);
    res.status(201).json({ success: true, data: result });
  } catch (error) {
    if (error instanceof InvalidSpriteError) {
      res.status(characterPrompt ? 502 : 400).json({ success: false, error: error.message });
    } else if (error instanceof PhotoSegmentationError) {
      res.status(503).json({ success: false, error: error.message });
    } else if (error instanceof CharacterProviderError) {
      res.status(error.status).json({ success: false, error: error.message });
    } else if (error instanceof ProjectNotFoundError) {
      res.status(404).json({ success: false, error: "Project not found" });
    } else if (error instanceof Error && error.message.startsWith("Godot executable missing.")) {
      res.status(503).json({ success: false, error: error.message });
    } else {
      next(error);
    }
  }
});

const verifiedRun: RequestHandler = async (req, res, next) => {
  const id = projectId.safeParse(req.params.id);
  const runId = z.string().regex(/^run-[0-9a-f-]{36}$/).safeParse(req.params.runId);
  if (!id.success || !runId.success) {
    res.status(400).json({ success: false, error: "Invalid factory project or run ID." });
    return;
  }
  try {
    const { projects } = await readData<DashboardData>("dashboard.json");
    if (!projects.some(project => project.id === id.data && project.workflow === "playable-factory")) {
      res.status(404).json({ success: false, error: "Factory project not found." });
      return;
    }
    const manifest = resolveProjectWorkspace(path.join("playable-factory", id.data, runId.data, "result.json"));
    const run: FactoryRunResult = JSON.parse(await readFile(manifest, "utf8"));
    if (run.runId !== runId.data || run.projectId !== id.data || !run.passed) {
      res.status(409).json({ success: false, error: "This operation requires a verified run." });
      return;
    }
    res.locals.factoryRunDir = path.dirname(manifest);
    next();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT" && (error as NodeJS.ErrnoException).syscall === "open") {
      res.status(404).json({ success: false, error: "Factory run or export asset not found." });
    } else {
      next(error);
    }
  }
};

factoryRouter.post("/runs/:id/:runId/publish", verifiedRun, async (_req, res, next) => {
  try {
    const publication = await publishFactoryRun(res.locals.factoryRunDir, godotExecutable(loadConfig().GODOT_BIN));
    res.json({ success: true, data: publication });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT" && (error as NodeJS.ErrnoException).syscall === "open") {
      res.status(404).json({ success: false, error: "Factory run or export asset not found." });
    } else if (error instanceof FactoryPublishError || error instanceof FactorySnapshotChangedError) {
      res.status(error.status).json({ success: false, error: error.message });
    } else {
      next(error);
    }
  }
});

factoryRouter.get("/runs/:id/:runId/downloads/:format", verifiedRun, async (req, res, next) => {
  const format = req.params.format;
  if (format !== "html5" && format !== "godot" && format !== "mraid") {
    res.status(404).json({ success: false, error: "Unknown download format." });
    return;
  }
  try {
    const archive = await exportFactoryArchive(res.locals.factoryRunDir, godotExecutable(loadConfig().GODOT_BIN), format,
      typeof req.query.clickUrl === "string" ? req.query.clickUrl : undefined);
    res.attachment(`${req.params.id}-${format}.zip`).send(archive);
  } catch (error) {
    if (error instanceof AdPackageError || error instanceof FactorySnapshotChangedError) res.status(error.status).json({ success: false, error: error.message });
    else next(error);
  }
});

factoryRouter.get("/projects/:id/latest", async (req, res, next) => {
  const id = projectId.safeParse(req.params.id);
  if (!id.success) {
    res.status(400).json({ success: false, error: "Invalid project ID" });
    return;
  }
  try {
    const { projects } = await readData<DashboardData>("dashboard.json");
    const current = projects.find(entry => entry.id === id.data);
    if (!current) {
      res.status(404).json({ success: false, error: "Project not found" });
      return;
    }
    if (!current.latestFactoryRunId) {
      res.json({ success: true, data: null });
      return;
    }
    const manifest = resolveProjectWorkspace(path.join("playable-factory", current.id, current.latestFactoryRunId, "result.json"));
    const result: FactoryRunResult = JSON.parse(await readFile(manifest, "utf8"));
    const runDir = path.dirname(manifest);
    result.publication = await readFactoryPublication(runDir);
    [result.failureFrames, result.repairFrames] = await Promise.all([
      readFactoryFrames(runDir, result.attempts, "qa_failure_frame.png"),
      readFactoryFrames(runDir, result.attempts, "qa_repair_frame.png"),
    ]);
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
});
