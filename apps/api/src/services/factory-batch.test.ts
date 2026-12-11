import { gameSpecSchema } from "@game-studio/config";
import { expect, it } from "vitest";
import { createBatchVariants } from "./factory-batch.js";

it("generates 50 distinct playable layouts with a consistent character theme and physics", () => {
  const variants = createBatchVariants(50);
  const levels = new Set<string>();
  for (const { spec } of variants) {
    gameSpecSchema.parse(spec);
    expect(spec.theme).toBe("space");
    expect(spec.physics).toEqual(variants[0].spec.physics);
    levels.add(JSON.stringify(spec.level));
  }
  expect(levels.size).toBe(50);
  expect(createBatchVariants(10)).toEqual(variants.slice(0, 10));
});

it("rejects unsupported batch sizes", () => {
  for (const count of [9, 51, NaN, 10.5]) expect(() => createBatchVariants(count)).toThrow();
});
