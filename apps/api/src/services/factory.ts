import { hash } from "node:crypto";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gameSpecSchema, qaFailureReportSchema, type GameSpecIR, type QAFailureReport } from "@game-studio/config";
import type { FactoryAttempt, FactoryRunResult } from "@game-studio/types";
import { prepareFactorySprites } from "./factory-sprites.js";
import { newId } from "../utils/ids.js";

export const factoryTemplateDirectory = fileURLToPath(new URL("../../../../templates/platformer_2d/", import.meta.url));
const exec = promisify(execFile);
const MAX_REPAIRS = 3;
export const factoryAssetNames = ["player", "enemy", "tileset", "background"] as const;

export function isFactoryProjectSource(file: string) {
  return /^[\w-]+\.(gd|tscn)$/.test(file) || ["project.godot", "export_presets.cfg", "web-touch.js"].includes(file);
}

export function godotExecutable(configured?: string): string {
  if (configured) return configured;
  const installed = path.join(homedir(), ".local/bin/godot_bin/Godot");
  return existsSync(installed) ? installed : "godot";
}

async function writeJson(file: string, value: unknown) {
  await fs.writeFile(file, JSON.stringify(value, null, 2) + "\n");
}

function repairGap(spec: GameSpecIR, report: QAFailureReport): FactoryAttempt["patch"] {
  if (report.passed || report.failureType !== "UNREACHABLE_GAP" || report.offendingPlatformIds?.length !== 2) return;
  const [from, to] = report.offendingPlatformIds;
  const platforms = spec.level.platforms;
  const index = platforms.findIndex(platform => platform.id === from);
  const left = platforms[index];
  const acrossSeam = spec.template === "endless_runner" && index === platforms.length - 1;
  const right = platforms[acrossSeam ? 0 : index + 1];
  if (!left || !right || right.id !== to || left.type !== "solid" || right.type !== "solid") return;
  const { gravity, jumpVelocity, playerSpeed } = spec.physics;
  const rise = left.y - right.y;
  const discriminant = jumpVelocity ** 2 - 2 * gravity * rise;
  if (discriminant < 0) return;
  // The descending crossing of the landing height determines the usable horizontal range.
  const flightSeconds = (-jumpVelocity + Math.sqrt(discriminant)) / gravity;
  const jumpRange = Math.floor(playerSpeed * flightSeconds);
  const landingX = right.x + (acrossSeam ? spec.level.widthPx : 0);
  const width = Math.min(spec.level.widthPx - left.x, Math.floor(landingX - left.x - jumpRange * 0.65));
  if (width <= left.width) return;
  const before = left.width;
  left.width = width;
  return {
    op: "replace", path: `/level/platforms/${index}/width`, before, value: width,
    description: `Extended ${from} from ${before} to ${width}px so the player can jump to ${to}.`,
  };
}

/** Each invocation gets a fresh project. The editable output and every QA input are retained. */
export async function compileAndVerify(input: unknown, runsDir: string, binary: string, characterImage?: Buffer,
  onAttempt?: (record: FactoryAttempt, failureFrame?: Buffer, repairFrame?: Buffer) => void | Promise<void>): Promise<FactoryRunResult> {
  const spec = gameSpecSchema.parse(input);
  const runId = newId("run");
  const runDir = path.join(runsDir, runId);
  await fs.mkdir(runsDir, { recursive: true });
  await fs.mkdir(runDir);
  const projectPath = path.join(runDir, "game");
  await fs.cp(factoryTemplateDirectory, projectPath, {
    recursive: true,
    filter: source => {
      const file = path.relative(factoryTemplateDirectory, source);
      return file === "" || file === "assets" || /^assets[/\\]\w+\.png$/.test(file)
        || isFactoryProjectSource(file);
    },
  });
  try {
    await prepareFactorySprites(projectPath, spec, characterImage);
  } catch (error) {
    // No playtest evidence exists until the assets are ready.
    await fs.rm(runDir, { recursive: true, force: true });
    throw error;
  }
  const result: FactoryRunResult = { projectId: spec.projectId, runId, projectPath, passed: false, attempts: [] };
  const assetDigests = Object.fromEntries(await Promise.all(factoryAssetNames.map(async name => {
    const bytes = await fs.readFile(path.join(projectPath, "assets", name + ".png"));
    return [name, hash("sha256", bytes)];
  })));
  const levelFile = path.join(projectPath, "level_spec.json");
  for (let attempt = 1; attempt <= MAX_REPAIRS + 1; attempt++) {
    const evidence = path.join(runDir, `attempt-${attempt}`);
    await fs.mkdir(evidence);
    await writeJson(levelFile, gameSpecSchema.parse(spec));
    await fs.copyFile(levelFile, path.join(evidence, "level_spec.json"));
    const args = ["--headless", "--path", projectPath, "--fixed-fps", "60", "--time-scale", "5",
      "--", "--qa-mode", `--attempt=${attempt}`];
    const previous = result.attempts.at(-1)?.report;
    if (previous?.failureCaptureStep && previous.failedAtCoords) {
      args.push(`--compare-step=${previous.failureCaptureStep}`, `--compare-x=${previous.failedAtCoords.x}`, `--compare-y=${previous.failedAtCoords.y}`);
    }
    try {
      const { stdout, stderr } = await exec(binary, args, { timeout: 30_000, killSignal: "SIGKILL" });
      await fs.writeFile(path.join(evidence, "godot.log"), stdout + stderr);
    } catch (error) {
      const err = error as NodeJS.ErrnoException & { stdout?: string; stderr?: string };
      await fs.writeFile(path.join(evidence, "godot.log"), [err.message, err.stdout, err.stderr].join("\n"));
      if (err.code === "ENOENT") throw new Error("Godot executable missing. Set GODOT_BIN on the API host.");
      throw new Error(`Godot failed to complete QA. See ${path.join(evidence, "godot.log")}`);
    }
    const reportFile = path.join(projectPath, "qa_report.json");
    const report = qaFailureReportSchema.parse(JSON.parse(await fs.readFile(reportFile, "utf8")));
    if (report.attempt !== attempt) throw new Error("Godot returned a report for a different attempt.");
    await fs.rename(reportFile, path.join(evidence, "qa_report.json"));
    await fs.rename(path.join(projectPath, "telemetry.jsonl"), path.join(evidence, "telemetry.jsonl"));
    if (!report.passed) {
      await fs.rename(path.join(projectPath, "qa_failure_frame.png"), path.join(evidence, "qa_failure_frame.png"));
      report.screenshotUrl = `attempt-${attempt}/qa_failure_frame.png`;
    }

    let repairFrame: Buffer | undefined;
    if (previous?.failureCaptureStep) {
      const comparison = path.join(runDir, `attempt-${previous.attempt}`, "qa_repair_frame.png");
      try {
        await fs.rename(path.join(projectPath, "qa_repair_frame.png"), comparison);
        if (onAttempt) repairFrame = await fs.readFile(comparison);
      } catch (error) {
        // A repaired run can finish before the original failure step.
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
    const record: FactoryAttempt = { report };
    result.attempts.push(record);
    if (!report.passed && attempt <= MAX_REPAIRS) {
      record.patch = repairGap(spec, report);
      if (record.patch) await writeJson(path.join(evidence, "patch.json"), record.patch);
    }
    if (onAttempt) {
      const frame = report.passed ? undefined : await fs.readFile(path.join(evidence, "qa_failure_frame.png"));
      await onAttempt(record, frame, repairFrame);
    }
    result.passed = report.passed;
    if (report.passed || !record.patch) break;
  }
  await writeJson(path.join(runDir, "result.json"), { ...result, assetDigests });
  return result;
}
