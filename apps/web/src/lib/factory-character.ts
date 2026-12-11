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
    // 768 × 768 even at four uncompressed bytes per pixel fits the 3 MiB input budget.
    const scale = Math.min(1, 768 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare the character image.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const encoded = canvas.toDataURL("image/png");
    const prefix = "data:image/png;base64,";
    if (!encoded.startsWith(prefix)) throw new Error("Could not encode the character image.");
    return encoded.slice(prefix.length);
  } finally {
    URL.revokeObjectURL(source);
  }
}
