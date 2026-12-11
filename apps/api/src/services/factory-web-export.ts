import { hash } from "node:crypto";
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, promisify } from "node:util";
import { tmpdir } from "node:os";
import { buffer } from "node:stream/consumers";
import { PassThrough } from "node:stream";
import yazl from "yazl";
import { gzip } from "node:zlib";
import { gameSpecSchema, qaFailureReportSchema } from "@game-studio/config";
import { z } from "zod";
import sharp from "sharp";
import { factoryAssetNames } from "./factory.js";
import { alphaBounds } from "./factory-sprites.js";

const exec = promisify(execFile);
const compress = promisify(gzip);
const template = fileURLToPath(new URL("../../../../templates/platformer_2d/", import.meta.url));
const manifestSchema = z.object({
  runId: z.string(), projectId: z.string(), projectPath: z.string(), passed: z.literal(true),
  assetDigests: z.record(z.string().regex(/^[a-f0-9]{64}$/)).optional(),
  attempts: z.array(z.object({ report: qaFailureReportSchema })).min(1).max(4),
});

async function directory(dir: string) {
  if (!(await fs.lstat(dir)).isDirectory()) throw new Error("Expected a factory directory: " + path.basename(dir));
}

async function readFile(file: string, limit: number) {
  const handle = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > limit) throw new Error("Invalid factory input: " + path.basename(file));
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

async function readJson(file: string) {
  return JSON.parse((await readFile(file, 1024 * 1024)).toString("utf8"));
}

export class FactorySnapshotChangedError extends Error {
  readonly status = 409;
}

async function copyVerifiedSnapshot(runDir: string, snapshot: string) {
  await directory(runDir);
  const manifest = manifestSchema.parse(await readJson(path.join(runDir, "result.json")));
  const game = path.join(runDir, "game");
  if (manifest.runId !== path.basename(runDir) || !path.isAbsolute(manifest.projectPath)
    || ![game, path.join(await fs.realpath(runDir), "game")].includes(path.resolve(manifest.projectPath))) {
    throw new Error("The factory manifest does not identify this run.");
  }
  const finalAttempt = manifest.attempts.length;
  if (manifest.attempts.some(({ report }, index) => report.attempt !== index + 1 || report.passed !== (index + 1 === finalAttempt))) {
    throw new Error("The factory run lacks a verified final attempt.");
  }
  const evidence = path.join(runDir, `attempt-${finalAttempt}`);
  await directory(evidence);
  const original = qaFailureReportSchema.parse(await readJson(path.join(evidence, "qa_report.json")));
  if (!original.passed || original.attempt !== finalAttempt) throw new Error("The original QA evidence does not confirm a pass.");
  await directory(game);
  await directory(path.join(game, "assets"));
  const spec = gameSpecSchema.parse(await readJson(path.join(game, "level_spec.json")));
  if (spec.projectId !== manifest.projectId) throw new Error("Verified run and project IDs differ.");

  const winningSpec = gameSpecSchema.parse(await readJson(path.join(evidence, "level_spec.json")));
  if (!isDeepStrictEqual(winningSpec, spec)) throw new FactorySnapshotChangedError("The level spec has changed since the verified playtest.");
  // Recompile old runs using today's trusted template, including its mobile controls.
  // Executable files in the editable project never enter this snapshot.
  const trustedFiles = (await fs.readdir(template)).filter(file =>
    /\.(gd|tscn)$/.test(file) || ["project.godot", "export_presets.cfg", "web-touch.js"].includes(file));
  await fs.mkdir(path.join(snapshot, "assets"), { recursive: true });
  for (const file of trustedFiles) await fs.copyFile(path.join(template, file), path.join(snapshot, file));
  // No imports, plugins, caches, autoloads or scripts are copied from the editable workspace.
  for (const actor of factoryAssetNames) {
    const file = actor + ".png";
    const bytes = await readFile(path.join(game, "assets", file), 16 * 1024 * 1024);
    if (manifest.assetDigests && manifest.assetDigests[actor] !== hash("sha256", bytes)) {
      throw new FactorySnapshotChangedError(file + " has changed since the verified playtest. Restore the verified asset or build a new run.");
    }
    const png = sharp(bytes, { limitInputPixels: 16_000_000, failOn: "warning" });
    const meta = await png.metadata();
    if (meta.format !== "png" || (meta.pages ?? 1) !== 1) throw new Error("Invalid factory PNG: " + file);
    if (actor === "player" || actor === "enemy") {
      if (meta.width !== 384 || meta.height !== 64 || !meta.hasAlpha) throw new Error("Invalid factory sprite dimensions or alpha: " + file);
      const data = await png.clone().toColourspace("srgb").ensureAlpha().raw().toBuffer();
      const hitbox = spec.assets[actor === "player" ? "playerSprite" : "enemySprite"].hitbox;
      for (let i = 0; i < 6; i++) {
        if (!isDeepStrictEqual(alphaBounds({ data, width: 384, height: 64 }, i * 64, 64), hitbox)) {
          throw new Error("Factory sprite no longer matches its verified hitbox: " + file);
        }
      }
    }
    // Re-encode only the decoded pixels; uploaded metadata is unnecessary for gameplay.
    await fs.writeFile(path.join(snapshot, "assets", file), await png.png().toBuffer());
  }
  await fs.writeFile(path.join(snapshot, "level_spec.json"), JSON.stringify(spec, null, 2) + "\n");
  return finalAttempt;
}

async function godot(binary: string, snapshot: string, args: string[], timeout: number) {
  try {
    await exec(binary, ["--headless", "--path", snapshot, ...args], { timeout, killSignal: "SIGKILL", maxBuffer: 4 * 1024 * 1024 });
  } catch (cause) {
    const message = cause as Error & { stderr?: string; stdout?: string };
    throw new Error("Godot export failed. " + (message.stderr || message.stdout || message.message).trim().slice(-1800), { cause });
  }
}

// Pages assets are limited to 25 MiB per file. The loader requests index.wasm,
// while Pages stores the gzip representation. encodeBody prevents double encoding.
const wasmWorker = `export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== "/index.wasm") return env.ASSETS.fetch(request);
    if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405 });
    const url = new URL("/index.wasm.gz", request.url);
    const asset = await env.ASSETS.fetch(new Request(url, { method: request.method, headers: { "Accept-Encoding": "identity" } }));
    if (!asset.ok) return asset;
    return new Response(asset.body, {
      headers: { "Content-Type": "application/wasm", "Content-Encoding": "gzip", "Cache-Control": "public, max-age=0, must-revalidate" },
      encodeBody: "manual",
    });
  }
};
`;

type WebExportFormat = "static" | "pages" | "mraid";

export class AdPackageError extends Error {
  constructor(readonly status: 400 | 422, message: string) { super(message); }
}

export function clickDestination(value?: string) {
  const url = value && URL.canParse(value) ? new URL(value) : null;
  if (!url || url.protocol !== "https:" || url.username || url.password) {
    throw new AdPackageError(400, "Enter an HTTPS click-through URL without credentials.");
  }
  return url.href;
}

export function checkAdSize(bytes: number) {
  if (bytes >= 5_000_000) throw new AdPackageError(422,
    `MRAID ZIP is ${bytes} bytes. Use the compact Web template to stay below 5,000,000 bytes.`);
}

// Emscripten 4.0.20 reads Android WebView's "Version/4.0 ... Safari/" as a Safari
// version. Narrow that generated predicate so Chromium still uses its own version check.
export function fixWebViewRuntimeDetection(loader: string): string {
  return loader.replace(
    /(\bcurrentSafariVersion\s*=\s*)(userAgent\.includes\(["']Safari\/["']\)\s*&&\s*userAgent\.match\()/,
    '$1!userAgent.includes("Android") && $2',
  );
}

export function verifyWebRuntime(wasm: Buffer, pack: Buffer) {
  // A custom template can export successfully even when its engine cannot load the editor's pack.
  const marker = "Godot Engine v";
  const start = wasm.indexOf(marker);
  const version = start < 0 ? null : /^Godot Engine v(\d+)\.(\d+)\./.exec(wasm.toString("ascii", start, start + 48));
  if (!version) throw new Error("Cannot identify the Godot Web runtime version. Use the matching Godot Web export template.");
  if (pack.length < 20 || pack.toString("ascii", 0, 4) !== "GDPC") throw new Error("Invalid Godot Web resource pack.");
  const major = pack.readUInt32LE(8);
  const minor = pack.readUInt32LE(12);
  if (Number(version[1]) !== major || Number(version[2]) < minor) {
    throw new Error(`Godot Web runtime ${version[1]}.${version[2]} cannot load the ${major}.${minor} resource pack. Install the matching Web export template or set GODOT_WEB_TEMPLATE.`);
  }
}

async function prepareWebAssets(output: string, format: WebExportFormat) {
  const html = await fs.readFile(path.join(output, "index.html"), "utf8");
  if (!/const GODOT_THREADS_ENABLED\s*=\s*false/.test(html)) throw new Error("Godot did not export a single-threaded Web build.");
  const wasmPath = path.join(output, "index.wasm");
  const wasm = await fs.readFile(wasmPath);
  if (!wasm.subarray(0, 8).equals(Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]))) throw new Error("Godot WebAssembly output is missing or invalid.");
  verifyWebRuntime(wasm, await fs.readFile(path.join(output, "index.pck")));
  const loaderPath = path.join(output, "index.js");
  const loader = await fs.readFile(loaderPath, "utf8");
  if (!loader.length) throw new Error("Empty Godot Web export: index.js");
  let corrected = fixWebViewRuntimeDetection(loader);
  if (format === "mraid") {
    // Adform serves the creative from file://, where WebView exposes the
    // service worker API but rejects Godot's PWA registration lookup.
    corrected = corrected.replace(
      /(function _godot_js_pwa_cb\([^)]*\)\s*\{\s*if\s*\()(["']serviceWorker["']\s*in\s*navigator)/,
      '$1location.protocol !== "file:" && $2',
    );
  }
  if (corrected !== loader) await fs.writeFile(loaderPath, corrected);
  if (format !== "pages") return;
  await fs.writeFile(wasmPath + ".gz", await compress(wasm, { level: 9 }));
  await fs.unlink(wasmPath);
  await fs.writeFile(path.join(output, "_worker.js"), wasmWorker);
  await fs.writeFile(path.join(output, "_routes.json"), JSON.stringify({ version: 1, include: ["/index.wasm"], exclude: [] }));
  for (const name of await fs.readdir(output)) {
    if ((await fs.stat(path.join(output, name))).size > 25 * 1024 * 1024) throw new Error("Pages file exceeds 25 MiB: " + name);
  }
}

async function playtestSnapshot(binary: string, snapshot: string, attempt: number) {
  await godot(binary, snapshot, ["--fixed-fps", "60", "--time-scale", "5", "--", "--qa-mode", `--attempt=${attempt}`], 30_000);
  const report = qaFailureReportSchema.parse(await readJson(path.join(snapshot, "qa_report.json")));
  if (!report.passed || report.attempt !== attempt) throw new Error("The export snapshot failed its Godot playtest.");
  await fs.unlink(path.join(snapshot, "qa_report.json"));
  await fs.unlink(path.join(snapshot, "telemetry.jsonl"));
}

async function archiveDirectory(directory: string): Promise<Buffer> {
  const archive = new yazl.ZipFile();
  const files = await fs.readdir(directory, { recursive: true, withFileTypes: true });
  const stream = new PassThrough();
  archive.on("error", error => stream.destroy(error));
  archive.outputStream.pipe(stream);
  for (const file of files) {
    if (!file.isFile()) continue;
    const fullPath = path.join(file.parentPath, file.name);
    const key = path.relative(directory, fullPath).split(path.sep).join("/");
    archive.addFile(fullPath, key, { compressionLevel: 9 });
  }
  archive.end();
  return buffer(stream);
}

export async function exportFactoryArchive(runDir: string, binary: string, format: "godot" | "html5" | "mraid", clickUrl?: string) {
  const staging = await fs.mkdtemp(path.join(tmpdir(), "factory-download-"));
  try {
    const directory = path.join(staging, format);
    if (format === "mraid") {
      const destination = clickDestination(clickUrl);
      await exportVerifiedWeb(runDir, directory, binary, "mraid");
      const entry = path.join(directory, "index.html");
      const html = await fs.readFile(entry, "utf8");
      if (!html.includes("__CLICK_URL__")) throw new Error("Godot did not export the MRAID shell.");
      await fs.writeFile(entry, html.replace("__CLICK_URL__", () => JSON.stringify(destination).replaceAll("<", "\\u003c")));
      const archive = await archiveDirectory(directory);
      checkAdSize(archive.length);
      return archive;
    }
    if (format === "html5") {
      await exportVerifiedWeb(runDir, directory, binary, "static");
      return await archiveDirectory(directory);
    }
    const attempt = await copyVerifiedSnapshot(path.resolve(runDir), directory);
    // Godot requires the preset's target directory to exist and must skip importing its output.
    await fs.mkdir(path.join(directory, "build"));
    await fs.writeFile(path.join(directory, "build", ".gdignore"), "");
    // Capture the editable sources before Godot creates import caches and QA outputs.
    const archive = await archiveDirectory(directory);
    await playtestSnapshot(binary, directory, attempt);
    return archive;
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}

/** Export a reviewed engine template with the run's current, independently playtested inputs. */
export async function exportVerifiedWeb(runDir: string, outputDir: string, binary: string, format: WebExportFormat = "pages"): Promise<void> {
  const destination = path.resolve(outputDir);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  const existing = await fs.lstat(destination).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (existing && (!existing.isDirectory() || (await fs.readdir(destination)).length)) {
    throw new Error("Web export requires an empty output directory.");
  }
  const staging = await fs.mkdtemp(path.join(path.dirname(destination), ".factory-web-"));
  try {
    const snapshot = path.join(staging, "project");
    const output = path.join(staging, "public");
    const attempt = await copyVerifiedSnapshot(path.resolve(runDir), snapshot);
    await playtestSnapshot(binary, snapshot, attempt);
    const custom = process.env.GODOT_WEB_TEMPLATE;
    if (custom || format === "mraid") {
      const preset = path.join(snapshot, "export_presets.cfg");
      const source = await fs.readFile(preset, "utf8");
      const options = ["[preset.0.options]"];
      if (custom) options.push("custom_template/release=" + JSON.stringify(await fs.realpath(custom)));
      if (format === "mraid") options.push("html/custom_html_shell=" + JSON.stringify(path.join(template, "mraid.html")));
      await fs.writeFile(preset, source.replace("[preset.0.options]", () => options.join("\n")));
    }
    await fs.mkdir(output);
    await godot(binary, snapshot, ["--editor", "--import"], 90_000);
    await godot(binary, snapshot, ["--export-release", "Web", path.join(output, "index.html")], 120_000);
    await prepareWebAssets(output, format);
    await fs.rename(output, destination);
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}
