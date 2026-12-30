import type { GoodsReceipt, GoodsReceiptPhoto, GoodsReceiptScanMode } from '../types';
import { cleanFileName, triggerDownloadBlob } from './format';

const A4_W = 595.28;
const A4_H = 841.89;
const MARGIN = 34;

interface EmbeddedJpeg {
  bytes: Uint8Array;
  width: number;
  height: number;
  name: string;
}

interface PdfPageSpec {
  content: string;
  images: EmbeddedJpeg[];
}

function sanitizePdfText(input: string | undefined | null): string {
  const raw = String(input ?? '').replace(/\r?\n/g, ' ').trim();
  const normalized = raw
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022|\u00B7/g, '|')
    .replace(/\u2026/g, '...')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  let out = '';
  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i);
    if (code >= 32 && code <= 126) {
      out += normalized[i];
    } else if (code >= 160 && code <= 255) {
      out += normalized[i];
    } else {
      out += ' ';
    }
  }
  return out;
}

function pdfEscape(text: string): string {
  return sanitizePdfText(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function approxTextWidth(text: string, fontSize: number, bold = false): number {
  const factor = bold ? 0.56 : 0.51;
  return sanitizePdfText(text).length * fontSize * factor;
}

function wrapPdfText(text: string, maxWidthPt: number, fontSize: number, bold = false, maxLines = 4): string[] {
  const clean = sanitizePdfText(text);
  if (!clean) return ['-'];
  const words = clean.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  const pushWrappedWord = (word: string) => {
    const maxChars = Math.max(4, Math.floor(maxWidthPt / (fontSize * (bold ? 0.58 : 0.53))));
    let idx = 0;
    while (idx < word.length && lines.length < maxLines) {
      lines.push(word.slice(idx, idx + maxChars));
      idx += maxChars;
    }
  };

  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (approxTextWidth(candidate, fontSize, bold) <= maxWidthPt) {
      current = candidate;
    } else if (!current) {
      pushWrappedWord(w);
    } else {
      lines.push(current);
      if (lines.length >= maxLines) {
        current = '';
        break;
      }
      if (approxTextWidth(w, fontSize, bold) > maxWidthPt) {
        pushWrappedWord(w);
        current = '';
      } else {
        current = w;
      }
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines.length > 0 ? lines : ['-'];
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(',');
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Estimates local paper illumination (shadows, warm bulbs, gray desk) using
 * 90th-percentile luminance per tile so ink, stamps, and borders never pull down
 * the paper reference level. Returns a smoothed RGB background grid.
 */
function buildIlluminationGrid(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  cellSize: number
): { cols: number; rows: number; r: Float32Array; g: Float32Array; b: Float32Array } {
  const cols = Math.max(2, Math.ceil(w / cellSize));
  const rows = Math.max(2, Math.ceil(h / cellSize));
  const count = cols * rows;
  const rawR = new Float32Array(count);
  const rawG = new Float32Array(count);
  const rawB = new Float32Array(count);

  const hist = new Int32Array(256);
  const sumR = new Float64Array(256);
  const sumG = new Float64Array(256);
  const sumB = new Float64Array(256);

  for (let gy = 0; gy < rows; gy += 1) {
    const y0 = gy * cellSize;
    const y1 = Math.min(h, y0 + cellSize);
    for (let gx = 0; gx < cols; gx += 1) {
      const x0 = gx * cellSize;
      const x1 = Math.min(w, x0 + cellSize);

      hist.fill(0);
      sumR.fill(0);
      sumG.fill(0);
      sumB.fill(0);

      let samples = 0;
      const step = cellSize >= 48 ? 2 : 1;
      for (let y = y0; y < y1; y += step) {
        let rowOff = y * w * 4;
        for (let x = x0; x < x1; x += step) {
          const i = rowOff + x * 4;
          const pr = data[i];
          const pg = data[i + 1];
          const pb = data[i + 2];
          const lum = clampByte(0.299 * pr + 0.587 * pg + 0.114 * pb);
          hist[lum] += 1;
          sumR[lum] += pr;
          sumG[lum] += pg;
          sumB[lum] += pb;
          samples += 1;
        }
      }

      // Take average of the 82nd..97th percentile brightest pixels (true paper color)
      const loIdx = Math.floor(samples * 0.82);
      const hiIdx = Math.max(loIdx + 1, Math.floor(samples * 0.97));
      let acc = 0;
      let tr = 0;
      let tg = 0;
      let tb = 0;
      let tn = 0;

      for (let bIdx = 0; bIdx < 256; bIdx += 1) {
        const c = hist[bIdx];
        if (c === 0) continue;
        const start = acc;
        const end = acc + c;
        if (end >= loIdx && start <= hiIdx) {
          tr += sumR[bIdx];
          tg += sumG[bIdx];
          tb += sumB[bIdx];
          tn += c;
        }
        acc = end;
        if (acc > hiIdx) break;
      }

      const cellIdx = gy * cols + gx;
      if (tn > 0) {
        rawR[cellIdx] = tr / tn;
        rawG[cellIdx] = tg / tn;
        rawB[cellIdx] = tb / tn;
      } else {
        rawR[cellIdx] = 240;
        rawG[cellIdx] = 240;
        rawB[cellIdx] = 240;
      }
    }
  }

  // Clamp dark outlier tiles toward global median-bright reference (protects thick dark margins)
  let sumLum = 0;
  for (let i = 0; i < count; i += 1) {
    sumLum += 0.299 * rawR[i] + 0.587 * rawG[i] + 0.114 * rawB[i];
  }
  const avgPaperLum = sumLum / count;
  const minPaperRef = Math.max(70, avgPaperLum * 0.68);
  for (let i = 0; i < count; i += 1) {
    const lum = 0.299 * rawR[i] + 0.587 * rawG[i] + 0.114 * rawB[i];
    if (lum < minPaperRef && lum > 1) {
      const lift = minPaperRef / lum;
      rawR[i] = Math.min(255, rawR[i] * lift);
      rawG[i] = Math.min(255, rawG[i] * lift);
      rawB[i] = Math.min(255, rawB[i] * lift);
    }
  }

  // Smooth grid with 3x3 weighted filter to eliminate any tile transitions
  const smR = new Float32Array(count);
  const smG = new Float32Array(count);
  const smB = new Float32Array(count);
  for (let gy = 0; gy < rows; gy += 1) {
    for (let gx = 0; gx < cols; gx += 1) {
      let wr = 0;
      let wg = 0;
      let wb = 0;
      let wt = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = gy + dy;
        if (ny < 0 || ny >= rows) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = gx + dx;
          if (nx < 0 || nx >= cols) continue;
          const weight = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
          const ni = ny * cols + nx;
          wr += rawR[ni] * weight;
          wg += rawG[ni] * weight;
          wb += rawB[ni] * weight;
          wt += weight;
        }
      }
      const oi = gy * cols + gx;
      smR[oi] = wr / wt;
      smG[oi] = wg / wt;
      smB[oi] = wb / wt;
    }
  }

  return { cols, rows, r: smR, g: smG, b: smB };
}

/**
 * Applies an authentic scanner effect (CamScanner / Adobe Scan style):
 * - Removes shadows & warm/yellow paper cast via local background normalization
 * - Cleans paper background to crisp white while preserving ink & stamps
 * - Boosts stamp/signature colors in 'scan-color' mode or creates clean photocopy in 'scan-bw'
 * - Applies light unsharp masking so printed text and invoice digits stay razor-sharp
 */
function applyDocumentScanFilter(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  mode: GoodsReceiptScanMode
): void {
  if (mode === 'original') return;

  const imgData = ctx.getImageData(0, 0, w, h);
  const src = imgData.data;
  const cellSize = Math.max(28, Math.round(Math.max(w, h) / 26));
  const grid = buildIlluminationGrid(src, w, h, cellSize);
  const { cols, rows } = grid;

  const out = new Uint8ClampedArray(src.length);

  for (let y = 0; y < h; y += 1) {
    const gyF = ((y + 0.5) / cellSize) - 0.5;
    const y0 = Math.max(0, Math.min(rows - 1, Math.floor(gyF)));
    const y1 = Math.max(0, Math.min(rows - 1, y0 + 1));
    const fy = Math.max(0, Math.min(1, gyF - y0));

    for (let x = 0; x < w; x += 1) {
      const gxF = ((x + 0.5) / cellSize) - 0.5;
      const x0 = Math.max(0, Math.min(cols - 1, Math.floor(gxF)));
      const x1 = Math.max(0, Math.min(cols - 1, x0 + 1));
      const fx = Math.max(0, Math.min(1, gxF - x0));

      const i00 = y0 * cols + x0;
      const i10 = y0 * cols + x1;
      const i01 = y1 * cols + x0;
      const i11 = y1 * cols + x1;

      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const bgR = Math.max(55, grid.r[i00] * w00 + grid.r[i10] * w10 + grid.r[i01] * w01 + grid.r[i11] * w11);
      const bgG = Math.max(55, grid.g[i00] * w00 + grid.g[i10] * w10 + grid.g[i01] * w01 + grid.g[i11] * w11);
      const bgB = Math.max(55, grid.b[i00] * w00 + grid.b[i10] * w10 + grid.b[i01] * w01 + grid.b[i11] * w11);

      const pi = (y * w + x) * 4;
      // Divide out uneven illumination & paper tint
      let nr = (src[pi] / bgR) * 255;
      let ng = (src[pi + 1] / bgG) * 255;
      let nb = (src[pi + 2] / bgB) * 255;

      // White-point & dark-ink contrast curve
      const remap = (c: number): number => {
        const norm = Math.max(0, Math.min(1, c / 255));
        // Clean paper background gently to pure white above ~0.88
        if (norm >= 0.89) return 255;
        if (norm <= 0.14) return Math.max(0, norm * 0.55 * 255);
        // Stretch midtones cleanly for crisp printed & handwritten strokes
        const stretched = (norm - 0.14) / (0.89 - 0.14);
        // Subtle S-curve keeping faint lines intact
        const curved = stretched * stretched * (3 - 2 * stretched);
        const blended = stretched * 0.58 + curved * 0.42;
        return Math.max(0, Math.min(255, blended * 255));
      };

      nr = remap(nr);
      ng = remap(ng);
      nb = remap(nb);

      if (mode === 'scan-bw') {
        const lum = 0.299 * nr + 0.587 * ng + 0.114 * nb;
        let bw: number;
        if (lum >= 210) bw = 255;
        else if (lum <= 95) bw = Math.max(0, lum * 0.35);
        else {
          const t = (lum - 95) / (210 - 95);
          bw = t * t * (3 - 2 * t) * 255;
        }
        const b = clampByte(bw);
        out[pi] = b;
        out[pi + 1] = b;
        out[pi + 2] = b;
        out[pi + 3] = 255;
      } else {
        // Magic Color: keep paper clean white while enriching ink stamps & blue signatures
        const maxC = Math.max(nr, ng, nb);
        const minC = Math.min(nr, ng, nb);
        const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
        const avg = (nr + ng + nb) / 3;
        if (sat > 0.12 && avg < 245) {
          const boost = 1.24;
          nr = avg + (nr - avg) * boost;
          ng = avg + (ng - avg) * boost;
          nb = avg + (nb - avg) * boost;
        } else if (avg >= 232) {
          nr = 255;
          ng = 255;
          nb = 255;
        }
        out[pi] = clampByte(nr);
        out[pi + 1] = clampByte(ng);
        out[pi + 2] = clampByte(nb);
        out[pi + 3] = 255;
      }
    }
  }

  // Light 3x3 unsharp mask for razor-sharp small invoice numbers & text edges
  const sharp = new Uint8ClampedArray(out.length);
  sharp.set(out);
  const strength = mode === 'scan-bw' ? 0.38 : 0.3;
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = (y * w + x) * 4;
      // Skip pure white background pixels for speed and zero halo noise
      if (out[i] === 255 && out[i + 1] === 255 && out[i + 2] === 255) continue;
      for (let ch = 0; ch < 3; ch += 1) {
        const center = out[i + ch];
        const blur =
          (out[i - w * 4 + ch] +
            out[i + w * 4 + ch] +
            out[i - 4 + ch] +
            out[i + 4 + ch] +
            center * 4) /
          8;
        sharp[i + ch] = clampByte(center + (center - blur) * strength);
      }
    }
  }

  imgData.data.set(sharp);
  ctx.putImageData(imgData, 0, 0);
}

async function normalizeImageToJpeg(
  dataUrl: string,
  name: string,
  maxDim = 1280,
  quality = 0.82,
  scanMode: GoodsReceiptScanMode = 'original'
): Promise<EmbeddedJpeg | null> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        let w = img.naturalWidth || img.width || 0;
        let h = img.naturalHeight || img.height || 0;
        if (w <= 0 || h <= 0) {
          resolve(null);
          return;
        }
        if (w > maxDim || h > maxDim) {
          if (w >= h) {
            h = Math.max(1, Math.round((h * maxDim) / w));
            w = maxDim;
          } else {
            w = Math.max(1, Math.round((w * maxDim) / h));
            h = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: scanMode !== 'original' });
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        if (scanMode !== 'original') {
          applyDocumentScanFilter(ctx, w, h, scanMode);
        }

        const jpegUrl = canvas.toDataURL('image/jpeg', quality);
        const bytes = dataUrlToBytes(jpegUrl);
        if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
          resolve(null);
          return;
        }
        resolve({ bytes, width: w, height: h, name });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export async function renderScannedDocumentPreview(
  dataUrl: string,
  mode: GoodsReceiptScanMode = 'scan-color'
): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/') || mode === 'original') return dataUrl;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const maxDim = 1100;
        let w = img.naturalWidth || img.width || 0;
        let h = img.naturalHeight || img.height || 0;
        if (w <= 0 || h <= 0) {
          resolve(dataUrl);
          return;
        }
        if (w > maxDim || h > maxDim) {
          if (w >= h) {
            h = Math.max(1, Math.round((h * maxDim) / w));
            w = maxDim;
          } else {
            w = Math.max(1, Math.round((w * maxDim) / h));
            h = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        applyDocumentScanFilter(ctx, w, h, mode);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function rgbFill(r: number, g: number, b: number): string {
  return `${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} rg`;
}

function rgbStroke(r: number, g: number, b: number): string {
  return `${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)} RG`;
}

function drawRect(
  ops: string[],
  x: number,
  yTop: number,
  w: number,
  h: number,
  opts?: { fill?: [number, number, number]; stroke?: [number, number, number]; lineWidth?: number }
): void {
  const yBottom = A4_H - yTop - h;
  ops.push('q');
  if (opts?.fill) ops.push(rgbFill(...opts.fill));
  if (opts?.stroke) {
    ops.push(rgbStroke(...opts.stroke));
    ops.push(`${(opts.lineWidth ?? 0.6).toFixed(2)} w`);
  }
  ops.push(`${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`);
  if (opts?.fill && opts?.stroke) ops.push('B');
  else if (opts?.fill) ops.push('f');
  else ops.push('S');
  ops.push('Q');
}

function drawLine(
  ops: string[],
  x1: number,
  yTop1: number,
  x2: number,
  yTop2: number,
  stroke: [number, number, number] = [203, 213, 225],
  lineWidth = 0.6
): void {
  ops.push('q');
  ops.push(rgbStroke(...stroke));
  ops.push(`${lineWidth.toFixed(2)} w`);
  ops.push(`${x1.toFixed(2)} ${(A4_H - yTop1).toFixed(2)} m ${(x2).toFixed(2)} ${(A4_H - yTop2).toFixed(2)} l S`);
  ops.push('Q');
}

function drawText(
  ops: string[],
  text: string,
  x: number,
  yTopBaseline: number,
  opts?: {
    size?: number;
    bold?: boolean;
    color?: [number, number, number];
    align?: 'left' | 'center' | 'right';
    maxWidth?: number;
  }
): void {
  const size = opts?.size ?? 9;
  const bold = opts?.bold ?? false;
  const color = opts?.color ?? [15, 23, 42];
  const font = bold ? '/F2' : '/F1';
  const safe = sanitizePdfText(text);
  let drawX = x;
  if (opts?.align === 'center' && opts.maxWidth) {
    drawX = x + Math.max(0, (opts.maxWidth - approxTextWidth(safe, size, bold)) / 2);
  } else if (opts?.align === 'right' && opts.maxWidth) {
    drawX = x + Math.max(0, opts.maxWidth - approxTextWidth(safe, size, bold));
  }
  const y = A4_H - yTopBaseline;
  ops.push('BT');
  ops.push(rgbFill(...color));
  ops.push(`${font} ${size.toFixed(1)} Tf`);
  ops.push(`${drawX.toFixed(2)} ${y.toFixed(2)} Td`);
  ops.push(`(${pdfEscape(safe)}) Tj`);
  ops.push('ET');
}

function qualityColor(quality: string): [number, number, number] {
  if (quality === 'Baik') return [4, 120, 87];
  if (quality.includes('Rusak') || quality.includes('Ditolak')) return [185, 28, 28];
  return [180, 83, 9];
}

function buildHeader(ops: string[], receipt: GoodsReceipt, subtitle: string): number {
  const contentW = A4_W - MARGIN * 2;
  drawRect(ops, MARGIN, MARGIN, contentW, 56, { fill: [15, 23, 42] });
  drawRect(ops, MARGIN, MARGIN, 6, 56, { fill: [185, 28, 28] });

  drawText(ops, 'KDKMP GINTANGAN BLIMBINGSARI, BANYUWANGI', MARGIN + 16, MARGIN + 20, {
    size: 11.5,
    bold: true,
    color: [255, 255, 255],
  });
  drawText(ops, subtitle, MARGIN + 16, MARGIN + 37, {
    size: 9,
    color: [226, 232, 240],
  });

  const badgeText = receipt.docType.toUpperCase();
  const badgeW = Math.max(82, approxTextWidth(badgeText, 8.5, true) + 20);
  drawRect(ops, MARGIN + contentW - badgeW - 12, MARGIN + 16, badgeW, 24, { fill: [185, 28, 28] });
  drawText(ops, badgeText, MARGIN + contentW - badgeW - 12, MARGIN + 31.5, {
    size: 8.5,
    bold: true,
    color: [255, 255, 255],
    align: 'center',
    maxWidth: badgeW,
  });

  return MARGIN + 68;
}

function buildFooter(ops: string[], receipt: GoodsReceipt, pageNum: number, totalPages: number): void {
  const contentW = A4_W - MARGIN * 2;
  const footY = A4_H - MARGIN - 10;
  drawLine(ops, MARGIN, footY - 8, MARGIN + contentW, footY - 8, [226, 232, 240], 0.6);
  drawText(ops, `Arsip Digital Serah Terima Barang | ${receipt.docNumber || receipt.id} | ${receipt.receivedAtText}`, MARGIN, footY + 4, {
    size: 7.5,
    color: [100, 116, 139],
  });
  drawText(ops, `Halaman ${pageNum} dari ${totalPages}`, MARGIN, footY + 4, {
    size: 7.5,
    bold: true,
    color: [71, 85, 105],
    align: 'right',
    maxWidth: contentW,
  });
}

function drawTableHeader(ops: string[], y: number, cols: Array<{ label: string; w: number; align?: 'left' | 'right' | 'center' }>): number {
  const totalW = cols.reduce((s, c) => s + c.w, 0);
  drawRect(ops, MARGIN, y, totalW, 22, { fill: [241, 245, 249], stroke: [203, 213, 225] });
  let cx = MARGIN;
  for (const col of cols) {
    drawText(ops, col.label, cx + 5, y + 14, {
      size: 7.8,
      bold: true,
      color: [51, 65, 85],
      align: col.align || 'left',
      maxWidth: col.w - 10,
    });
    cx += col.w;
  }
  return y + 22;
}

export function buildDefaultReceiptPdfName(receipt: Pick<GoodsReceipt, 'docType' | 'docNumber' | 'id'>): string {
  const typeSlug = cleanFileName(receipt.docType.replace(/&/g, 'dan'));
  const refSlug = cleanFileName(receipt.docNumber || receipt.id);
  return `${typeSlug}_${refSlug}.pdf`;
}

export async function buildGoodsReceiptPdfBlob(
  receipt: GoodsReceipt,
  overrideScanMode?: GoodsReceiptScanMode
): Promise<Blob> {
  const effectiveScanMode: GoodsReceiptScanMode =
    overrideScanMode ?? receipt.scanMode ?? 'scan-color';
  const contentW = A4_W - MARGIN * 2;
  const pageDrafts: Array<{ ops: string[]; images: EmbeddedJpeg[]; footerLabel?: string }> = [];

  // --- PAGE 1: Rincian Serah Terima Barang ---
  let ops: string[] = [];
  let y = buildHeader(ops, receipt, `BERITA ACARA & DOKUMEN SERAH TERIMA BARANG (${receipt.docType})`);

  const totalQty = receipt.items.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
  const itemsPriceSum = receipt.items.reduce((sum, item) => {
    const sub = Number(item.subtotal) || 0;
    if (sub > 0) return sum + sub;
    return sum + (Number(item.unitPrice) || 0) * (Number(item.qty) || 0);
  }, 0);
  const totalAmount = (Number(receipt.totalAmount) || 0) > 0 ? Number(receipt.totalAmount) : itemsPriceSum;
  const hasPrice = totalAmount > 0;
  const fmtRpPdf = (val: number) => `Rp ${Math.round(val).toLocaleString('id-ID')}`;
  const totalPhotos = receipt.handoverPhotos.length + receipt.documentPhotos.length;

  // Metadata box
  const metaRows: Array<[string, string, string, string]> = [
    ['ID Transaksi', receipt.id, 'No. Dokumen', receipt.docNumber || '-'],
    ['Jenis Dokumen', receipt.docType, 'Waktu Terima', receipt.receivedAtText],
    ['Supplier / Pengirim', receipt.supplier || '-', 'Penerima', `${receipt.receiverName || '-'} (${receipt.receiverRole || '-'})`],
    ['Kondisi Umum', receipt.overallQuality, 'Lampiran Foto', `${receipt.handoverPhotos.length} watermark, ${receipt.documentPhotos.length} dokumen`],
  ];
  const rowH = 20;
  const metaH = metaRows.length * rowH + 22;
  drawRect(ops, MARGIN, y, contentW, metaH, { fill: [248, 250, 252], stroke: [203, 213, 225] });

  const halfW = contentW / 2;
  metaRows.forEach((row, idx) => {
    const ry = y + idx * rowH;
    if (idx > 0) drawLine(ops, MARGIN, ry, MARGIN + contentW, ry, [226, 232, 240], 0.5);
    drawText(ops, row[0], MARGIN + 8, ry + 13, { size: 7.5, bold: true, color: [100, 116, 139] });
    drawText(ops, row[1], MARGIN + 94, ry + 13, {
      size: 8.2,
      bold: idx === 3,
      color: idx === 3 ? qualityColor(receipt.overallQuality) : [15, 23, 42],
    });
    drawLine(ops, MARGIN + halfW, ry, MARGIN + halfW, ry + rowH, [226, 232, 240], 0.5);
    drawText(ops, row[2], MARGIN + halfW + 8, ry + 13, { size: 7.5, bold: true, color: [100, 116, 139] });
    drawText(ops, row[3], MARGIN + halfW + 82, ry + 13, { size: 8.2, color: [15, 23, 42] });
  });

  const locY = y + metaRows.length * rowH;
  drawLine(ops, MARGIN, locY, MARGIN + contentW, locY, [226, 232, 240], 0.5);
  const coordText =
    receipt.lat !== null && receipt.lng !== null && Number.isFinite(receipt.lat) && Number.isFinite(receipt.lng)
      ? ` (${receipt.lat.toFixed(6)}, ${receipt.lng.toFixed(6)})`
      : '';
  drawText(ops, 'Lokasi GPS', MARGIN + 8, locY + 13.5, { size: 7.5, bold: true, color: [100, 116, 139] });
  const locLine = wrapPdfText(`${receipt.location || 'KDKMP Gintangan Blimbingsari, Banyuwangi'}${coordText}`, contentW - 104, 8, false, 1)[0];
  drawText(ops, locLine, MARGIN + 94, locY + 13.5, { size: 8, color: [30, 41, 59] });

  y += metaH + 16;

  // Section Title
  drawText(ops, 'DAFTAR BARANG DITERIMA', MARGIN, y + 4, { size: 9.2, bold: true, color: [15, 23, 42] });
  drawText(
    ops,
    `${receipt.items.length} jenis barang | Total ${totalQty} unit${hasPrice ? ` | ${fmtRpPdf(totalAmount)}` : ''}`,
    MARGIN,
    y + 4,
    {
      size: 8,
      color: [71, 85, 105],
      align: 'right',
      maxWidth: contentW,
    }
  );
  y += 12;

  const cols: Array<{ label: string; w: number; align?: 'left' | 'right' | 'center' }> = hasPrice
    ? [
        { label: 'No', w: 22, align: 'center' },
        { label: 'Nama Barang', w: 146 },
        { label: 'Qty', w: 34, align: 'right' },
        { label: 'Sat.', w: 38 },
        { label: 'Harga', w: 62, align: 'right' },
        { label: 'Subtotal', w: 68, align: 'right' },
        { label: 'Quality', w: 72 },
        { label: 'Batch / Catatan', w: contentW - 442 },
      ]
    : [
        { label: 'No', w: 26, align: 'center' },
        { label: 'Nama Barang', w: 170 },
        { label: 'Qty', w: 46, align: 'right' },
        { label: 'Satuan', w: 50 },
        { label: 'Quality', w: 86 },
        { label: 'Batch / Exp', w: 72 },
        { label: 'Catatan', w: contentW - 450 },
      ];

  y = drawTableHeader(ops, y, cols);

  const pageBottomLimit = A4_H - MARGIN - 46;
  receipt.items.forEach((item, idx) => {
    const batchText = [item.batch || '', item.expDate ? `Exp ${item.expDate}` : ''].filter(Boolean).join(' ') || '-';
    const nameLines = wrapPdfText(item.productName, cols[1].w - 8, 7.8, true, 3);
    const qualColIdx = hasPrice ? 6 : 4;
    const qualLines = wrapPdfText(item.quality, cols[qualColIdx].w - 8, 7.5, true, 2);
    const combinedNoteText = [batchText !== '-' ? batchText : '', item.note || ''].filter(Boolean).join(' | ') || '-';
    const noteLines = wrapPdfText(
      hasPrice ? combinedNoteText : item.note || '-',
      cols[hasPrice ? 7 : 6].w - 8,
      7.2,
      false,
      3
    );
    const batchLines = hasPrice ? [] : wrapPdfText(batchText, cols[5].w - 10, 7.5, false, 2);
    const lineCount = Math.max(nameLines.length, noteLines.length, batchLines.length, qualLines.length, 1);
    const rowHeight = Math.max(22, lineCount * 10.8 + 8);

    if (y + rowHeight > pageBottomLimit) {
      pageDrafts.push({ ops, images: [] });
      ops = [];
      y = buildHeader(ops, receipt, `LANJUTAN DAFTAR BARANG DITERIMA (${receipt.docType})`);
      y = drawTableHeader(ops, y, cols);
    }

    drawRect(ops, MARGIN, y, contentW, rowHeight, {
      fill: idx % 2 === 1 ? [248, 250, 252] : [255, 255, 255],
      stroke: [226, 232, 240],
      lineWidth: 0.45,
    });

    let cx = MARGIN;
    drawText(ops, String(idx + 1), cx + 4, y + 14, { size: 7.6, align: 'center', maxWidth: cols[0].w - 8 });
    cx += cols[0].w;

    nameLines.forEach((ln, li) => {
      drawText(ops, ln, cx + 4, y + 13 + li * 10.5, { size: 7.8, bold: li === 0, color: [15, 23, 42] });
    });
    cx += cols[1].w;

    drawText(ops, String(item.qty), cx + 4, y + 14, { size: 8.2, bold: true, align: 'right', maxWidth: cols[2].w - 8 });
    cx += cols[2].w;

    drawText(ops, item.unit || 'Pcs', cx + 4, y + 14, { size: 7.5, color: [51, 65, 85] });
    cx += cols[3].w;

    if (hasPrice) {
      const uPrice = Number(item.unitPrice) || 0;
      const sub = (Number(item.subtotal) || 0) > 0 ? Number(item.subtotal) : uPrice * (Number(item.qty) || 0);
      drawText(ops, uPrice > 0 ? fmtRpPdf(uPrice) : '-', cx + 4, y + 14, {
        size: 7.3,
        color: [51, 65, 85],
        align: 'right',
        maxWidth: cols[4].w - 8,
      });
      cx += cols[4].w;

      drawText(ops, sub > 0 ? fmtRpPdf(sub) : '-', cx + 4, y + 14, {
        size: 7.5,
        bold: true,
        color: [6, 95, 70],
        align: 'right',
        maxWidth: cols[5].w - 8,
      });
      cx += cols[5].w;
    }

    qualLines.forEach((ln, li) => {
      drawText(ops, ln, cx + 4, y + 13 + li * 10.5, {
        size: 7.5,
        bold: true,
        color: qualityColor(item.quality),
      });
    });
    cx += cols[qualColIdx].w;

    if (!hasPrice) {
      batchLines.forEach((ln, li) => {
        drawText(ops, ln, cx + 5, y + 13 + li * 10.5, { size: 7.3, color: [71, 85, 105] });
      });
      cx += cols[5].w;
    }

    noteLines.forEach((ln, li) => {
      drawText(ops, ln, cx + 4, y + 13 + li * 10.5, { size: 7.1, color: [71, 85, 105] });
    });

    y += rowHeight;
  });

  // Ensure summary & signatures fit on current page
  const tailNeeded = 165;
  if (y + tailNeeded > pageBottomLimit) {
    pageDrafts.push({ ops, images: [] });
    ops = [];
    y = buildHeader(ops, receipt, `RINGKASAN & PENGESAHAN SERAH TERIMA (${receipt.docType})`);
  }

  y += 12;
  drawRect(ops, MARGIN, y, contentW, 28, { fill: [241, 245, 249], stroke: [203, 213, 225] });
  drawText(
    ops,
    `Total Jenis: ${receipt.items.length} | Total Qty: ${totalQty}${hasPrice ? ` | Total Harga: ${fmtRpPdf(totalAmount)}` : ''} | Update Stok: ${receipt.stockUpdated ? 'Ya' : 'Tidak'}`,
    MARGIN + 10,
    y + 17.5,
    { size: 8.1, bold: true, color: [15, 23, 42] }
  );
  drawText(ops, `Lampiran: ${totalPhotos} Foto`, MARGIN, y + 17.5, {
    size: 7.9,
    color: [71, 85, 105],
    align: 'right',
    maxWidth: contentW - 10,
  });
  y += 38;

  if (receipt.notes.trim()) {
    const wrappedNotes = wrapPdfText(receipt.notes, contentW - 18, 8, false, 3);
    const nH = wrappedNotes.length * 11 + 20;
    drawRect(ops, MARGIN, y, contentW, nH, { fill: [255, 255, 255], stroke: [203, 213, 225] });
    drawText(ops, 'Catatan Serah Terima:', MARGIN + 9, y + 12, { size: 7.5, bold: true, color: [100, 116, 139] });
    wrappedNotes.forEach((ln, li) => {
      drawText(ops, ln, MARGIN + 9, y + 24 + li * 11, { size: 8, color: [30, 41, 59] });
    });
    y += nH + 14;
  } else {
    y += 10;
  }

  // Signature block
  const sigW = (contentW - 24) / 2;
  const sigH = 74;
  drawRect(ops, MARGIN, y, sigW, sigH, { fill: [255, 255, 255], stroke: [203, 213, 225] });
  drawText(ops, 'Diserahkan Oleh (Pengirim / Kurir)', MARGIN, y + 14, {
    size: 7.8,
    bold: true,
    color: [71, 85, 105],
    align: 'center',
    maxWidth: sigW,
  });
  drawLine(ops, MARGIN + 24, y + 54, MARGIN + sigW - 24, y + 54, [148, 163, 184], 0.6);
  drawText(ops, receipt.supplier || '________________________', MARGIN, y + 66, {
    size: 8,
    color: [15, 23, 42],
    align: 'center',
    maxWidth: sigW,
  });

  const sig2X = MARGIN + sigW + 24;
  drawRect(ops, sig2X, y, sigW, sigH, { fill: [255, 255, 255], stroke: [203, 213, 225] });
  drawText(ops, 'Diterima Oleh (Petugas Gudang)', sig2X, y + 14, {
    size: 7.8,
    bold: true,
    color: [71, 85, 105],
    align: 'center',
    maxWidth: sigW,
  });
  drawLine(ops, sig2X + 24, y + 54, sig2X + sigW - 24, y + 54, [148, 163, 184], 0.6);
  drawText(ops, `${receipt.receiverName || '________________________'}`, sig2X, y + 66, {
    size: 8,
    color: [15, 23, 42],
    align: 'center',
    maxWidth: sigW,
  });

  pageDrafts.push({ ops, images: [] });

  // --- SUBSEQUENT PAGES: Watermarked Handover Photos & Scanned STB / Faktur Pages ---
  const appendHandoverPhotoPages = async (photos: GoodsReceiptPhoto[]) => {
    for (let i = 0; i < photos.length; i += 1) {
      const p = photos[i];
      const imgObjName = `/ImH_${pageDrafts.length}_${i + 1}`;
      // Preserve true photo colors & GPS map overlay on handover photos
      const embedded = await normalizeImageToJpeg(p.photo, imgObjName, 1280, 0.82, 'original');
      if (!embedded) continue;

      const pOps: string[] = [];
      let py = buildHeader(pOps, receipt, `FOTO WATERMARK SERAH TERIMA BARANG #${i + 1}`);

      drawRect(pOps, MARGIN, py, contentW, 30, { fill: [248, 250, 252], stroke: [203, 213, 225] });
      const titleLine = `Serah Terima #${i + 1}${p.caption ? ` - ${p.caption}` : ''}`;
      drawText(pOps, wrapPdfText(titleLine, contentW - 18, 8.5, true, 1)[0], MARGIN + 9, py + 12.5, {
        size: 8.5,
        bold: true,
        color: [15, 23, 42],
      });
      const metaSub = `Waktu: ${p.capturedAt || receipt.receivedAtText}${p.alamat ? ` | ${p.alamat}` : ''}`;
      drawText(pOps, wrapPdfText(metaSub, contentW - 18, 7.5, false, 1)[0], MARGIN + 9, py + 24, {
        size: 7.4,
        color: [71, 85, 105],
      });
      py += 40;

      const maxBoxW = contentW;
      const maxBoxH = A4_H - py - MARGIN - 34;
      const ratio = Math.min(maxBoxW / embedded.width, maxBoxH / embedded.height);
      const drawW = embedded.width * ratio;
      const drawH = embedded.height * ratio;
      const drawX = MARGIN + (maxBoxW - drawW) / 2;
      const drawYTop = py + (maxBoxH - drawH) / 2;
      const drawYBottom = A4_H - drawYTop - drawH;

      drawRect(pOps, drawX - 2, drawYTop - 2, drawW + 4, drawH + 4, {
        fill: [255, 255, 255],
        stroke: [203, 213, 225],
        lineWidth: 0.7,
      });
      pOps.push('q');
      pOps.push(`${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${drawYBottom.toFixed(2)} cm`);
      pOps.push(`${embedded.name} Do`);
      pOps.push('Q');

      pageDrafts.push({ ops: pOps, images: [embedded] });
    }
  };

  const appendScannedDocumentPages = async (photos: GoodsReceiptPhoto[]) => {
    for (let i = 0; i < photos.length; i += 1) {
      const p = photos[i];
      const imgObjName = `/ImD_${pageDrafts.length}_${i + 1}`;
      // Higher resolution for sharp invoice numbers, signatures & stamps
      const embedded = await normalizeImageToJpeg(
        p.photo,
        imgObjName,
        1500,
        0.85,
        effectiveScanMode
      );
      if (!embedded) continue;

      const pOps: string[] = [];
      if (effectiveScanMode !== 'original') {
        // Authentic full-sheet flatbed/CamScanner A4 page: pure white paper, minimal margin, no bulky banner
        const scanMargin = 14;
        const footerReserve = 24;
        const maxBoxW = A4_W - scanMargin * 2;
        const maxBoxH = A4_H - scanMargin - footerReserve;
        const ratio = Math.min(maxBoxW / embedded.width, maxBoxH / embedded.height);
        const drawW = embedded.width * ratio;
        const drawH = embedded.height * ratio;
        const drawX = scanMargin + (maxBoxW - drawW) / 2;
        const drawYTop = scanMargin + (maxBoxH - drawH) / 2;
        const drawYBottom = A4_H - drawYTop - drawH;

        pOps.push('q');
        pOps.push(`${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${drawYBottom.toFixed(2)} cm`);
        pOps.push(`${embedded.name} Do`);
        pOps.push('Q');

        // Ultra-subtle paper scan hairline border
        drawRect(pOps, drawX, drawYTop, drawW, drawH, {
          stroke: [226, 232, 240],
          lineWidth: 0.45,
        });

        pageDrafts.push({
          ops: pOps,
          images: [embedded],
          footerLabel: `${p.label || 'Dokumen'} #${i + 1} | ${receipt.docNumber || receipt.id} | Scan ${effectiveScanMode === 'scan-bw' ? 'Hitam-Putih' : 'Warna'}`,
        });
      } else {
        let py = buildHeader(pOps, receipt, `DOKUMEN PENDUKUNG (STB / FAKTUR) #${i + 1}`);
        drawRect(pOps, MARGIN, py, contentW, 24, { fill: [248, 250, 252], stroke: [203, 213, 225] });
        drawText(pOps, `${p.label || 'Dokumen'} #${i + 1}${p.caption ? ` - ${p.caption}` : ''}`, MARGIN + 9, py + 15.5, {
          size: 8.2,
          bold: true,
          color: [15, 23, 42],
        });
        py += 32;

        const maxBoxW = contentW;
        const maxBoxH = A4_H - py - MARGIN - 30;
        const ratio = Math.min(maxBoxW / embedded.width, maxBoxH / embedded.height);
        const drawW = embedded.width * ratio;
        const drawH = embedded.height * ratio;
        const drawX = MARGIN + (maxBoxW - drawW) / 2;
        const drawYTop = py + (maxBoxH - drawH) / 2;
        const drawYBottom = A4_H - drawYTop - drawH;

        drawRect(pOps, drawX - 2, drawYTop - 2, drawW + 4, drawH + 4, {
          fill: [255, 255, 255],
          stroke: [203, 213, 225],
          lineWidth: 0.7,
        });
        pOps.push('q');
        pOps.push(`${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${drawYBottom.toFixed(2)} cm`);
        pOps.push(`${embedded.name} Do`);
        pOps.push('Q');

        pageDrafts.push({ ops: pOps, images: [embedded] });
      }
    }
  };

  await appendHandoverPhotoPages(receipt.handoverPhotos);
  await appendScannedDocumentPages(receipt.documentPhotos);

  // Finalize footers with total page count
  const totalPages = pageDrafts.length;
  const pages: PdfPageSpec[] = pageDrafts.map((d, idx) => {
    const withFooter = [...d.ops];
    if (d.footerLabel) {
      const fy = A4_H - 10;
      drawText(withFooter, d.footerLabel, 14, fy, {
        size: 6.5,
        color: [148, 163, 184],
      });
      drawText(withFooter, `Hal. ${idx + 1}/${totalPages}`, 14, fy, {
        size: 6.5,
        bold: true,
        color: [100, 116, 139],
        align: 'right',
        maxWidth: A4_W - 28,
      });
    } else {
      buildFooter(withFooter, receipt, idx + 1, totalPages);
    }
    return {
      content: withFooter.join('\n'),
      images: d.images,
    };
  });

  // --- Assemble PDF 1.4 binary ---
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0]; // object 0 unused
  let byteLen = 0;

  const pushStr = (s: string) => {
    const b = encoder.encode(s);
    chunks.push(b);
    byteLen += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    byteLen += b.length;
  };

  // Header with binary comment marker
  pushStr('%PDF-1.4\n');
  pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // Object numbering plan:
  // 1 = Catalog, 2 = Pages, 3 = Font F1 (Helvetica), 4 = Font F2 (Helvetica-Bold)
  let nextObj = 5;
  const pageObjNums: number[] = [];
  const objects: Array<{ id: number; body: Array<string | Uint8Array> }> = [];

  for (const page of pages) {
    const imgEntries: Array<{ name: string; objNum: number }> = [];
    for (const img of page.images) {
      const imgObjNum = nextObj;
      nextObj += 1;
      imgEntries.push({ name: img.name, objNum: imgObjNum });
      objects.push({
        id: imgObjNum,
        body: [
          `<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`,
          img.bytes,
          `\nendstream`,
        ],
      });
    }

    const contentBytes = encoder.encode(page.content);
    const contentObjNum = nextObj;
    nextObj += 1;
    objects.push({
      id: contentObjNum,
      body: [
        `<< /Length ${contentBytes.length} >>\nstream\n`,
        contentBytes,
        `\nendstream`,
      ],
    });

    const pageObjNum = nextObj;
    nextObj += 1;
    pageObjNums.push(pageObjNum);

    const xObjectDict =
      imgEntries.length > 0
        ? ` /XObject << ${imgEntries.map((e) => `${e.name} ${e.objNum} 0 R`).join(' ')} >>`
        : '';

    objects.push({
      id: pageObjNum,
      body: [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_W.toFixed(2)} ${A4_H.toFixed(2)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xObjectDict} >> /Contents ${contentObjNum} 0 R >>`,
      ],
    });
  }

  const allObjects: Array<{ id: number; body: Array<string | Uint8Array> }> = [
    { id: 1, body: [`<< /Type /Catalog /Pages 2 0 R >>`] },
    { id: 2, body: [`<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>`] },
    { id: 3, body: [`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`] },
    { id: 4, body: [`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>`] },
    ...objects,
  ];
  allObjects.sort((a, b) => a.id - b.id);

  for (const obj of allObjects) {
    offsets[obj.id] = byteLen;
    pushStr(`${obj.id} 0 obj\n`);
    for (const part of obj.body) {
      if (typeof part === 'string') pushStr(part);
      else pushBytes(part);
    }
    pushStr(`\nendobj\n`);
  }

  const xrefOffset = byteLen;
  const totalObjs = nextObj;
  pushStr(`xref\n0 ${totalObjs}\n`);
  pushStr(`0000000000 65535 f \n`);
  for (let id = 1; id < totalObjs; id += 1) {
    const off = offsets[id] ?? 0;
    pushStr(`${String(off).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);

  return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
}

export async function shareOrDownloadPdf(blob: Blob, filename: string): Promise<'shared' | 'downloaded'> {
  try {
    const file = new File([blob], filename, { type: 'application/pdf' });
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] })
    ) {
      await navigator.share({
        title: filename,
        text: `Dokumen Serah Terima Barang (${filename})`,
        files: [file],
      });
      return 'shared';
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'shared';
    }
  }
  triggerDownloadBlob(blob, filename);
  return 'downloaded';
}
