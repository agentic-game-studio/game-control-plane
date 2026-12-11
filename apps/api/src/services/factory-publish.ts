import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { cp, lstat, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import QRCode from "qrcode";
import { z } from "zod";
import type { FactoryPublication } from "@game-studio/types";
import { exportVerifiedWeb } from "./factory-web-export.js";

const exec = promisify(execFile);
const projectName = z.string().regex(/^[a-z0-9][a-z0-9-]{0,55}$/);
const receiptSchema = z.object({
  url: z.string().regex(/^https:\/\/[0-9a-f]{8}\.[a-z0-9-]+\.pages\.dev$/),
  packDigest: z.string().regex(/^[a-f0-9]{64}$/),
  verified: z.boolean(),
  stagedSite: z.string().regex(/^\.pages-[0-9a-f-]{36}$/).optional(),
});
type Receipt = z.infer<typeof receiptSchema>;
const fileName = "pages-deployment.json";
export class FactoryPublishError extends Error {
  constructor(readonly status: 502 | 503, message: string, cause?: unknown) {
    super(message, { cause });
  }
}

const active = new Map<string, Promise<FactoryPublication>>();

function sha256(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function readReceipt(runDir: string) {
  try {
    return receiptSchema.parse(JSON.parse(await readFile(path.join(runDir, fileName), "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function storeReceipt(runDir: string, receipt: Receipt) {
  const file = path.join(runDir, fileName);
  const temp = file + "." + randomUUID();
  await writeFile(temp, JSON.stringify(receipt, null, 2) + "\n");
  await rename(temp, file);
}

async function withQR(url: string): Promise<FactoryPublication> {
  return { url, qrDataUrl: await QRCode.toDataURL(url, { width: 320, margin: 4, errorCorrectionLevel: "M" }) };
}

export async function readFactoryPublication(runDir: string) {
  const receipt = await readReceipt(runDir);
  return receipt?.verified ? withQR(receipt.url) : undefined;
}

function canLoadResource(resource: string, headers: Headers) {
  const contentType = headers.get("content-type")?.trim().toLowerCase();
  if (resource === "/index.wasm") return contentType === "application/wasm";
  const mime = contentType?.split(";", 1)[0].trim();
  if (resource === "/") {
    const disposition = headers.get("content-disposition")?.split(";", 1)[0].trim().toLowerCase();
    return mime === "text/html" && (!disposition || disposition === "inline");
  }
  if (resource === "/index.js") {
    if (/^(?:image|audio|video)\//.test(mime ?? "") || mime === "text/csv") return false;
    if (headers.get("x-content-type-options")?.trim().toLowerCase() !== "nosniff") return true;
    // With nosniff, the browser only executes a recognized JavaScript MIME type.
    return /^(?:(?:application|text)\/(?:x-)?(?:java|ecma)script|text\/(?:javascript1\.[0-5]|jscript|livescript))$/.test(mime ?? "");
  }
  return true;
}

async function verifyPublishedBuild(receipt: Receipt, archive: string) {
  const wasm = createHash("sha256").setEncoding("hex");
  await pipeline(createReadStream(path.join(archive, "index.wasm.gz")), createGunzip(), wasm);
  const expected = new Map([
    ["/", sha256(await readFile(path.join(archive, "index.html")))],
    ["/index.js", sha256(await readFile(path.join(archive, "index.js")))],
    ["/index.pck", receipt.packDigest],
    ["/index.wasm", String(wasm.read())],
  ]);
  for (let attempt = 0; attempt < 10; attempt++) {
    if (attempt) await delay(2000);
    await Promise.all([...expected].map(async ([resource, digest]) => {
      try {
        const response = await fetch(receipt.url + resource, { signal: AbortSignal.timeout(15000), redirect: "error" });
        if (!response.ok || !response.body || !canLoadResource(resource, response.headers)) {
          await response.body?.cancel();
          return;
        }
        const hash = createHash("sha256");
        const reader = response.body.getReader();
        for (let part = await reader.read(); !part.done; part = await reader.read()) hash.update(part.value);
        if (hash.digest("hex") === digest) expected.delete(resource);
      } catch {
        // A new deployment may be only partially available at the edge.
      }
    }));
    if (!expected.size) return;
  }
  throw new FactoryPublishError(502, "Cloudflare has accepted the deployment, but the hosted build could not be verified. Retry publication to check it again.");
}

async function publish(runDir: string, binary: string) {
  let receipt = await readReceipt(runDir);
  if (!receipt) {
    const project = projectName.safeParse(process.env.CLOUDFLARE_PAGES_PROJECT);
    if (!project.success) throw new FactoryPublishError(503, "Set CLOUDFLARE_PAGES_PROJECT to a dedicated Cloudflare Pages project on the API host.");
    const staging = await mkdtemp(path.join(tmpdir(), "factory-pages-"));
    const stagedSite = ".pages-" + randomUUID();
    const archiveSource = path.join(runDir, stagedSite);
    const site = path.join(staging, "site");
    try {
      await exportVerifiedWeb(runDir, site, binary);
      const packDigest = sha256(await readFile(path.join(site, "index.pck")));
      await cp(site, archiveSource, { recursive: true, errorOnExist: true, force: false });
      // Use a clean cwd so Wrangler cannot include unrelated repository functions or config.
      const { stdout } = await exec(process.env.WRANGLER_BIN || "wrangler", [
        "pages", "deploy", site, "--project-name", project.data, "--branch", "main",
        "--commit-message", "Publish verified platformer " + path.basename(runDir),
      ], { cwd: staging, timeout: 240_000, env: { ...process.env, CI: "true", NO_COLOR: "1" } }).catch((cause: NodeJS.ErrnoException) => {
        if (cause.code === "ENOENT") throw new FactoryPublishError(503, "Install Wrangler on the API host or configure WRANGLER_BIN.", cause);
        throw new FactoryPublishError(502, "Cloudflare deployment failed. Check the API host's Wrangler credentials and Pages project.", cause);
      });
      const url = stdout.match(/https:\/\/[0-9a-f]{8}\.[a-z0-9-]+\.pages\.dev\b/)?.[0];
      if (!url) throw new Error("Wrangler did not return an immutable Pages deployment URL.");
      receipt = { url, packDigest, verified: false, stagedSite };
      await storeReceipt(runDir, receipt);
    } finally {
      await rm(staging, { recursive: true, force: true });
      if (!receipt) await rm(archiveSource, { recursive: true, force: true });
    }
  }
  const archive = path.join(runDir, new URL(receipt.url).hostname.split(".")[0] + "-web");
  if (receipt.stagedSite) {
    // The accepted deployment is checkpointed before moving its files. Resume the
    // move on retry, including when the process stopped immediately after rename.
    try {
      await rename(path.join(runDir, receipt.stagedSite), archive);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || !(await lstat(archive)).isDirectory()) throw error;
    }
    receipt = { url: receipt.url, packDigest: receipt.packDigest, verified: false };
  }
  if (!receipt.verified) {
    await verifyPublishedBuild(receipt, archive);
    await storeReceipt(runDir, { ...receipt, verified: true });
  }
  return withQR(receipt.url);
}

export function publishFactoryRun(runDir: string, binary: string): Promise<FactoryPublication> {
  const key = path.resolve(runDir);
  const pending = active.get(key);
  if (pending) return pending;
  const operation = publish(key, binary).finally(() => active.delete(key));
  active.set(key, operation);
  return operation;
}
