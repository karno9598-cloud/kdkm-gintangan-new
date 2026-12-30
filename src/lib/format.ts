import type { SarprasItem, VehicleItem } from '../types';

export function safeNum(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function formatRp(value: unknown): string {
  return 'Rp ' + Math.round(safeNum(value, 0)).toLocaleString('id-ID');
}

export function formatDateTimeID(iso: string | undefined | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return (
    d.toLocaleString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }) + ' WIB'
  );
}

export function getCurrentWIBText(): string {
  const parts = getWibParts(new Date());
  const [y, m, d] = parts.dateStr.split('-');
  return `${d}/${m}/${y} ${parts.timeStr.slice(0, 5)} WIB`;
}

export function getWibParts(dateObj = new Date()): {
  dateStr: string;
  timeStr: string;
  hourNum: number;
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(dateObj);
  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  const hourFixed = map.hour === '24' ? '00' : map.hour;
  return {
    dateStr: `${map.year}-${map.month}-${map.day}`,
    timeStr: `${hourFixed}:${map.minute}:${map.second}`,
    hourNum: parseInt(hourFixed, 10) || 0,
  };
}

export function formatMapCameraTime(dateStr: string, timeStr: string): string {
  const [y, m, d] = (dateStr || '2026-12-21').split('-').map(Number);
  const [hh, mm] = (timeStr || '00:00:00').split(':');
  const dt = new Date(Date.UTC(y || 2026, (m || 12) - 1, d || 21, 12, 0, 0));
  const hari = dt.toLocaleDateString('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
  });
  const dd = String(d || 21).padStart(2, '0');
  const MM = String(m || 12).padStart(2, '0');
  const hNum = parseInt(hh || '0', 10) || 0;
  const ampm = hNum >= 12 ? 'PM' : 'AM';
  const h12 = String(hNum % 12 === 0 ? 12 : hNum % 12).padStart(2, '0');
  return `${hari}, ${dd}/${MM}/${y || 2026} ${h12}:${mm || '00'} ${ampm} GMT +07:00`;
}

export function cleanFileName(input: string): string {
  return String(input || 'file').replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function maskId(input: string | undefined | null): string {
  const digits = String(input || '').replace(/\D/g, '');
  if (digits.length >= 10) {
    return `${digits.slice(0, 6)}******${digits.slice(-4)}`;
  }
  return digits || '-';
}

export function genIdempotencyKey(prefix: string): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}-${ts}-${rand}`;
}

export function nextSarprasCode(items: SarprasItem[]): string {
  let maxNum = 0;
  for (const item of items) {
    const match = String(item.kode || '').match(/(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `SRP-${String(maxNum + 1).padStart(3, '0')}`;
}

export function nextVehicleCode(items: VehicleItem[]): string {
  let maxNum = 0;
  for (const item of items) {
    const match = String(item.kode || '').match(/(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `KND-${String(maxNum + 1).padStart(3, '0')}`;
}

export function isSafeHttpUrl(raw: string | undefined | null): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function triggerDownloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    try {
      a.remove();
    } catch {
      // ignore
    }
  }, 500);
  setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  }, 30000);
}

export function downloadDataUrl(dataUrl: string, filename: string): boolean {
  try {
    const parts = dataUrl.split(',');
    const meta = parts[0] || '';
    const mimeMatch = meta.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64$/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const bstr = atob(parts[1] || '');
    const arr = new Uint8Array(bstr.length);
    for (let i = 0; i < bstr.length; i += 1) {
      arr[i] = bstr.charCodeAt(i);
    }
    triggerDownloadBlob(new Blob([arr], { type: mime }), filename);
    return true;
  } catch {
    return false;
  }
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export interface NormalizedCropBox {
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
}

export function compressImageFile(file: File, maxW = 900, quality = 0.74): Promise<string> {
  const renderSource = (
    src: CanvasImageSource,
    w: number,
    h: number,
    onDone?: () => void
  ): string => {
    const longest = Math.max(w || maxW, h || maxW);
    const scale = Math.min(1, maxW / longest);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      onDone?.();
      throw new Error('Canvas tidak tersedia.');
    }
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
    onDone?.();
    return canvas.toDataURL('image/jpeg', quality);
  };

  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file, { imageOrientation: 'from-image' })
      .then((bmp) => renderSource(bmp, bmp.width, bmp.height, () => bmp.close()))
      .catch(() => compressImageViaObjectUrl(file, maxW, quality, renderSource));
  }
  return compressImageViaObjectUrl(file, maxW, quality, renderSource);
}

function compressImageViaObjectUrl(
  file: File,
  maxW: number,
  quality: number,
  renderSource: (src: CanvasImageSource, w: number, h: number) => string
): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Format gambar tidak valid.'));
    };
    img.onload = () => {
      try {
        const out = renderSource(img, img.naturalWidth || img.width || maxW, img.naturalHeight || img.height || maxW);
        URL.revokeObjectURL(objectUrl);
        resolve(out);
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.src = objectUrl;
  });
}

export function cropAndOrientDocumentImage(
  dataUrl: string,
  options: {
    rotationCw?: number;
    cropBox?: NormalizedCropBox | null;
    maxDim?: number;
    quality?: number;
  } = {}
): Promise<{ dataUrl: string; cropped: boolean; rotated: boolean }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onerror = () => resolve({ dataUrl, cropped: false, rotated: false });
    img.onload = () => {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (!w || !h) {
        resolve({ dataUrl, cropped: false, rotated: false });
        return;
      }

      const normRot =
        (((Math.round((Number(options.rotationCw) || 0) / 90) * 90) % 360) + 360) % 360;

      let sx = 0;
      let sy = 0;
      let sw = w;
      let sh = h;
      let didCrop = false;

      const box = options.cropBox;
      if (
        box &&
        Number.isFinite(box.ymin) &&
        Number.isFinite(box.xmin) &&
        Number.isFinite(box.ymax) &&
        Number.isFinite(box.xmax)
      ) {
        const xmin = Math.max(0, Math.min(1000, box.xmin));
        const ymin = Math.max(0, Math.min(1000, box.ymin));
        const xmax = Math.max(0, Math.min(1000, box.xmax));
        const ymax = Math.max(0, Math.min(1000, box.ymax));
        const bw = xmax - xmin;
        const bh = ymax - ymin;
        if (bw >= 120 && bh >= 120) {
          const padX = Math.max(15, Math.round(bw * 0.03));
          const padY = Math.max(15, Math.round(bh * 0.03));
          const pXmin = Math.max(0, xmin - padX);
          const pYmin = Math.max(0, ymin - padY);
          const pXmax = Math.min(1000, xmax + padX);
          const pYmax = Math.min(1000, ymax + padY);
          const areaRatio = ((pXmax - pXmin) * (pYmax - pYmin)) / 1_000_000;
          if (areaRatio < 0.94) {
            sx = Math.round((pXmin / 1000) * w);
            sy = Math.round((pYmin / 1000) * h);
            sw = Math.max(1, Math.round(((pXmax - pXmin) / 1000) * w));
            sh = Math.max(1, Math.round(((pYmax - pYmin) / 1000) * h));
            didCrop = true;
          }
        }
      }

      if (!didCrop && normRot === 0 && Math.max(w, h) <= (options.maxDim || 1000)) {
        resolve({ dataUrl, cropped: false, rotated: false });
        return;
      }

      const swapDims = normRot === 90 || normRot === 270;
      const rotW = swapDims ? sh : sw;
      const rotH = swapDims ? sw : sh;
      const maxDim = options.maxDim || 1000;
      const scale = Math.min(1, maxDim / Math.max(rotW, rotH, 1));
      const outW = Math.max(1, Math.round(rotW * scale));
      const outH = Math.max(1, Math.round(rotH * scale));
      const drawW = Math.max(1, Math.round(sw * scale));
      const drawH = Math.max(1, Math.round(sh * scale));

      const outCanvas = document.createElement('canvas');
      outCanvas.width = outW;
      outCanvas.height = outH;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) {
        resolve({ dataUrl, cropped: false, rotated: false });
        return;
      }

      ctx.save();
      if (normRot === 90) {
        ctx.translate(outW, 0);
        ctx.rotate(Math.PI / 2);
      } else if (normRot === 180) {
        ctx.translate(outW, outH);
        ctx.rotate(Math.PI);
      } else if (normRot === 270) {
        ctx.translate(0, outH);
        ctx.rotate(-Math.PI / 2);
      }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, drawW, drawH);
      ctx.restore();

      resolve({
        dataUrl: outCanvas.toDataURL('image/jpeg', options.quality ?? 0.82),
        cropped: didCrop,
        rotated: normRot !== 0,
      });
    };
    img.src = dataUrl;
  });
}

export function drawSimpleWatermark(img: HTMLImageElement, line1: string, line2: string): string {
  const scale = Math.min(1, 900 / (img.width || 900));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const barH = Math.max(54, Math.round(canvas.height * 0.14));
  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
  ctx.fillRect(0, canvas.height - barH, canvas.width, barH);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `bold ${Math.max(13, Math.round(canvas.width * 0.025))}px sans-serif`;
  ctx.fillText(line1, 14, canvas.height - barH + 22);
  ctx.font = `${Math.max(11, Math.round(canvas.width * 0.019))}px sans-serif`;
  ctx.fillStyle = '#E2E8F0';
  ctx.fillText(line2, 14, canvas.height - 12);
  return canvas.toDataURL('image/jpeg', 0.75);
}
