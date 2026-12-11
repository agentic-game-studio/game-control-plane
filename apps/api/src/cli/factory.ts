import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { createPlatformerSpec } from "@game-studio/config";
import { compileAndVerify, godotExecutable } from "../services/factory.js";

const { values } = parseArgs({ options: {
  spec: { type: "string" }, output: { type: "string" }, "demo-bug": { type: "boolean" },
} });
if (!values.output || (values.spec && values["demo-bug"])) {
  throw new Error("Usage: factory --output DIR [--spec FILE | --demo-bug]");
}
const spec = values.spec ? JSON.parse(await readFile(values.spec, "utf8"))
  : createPlatformerSpec("local-platformer", values["demo-bug"] ?? false);
const result = await compileAndVerify(spec, resolve(values.output), godotExecutable(process.env.GODOT_BIN));
console.log(JSON.stringify(result, null, 2));
process.exitCode = result.passed ? 0 : 1;
