import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { gunzipSync } from "node:zlib";
import { createPlatformerSpec } from "@game-studio/config";
import { afterEach, expect, it, vi } from "vitest";
import { unzipSync } from "fflate";
import sharp from "sharp";
import { compileAndVerify, godotExecutable } from "./factory.js";
import { fixWebViewRuntimeDetection, checkAdSize, exportFactoryArchive, exportVerifiedWeb, verifyWebRuntime } from "./factory-web-export.js";

const template = fileURLToPath(new URL("../../../../templates/platformer_2d", import.meta.url));
const binary = godotExecutable(process.env.GODOT_BIN);
const hasGodot = spawnSync(binary, ["--version"], { encoding: "utf8" }).stdout?.startsWith("4.");
const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => fs.rm(root, { recursive: true, force: true })));
});

async function temp() {
  const root = await fs.mkdtemp(path.join(tmpdir(), "factory-web-"));
  roots.push(root);
  return root;
}

async function fixture() {
  const root = await temp();
  const run = path.join(root, "run-fixture");
  const game = path.join(run, "game");
  const evidence = path.join(run, "attempt-1");
  const spec = createPlatformerSpec("web-export", false);
  const report = { attempt: 1, passed: true, telemetrySummary: "Goal reached." };
  const manifest = { projectId: spec.projectId, runId: "run-fixture", projectPath: game, passed: true, attempts: [{ report }] };
  await fs.mkdir(evidence, { recursive: true });
  await fs.cp(path.join(template, "assets"), path.join(game, "assets"), { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(game, "level_spec.json"), JSON.stringify(spec)),
    fs.writeFile(path.join(evidence, "level_spec.json"), JSON.stringify(spec)),
    fs.writeFile(path.join(evidence, "qa_report.json"), JSON.stringify(report)),
    fs.writeFile(path.join(run, "result.json"), JSON.stringify(manifest)),
  ]);
  return { run, game, evidence, output: path.join(root, "public"), manifest, spec };
}

it("requires a previously passed run with its own winning evidence and matching project path", async () => {
  const { run, output, manifest, evidence } = await fixture();
  for (const overrides of [{ passed: false }, { projectPath: "/other-project" }, { runId: "run-other" }]) {
    await fs.writeFile(path.join(run, "result.json"), JSON.stringify({ ...manifest, ...overrides }));
    await expect(exportVerifiedWeb(run, output, "unused")).rejects.toThrow();
  }
  await fs.writeFile(path.join(run, "result.json"), JSON.stringify(manifest));
  await fs.writeFile(path.join(evidence, "qa_report.json"), JSON.stringify({ passed: false, attempt: 1, telemetrySummary: "Timed out", failureType: "TIMEOUT" }));
  await expect(exportVerifiedWeb(run, output, "unused")).rejects.toThrow(/original QA evidence/);
  await expect(fs.stat(output)).rejects.toMatchObject({ code: "ENOENT" });
});

it("rejects changed level data, mismatched sprite bounds, and assets outside the run", async () => {
  const { run, game, output, spec } = await fixture();
  const level = path.join(game, "level_spec.json");
  await fs.writeFile(level, JSON.stringify({ ...spec, theme: "dungeon" }));
  await expect(exportVerifiedWeb(run, output, "unused")).rejects.toThrow(/changed since/);
  await fs.writeFile(level, JSON.stringify(spec));
  const actor = path.join(game, "assets/player.png");
  await fs.copyFile(path.join(game, "assets/background.png"), actor);
  await expect(exportVerifiedWeb(run, output, "unused")).rejects.toThrow(/sprite dimensions/);
  const emptySheet = await sharp({ create: { width: 384, height: 64, channels: 4, background: "#00000000" } }).png().toBuffer();
  await fs.writeFile(actor, emptySheet);
  await expect(exportVerifiedWeb(run, output, "unused")).rejects.toThrow(/verified hitbox/);
  await fs.unlink(actor);
  await fs.symlink(path.join(template, "assets/player.png"), actor);
  await expect(exportVerifiedWeb(run, output, "unused")).rejects.toThrow();
  await expect(fs.stat(output)).rejects.toMatchObject({ code: "ENOENT" });
});

it("rejects a resource pack that the exported Web runtime cannot load", () => {
  const wasm = Buffer.from("\0Godot Engine v4.6.2.stable.custom_build\0");
  const pack = Buffer.alloc(20);
  pack.write("GDPC");
  pack.writeUInt32LE(4, 8);
  pack.writeUInt32LE(8, 12);
  expect(() => verifyWebRuntime(wasm, pack)).toThrow(/runtime 4\.6 cannot load the 4\.8 resource pack/);
  pack.writeUInt32LE(6, 12);
  expect(() => verifyWebRuntime(wasm, pack)).not.toThrow();
  expect(() => verifyWebRuntime(Buffer.alloc(0), pack)).toThrow(/runtime version/);
  expect(() => verifyWebRuntime(wasm, Buffer.alloc(0))).toThrow(/resource pack/);
});

it("preserves existing exports", async () => {
  const { run, output } = await fixture();
  await fs.mkdir(output);
  const old = path.join(output, "index.html");
  await fs.writeFile(old, "previous build");
  await expect(exportVerifiedWeb(run, output, "unused")).rejects.toThrow(/empty output/);
  expect(await fs.readFile(old, "utf8")).toBe("previous build");
});

it.skipIf(!hasGodot)("replays the current snapshot and stops if the game cannot finish", async () => {
  const { run, game, output, spec, evidence } = await fixture();
  spec.qaConfig.maxPlaytestSeconds = 1;
  await fs.writeFile(path.join(game, "level_spec.json"), JSON.stringify(spec));
  await fs.writeFile(path.join(evidence, "level_spec.json"), JSON.stringify(spec));
  await expect(exportVerifiedWeb(run, output, binary)).rejects.toThrow(/failed its Godot playtest/);
  await expect(fs.stat(output)).rejects.toMatchObject({ code: "ENOENT" });
});

it.skipIf(!hasGodot || !process.env.GODOT_WEB_TEMPLATE)("exports a real repaired run with trusted code and a Pages-sized runtime", async () => {
  const root = await temp();
  const run = await compileAndVerify(createPlatformerSpec("web-export", true), root, binary);
  expect(run.attempts.map(attempt => attempt.report.passed)).toEqual([false, true]);
  await fs.writeFile(path.join(run.projectPath, "Main.gd"), "Edited after the verified run");
  const output = path.join(root, "web");
  await exportVerifiedWeb(path.dirname(run.projectPath), output, binary);
  const html = await fs.readFile(path.join(output, "index.html"), "utf8");
  expect(html).toMatch(/GODOT_THREADS_ENABLED\s*=\s*false/);
  const wasm = gunzipSync(await fs.readFile(path.join(output, "index.wasm.gz")));
  expect(wasm.subarray(0, 4)).toEqual(Buffer.from([0, 97, 115, 109]));
  expect(await fs.readFile(path.join(output, "_routes.json"), "utf8")).toContain("/index.wasm");
  for (const file of await fs.readdir(output)) expect((await fs.stat(path.join(output, file))).size).toBeLessThanOrEqual(25 * 1024 * 1024);
}, 180_000);

it.skipIf(!hasGodot)("packages the verified level and editable sources without workspace or editor state", async () => {
  const { run, game, spec } = await fixture();
  await fs.writeFile(path.join(game, "Main.gd"), "workspace edit");
  const files = unzipSync(await exportFactoryArchive(run, binary, "godot"));
  expect(Object.keys(files).sort()).toEqual([
    "GameFrame.gd", "Level.gd", "Main.gd", "Main.tscn", "Player.gd", "QABotController.gd",
    "assets/player.png", "assets/enemy.png", "assets/background.png", "assets/tileset.png",
    "project.godot", "level_spec.json", "export_presets.cfg", "build/.gdignore", "web-touch.js",
  ].sort());
  const exportPath = /^export_path="(.+)"$/m.exec(Buffer.from(files["export_presets.cfg"]).toString())?.[1];
  expect(exportPath).toBeDefined();
  expect(files[path.posix.join(path.posix.dirname(exportPath!), ".gdignore")]).toBeDefined();
  expect(Buffer.from(files["Main.gd"])).toEqual(await fs.readFile(path.join(template, "Main.gd")));
  expect(JSON.parse(Buffer.from(files["level_spec.json"]).toString())).toEqual(spec);
});

it.skipIf(!hasGodot)("rejects a recolored character even when its verified hitbox is unchanged", async () => {
  const root = await temp();
  const result = await compileAndVerify(createPlatformerSpec("asset-identity", false), root, binary);
  const run = path.dirname(result.projectPath);
  const file = path.join(result.projectPath, "assets", "player.png");
  const original = await fs.readFile(file);
  await fs.writeFile(file, await sharp(original).negate({ alpha: false }).png().toBuffer());
  await expect(exportFactoryArchive(run, binary, "godot")).rejects.toThrow(/player.png has changed/);
});

it("enforces the decimal ad ZIP limit and requires an HTTPS click destination", async () => {
  expect(() => checkAdSize(4_999_999)).not.toThrow();
  expect(() => checkAdSize(5_000_000)).toThrow(/5,000,000/);
  for (const url of [undefined, "javascript:alert(1)", "https://user:password@example.org"]) {
    await expect(exportFactoryArchive("unused", "unused", "mraid", url)).rejects.toThrow(/HTTPS click-through/);
  }
});

it.skipIf(!hasGodot || !process.env.GODOT_WEB_TEMPLATE)("packages the host bridge reference and encoded click URL, or rejects an oversized runtime", async () => {
  const { run } = await fixture();
  const destination = "https://example.org/game?campaign=beta&creative=$&";
  let archive: Buffer;
  try {
    archive = await exportFactoryArchive(run, binary, "mraid", destination);
  } catch (error) {
    // CI can run with the larger stock Godot template.
    expect(error).toMatchObject({ status: 422, message: expect.stringMatching(/MRAID ZIP is \d+ bytes/) });
    return;
  }
  expect(archive.length).toBeLessThan(5_000_000);
  const files = unzipSync(archive);
  expect(files["mraid.js"]).toBeUndefined();
  const html = Buffer.from(files["index.html"]).toString();
  expect(html).toContain('"mraid.js"');
  // Exercise the exported Godot callback under the file origin used by Adform.
  const loader = Buffer.from(files["index.js"]).toString();
  const callback = loader.match(/function _godot_js_pwa_cb\([^]*?(?=function _godot_js_pwa_update)/)?.[0];
  expect(callback).toBeDefined();
  let requests = 0;
  const context = {
    navigator: { serviceWorker: { getRegistration() { requests++; return Promise.resolve(); } } },
    location: { protocol: "file:" }, GodotRuntime: { get_func() {} }, GodotPWA: { updateState() {} },
  };
  runInNewContext(callback + ";_godot_js_pwa_cb(1)", context);
  expect(requests).toBe(0);
  context.location.protocol = "https:";
  runInNewContext(callback + ";_godot_js_pwa_cb(1)", context);
  expect(requests).toBe(1);
  expect(html).toContain(JSON.stringify(destination));
  expect(html).toContain("GODOT_THREADS_ENABLED = false");
  expect(files["index.pck"].length).toBeGreaterThan(0);
});

it("applies the Safari minimum only to Safari and leaves the Chromium minimum intact", () => {
  const source = String.raw`const currentSafariVersion=userAgent.includes("Safari/")&&userAgent.match(/Version\/(\d+)/)?Number(RegExp.$1):Infinity;
    if (currentSafariVersion < 15) return "old Safari";
    const chrome = userAgent.match(/Chrome\/(\d+)/);
    return chrome && Number(chrome[1]) < 100 ? "old Chromium" : "supported";`;
  const fixed = fixWebViewRuntimeDetection(source);
  const check = new Function("userAgent", fixed);
  const android = "Mozilla/5.0 (Linux; Android 15; wv) Version/4.0 Chrome/124.0 Mobile Safari/537.36";
  expect(check(android)).toBe("supported");
  expect(check(android.replace("Chrome/124", "Chrome/99"))).toBe("old Chromium");
  expect(check("Version/14.1 Mobile Safari/605.1")).toBe("old Safari");
  expect(check("Version/17.0 Mobile Safari/605.1")).toBe("supported");
  expect(fixWebViewRuntimeDetection(fixed)).toBe(fixed);
});

it("loads the MRAID bridge once across injected and script-served hosts", async () => {
  const html = await fs.readFile(path.join(template, "mraid.html"), "utf8");
  expect(html).not.toMatch(/<script\s+src=["']mraid\.js/i);
  const script = html.match(/<script>([^]*?)<\/script>/)![1];
  for (const injected of [true, false]) {
    const registrations: string[] = [];
    const bridge = {
      getState: () => "loading", getVersion: () => "2.0",
      addEventListener(event: string) { registrations.push(event); },
    };
    const window = { mraid: injected ? bridge : {} };
    const requests: string[] = [];
    const document = {
      getElementById: () => ({ addEventListener() {} }),
      createElement: () => ({}),
      head: { appendChild(tag: { src: string; onload(): void }) {
        requests.push(tag.src);
        window.mraid = bridge;
        tag.onload();
      } },
    };
    runInNewContext(script, { window, document, __CLICK_URL__: "", $GODOT_THREADS_ENABLED: false });
    expect(requests).toEqual(injected ? [] : ["mraid.js"]);
    expect(registrations).toEqual(["ready"]);
  }
});

it("recovers a missing ad loader once and keeps the campaign available after a permanent failure", async () => {
  const html = await fs.readFile(path.join(template, "mraid.html"), "utf8");
  const script = html.match(/<script>([^]*?)<\/script>/)![1];
  const destination = "https://example.org/campaign";
  for (const retrySucceeds of [true, false]) {
    let starts = 0;
    let requests = 0;
    const listeners = new Map<string, (visible: boolean) => void>();
    const open = vi.fn();
    const mraid = { getState: () => "default", getVersion: () => "2.0", isViewable: () => true, open,
      addEventListener: (name: string, listener: (visible: boolean) => void) => listeners.set(name, listener) };
    const message = { hidden: false, textContent: "" };
    let click!: (event: { isTrusted: boolean }) => void;
    const offer = { hidden: true, addEventListener: (_: string, listener: typeof click) => { click = listener; } };
    const context = {
      window: { mraid, dispatchEvent() {} }, Event, __CLICK_URL__: destination,
      $GODOT_THREADS_ENABLED: false, $GODOT_CONFIG: {}, Engine: undefined as (new () => unknown) | undefined,
      document: { hidden: false, addEventListener() {}, createElement: () => ({}),
        getElementById: (id: string) => id === "offer" ? offer : message,
        head: { appendChild(tag: { onload(): void; onerror(): void }) {
          requests++;
          if (retrySucceeds) {
            context.Engine = class { async startGame() { starts++; } };
            tag.onload();
          } else tag.onerror();
        } },
      },
    };
    runInNewContext(script, context);
    await vi.waitFor(() => expect(offer.hidden).toBe(false));
    expect(requests).toBe(1);
    expect(starts).toBe(retrySucceeds ? 1 : 0);
    if (retrySucceeds) expect(message.hidden).toBe(true);
    else expect(message.textContent).toBe("The game could not load.");
    listeners.get("viewableChange")!(false);
    expect(offer.hidden).toBe(true);
    click({ isTrusted: true });
    listeners.get("viewableChange")!(true);
    click({ isTrusted: false });
    expect(open).not.toHaveBeenCalled();
    click({ isTrusted: true });
    expect(open.mock.calls).toEqual([[destination]]);
  }
});
