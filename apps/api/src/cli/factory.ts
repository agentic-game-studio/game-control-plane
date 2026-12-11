import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { createFactorySpec, factoryTemplateSchema, gameSpecSchema } from "@game-studio/config";
import { compileAndVerify, godotExecutable } from "../services/factory.js";
import { MAX_SPRITE_BYTES } from "../services/factory-sprites.js";
import { generateFactoryCharacter } from "../services/factory-character.js";

const { values } = parseArgs({ options: {
  character: { type: "string" }, "character-prompt": { type: "string" },
  template: { type: "string" }, spec: { type: "string" },
  output: { type: "string" }, "demo-bug": { type: "boolean" },
} });
if (!values.output || (values.character && values["character-prompt"]) || (values.spec && (values["demo-bug"] || values.template))) {
  throw new Error("Usage: factory --output DIR [--spec FILE | --template platformer_2d|endless_runner [--demo-bug]] [--character IMAGE | --character-prompt TEXT]");
}
const template = factoryTemplateSchema.default("platformer_2d").parse(values.template);
const spec = values.spec ? gameSpecSchema.parse(JSON.parse(await readFile(values.spec, "utf8")))
  : createFactorySpec(template === "endless_runner" ? "local-runner" : "local-platformer", values["demo-bug"] ?? false, "space", template);
let source: Buffer | undefined;
if (values.character) {
  if ((await stat(values.character)).size > MAX_SPRITE_BYTES) throw new Error("Character images must be at most 3 MiB.");
  source = await readFile(values.character);
} else if (values["character-prompt"]) {
  source = await generateFactoryCharacter(values["character-prompt"], spec.theme);
}
const result = await compileAndVerify(spec, resolve(values.output), godotExecutable(process.env.GODOT_BIN), source);
console.log(JSON.stringify(result, null, 2));
process.exitCode = result.passed ? 0 : 1;
