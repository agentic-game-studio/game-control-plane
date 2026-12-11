import { afterEach, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { characterImageSchema, generateFactoryCharacter } from "./factory-character.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("returns the provider image and submits the character description and selected theme", async () => {
  vi.stubEnv("OPENAI_API_KEY", "test-only");
  vi.stubEnv("OPENAI_IMAGE_MODEL", "gpt-image-2");
  vi.stubEnv("API_SECRET", "");
  vi.stubEnv("ZAI_API_KEY", "");
  vi.stubEnv("KIMI_API_KEY", "");
  const png = await readFile(new URL("../../../../templates/platformer_2d/assets/player.png", import.meta.url));
  const fetchImage = vi.fn(async (_url: string, _options: RequestInit) => Response.json({
    data: [{ b64_json: png.toString("base64") }],
  }));
  vi.stubGlobal("fetch", fetchImage);
  expect(await generateFactoryCharacter("yellow robot", "space")).toEqual(png);
  const request = JSON.parse(String(fetchImage.mock.calls[0][1].body));
  expect(request.prompt).toContain("yellow robot");
  expect(request.prompt).toContain("space");
  expect(request.model).toBe("gpt-image-2");
  expect(request).not.toHaveProperty("response_format");
});

it("reports a missing provider without issuing a request", async () => {
  vi.stubEnv("OPENAI_API_KEY", "");
  const fetchImage = vi.fn();
  vi.stubGlobal("fetch", fetchImage);
  await expect(generateFactoryCharacter("robot", "space")).rejects.toMatchObject({ status: 503 });
  expect(fetchImage).not.toHaveBeenCalled();
});

it("fits a full-resolution provider PNG into the character upload budget", async () => {
  vi.stubEnv("OPENAI_API_KEY", "test-only");
  const png = await sharp({ create: { width: 1024, height: 1024, channels: 4, background: "#ff305080" } })
    .png({ compressionLevel: 0 }).toBuffer();
  expect(png.byteLength).toBeGreaterThan(3 * 1024 * 1024);
  vi.stubGlobal("fetch", async () => Response.json({ data: [{ b64_json: png.toString("base64") }] }));
  const character = await generateFactoryCharacter("robot", "space");
  expect(characterImageSchema.safeParse(character.toString("base64")).success).toBe(true);
  expect(await sharp(character).metadata()).toMatchObject({ format: "png", hasAlpha: true, width: 768, height: 768 });
});

it("accepts a full 3 MiB upload and rejects larger or malformed base64 bodies", () => {
  const encoded = Buffer.alloc(3 * 1024 * 1024).toString("base64");
  expect(characterImageSchema.safeParse(encoded).success).toBe(true);
  for (const invalid of [encoded + "AAAA", "A=BC", "AAAA==", "abc!"]) {
    expect(characterImageSchema.safeParse(invalid).success).toBe(false);
  }
});
