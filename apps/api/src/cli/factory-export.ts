import path from "node:path";
import { parseArgs } from "node:util";
import { godotExecutable } from "../services/factory.js";
import { exportVerifiedWeb } from "../services/factory-web-export.js";

const { values } = parseArgs({ options: { run: { type: "string" }, output: { type: "string" } } });
if (!values.run || !values.output) throw new Error("Usage: factory:export --run RUN_DIRECTORY --output DIRECTORY");
const output = path.resolve(values.output);
await exportVerifiedWeb(path.resolve(values.run), output, godotExecutable(process.env.GODOT_BIN), "static");
console.log(output);
