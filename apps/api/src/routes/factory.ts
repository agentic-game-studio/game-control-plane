import { Router } from "express";
import { lstat, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { createPlatformerSpec, platformerThemeSchema } from "@game-studio/config";
import type { DashboardData, FactoryRunResult } from "@game-studio/types";
import { loadConfig } from "../config.js";
import { broadcastEvent, readData, updateData } from "../services/data-store.js";
import { compileAndVerify, godotExecutable } from "../services/factory.js";
import { ProjectNotFoundError } from "../utils/errors.js";
import { resolveProjectWorkspace } from "../utils/workspace.js";

const projectId = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/);
const requestSchema = z.object({
  projectId, theme: platformerThemeSchema.default("space"), injectDemoBug: z.boolean().default(false),
}).strict();

export const factoryRouter: Router = Router();

async function factoryRunsDirectory(id: string) {
  const root = path.resolve(loadConfig().WORKSPACE_DIR);
  const target = resolveProjectWorkspace(path.join("playable-factory", id));
  // Validate each existing ancestor, including when the final directory is new.
  await mkdir(root, { recursive: true });
  let current = root;
  for (const part of path.relative(root, target).split(path.sep)) {
    current = path.join(current, part);
    try {
      await mkdir(current);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    if (!(await lstat(current)).isDirectory()) throw new Error("Invalid factory workspace directory.");
  }
  return current;
}

factoryRouter.post("/runs", async (req, res, next) => {
  const parsed = requestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, error: parsed.error.issues[0].message });
    return;
  }
  const { projectId: id, theme, injectDemoBug } = parsed.data;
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
    const output = await factoryRunsDirectory(id);
    const result = await compileAndVerify(createPlatformerSpec(id, injectDemoBug, theme), output,
      godotExecutable(loadConfig().GODOT_BIN));
    const dashboard = await updateData<DashboardData>("dashboard.json", data => {
      const current = data.projects.find(entry => entry.id === id);
      if (!current) throw new ProjectNotFoundError(id);
      current.latestFactoryRunId = result.runId;
      if (result.passed) current.workspacePath = path.relative(loadConfig().WORKSPACE_DIR, result.projectPath);
      current.updatedAt = new Date().toISOString();
      return data;
    });
    broadcastEvent({ type: "project:updated", project: dashboard.projects.find(entry => entry.id === id)! });
    res.status(201).json({ success: true, data: result });
  } catch (error) {
    if (error instanceof ProjectNotFoundError) {
      res.status(404).json({ success: false, error: "Project not found" });
    } else if (error instanceof Error && error.message.startsWith("Godot executable missing.")) {
      res.status(503).json({ success: false, error: error.message });
    } else {
      next(error);
    }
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
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
});
