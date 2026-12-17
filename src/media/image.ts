/**
 * Identify an uploaded image from its bytes (never from the file name or the
 * browser's claimed type) and read its dimensions. Only raster formats are
 * accepted: SVG can carry script and is refused.
 */
export interface ImageInfo {
  mime: "image/jpeg" | "image/png" | "image/gif" | "image/webp";
  width: number | null;
  height: number | null;
}

export function sniffImage(b: Uint8Array): ImageInfo | null {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const at = (i: number, ...bytes: number[]) => bytes.every((x, k) => b[i + k] === x);
  // PNG: signature, then IHDR width/height (big-endian).
  if (b.length >= 24 && at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) {
    return { mime: "image/png", width: dv.getUint32(16), height: dv.getUint32(20) };
  }
  // GIF87a / GIF89a: little-endian logical screen size.
  if (b.length >= 10 && at(0, 0x47, 0x49, 0x46, 0x38) && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61) {
    return { mime: "image/gif", width: dv.getUint16(6, true), height: dv.getUint16(8, true) };
  }
  // WebP: RIFF....WEBP with VP8 / VP8L / VP8X chunk.
  if (b.length >= 30 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) {
    const chunk = String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!);
    if (chunk === "VP8 ") return { mime: "image/webp", width: dv.getUint16(26, true) & 0x3fff, height: dv.getUint16(28, true) & 0x3fff };
    if (chunk === "VP8L") {
      const bits = dv.getUint32(21, true);
      return { mime: "image/webp", width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (chunk === "VP8X") {
      const w = 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16));
      const h = 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16));
      return { mime: "image/webp", width: w, height: h };
    }
    return { mime: "image/webp", width: null, height: null };
  }
  // JPEG: walk segments to a start-of-frame marker.
  if (b.length >= 4 && at(0, 0xff, 0xd8, 0xff)) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = b[i + 1]!;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const len = dv.getUint16(i + 2);
      const sof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (sof) return { mime: "image/jpeg", width: dv.getUint16(i + 7), height: dv.getUint16(i + 5) };
      if (len < 2) break;
      i += 2 + len;
    }
    return { mime: "image/jpeg", width: null, height: null };
  }
  return null;
}
