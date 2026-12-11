export const MAX_UPLOAD = 15_000_000;

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export const todayIso = () => new Date().toISOString().slice(0, 10);

/**
 * A photo prepared for upload as JPEG (base64): any format the browser can show (HEIC on iPhone, WebP …) is
 * redrawn, and large photos are scaled down to `maxSide` pixels on the long side. Falls back to the file as is.
 */
export async function photoToJpegBase64(file: File, maxSide = 1600): Promise<{ base64: string; contentType: string }> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    if (!blob) throw new Error("no blob");
    return { base64: await fileToBase64(new File([blob], "label.jpg", { type: "image/jpeg" })), contentType: "image/jpeg" };
  } catch {
    return { base64: await fileToBase64(file), contentType: file.type || "image/jpeg" };
  }
}
