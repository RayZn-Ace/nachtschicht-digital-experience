// Verkleinert ein Foto im Browser und kodiert es als JPEG neu (ein Einzelbild, ohne Metadaten und ohne eingebettete Inhalte).
// Der Server prüft das Ergebnis trotzdem vollständig erneut.
export const PHOTO_INPUT_MAX_BYTES = 25 * 1024 * 1024;

export async function toStillJpeg(file: File, maxSide = 1600, quality = 0.85): Promise<Blob> {
  if (!file.type.startsWith("image/") || file.size > PHOTO_INPUT_MAX_BYTES) throw new Error("unsupported");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("decode"));
      el.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("decode");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob) throw new Error("decode");
    return blob;
  } finally { URL.revokeObjectURL(url); }
}
