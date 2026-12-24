import type { ColorTheme } from './asciiConfig';

/**
 * Pure-TypeScript GIF89a animated encoder with variable-length LZW compression
 * and NETSCAPE2.0 looping. Zero external scripts or CDN requests required.
 */

class ByteWriter {
  private chunks: number[] = [];

  writeByte(b: number) {
    this.chunks.push(b & 0xff);
  }

  writeShort(v: number) {
    this.chunks.push(v & 0xff);
    this.chunks.push((v >> 8) & 0xff);
  }

  writeBytes(bytes: number[] | Uint8Array) {
    for (let i = 0; i < bytes.length; i++) {
      this.chunks.push(bytes[i] & 0xff);
    }
  }

  writeString(str: string) {
    for (let i = 0; i < str.length; i++) {
      this.chunks.push(str.charCodeAt(i) & 0xff);
    }
  }

  toUint8Array(): Uint8Array {
    return new Uint8Array(this.chunks);
  }
}

/**
 * Standard GIF variable-width LZW encoder (max 12-bit codes).
 */
function lzwEncode(indices: Uint8Array, minCodeSize: number): number[] {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  const maxCodeLimit = 4096;

  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;

  // Hash table keyed by (prefix << 8) | suffix -> code
  const dict = new Int32Array(1 << 20).fill(-1);
  const usedKeys: number[] = [];

  const resetDict = () => {
    for (let i = 0; i < usedKeys.length; i++) {
      dict[usedKeys[i]] = -1;
    }
    usedKeys.length = 0;
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  const out: number[] = [];
  let bitBuf = 0;
  let bitCount = 0;

  const emitCode = (code: number) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      out.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  emitCode(clearCode);

  if (indices.length === 0) {
    emitCode(eoiCode);
    if (bitCount > 0) out.push(bitBuf & 0xff);
    return out;
  }

  let prefix = indices[0];

  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const found = dict[key];

    if (found !== -1) {
      prefix = found;
    } else {
      emitCode(prefix);

      if (nextCode < maxCodeLimit) {
        dict[key] = nextCode++;
        usedKeys.push(key);
        if (nextCode - 1 >= 1 << codeSize && codeSize < 12) {
          codeSize++;
        }
      } else {
        emitCode(clearCode);
        resetDict();
      }
      prefix = k;
    }
  }

  emitCode(prefix);
  emitCode(eoiCode);
  if (bitCount > 0) {
    out.push(bitBuf & 0xff);
  }
  return out;
}

interface PaletteInfo {
  palette: Uint8Array; // 256 * 3 = 768 bytes
  mapPixel: (r: number, g: number, b: number) => number;
}

function buildPalette(theme: ColorTheme, invert: boolean): PaletteInfo {
  const palette = new Uint8Array(256 * 3);

  if (!theme.isPhotoColor) {
    // High-precision 256-step gradient palette from studio background to peak highlight
    // Zero dithering speckles for crisp monochrome/tinted ASCII art
    const bgR = invert ? 246 : 9;
    const bgG = invert ? 245 : 9;
    const bgB = invert ? 243 : 11;

    const midR = invert ? Math.round(theme.mid[0] * 0.55) : theme.mid[0];
    const midG = invert ? Math.round(theme.mid[1] * 0.55) : theme.mid[1];
    const midB = invert ? Math.round(theme.mid[2] * 0.55) : theme.mid[2];

    const fgR = invert ? 24 : theme.highlight[0];
    const fgG = invert ? 24 : theme.highlight[1];
    const fgB = invert ? 27 : theme.highlight[2];

    for (let i = 0; i < 256; i++) {
      const t = i / 255;
      let r: number;
      let g: number;
      let b: number;
      if (t < 0.5) {
        const k = t / 0.5;
        r = bgR + (midR - bgR) * k;
        g = bgG + (midG - bgG) * k;
        b = bgB + (midB - bgB) * k;
      } else {
        const k = (t - 0.5) / 0.5;
        r = midR + (fgR - midR) * k;
        g = midG + (fgG - midG) * k;
        b = midB + (fgB - midB) * k;
      }
      palette[i * 3] = Math.round(r);
      palette[i * 3 + 1] = Math.round(g);
      palette[i * 3 + 2] = Math.round(b);
    }

    // Also include a fast nearest-color check for neutral white highlights
    const mapPixel = (r: number, g: number, b: number) => {
      let bestIdx = 0;
      let bestDist = Infinity;
      // Stride quickly across the monotonic palette (step 2 + refine)
      for (let i = 0; i < 256; i += 2) {
        const dr = r - palette[i * 3];
        const dg = g - palette[i * 3 + 1];
        const db = b - palette[i * 3 + 2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      const start = Math.max(0, bestIdx - 2);
      const end = Math.min(255, bestIdx + 2);
      for (let i = start; i <= end; i++) {
        const dr = r - palette[i * 3];
        const dg = g - palette[i * 3 + 1];
        const db = b - palette[i * 3 + 2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      return bestIdx;
    };

    return { palette, mapPixel };
  }

  // Photo Color mode: 6x6x6 RGB cube (0..215) + 40 neutral grayscale ramp (216..255)
  let idx = 0;
  for (let ri = 0; ri < 6; ri++) {
    for (let gi = 0; gi < 6; gi++) {
      for (let bi = 0; bi < 6; bi++) {
        palette[idx * 3] = Math.round((ri * 255) / 5);
        palette[idx * 3 + 1] = Math.round((gi * 255) / 5);
        palette[idx * 3 + 2] = Math.round((bi * 255) / 5);
        idx++;
      }
    }
  }
  for (let g = 0; g < 40; g++) {
    const v = Math.round((g * 255) / 39);
    palette[idx * 3] = v;
    palette[idx * 3 + 1] = v;
    palette[idx * 3 + 2] = v;
    idx++;
  }

  // Override exact studio background at slot 216 (closest dark)
  palette[216 * 3] = invert ? 246 : 9;
  palette[216 * 3 + 1] = invert ? 245 : 9;
  palette[216 * 3 + 2] = invert ? 243 : 11;

  const mapPixel = (r: number, g: number, b: number) => {
    if (!invert && r <= 18 && g <= 18 && b <= 22) return 216;
    if (invert && r >= 238 && g >= 236 && b >= 234) return 216;

    // Fast grayscale path for near-neutral pixels
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    if (maxC - minC < 12) {
      const lum = (r + g + b) / 3;
      const gIdx = Math.min(39, Math.max(0, Math.round((lum / 255) * 39)));
      return 216 + gIdx;
    }

    const ri = Math.round((r / 255) * 5);
    const gi = Math.round((g / 255) * 5);
    const bi = Math.round((b / 255) * 5);
    return ri * 36 + gi * 6 + bi;
  };

  return { palette, mapPixel };
}

export interface GifEncodeOptions {
  width: number;
  height: number;
  frameCount: number;
  delayCs: number; // delay per frame in centiseconds (1/100s)
  theme: ColorTheme;
  invert: boolean;
  renderFrame: (ctx: CanvasRenderingContext2D, frameIndex: number, totalFrames: number) => void;
  onProgress?: (progress: number) => void;
  shouldCancel?: () => boolean;
}

/**
 * Encodes an animated looping GIF89a Blob cleanly on the client thread,
 * yielding between frames so React UI progress updates smoothly.
 */
export async function encodeAnimatedGif({
  width,
  height,
  frameCount,
  delayCs,
  theme,
  invert,
  renderFrame,
  onProgress,
  shouldCancel,
}: GifEncodeOptions): Promise<Blob | null> {
  const writer = new ByteWriter();
  const { palette, mapPixel } = buildPalette(theme, invert);

  // GIF Header
  writer.writeString('GIF89a');
  // Logical Screen Descriptor
  writer.writeShort(width);
  writer.writeShort(height);
  writer.writeByte(0xf7); // Global color table flag (1), color res (7), sort (0), size (7 -> 256)
  writer.writeByte(0); // Background color index
  writer.writeByte(0); // Pixel aspect ratio
  // Global Color Table (256 * 3 bytes)
  writer.writeBytes(palette);

  // NETSCAPE2.0 Infinite Loop Application Extension
  writer.writeByte(0x21);
  writer.writeByte(0xff);
  writer.writeByte(11);
  writer.writeString('NETSCAPE2.0');
  writer.writeByte(3);
  writer.writeByte(1);
  writer.writeShort(0); // Loop forever
  writer.writeByte(0);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Unable to initialize canvas for GIF export');

  const indices = new Uint8Array(width * height);

  for (let f = 0; f < frameCount; f++) {
    if (shouldCancel?.()) return null;

    renderFrame(ctx, f, frameCount);
    const imgData = ctx.getImageData(0, 0, width, height).data;

    for (let i = 0; i < indices.length; i++) {
      const p = i * 4;
      indices[i] = mapPixel(imgData[p], imgData[p + 1], imgData[p + 2]);
    }

    // Graphic Control Extension
    writer.writeByte(0x21);
    writer.writeByte(0xf9);
    writer.writeByte(4);
    writer.writeByte(0x04); // Disposal: do not dispose
    writer.writeShort(Math.max(2, Math.round(delayCs)));
    writer.writeByte(0); // Transparent index unused
    writer.writeByte(0);

    // Image Descriptor
    writer.writeByte(0x2c);
    writer.writeShort(0);
    writer.writeShort(0);
    writer.writeShort(width);
    writer.writeShort(height);
    writer.writeByte(0); // No local color table

    // LZW Image Data
    const minCodeSize = 8;
    writer.writeByte(minCodeSize);
    const encoded = lzwEncode(indices, minCodeSize);
    let offset = 0;
    while (offset < encoded.length) {
      const chunkLen = Math.min(255, encoded.length - offset);
      writer.writeByte(chunkLen);
      for (let j = 0; j < chunkLen; j++) {
        writer.writeByte(encoded[offset + j]);
      }
      offset += chunkLen;
    }
    writer.writeByte(0); // Block terminator

    onProgress?.((f + 1) / frameCount);
    // Yield to browser paint loop so progress UI remains silky smooth
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  // GIF Trailer
  writer.writeByte(0x3b);
  return new Blob([writer.toUint8Array() as BlobPart], { type: 'image/gif' });
}
