import { formatMapCameraTime } from './format';

export interface GpsGeoInfo {
  lat: number | null;
  lng: number | null;
  wilayah: string;
  negara: string;
  alamat: string;
}

export const GINTANGAN_PRESET: GpsGeoInfo = {
  lat: -8.338872,
  lng: 114.307032,
  wilayah: 'Blimbingsari, Banyuwangi',
  negara: 'Indonesia',
  alamat: 'Jl. Raya Gintangan, Dusun Krajan, Gintangan, Blimbingsari, Banyuwangi 68462',
};

export function lon2Tile(lon: number, zoom: number): number {
  return Math.floor(((lon + 180) / 360) * Math.pow(2, zoom));
}

export function lat2Tile(lat: number, zoom: number): number {
  return Math.floor(
    ((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) /
      2) *
      Math.pow(2, zoom)
  );
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  font: string,
  maxLines: number
): string[] {
  ctx.font = font;
  const words = (text || '').split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    } else {
      current = test;
    }
  }
  if (lines.length < maxLines && current) lines.push(current);
  return lines;
}

export async function reverseGeocodeCoords(lat: number, lng: number): Promise<{
  displayName: string;
  wilayah: string;
  negara: string;
}> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
      { headers: { Accept: 'application/json' }, signal: ctrl.signal }
    );
    if (!res.ok) throw new Error('Gagal');
    const data = (await res.json().catch(() => ({}))) as {
      display_name?: string;
      address?: Record<string, string>;
    };
    const a = data.address || {};
    const kec = a.suburb || a.city_district || a.town || a.village || '';
    const prov = a.state || '';
    return {
      displayName: data.display_name || '',
      wilayah: [kec, prov].filter(Boolean).join(', ') || 'Lokasi GPS',
      negara: a.country || 'Indonesia',
    };
  } catch {
    return {
      displayName: 'Alamat tidak tersedia (offline)',
      wilayah: 'Gintangan, Blimbingsari, Banyuwangi',
      negara: 'Indonesia',
    };
  } finally {
    clearTimeout(timer);
  }
}

export function loadOsmTileImage(
  lat: number,
  lng: number,
  onLoaded: (img: HTMLImageElement | null) => void
): () => void {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    onLoaded(null);
    return () => {};
  }
  let cancelled = false;
  const zoom = 15;
  const x = lon2Tile(lng, zoom);
  const y = lat2Tile(lat, zoom);
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    if (!cancelled) onLoaded(img);
  };
  img.onerror = () => {
    if (!cancelled) onLoaded(null);
  };
  img.src = `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`;
  return () => {
    cancelled = true;
  };
}

export interface WatermarkOptions {
  source: CanvasImageSource;
  sourceWidth: number;
  sourceHeight: number;
  canvas: HTMLCanvasElement;
  mapImg: HTMLImageElement | null;
  badgeText: string;
  wilayah: string;
  negara: string;
  alamat: string;
  lat: string;
  lng: string;
  dateStr: string;
  timeStr: string;
  noteText: string;
  mirrorHorizontal?: boolean;
  maxDim?: number;
  quality?: number;
}

export function renderGpsWatermarkCanvas(opts: WatermarkOptions): string {
  const {
    source,
    sourceWidth,
    sourceHeight,
    canvas,
    mapImg,
    badgeText,
    wilayah,
    negara,
    alamat,
    lat,
    lng,
    dateStr,
    timeStr,
    noteText,
    mirrorHorizontal = false,
    maxDim = 960,
    quality = 0.78,
  } = opts;

  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  let w = sourceWidth;
  let h = sourceHeight;
  if (w <= 0 || h <= 0) return '';
  if (w > maxDim || h > maxDim) {
    if (w > h) {
      h = Math.round((h * maxDim) / w);
      w = maxDim;
    } else {
      w = Math.round((w * maxDim) / h);
      h = maxDim;
    }
  }

  canvas.width = w;
  canvas.height = h;
  ctx.clearRect(0, 0, w, h);

  if (mirrorHorizontal) {
    ctx.save();
    ctx.translate(w, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(source, 0, 0, w, h);
    ctx.restore();
  } else {
    ctx.drawImage(source, 0, 0, w, h);
  }

  const margin = Math.max(14, Math.round(w * 0.022));
  const gap = Math.max(10, Math.round(w * 0.015));
  const mapSize = Math.max(104, Math.min(Math.round(w * 0.24), Math.round(h * 0.22)));
  const boxY = h - mapSize - margin;
  const infoX = margin + mapSize + gap;
  const infoW = Math.max(120, w - infoX - margin);

  // Top-right badge (same style as Absensi GPS Map Camera)
  const badgeW = Math.max(138, Math.round(w * 0.27));
  const badgeH = Math.max(24, Math.round(h * 0.036));
  const badgeX = w - margin - badgeW;
  const badgeY = Math.max(margin, boxY - badgeH - 6);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
  ctx.fillRect(badgeX, badgeY, badgeW, badgeH);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${Math.max(10, Math.round(badgeH * 0.44))}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, badgeX + badgeW / 2, badgeY + badgeH / 2);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  // Mini map box
  ctx.save();
  ctx.beginPath();
  ctx.rect(margin, boxY, mapSize, mapSize);
  ctx.clip();
  if (mapImg) {
    ctx.drawImage(mapImg, margin, boxY, mapSize, mapSize);
  } else {
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(margin, boxY, mapSize, mapSize);
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    for (let g = 0; g < mapSize; g += 20) {
      ctx.beginPath();
      ctx.moveTo(margin + g, boxY);
      ctx.lineTo(margin + g, boxY + mapSize);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(margin, boxY + g);
      ctx.lineTo(margin + mapSize, boxY + g);
      ctx.stroke();
    }
  }
  const cx = margin + mapSize / 2;
  const cy = boxY + mapSize / 2;
  ctx.fillStyle = '#DC2626';
  ctx.beginPath();
  ctx.arc(cx, cy - 4, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(margin, boxY, mapSize, mapSize);

  // Info overlay panel
  ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
  ctx.fillRect(infoX, boxY, infoW, mapSize);
  const pad = Math.max(8, Math.round(mapSize * 0.085));
  let curY = boxY + pad;

  const titleFont = `bold ${Math.max(12, Math.round(mapSize * 0.135))}px sans-serif`;
  const titleLines = wrapLines(ctx, wilayah || 'Lokasi GPS', infoW - pad * 2, titleFont, 1);
  ctx.font = titleFont;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(titleLines[0] || 'Lokasi GPS', infoX + pad, curY);
  curY += Math.max(16, Math.round(mapSize * 0.165));

  const countryFont = `bold ${Math.max(11, Math.round(mapSize * 0.118))}px sans-serif`;
  ctx.font = countryFont;
  ctx.fillText(negara || 'Indonesia', infoX + pad, curY);
  if ((negara || '').toLowerCase().includes('indonesia')) {
    const fx = infoX + pad + ctx.measureText(negara || 'Indonesia').width + 7;
    ctx.fillStyle = '#DC2626';
    ctx.fillRect(fx, curY + 1, 18, 5.5);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(fx, curY + 6.5, 18, 5.5);
  }
  curY += Math.max(15, Math.round(mapSize * 0.155));

  const smallFont = `${Math.max(9, Math.round(mapSize * 0.09))}px sans-serif`;
  const addrLines = wrapLines(ctx, alamat, infoW - pad * 2, smallFont, 2);
  ctx.font = smallFont;
  ctx.fillStyle = '#E2E8F0';
  for (const line of addrLines) {
    ctx.fillText(line, infoX + pad, curY);
    curY += Math.max(11, Math.round(mapSize * 0.108));
  }

  const latStr = lat !== '' && Number.isFinite(Number(lat)) ? Number(lat).toFixed(6) : '-';
  const lngStr = lng !== '' && Number.isFinite(Number(lng)) ? Number(lng).toFixed(6) : '-';
  ctx.fillText(`Lat ${latStr} · Long ${lngStr}`, infoX + pad, curY);
  curY += Math.max(11, Math.round(mapSize * 0.108));
  ctx.fillText(formatMapCameraTime(dateStr, timeStr), infoX + pad, curY);
  curY += Math.max(11, Math.round(mapSize * 0.108));

  const noteLine = wrapLines(ctx, `Note: ${noteText || 'Dokumentasi Sarpras'}`, infoW - pad * 2, smallFont, 1);
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(noteLine[0] || '', infoX + pad, curY);

  try {
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return '';
  }
}
