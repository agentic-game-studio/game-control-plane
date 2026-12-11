import { z } from "zod";
import sharp from "sharp";
import type { PlatformerTheme } from "@game-studio/config";
import { MAX_SPRITE_BYTES } from "./factory-sprites.js";
import { generateImage, isOpenAIAvailable } from "../llm/openai-image-client.js";

// Match a continuous alphabet run so multi-megabyte photos do not exhaust the regexp stack.
export const characterImageSchema = z.string().min(4).max(Math.ceil(MAX_SPRITE_BYTES / 3) * 4)
  .refine(value => value.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(value), "Invalid base64 character image.");
export const characterPromptSchema = z.string().trim().min(1).max(500);
// A 1024px provider render can exceed the upload budget even before compression.
const maxProviderBytes = 16 * 1024 * 1024;

export class CharacterProviderError extends Error {
  constructor(readonly status: 502 | 503, message: string) {
    super(message);
  }
}

async function fitProviderImage(encoded?: string): Promise<Buffer> {
  if (typeof encoded !== "string" || encoded.length > Math.ceil(maxProviderBytes / 3) * 4) {
    throw new CharacterProviderError(502, "The image provider returned an empty or oversized character.");
  }
  const source = Buffer.from(encoded, "base64");
  if (!source.length || source.length > maxProviderBytes) {
    throw new CharacterProviderError(502, "The image provider returned an empty or oversized character.");
  }
  if (source.length <= MAX_SPRITE_BYTES) return source;

  const decoder = sharp(source, { limitInputPixels: 16_000_000, failOn: "warning" });
  const metadata = await decoder.metadata();
  if ((metadata.format !== "png" && metadata.format !== "jpeg") || (metadata.pages ?? 1) !== 1) {
    throw new Error("Expected a still PNG or JPEG");
  }
  return decoder.rotate().resize({ width: 768, height: 768, fit: "inside", withoutEnlargement: true })
    .toColourspace("srgb").png().toBuffer();
}

export async function generateFactoryCharacter(prompt: string, theme: PlatformerTheme): Promise<Buffer> {
  const description = characterPromptSchema.parse(prompt);
  if (!isOpenAIAvailable()) {
    throw new CharacterProviderError(503, "Character prompts require OPENAI_API_KEY. You can also upload an image or use the theme character.");
  }
  const artDirection = [
    `Create a full-body, side-view ${theme} pixel-art game character facing right.`,
    "Show a single isolated character with the feet visible on a flat white background.",
    "Use crisp edges and a limited palette. Omit text, shadows, scenery and borders.",
    `Character description: ${description}`,
  ].join(" ");
  try {
    const [image] = await generateImage(artDirection, { n: 1 }, AbortSignal.timeout(90_000));
    return await fitProviderImage(image?.b64Json);
  } catch (error) {
    if (error instanceof CharacterProviderError) throw error;
    throw new CharacterProviderError(502, "The image provider could not generate this character. Try again or upload an image.");
  }
}

export async function resolveFactoryCharacter(
  { theme, characterPrompt, characterImage }: { theme: PlatformerTheme; characterPrompt?: string; characterImage?: string },
): Promise<Buffer | undefined> {
  if (characterPrompt) return generateFactoryCharacter(characterPrompt, theme);
  return characterImage ? Buffer.from(characterImage, "base64") : undefined;
}
