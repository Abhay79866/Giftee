import {
  BLOCKS_RAMP,
  CLASSIC_RAMP,
  DECODE_GLYPHS,
  HEART_BURST_CHARS,
  HEARTS_RAMP,
  MULTILINGUAL_STREAM,
  type ColorTheme,
  type StudioSettings,
} from './asciiConfig';

export interface SampledGrid {
  cols: number;
  rows: number;
  /** Adjusted luminance in [0, 1] after auto-contrast, contrast, gamma, invert */
  lum: Float32Array;
  /** Original pixel RGB clamped to [0, 255] */
  rgb: Uint8ClampedArray;
  /** Deterministic pseudo-random seed per cell for organic shimmer/decode */
  seed: Float32Array;
  aspectRatio: number;
}

export interface PointerPoint {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  strength: number;
}

export interface RenderDimensions {
  canvasWidth: number;
  canvasHeight: number;
  cellW: number;
  cellH: number;
  gridOffsetX: number;
  gridOffsetY: number;
  gridWidth: number;
  gridHeight: number;
  captionAreaHeight: number;
  padX: number;
  padTop: number;
}

/** Deterministic hash for reproducible character variations */
function hash2d(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = (n ^ (n >> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Sample an HTMLImageElement into a normalized luminance + RGB grid.
 * Uses face-friendly percentile auto-contrast when enabled so highlights
 * and shadow contours remain crisp even on dim or flat phone photos.
 */
export function sampleImageToGrid(
  img: HTMLImageElement,
  settings: Pick<
    StudioSettings,
    'cols' | 'contrast' | 'gamma' | 'invert' | 'autoContrast' | 'fontSize' | 'lineHeight'
  >,
  charWidthRatio = 0.6
): SampledGrid {
  const natW = img.naturalWidth || img.width || 600;
  const natH = img.naturalHeight || img.height || 800;
  const imgAspect = natH / natW;

  const cols = Math.max(40, Math.min(240, Math.round(settings.cols)));
  // Account for rectangular monospace cell proportions so faces aren't stretched
  const cellAspect = (settings.lineHeight || 1.05) / charWidthRatio;
  const rawRows = Math.round((cols * imgAspect) / cellAspect);
  const rows = Math.max(20, Math.min(220, rawRows));

  const offscreen = document.createElement('canvas');
  offscreen.width = cols;
  offscreen.height = rows;
  const ctx = offscreen.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return {
      cols,
      rows,
      lum: new Float32Array(cols * rows),
      rgb: new Uint8ClampedArray(cols * rows * 3),
      seed: new Float32Array(cols * rows),
      aspectRatio: imgAspect,
    };
  }

  // Fill background before drawing transparent PNGs
  ctx.fillStyle = settings.invert ? '#ffffff' : '#000000';
  ctx.fillRect(0, 0, cols, rows);
  ctx.drawImage(img, 0, 0, cols, rows);

  const imageData = ctx.getImageData(0, 0, cols, rows).data;
  const total = cols * rows;
  const rawLum = new Float32Array(total);
  const rgb = new Uint8ClampedArray(total * 3);
  const seed = new Float32Array(total);

  // Build quick histogram for percentile auto-contrast (2% - 98%)
  const hist = new Uint32Array(256);

  for (let i = 0; i < total; i++) {
    const p = i * 4;
    const r = imageData[p];
    const g = imageData[p + 1];
    const b = imageData[p + 2];
    rgb[i * 3] = r;
    rgb[i * 3 + 1] = g;
    rgb[i * 3 + 2] = b;

    const l = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    rawLum[i] = l;
    const bin = Math.min(255, Math.max(0, Math.round(l * 255)));
    hist[bin]++;

    const x = i % cols;
    const y = (i - x) / cols;
    seed[i] = hash2d(x, y);
  }

  let low = 0;
  let high = 1;
  if (settings.autoContrast && total > 100) {
    const lowTarget = Math.floor(total * 0.04);
    const highTarget = Math.floor(total * 0.985);
    let acc = 0;
    let lowBin = 0;
    let highBin = 255;
    for (let b = 0; b < 256; b++) {
      acc += hist[b];
      if (acc >= lowTarget) {
        lowBin = b;
        break;
      }
    }
    acc = 0;
    for (let b = 0; b < 256; b++) {
      acc += hist[b];
      if (acc >= highTarget) {
        highBin = b;
        break;
      }
    }
    // Gentle stretch so dark backdrops stay pure without crushing subtle cheeks
    if (highBin - lowBin > 45) {
      low = (lowBin / 255) * 0.72;
      high = Math.min(1, low + Math.max(0.35, (highBin - lowBin) / 255));
    }
  }

  const range = Math.max(0.1, high - low);
  const lum = new Float32Array(total);
  const invGamma = 1 / Math.max(0.25, settings.gamma);

  for (let i = 0; i < total; i++) {
    let v = (rawLum[i] - low) / range;
    v = clamp01(v);
    // Contrast centered around 0.5
    v = clamp01((v - 0.5) * settings.contrast + 0.5);
    // Gamma shaping for crisp facial highlights & deep shadows
    v = Math.pow(v, invGamma);
    if (settings.invert) {
      v = 1 - v;
    }
    lum[i] = v;
  }

  return { cols, rows, lum, rgb, seed, aspectRatio: imgAspect };
}

export function measureCharWidthRatio(fontSize: number): number {
  const probe = document.createElement('canvas');
  const ctx = probe.getContext('2d');
  if (!ctx) return 0.6;
  ctx.font = `500 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
  const w = ctx.measureText('M').width;
  const ratio = w / fontSize;
  return ratio > 0.45 && ratio < 0.85 ? ratio : 0.6;
}

export function computeRenderDimensions(
  grid: SampledGrid,
  settings: Pick<StudioSettings, 'fontSize' | 'lineHeight' | 'caption' | 'captionSubtext'>,
  charWidthRatio: number
): RenderDimensions {
  const cellW = settings.fontSize * charWidthRatio;
  const cellH = settings.fontSize * settings.lineHeight;
  const gridWidth = grid.cols * cellW;
  const gridHeight = grid.rows * cellH;

  const hasCaption = settings.caption.trim().length > 0;
  const hasSubtext = settings.captionSubtext.trim().length > 0;
  const captionAreaHeight = hasCaption
    ? Math.max(58, Math.round(gridWidth * 0.095)) + (hasSubtext ? 20 : 0)
    : hasSubtext
    ? 44
    : 0;

  const padX = Math.max(24, Math.round(gridWidth * 0.038));
  const padTop = Math.max(24, Math.round(gridHeight * 0.032));
  const padBottom = hasCaption || hasSubtext ? Math.max(20, Math.round(padTop * 0.85)) : padTop;

  const canvasWidth = Math.ceil(gridWidth + padX * 2);
  const canvasHeight = Math.ceil(gridHeight + padTop + captionAreaHeight + padBottom);

  return {
    canvasWidth,
    canvasHeight,
    cellW,
    cellH,
    gridOffsetX: padX,
    gridOffsetY: padTop,
    gridWidth,
    gridHeight,
    captionAreaHeight,
    padX,
    padTop,
  };
}

function getRampForMode(settings: StudioSettings): string {
  switch (settings.charMode) {
    case 'blocks':
      return BLOCKS_RAMP;
    case 'hearts':
      return HEARTS_RAMP;
    case 'classic':
    default:
      return CLASSIC_RAMP;
  }
}

function getCleanCustomStream(text: string): string {
  const trimmed = text.replace(/\r?\n/g, ' ').trim();
  if (!trimmed) return 'LOVE · ';
  return trimmed.endsWith(' ') ? trimmed : trimmed + ' · ';
}

export function getCharForCell(
  settings: StudioSettings,
  col: number,
  row: number,
  brightness: number,
  customStream: string,
  textFlowOffset = 0
): string {
  if (settings.charMode === 'multilingual' || settings.charMode === 'custom') {
    if (brightness < 0.055) return ' ';
    const stream =
      settings.charMode === 'multilingual' ? MULTILINGUAL_STREAM : customStream;
    const len = stream.length;
    // Slight row staggering so repeating love phrases cascade organically like woven silk
    const rowShift = (row * 7) % len;
    const idx = (Math.floor(col + rowShift + textFlowOffset) % len + len) % len;
    const ch = stream[idx];
    // Sparse low-brightness dots keep background contour clean
    if (brightness < 0.14 && ch === ' ') return '·';
    return ch;
  }

  const ramp = getRampForMode(settings);
  const idx = Math.min(ramp.length - 1, Math.max(0, Math.round(brightness * (ramp.length - 1))));
  return ramp[idx];
}

/**
 * Generates plain raw text representation for Copy ASCII Text button.
 */
export function gridToPlainText(grid: SampledGrid, settings: StudioSettings): string {
  const customStream = getCleanCustomStream(settings.customText);
  const lines: string[] = [];
  for (let r = 0; r < grid.rows; r++) {
    let line = '';
    for (let c = 0; c < grid.cols; c++) {
      const i = r * grid.cols + c;
      const b = grid.lum[i];
      line += getCharForCell(settings, c, r, b, customStream, 0);
    }
    lines.push(line);
  }
  const caption = settings.caption.trim();
  const sub = settings.captionSubtext.trim();
  if (caption || sub) {
    lines.push('');
    const width = grid.cols;
    if (caption) {
      const pad = Math.max(0, Math.floor((width - caption.length) / 2));
      lines.push(' '.repeat(pad) + caption);
    }
    if (sub) {
      const pad = Math.max(0, Math.floor((width - sub.length) / 2));
      lines.push(' '.repeat(pad) + sub);
    }
  }
  return lines.join('\n');
}

export function getThemeColor(
  theme: ColorTheme,
  brightness: number,
  origR: number,
  origG: number,
  origB: number,
  boost: number
): string {
  const b = clamp01(brightness + boost * 0.45);
  if (theme.isPhotoColor) {
    // Lift dark shadow colors slightly so colored glyphs remain readable on #09090b
    const gain = 0.52 + 0.85 * Math.pow(b, 0.72) + boost * 0.55;
    const r = Math.min(255, Math.round(origR * gain + boost * 60));
    const g = Math.min(255, Math.round(origG * gain + boost * 55));
    const bl = Math.min(255, Math.round(origB * gain + boost * 65));
    return `rgb(${r},${g},${bl})`;
  }

  let r: number;
  let g: number;
  let bl: number;
  if (b < 0.52) {
    const t = b / 0.52;
    r = lerp(theme.mid[0] * 0.48, theme.mid[0], t);
    g = lerp(theme.mid[1] * 0.48, theme.mid[1], t);
    bl = lerp(theme.mid[2] * 0.48, theme.mid[2], t);
  } else if (b < 0.84) {
    const t = (b - 0.52) / 0.32;
    r = lerp(theme.mid[0], theme.fg[0], t);
    g = lerp(theme.mid[1], theme.fg[1], t);
    bl = lerp(theme.mid[2], theme.fg[2], t);
  } else {
    const t = (b - 0.84) / 0.16;
    r = lerp(theme.fg[0], theme.highlight[0], t);
    g = lerp(theme.fg[1], theme.highlight[1], t);
    bl = lerp(theme.fg[2], theme.highlight[2], t);
  }

  if (boost > 0.01) {
    const mix = clamp01(boost * 0.85);
    r = lerp(r, 255, mix);
    g = lerp(g, 255, mix);
    bl = lerp(bl, 255, mix);
  }

  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(bl)})`;
}

export interface DrawFrameOptions {
  ctx: CanvasRenderingContext2D;
  grid: SampledGrid;
  dims: RenderDimensions;
  settings: StudioSettings;
  theme: ColorTheme;
  /** Elapsed animation time in seconds */
  time: number;
  /** Decode reveal elapsed time in seconds */
  decodeTime: number;
  /** Interactive touch/mouse trail in canvas CSS coordinates */
  trail: PointerPoint[];
  /** Scale factor for high-DPI canvas or export resolution */
  scale?: number;
  /** Optional override for subtle ambient background tint */
  drawAmbientGlow?: boolean;
}

export function renderAsciiFrame({
  ctx,
  grid,
  dims,
  settings,
  theme,
  time,
  decodeTime,
  trail,
  scale = 1,
  drawAmbientGlow = true,
}: DrawFrameOptions): void {
  const bgHex = settings.invert ? '#f6f5f3' : theme.bg;
  ctx.save();
  ctx.scale(scale, scale);

  // Fill studio background
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, dims.canvasWidth, dims.canvasHeight);

  // Subtle vignette glow centered behind portrait
  if (drawAmbientGlow && !settings.invert) {
    const cx = dims.canvasWidth * 0.5;
    const cy = dims.gridOffsetY + dims.gridHeight * 0.44;
    const radius = Math.max(dims.gridWidth, dims.gridHeight) * 0.62;
    const grad = ctx.createRadialGradient(cx, cy, radius * 0.05, cx, cy, radius);
    grad.addColorStop(0, theme.glowRgba.replace(/0\.\d+\)$/, '0.13)'));
    grad.addColorStop(0.55, theme.glowRgba.replace(/0\.\d+\)$/, '0.04)'));
    grad.addColorStop(1, 'rgba(9,9,11,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, dims.canvasWidth, dims.canvasHeight);
  }

  const fontPx = settings.fontSize;
  const isTextStream =
    settings.charMode === 'multilingual' || settings.charMode === 'custom';
  const customStream = getCleanCustomStream(settings.customText);
  const weight = isTextStream ? 600 : 500;
  ctx.font = `${weight} ${fontPx}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const anim = settings.animationMode;
  const speed = settings.speed;
  const t = time * speed;
  const heartBeatCycle = (t * 1.15) % 1;
  // Double-pulse lub-dub heartbeat envelope
  const lub = Math.exp(-Math.pow((heartBeatCycle - 0.14) / 0.065, 2));
  const dub = 0.68 * Math.exp(-Math.pow((heartBeatCycle - 0.31) / 0.075, 2));
  const beatStrength = anim === 'heartbeat' ? Math.min(1, lub + dub) : 0;

  const textFlowOffset =
    isTextStream && anim !== 'static'
      ? anim === 'wave'
        ? Math.sin(t * 0.9) * 4
        : t * 2.2
      : 0;

  const hasTrail = trail.length > 0 && settings.pointerEffect !== 'off';
  const interactionRadius = Math.max(48, Math.min(150, dims.gridWidth * 0.16));
  const radiusSq = interactionRadius * interactionRadius;

  const cols = grid.cols;
  const rows = grid.rows;
  const halfW = dims.cellW * 0.5;
  const halfH = dims.cellH * 0.5;
  const centerCol = cols * 0.5;
  const centerRow = rows * 0.45;
  const maxDist = Math.hypot(centerCol, centerRow) || 1;

  for (let r = 0; r < rows; r++) {
    const baseY = dims.gridOffsetY + r * dims.cellH + halfH;
    const rowPhase = r * 0.16;

    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      let b = grid.lum[idx];
      const cellSeed = grid.seed[idx];

      // Skip near-empty background cells quickly unless pointer trail interacts
      let baseX = dims.gridOffsetX + c * dims.cellW + halfW;
      let drawX = baseX;
      let drawY = baseY;
      let boost = 0;
      let forcedChar: string | null = null;
      let localScale = 1;

      if (hasTrail) {
        for (let p = 0; p < trail.length; p++) {
          const pt = trail[p];
          const life = 1 - pt.age / pt.maxAge;
          if (life <= 0) continue;
          const dx = baseX - pt.x;
          const dy = baseY - pt.y;
          const dSq = dx * dx + dy * dy;
          if (dSq > radiusSq) continue;
          const dist = Math.sqrt(dSq);
          const falloff = (1 - dist / interactionRadius) * life * pt.strength;

          if (settings.pointerEffect === 'repel') {
            const invD = dist > 0.01 ? 1 / dist : 0;
            const push = falloff * 18;
            drawX += dx * invD * push;
            drawY += dy * invD * push;
            boost = Math.max(boost, falloff * 0.7);
          } else if (settings.pointerEffect === 'ripple') {
            const waveRing = Math.sin(dist * 0.14 - pt.age * 16) * 0.5 + 0.5;
            boost = Math.max(boost, falloff * (0.4 + 0.65 * waveRing));
            drawY += (waveRing - 0.5) * falloff * 4.5;
          } else if (settings.pointerEffect === 'hearts') {
            boost = Math.max(boost, falloff * 0.95);
            if (falloff > 0.28 && (b > 0.05 || falloff > 0.45)) {
              const hi = Math.floor((cellSeed * 10 + t * 2) % HEART_BURST_CHARS.length);
              forcedChar = HEART_BURST_CHARS[hi];
              localScale = Math.max(localScale, 1 + falloff * 0.35);
            }
          } else if (settings.pointerEffect === 'reveal') {
            boost = Math.max(boost, falloff * 1.0);
            b = Math.max(b, falloff * 0.52);
          }
        }
      }

      // Skip blank dark pixels cleanly for crisp contrast & fast 60 FPS rendering
      if (b < 0.045 && boost < 0.12 && !forcedChar) continue;

      // Apply animation mode
      let decodeReveal = 1;
      if (anim === 'shimmer') {
        const twinkle = Math.sin(t * (2.6 + cellSeed * 3.8) + cellSeed * 41.7);
        const sparkle = twinkle > 0.88 ? (twinkle - 0.88) * 3.0 : twinkle * 0.07;
        b = clamp01(b + sparkle * (0.25 + b * 0.75));
        if (twinkle > 0.94 && b > 0.3) boost = Math.max(boost, 0.35);
      } else if (anim === 'wave') {
        const diag = Math.sin(c * 0.095 + rowPhase - t * 2.8);
        const crest = Math.pow(diag * 0.5 + 0.5, 4);
        b = clamp01(b + (diag * 0.06 + crest * 0.18) * (0.35 + b));
        boost = Math.max(boost, crest * 0.36 * (0.2 + b));
      } else if (anim === 'heartbeat') {
        const radial = Math.hypot(c - centerCol, r - centerRow) / maxDist;
        const pulseWave = Math.max(0, beatStrength * (1 - radial * 0.45));
        b = clamp01(b + pulseWave * 0.19 * (0.35 + b));
        boost = Math.max(boost, pulseWave * 0.38 * b);
        const expand = pulseWave * 0.025;
        drawX = dims.canvasWidth * 0.5 + (drawX - dims.canvasWidth * 0.5) * (1 + expand);
        drawY =
          dims.gridOffsetY +
          dims.gridHeight * 0.46 +
          (drawY - (dims.gridOffsetY + dims.gridHeight * 0.46)) * (1 + expand);
      } else if (anim === 'decode') {
        // Sweeping top-to-bottom + organic cell scatter progressive reveal
        const threshold = (r / rows) * 1.45 + cellSeed * 0.55;
        const localT = decodeTime * speed;
        if (localT < threshold) {
          decodeReveal = 0;
        } else if (localT < threshold + 0.42) {
          decodeReveal = (localT - threshold) / 0.42;
          const glyphIdx =
            Math.floor(localT * 24 + cellSeed * 100) % DECODE_GLYPHS.length;
          forcedChar = DECODE_GLYPHS[glyphIdx];
          boost = Math.max(boost, (1 - decodeReveal) * 0.95);
        }
      }

      if (decodeReveal <= 0.01) continue;

      const ch =
        forcedChar ??
        getCharForCell(settings, c, r, b, customStream, textFlowOffset);

      if (ch === ' ') continue;

      const origR = grid.rgb[idx * 3];
      const origG = grid.rgb[idx * 3 + 1];
      const origB = grid.rgb[idx * 3 + 2];

      if (settings.invert) {
        // Crisp dark ink on warm paper canvas when inverted
        const ink = clamp01(1 - b * 0.85 - boost * 0.2);
        const lumInk = Math.round(lerp(18, 210, ink));
        if (theme.isPhotoColor) {
          ctx.fillStyle = `rgb(${Math.round(origR * 0.8)},${Math.round(
            origG * 0.8
          )},${Math.round(origB * 0.8)})`;
        } else if (theme.id === 'rose') {
          ctx.fillStyle = `rgb(${Math.round(lerp(136, 232, ink))},${Math.round(
            lerp(19, 215, ink)
          )},${Math.round(lerp(55, 220, ink))})`;
        } else {
          ctx.fillStyle = `rgb(${lumInk},${lumInk},${lumInk})`;
        }
      } else {
        ctx.fillStyle = getThemeColor(theme, b, origR, origG, origB, boost);
      }

      if (localScale !== 1) {
        ctx.save();
        ctx.translate(drawX, drawY);
        ctx.scale(localScale, localScale);
        ctx.fillText(ch, 0, 0);
        ctx.restore();
      } else {
        ctx.fillText(ch, drawX, drawY);
      }
    }
  }

  // Optional dedication caption rendered right inside canvas so PNG/GIF/Video include it
  const caption = settings.caption.trim();
  const subtext = settings.captionSubtext.trim();
  if (caption || subtext) {
    const capTop = dims.gridOffsetY + dims.gridHeight + Math.round(dims.captionAreaHeight * 0.42);
    const centerX = dims.canvasWidth * 0.5;
    const capFontSize = Math.max(16, Math.min(44, Math.round(dims.gridWidth * 0.042)));

    // Subtle hairline divider above dedication
    ctx.strokeStyle = settings.invert
      ? 'rgba(24, 24, 27, 0.12)'
      : 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1;
    const lineHalf = Math.min(120, dims.gridWidth * 0.18);
    ctx.beginPath();
    ctx.moveTo(centerX - lineHalf, dims.gridOffsetY + dims.gridHeight + 12);
    ctx.lineTo(centerX + lineHalf, dims.gridOffsetY + dims.gridHeight + 12);
    ctx.stroke();

    if (caption) {
      const fontStack =
        settings.captionFont === 'serif'
          ? `italic 500 ${capFontSize}px "Fraunces", Georgia, serif`
          : settings.captionFont === 'mono'
          ? `500 ${Math.round(capFontSize * 0.78)}px "JetBrains Mono", monospace`
          : `600 ${Math.round(capFontSize * 0.85)}px "Plus Jakarta Sans", sans-serif`;

      ctx.font = fontStack;
      ctx.fillStyle = settings.invert
        ? 'rgba(24, 24, 27, 0.92)'
        : theme.isPhotoColor
        ? 'rgba(248, 248, 250, 0.94)'
        : `rgba(${theme.highlight[0]}, ${theme.highlight[1]}, ${theme.highlight[2]}, 0.94)`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(caption, centerX, capTop);
    }

    if (subtext) {
      const subSize = Math.max(11, Math.min(18, Math.round(capFontSize * 0.42)));
      ctx.font = `400 ${subSize}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillStyle = settings.invert
        ? 'rgba(63, 63, 70, 0.68)'
        : 'rgba(161, 161, 170, 0.78)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(subtext, centerX, caption ? capTop + capFontSize * 0.82 : capTop);
    }
  }

  ctx.restore();
}
