import { lstat, mkdir } from "node:fs/promises";
import path from "node:path";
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
