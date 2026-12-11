import { execFile } from "node:child_process";
import sharp from "sharp";
import { resolvePipelinePython } from "../config.js";

export class PhotoSegmentationError extends Error {}

// rembg uses the asset pipeline's local U2-Net model. Keep the original photo in memory.
export async function isolatePhotoSubject(source: Buffer): Promise<Buffer> {
  const png = await sharp(source, { limitInputPixels: 16_000_000 }).rotate()
    .resize({ width: 768, height: 768, fit: "inside", withoutEnlargement: true }).png().toBuffer();
  const program = "import sys; from rembg import remove; sys.stdout.buffer.write(remove(sys.stdin.buffer.read()))";
  return new Promise((resolve, reject) => {
    const child = execFile(resolvePipelinePython(), ["-c", program], {
      encoding: "buffer", maxBuffer: 4 * 1024 * 1024, timeout: 60_000, killSignal: "SIGKILL",
    }, (error, output) => {
      if (error) {
        reject(new PhotoSegmentationError("Local photo segmentation failed. Configure PIPELINE_PYTHON with rembg and its U2-Net model, or upload a cutout or a character on a plain background."));
      } else {
        resolve(output);
      }
    });
    // A missing interpreter or Python dependency can close stdin before the image is written.
    child.stdin?.on("error", () => { /* execFile reports the process failure above. */ });
    child.stdin?.end(png);
  });
}
