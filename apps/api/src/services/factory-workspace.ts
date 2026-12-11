import { constants } from "node:fs";
import { lstat, mkdir, open, realpath } from "node:fs/promises";
import path from "node:path";
import type { FactoryAttempt } from "@game-studio/types";
import { loadConfig } from "../config.js";
import { resolveProjectWorkspace } from "../utils/workspace.js";

export async function factoryRunsDirectory(id: string) {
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

export async function readFactoryFrames(runDir: string, attempts: FactoryAttempt[], filename: "qa_failure_frame.png" | "qa_repair_frame.png"): Promise<Record<string, string>> {
  const frames: Record<string, string> = {};
  for (const { report } of attempts) {
    if (report.passed || !Number.isSafeInteger(report.attempt) || report.attempt < 1) continue;
    const name = path.join(`attempt-${report.attempt}`, filename);
    const file = resolveProjectWorkspace(path.join(runDir, name));
    try {
      if (await realpath(file) !== path.join(await realpath(runDir), name)) continue;
      const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const stat = await handle.stat();
        if (stat.isFile() && stat.size <= 1024 * 1024) {
          frames[report.attempt] = "data:image/png;base64," + await handle.readFile("base64");
        }
      } finally {
        await handle.close();
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  return frames;
}
