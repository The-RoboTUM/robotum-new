// src/utils/signatureImage.js
// Turn whatever image a board member picks (phone photo, screenshot, scan)
// into a small, fresh in-memory PNG/JPEG before uploading:
// - large files otherwise get cut off by the storage size limit, which the
//   browser only reports as "Failed to fetch";
// - reading the file once, right away, avoids failures when the original
//   changes or is still syncing (e.g. iCloud) by the time it is uploaded.
// Transparency is kept (PNG); a JPEG is used only if it is clearly smaller.

const MAX_WIDTH = 1200;
const MAX_HEIGHT = 500;
export const MAX_SOURCE_FILE_BYTES = 20 * 1024 * 1024;
const TARGET_BYTES = 1024 * 1024; // well below the 2 MB bucket limit

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not convert the image."))),
      type,
      quality,
    ),
  );
}

/** Does the canvas use transparency anywhere (sampled)? */
function hasTransparency(ctx, width, height) {
  const { data } = ctx.getImageData(0, 0, width, height);
  for (let i = 3; i < data.length; i += 4 * 7) {
    if (data[i] < 250) return true;
  }
  return false;
}

/**
 * @param {File} file image chosen by the user
 * @returns {Promise<File>} a PNG or JPEG File, at most MAX_WIDTH × MAX_HEIGHT
 */
export async function prepareSignatureImage(file) {
  if (!file?.type?.startsWith("image/")) {
    throw new Error("Please choose an image file (PNG or JPG).");
  }
  if (file.size > MAX_SOURCE_FILE_BYTES) {
    throw new Error("The image is larger than 20 MB.");
  }

  // Copy the bytes now, so later changes to the file on disk don't matter.
  let bytes;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    // NotReadableError: macOS folder permission for the browser, a cloud file
    // (iCloud / Google Drive) that isn't downloaded, or the file changed.
    throw new Error(
      "Your browser isn't allowed to read this file. Copy the image to your Downloads folder and pick that copy, or simply paste it here (copy it in Preview, then Cmd+V). On a Mac you can also allow your browser in System Settings → Privacy & Security → Files and Folders.",
    );
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes], { type: file.type }));
  } catch {
    throw new Error(
      "This image format can't be read here. Please use a PNG or JPG (e.g. export it from Photos/Preview).",
    );
  }

  const scale = Math.min(1, MAX_WIDTH / bitmap.width, MAX_HEIGHT / bitmap.height);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();

  let blob = await canvasToBlob(canvas, "image/png");
  let type = "image/png";
  if (blob.size > TARGET_BYTES && !hasTransparency(ctx, width, height)) {
    // Opaque photo: JPEG is much smaller and looks the same on the certificate.
    blob = await canvasToBlob(canvas, "image/jpeg", 0.9);
    type = "image/jpeg";
  }

  const ext = type === "image/png" ? "png" : "jpg";
  return new File([blob], `signature.${ext}`, { type });
}
