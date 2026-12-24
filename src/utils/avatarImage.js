// src/utils/avatarImage.js
// Turn the photo a member picks into a small square JPEG before uploading.
// Re-drawing it also drops the photo's metadata (e.g. GPS location), which
// matters because profile photos are public.
const SIZE = 800;
const MAX_SOURCE_FILE_BYTES = 20 * 1024 * 1024;

/** @returns {Promise<File>} centre-cropped JPEG, at most SIZE × SIZE */
export async function prepareAvatarImage(file) {
  if (!file?.type?.startsWith("image/")) {
    throw new Error("Please choose an image file (JPG or PNG).");
  }
  if (file.size > MAX_SOURCE_FILE_BYTES) {
    throw new Error("The image is larger than 20 MB.");
  }

  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This image can’t be read here. Please use a JPG or PNG.");
  }

  const side = Math.min(bitmap.width, bitmap.height);
  const size = Math.min(SIZE, side);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff"; // JPEG has no transparency
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    size,
    size,
  );
  bitmap.close?.();

  const blob = await new Promise((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.88),
  );
  if (!blob) throw new Error("Could not convert the image.");
  return new File([blob], "avatar.jpg", { type: "image/jpeg" });
}
