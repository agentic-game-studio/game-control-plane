import { writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { godotExecutable } from "../services/factory.js";
import { publishFactoryRun } from "../services/factory-publish.js";

const { values } = parseArgs({ options: { run: { type: "string" } } });
if (!values.run) throw new Error("Usage: factory:publish --run RUN_DIRECTORY");
const run = path.resolve(values.run);
const { url, qrDataUrl } = await publishFactoryRun(run, godotExecutable(process.env.GODOT_BIN));
const qrFile = path.join(run, "play-on-mobile.png");
await writeFile(qrFile, Buffer.from(qrDataUrl.split(",")[1], "base64"));
const webDirectory = path.join(run, new URL(url).hostname.split(".")[0] + "-web");
console.log(JSON.stringify({ url, qrFile, webDirectory }, null, 2));
