const maxBytes = 3 * 1024 * 1024;
const maxPixels = 16_000_000;

/** Decode locally and strip image metadata before submitting a character reference. */
export async function prepareCharacterImage(file: File): Promise<string> {
  if (file.type !== "image/png" && file.type !== "image/jpeg") {
    throw new Error("Choose a PNG or JPEG image.");
  }
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode().catch(() => { throw new Error("Could not read that image. Choose a PNG or JPEG."); });
    const canvas = document.createElement("canvas");
    const encode = async (scale: number) => {
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not prepare the character image.");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
    };

    const fits = file.size <= maxBytes && image.naturalWidth * image.naturalHeight <= maxPixels;
    let png = fits ? await encode(1) : null;
    if (!png || png.size > maxBytes) {
      // Even four uncompressed bytes per pixel fit at this size.
      png = await encode(Math.min(1, 768 / Math.max(image.naturalWidth, image.naturalHeight)));
    }
    if (!png || png.size > maxBytes) throw new Error("Could not encode the character image.");
    const reader = new FileReader();
    const encoded = new Promise<string>((resolve, reject) => {
      reader.onload = () => resolve((reader.result as string).split(",")[1]);
      reader.onerror = () => reject(new Error("Could not read the prepared character image."));
    });
    reader.readAsDataURL(png);
    return await encoded;
  } finally {
    URL.revokeObjectURL(source);
  }
}
