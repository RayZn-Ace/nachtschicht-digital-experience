// Reine Standbild-Prüfung ohne Abhängigkeiten: echte Signatur, lesbare Bildkopfdaten (Breite/Höhe), genau ein Einzelbild.
// Videos, animierte Bilder, PDFs und alles andere werden abgelehnt.
export type StillImage = { mime: "image/jpeg" | "image/png" | "image/webp"; ext: "jpg" | "png" | "webp"; width: number; height: number };
export type ImageVerdict = { ok: true; image: StillImage } | { ok: false; reason: "too_large" | "unsupported" | "corrupt" | "animated" | "dimensions" };
export const PROFILE_IMAGE = { maxBytes: 6 * 1024 * 1024, maxPixels: 25_000_000, maxSide: 8000, minSide: 64 };

const u32 = (b: Uint8Array, i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const u32le = (b: Uint8Array, i: number) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const tag = (b: Uint8Array, i: number) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);

function png(b: Uint8Array): ImageVerdict {
  if (b.length < 45 || tag(b, 12) !== "IHDR") return { ok: false, reason: "corrupt" };
  let i = 8, seenEnd = false;
  while (i + 12 <= b.length) {
    const len = u32(b, i), t = tag(b, i + 4);
    if (t === "acTL") return { ok: false, reason: "animated" };
    if (t === "IEND") { seenEnd = true; break; }
    i += 12 + len;
  }
  if (!seenEnd) return { ok: false, reason: "corrupt" };
  return { ok: true, image: { mime: "image/png", ext: "png", width: u32(b, 16), height: u32(b, 20) } };
}
function jpeg(b: Uint8Array): ImageVerdict {
  if (b[b.length - 2] !== 0xff || b[b.length - 1] !== 0xd9) return { ok: false, reason: "corrupt" };
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return { ok: false, reason: "corrupt" };
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2) return { ok: false, reason: "corrupt" };
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { ok: true, image: { mime: "image/jpeg", ext: "jpg", height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] } };
    }
    if (m === 0xda) break;
    i += 2 + len;
  }
  return { ok: false, reason: "corrupt" };
}
function webp(b: Uint8Array): ImageVerdict {
  if (b.length < 30 || u32le(b, 4) + 8 > b.length + 1) return { ok: false, reason: "corrupt" };
  const t = tag(b, 12);
  const img = (width: number, height: number): ImageVerdict => ({ ok: true, image: { mime: "image/webp", ext: "webp", width, height } });
  if (t === "VP8X") {
    if (b[20] & 0x02) return { ok: false, reason: "animated" };
    for (let i = 12; i + 8 <= b.length; i += 8 + u32le(b, i + 4) + (u32le(b, i + 4) & 1)) {
      if (tag(b, i) === "ANIM" || tag(b, i) === "ANMF") return { ok: false, reason: "animated" };
    }
    return img(1 + (b[24] | (b[25] << 8) | (b[26] << 16)), 1 + (b[27] | (b[28] << 8) | (b[29] << 16)));
  }
  if (t === "VP8 ") {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return { ok: false, reason: "corrupt" };
    return img((b[26] | (b[27] << 8)) & 0x3fff, (b[28] | (b[29] << 8)) & 0x3fff);
  }
  if (t === "VP8L") {
    if (b[20] !== 0x2f) return { ok: false, reason: "corrupt" };
    const bits = u32le(b, 21);
    return img((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
  }
  return { ok: false, reason: "corrupt" };
}

export function inspectStillImage(b: Uint8Array, limits = PROFILE_IMAGE): ImageVerdict {
  if (b.length > limits.maxBytes) return { ok: false, reason: "too_large" };
  const at = (i: number, ...x: number[]) => x.every((v, k) => b[i + k] === v);
  let v: ImageVerdict;
  if (b.length >= 12 && at(0, 0xff, 0xd8, 0xff)) v = jpeg(b);
  else if (b.length >= 12 && at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) v = png(b);
  else if (b.length >= 16 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) v = webp(b);
  else return { ok: false, reason: "unsupported" };
  if (!v.ok) return v;
  const { width: w, height: h } = v.image;
  if (!(w >= limits.minSide && h >= limits.minSide && w <= limits.maxSide && h <= limits.maxSide && w * h <= limits.maxPixels)) return { ok: false, reason: "dimensions" };
  return v;
}
