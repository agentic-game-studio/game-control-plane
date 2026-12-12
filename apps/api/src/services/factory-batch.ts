import { hash } from "node:crypto";
import { cp, lstat, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { createFactorySpec, gameSpecSchema, type GameSpecIR } from "@game-studio/config";
import { factoryTemplateDirectory, isFactoryProjectSource } from "./factory.js";
import type { FactoryRunResult } from "@game-studio/types";

// Each course pairs an opening jump with a different landing-to-landing rhythm.
// Keeping the theme and physics fixed lets a batch compare layouts with the same character.
const courses = [
  { name: "short-hops", firstGap: 72, secondGap: 88 },
  { name: "long-opener", firstGap: 172, secondGap: 80 },
  { name: "long-finish", firstGap: 88, secondGap: 170 },
  { name: "even-strides", firstGap: 132, secondGap: 132 },
  { name: "wide-crossing", firstGap: 166, secondGap: 150 },
];

export function createBatchVariants(count: number, brandColor?: string) {
  if (!Number.isInteger(count) || count < 10 || count > 50) throw new Error("Choose 10 to 50 variants.");
  return Array.from({ length: count }, (_, index) => {
    const course = courses[Math.floor(index / 2) % courses.length];
    const extended = index % 2 === 1;
    const round = Math.floor(index / (2 * courses.length));
    const name = [course.name, extended ? "three-jumps" : "two-jumps", round + 1].join("-");
    const spec = createFactorySpec(name, false, brandColor ? "brand_custom" : "space", "platformer_2d", brandColor);
    const gaps = [course.firstGap, course.secondGap + 8 * round];
    if (extended) gaps.push(112 + 8 * round);
    let x = 0;
    spec.level.platforms = Array.from({ length: gaps.length + 1 }, (_, i) => {
      const width = i === 0 ? 320 : i === gaps.length ? 360 : 260;
      const platform = { id: `p${i + 1}`, type: "solid" as const, x, y: 360, width, height: 48 };
      x += width + (gaps[i] ?? 0);
      return platform;
    });
    spec.level.widthPx = x;
    spec.level.goalPoint.x = x - 80;
    spec.level.collectibles = spec.level.platforms.map(platform => ({
      id: `coin-${platform.id}`, points: 1, x: platform.x + Math.floor(platform.width / 2), y: platform.y - 14,
    }));
    return { name, spec };
  });
}

export interface BatchResult {
  name: string;
  runId?: string;
  passed: boolean;
  godot?: string;
  error?: string;
  file?: string;
  bytes?: number;
  sha256?: string;
}

/** Carry an archived creative and its playable project into a fresh batch directory. */
export async function reuseBatchVariant(previous: string, output: string, row: BatchResult, spec: GameSpecIR) {
  if (!row.passed || row.name !== spec.projectId || row.file !== spec.projectId + ".zip"
    || !row.runId || !/^run-[a-f0-9-]{36}$/.test(row.runId)) return false;
  const source = path.join(previous, "runs", row.runId);
  const dest = path.join(output, "runs", row.runId);
  const file = path.join(previous, row.file);
  let archive: Buffer;
  let run: FactoryRunResult & { assetDigests?: Record<string, string> };
  try {
    const info = await lstat(file);
    if (!info.isFile() || info.size !== row.bytes || info.size >= 5_000_000) return false;
    archive = await readFile(file);
    if (archive.length !== row.bytes || hash("sha256", archive) !== row.sha256) return false;
    run = JSON.parse(await readFile(path.join(source, "result.json"), "utf8"));
    if (!run.passed || run.runId !== row.runId || run.projectId !== row.name || !run.attempts.at(-1)?.report.passed) return false;
    const readSpec = async (dir: string) => gameSpecSchema.parse(JSON.parse(await readFile(path.join(source, dir, "level_spec.json"), "utf8")));
    const original = await readSpec("attempt-1");
    const expected = gameSpecSchema.parse(spec);
    // The compiler measures the actual sprites before writing the first QA input.
    expected.assets.playerSprite.hitbox = original.assets.playerSprite.hitbox;
    expected.assets.enemySprite.hitbox = original.assets.enemySprite.hitbox;
    if (!isDeepStrictEqual(expected, original)) return false;
    const sources = (await readdir(factoryTemplateDirectory)).filter(isFactoryProjectSource);
    for (const name of sources) {
      const projectFile = await readFile(path.join(source, "game", name));
      if (!projectFile.equals(await readFile(path.join(factoryTemplateDirectory, name)))) return false;
    }
    const winning = "attempt-" + run.attempts.length;
    const telemetry = await readFile(path.join(source, winning, "telemetry.jsonl"), "utf8");
    const samples = telemetry.trimEnd().split("\n").map(line => JSON.parse(line));
    if (samples.at(-1)?.state !== "goal") return false;
    const report = JSON.parse(await readFile(path.join(source, winning, "qa_report.json"), "utf8"));
    if (!isDeepStrictEqual(report, run.attempts.at(-1)?.report) || !isDeepStrictEqual(await readSpec(winning), await readSpec("game"))) return false;
    if (!run.assetDigests) return false;
    for (const asset of ["player", "enemy", "tileset", "background"] as const) {
      const bytes = await readFile(path.join(source, "game", "assets", asset + ".png"));
      if (hash("sha256", bytes) !== run.assetDigests[asset]) return false;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EACCES") throw error;
    return false;
  }
  await mkdir(path.dirname(dest), { recursive: true });
  await cp(source, dest, {
    recursive: true, errorOnExist: true, force: false,
    filter: async file => {
      const entry = await lstat(file);
      if (!entry.isDirectory() && !entry.isFile()) throw new Error("Unexpected file in prior run: " + file);
      return true;
    },
  });
  run.projectPath = path.join(dest, "game");
  await writeFile(path.join(dest, "result.json"), JSON.stringify(run, null, 2) + "\n");
  await writeFile(path.join(output, row.file), archive, { flag: "wx" });
  return true;
}
