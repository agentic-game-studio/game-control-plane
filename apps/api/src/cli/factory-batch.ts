import { hash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { createBatchVariants, reuseBatchVariant, type BatchResult } from "../services/factory-batch.js";
import { compileAndVerify, godotExecutable } from "../services/factory.js";
import { MAX_SPRITE_BYTES } from "../services/factory-sprites.js";
import { clickDestination, exportFactoryArchive } from "../services/factory-web-export.js";

const { values } = parseArgs({ options: {
  character: { type: "string" }, count: { type: "string", default: "10" },
  "resume-from": { type: "string" }, "brand-color": { type: "string" }, output: { type: "string" }, "click-url": { type: "string" },
} });
if (!values.character || !values.output) {
  throw new Error("Usage: factory:batch --character PHOTO --output NEW_DIRECTORY --click-url HTTPS_URL [--count 10-50] [--brand-color HEX] [--resume-from PREVIOUS_DIRECTORY]");
}
const variants = createBatchVariants(Number(values.count), values["brand-color"]);
const clickUrl = clickDestination(values["click-url"]);
if ((await stat(values.character)).size > MAX_SPRITE_BYTES) throw new Error("Character images must be at most 3 MiB.");
const photo = await readFile(values.character);
const output = path.resolve(values.output);
const photoSha256 = hash("sha256", photo);
const previousDir = values["resume-from"] && path.resolve(values["resume-from"]);
let previousResults: BatchResult[] = [];
if (previousDir) {
  const prior = JSON.parse(await readFile(path.join(previousDir, "manifest.json"), "utf8"));
  if (prior.requested !== variants.length || prior.photoSha256 !== photoSha256 || prior.clickUrl !== clickUrl
    || !Array.isArray(prior.results)) throw new Error("The previous batch must use the same count, photo and click-through URL.");
  previousResults = prior.results;
}
await mkdir(path.dirname(output), { recursive: true });
await mkdir(output);
const binary = godotExecutable(process.env.GODOT_BIN);
const results: BatchResult[] = [];
async function checkpoint() {
  const manifest = { requested: variants.length, photoSha256, clickUrl, limitBytesExclusive: 5_000_000, results };
  await writeFile(path.join(output, "manifest.tmp"), JSON.stringify(manifest, null, 2) + "\n");
  await rename(path.join(output, "manifest.tmp"), path.join(output, "manifest.json"));
}
await checkpoint();
for (const { name, spec } of variants) {
  const prior = previousResults.find(entry => entry?.name === name);
  if (previousDir && prior && await reuseBatchVariant(previousDir, output, prior, spec)) {
    results.push(prior);
    await checkpoint();
    console.log(name, `reused ${prior.bytes} bytes`);
    continue;
  }
  const result: BatchResult = { name, passed: false };
  try {
    const run = await compileAndVerify(spec, path.join(output, "runs"), binary, photo);
    result.runId = run.runId;
    result.godot = run.attempts.at(-1)?.report.telemetrySummary;
    if (!run.passed) throw new Error("Godot verification failed.");
    const archive = await exportFactoryArchive(path.dirname(run.projectPath), binary, "mraid", clickUrl);
    const file = name + ".zip";
    await writeFile(path.join(output, file + ".tmp"), archive);
    await rename(path.join(output, file + ".tmp"), path.join(output, file));
    Object.assign(result, { passed: true, file, bytes: archive.length, sha256: hash("sha256", archive) });
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);
    process.exitCode = 1;
  }
  results.push(result);
  await checkpoint();
  console.log(name, result.passed ? `${result.bytes} bytes` : result.error);
}
