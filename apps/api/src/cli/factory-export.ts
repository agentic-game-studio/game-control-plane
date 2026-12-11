import { writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { godotExecutable } from "../services/factory.js";
import { exportFactoryArchive, exportVerifiedWeb } from "../services/factory-web-export.js";

const { values } = parseArgs({ options: { run: { type: "string" }, output: { type: "string" }, format: { type: "string" }, "click-url": { type: "string" } } });
if (!values.run || !values.output) throw new Error("Usage: factory:export --run RUN_DIRECTORY --output PATH [--format godot|html5|mraid] [--click-url HTTPS_URL]");
const output = path.resolve(values.output);
const run = path.resolve(values.run);
const binary = godotExecutable(process.env.GODOT_BIN);
if (values.format === undefined) {
  await exportVerifiedWeb(run, output, binary, "static");
} else if (values.format === "godot" || values.format === "html5" || values.format === "mraid") {
  await writeFile(output, await exportFactoryArchive(run, binary, values.format, values["click-url"]), { flag: "wx" });
} else {
  throw new Error("Choose godot, html5, or mraid for an archive.");
}
console.log(output);
