import type {
  AttendanceRecord,
  Employee,
  GoodsReceipt,
  ShiftRecord,
  ShiftSettings,
} from '../types';
import {
  addDaysToDateKey,
  getWibDateKey,
  resolveEmployeeScheduleForDate,
} from './schedule';

export const DEFAULT_WA_BRANCH_LABEL = 'KDKMP Gintangan Blimbingsari';
export const DEFAULT_WA_BRANCH_SLUG = 'KDKMP_Gintangan_Blimbingsari';
export const DEFAULT_WA_CC_TAGS = [
  'cc',
  '@~JUBITA HORNAI✝️🙏',
  '@~Dandy',
  '@~Joaquin - BWY',
].join('\n');

/** Format nominal gaya WA: 241000 -> "241.000", 0 -> "-" */
export function formatWaAmount(value: number | undefined | null, allowZeroAsDash = true): string {
  const n = Math.round(Number(value) || 0);
  if (n === 0 && allowZeroAsDash) return '-';
  return n.toLocaleString('id-ID');
}

/** Format tanggal singkat: "23 Des 2026" */
export function formatIdShortDate(isoOrDate?: string | null): string {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(d.getTime())) return String(isoOrDate || '-');
  return d.toLocaleDateString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** Format tanggal panjang: "Rabu, 23 Desember 2026" */
export function formatIdLongDate(isoOrDate?: string | null): string {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  if (Number.isNaN(d.getTime())) return String(isoOrDate || '-');
  return d.toLocaleDateString('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

/** Resolves Manager name from ShiftSettings or active Manager employee */
export function resolveWaManagerName(
  employees: Employee[] = [],
  settings?: ShiftSettings
): string {
  const custom = (settings?.waManagerName || '').trim();
  if (custom) return custom;
  const mgr = employees.find(
    (e) => e.active !== false && (e.role || '').trim().toLowerCase() === 'manager'
  );
  return mgr?.name?.trim() || 'Moh. Ghozainul Ilmi';
}

function isValidDateKey(val?: string): val is string {
  return Boolean(val && /^\d{4}-\d{2}-\d{2}$/.test(val.trim()));
}

/**
 * Finds the start date (YYYY-MM-DD) so that on `targetDateKey` (counting scheduled 'Masuk' days
 * and treating `targetDateKey` itself as worked), the employee reaches `targetWorkDays`.
 */
export function findStartDateForWorkDaysCount(
  employee: Employee,
  targetDateKey: string,
  targetWorkDays: number
): string {
  const target = Math.max(1, Math.round(targetWorkDays || 1));
  if (!isValidDateKey(targetDateKey)) return targetDateKey;
  let count = 0;
  let cursor = targetDateKey;
  for (let i = 0; i < 1500; i += 1) {
    const isWorkedDay =
      i === 0 || resolveEmployeeScheduleForDate(employee, cursor).status === 'Masuk';
    if (isWorkedDay) {
      count += 1;
      if (count >= target) {
        return cursor;
      }
    }
    cursor = addDaysToDateKey(cursor, -1);
  }
  return cursor;
}

/**
 * Auto-counts working days for an employee up to and including targetIso.
 * When `employee.tanggalMulaiKerja` is set, combines scheduled working days ('Masuk')
 * from `tanggalMulaiKerja` through `targetKey`, plus actual attendance records
 * (including working on an off-day, and subtracting days marked 'Izin / Sakit').
 */
export function countEmployeeWorkDays(
  attendance: AttendanceRecord[],
  employeeName: string,
  targetIso?: string | null,
  employee?: Employee
): number {
  const targetName = (employeeName || employee?.name || '').trim().toLowerCase();
  const targetKey = targetIso ? getWibDateKey(targetIso) : getWibDateKey();
  const workedDates = new Set<string>();
  const leaveDates = new Set<string>();

  if (targetName) {
    for (const rec of attendance) {
      if ((rec.employeeName || '').trim().toLowerCase() !== targetName) continue;
      const key = rec.timestampISO ? getWibDateKey(rec.timestampISO) : '';
      if (!key || key > targetKey) continue;
      if (rec.status === 'Masuk' || rec.status === 'Hadir' || rec.status === 'Pulang') {
        workedDates.add(key);
      } else if (rec.status === 'Izin / Sakit') {
        leaveDates.add(key);
      }
    }
  }

  const rawStart = employee?.tanggalMulaiKerja?.trim();
  if (employee && isValidDateKey(rawStart) && rawStart <= targetKey) {
    let count = 0;
    let cursor = rawStart;
    for (let i = 0; i < 5000 && cursor <= targetKey; i += 1) {
      if (workedDates.has(cursor)) {
        count += 1;
      } else if (!leaveDates.has(cursor)) {
        if (resolveEmployeeScheduleForDate(employee, cursor).status === 'Masuk') {
          count += 1;
        }
      }
      if (cursor === targetKey) break;
      cursor = addDaysToDateKey(cursor, 1);
    }
    return Math.max(1, count);
  }

  return Math.max(1, workedDates.size);
}

export function resolveWaCcTags(settings?: ShiftSettings, serverDefaultCc?: string): string {
  if (typeof settings?.waCcTags === 'string') {
    return settings.waCcTags.replace(/\r\n/g, '\n').trim();
  }
  const srv = (serverDefaultCc || '').replace(/\r\n/g, '\n').trim();
  if (srv) return srv;
  return DEFAULT_WA_CC_TAGS;
}

export function formatWaCcLine(rawCcTags?: string): string {
  return (rawCcTags || '').replace(/\r\n/g, '\n').trim();
}

export interface AttendanceWaCaptionInput {
  attendanceType: 'Masuk' | 'Pulang' | 'Izin / Sakit' | 'Hadir';
  employeeName: string;
  employeeRole?: string;
  managerName: string;
  workDayCount: number;
  timestampISO?: string;
  branchSlug?: string;
  ccTags?: string;
  note?: string;
}

/** Builds exact Telegram / WhatsApp caption matching "Report Absen Daily" screenshot format */
export function buildAttendanceWaCaption(input: AttendanceWaCaptionInput): string {
  const label =
    input.attendanceType === 'Pulang'
      ? 'Check Out Karyawan'
      : input.attendanceType === 'Izin / Sakit'
        ? 'Izin / Sakit Karyawan'
        : 'Check In Karyawan';
  const branch = (input.branchSlug || DEFAULT_WA_BRANCH_SLUG).trim() || DEFAULT_WA_BRANCH_SLUG;
  const dateText = formatIdShortDate(input.timestampISO);
  const ccLine = formatWaCcLine(input.ccTags);
  const resolvedManager = (input.managerName || 'Moh. Ghozainul Ilmi').trim() || 'Moh. Ghozainul Ilmi';
  const resolvedEmployee = (input.employeeName || '').trim();
  const isManagerRole = (input.employeeRole || '').trim().toLowerCase() === 'manager';
  const isSameAsManager =
    resolvedEmployee !== '' &&
    resolvedEmployee.toLowerCase() === resolvedManager.toLowerCase();
  const isManagerSelf = isManagerRole || isSameAsManager;

  const lines = [
    'Report Absen Daily',
    label,
    branch,
    '',
    `Manajer : ${resolvedManager}`,
    ...(!isManagerSelf ? [`Karyawan : ${resolvedEmployee || '-'}`] : []),
    '',
    input.attendanceType === 'Izin / Sakit'
      ? `Keterangan pada tanggal ${dateText}${input.note ? ` (${input.note})` : ''}`
      : `Masuk kerja hari ${Math.max(1, Math.round(input.workDayCount || 1))} pada tanggal ${dateText}`,
  ];
  if (ccLine) {
    lines.push('', ccLine);
  }
  return lines.join('\n');
}

export interface CloseShiftWaCaptionInput {
  shift: Pick<
    ShiftRecord,
    | 'date'
    | 'periodEnd'
    | 'modalAwal'
    | 'tunai'
    | 'nonTunai'
    | 'fisik'
    | 'diff'
    | 'totalKasStruk'
    | 'totalQrisStruk'
    | 'totalOmsetStruk'
    | 'nilaiStrukCloseShift'
  >;
  debitOverride?: number;
  branchLabel?: string;
  ccTags?: string;
}

export interface CloseShiftWaNumbers {
  cash: number;
  qris: number;
  debit: number;
  totalSales: number;
  modal: number;
  totalCloseShift: number;
  cashOmzet: number;
  over: number;
}

export function computeCloseShiftWaNumbers(
  shift: CloseShiftWaCaptionInput['shift'],
  debitOverride?: number
): CloseShiftWaNumbers {
  const cash = Math.round(
    shift.totalKasStruk !== undefined && shift.totalKasStruk > 0
      ? shift.totalKasStruk
      : shift.tunai || 0
  );
  const qris = Math.round(
    shift.totalQrisStruk !== undefined ? shift.totalQrisStruk : shift.nonTunai || 0
  );
  const rawOmset = Math.round(
    shift.totalOmsetStruk !== undefined && shift.totalOmsetStruk > 0
      ? shift.totalOmsetStruk
      : shift.nilaiStrukCloseShift !== undefined && shift.nilaiStrukCloseShift > 0
        ? shift.nilaiStrukCloseShift
        : cash + qris
  );
  const inferredDebit = Math.max(0, rawOmset - cash - qris);
  const debit = Math.round(
    debitOverride !== undefined && Number.isFinite(debitOverride)
      ? Math.max(0, debitOverride)
      : inferredDebit
  );
  const totalSales = Math.max(rawOmset, cash + qris + debit);
  const modal = Math.round(shift.modalAwal || 0);
  const totalCloseShift = modal + cash + qris + debit;
  const cashOmzet = cash;
  const expectedDrawerCash = modal + cash;
  const fisik = Math.round(shift.fisik || 0);
  const over = fisik > 0 ? Math.max(0, fisik - expectedDrawerCash) : Math.max(0, shift.diff || 0);
  return { cash, qris, debit, totalSales, modal, totalCloseShift, cashOmzet, over };
}

/** Builds exact WhatsApp caption matching "LAPORAN CLOSE SHIFT & SALES HARIAN" screenshot format */
export function buildCloseShiftWaCaption(input: CloseShiftWaCaptionInput): string {
  const branch = (input.branchLabel || DEFAULT_WA_BRANCH_LABEL).trim() || DEFAULT_WA_BRANCH_LABEL;
  const dateLong = formatIdLongDate(input.shift.periodEnd || input.shift.date);
  const nums = computeCloseShiftWaNumbers(input.shift, input.debitOverride);
  const ccLine = formatWaCcLine(input.ccTags);
  const lines = [
    'LAPORAN CLOSE SHIFT & SALES HARIAN',
    branch,
    dateLong,
    '',
    `• Cash = ${formatWaAmount(nums.cash)}`,
    `• Qris = ${formatWaAmount(nums.qris)}`,
    `• Debit = ${formatWaAmount(nums.debit)}`,
    `Total Sales : ${formatWaAmount(nums.totalSales, false)}`,
    `Modal : ${formatWaAmount(nums.modal, false)}`,
    `Total Close Shift : ${formatWaAmount(nums.totalCloseShift, false)}`,
    `Cash Omzet : ${formatWaAmount(nums.cashOmzet, false)}`,
    `Over : ${formatWaAmount(nums.over)}`,
  ];
  if (ccLine) {
    lines.push('', ccLine);
  }
  return lines.join('\n');
}

export interface GoodsReceiptWaCaptionInput {
  receipt: GoodsReceipt;
  branchLabel?: string;
  ccTags?: string;
}

/** Builds Telegram / WhatsApp caption for Goods Receipt (Terima Barang / STB & Faktur) */
export function buildGoodsReceiptWaCaption(input: GoodsReceiptWaCaptionInput): string {
  const { receipt } = input;
  const branch = (input.branchLabel || DEFAULT_WA_BRANCH_LABEL).trim() || DEFAULT_WA_BRANCH_LABEL;
  const ccLine = formatWaCcLine(input.ccTags);
  const totalQty = receipt.items.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
  const maxShown = 10;
  const shownItems = receipt.items.slice(0, maxShown);
  const remaining = Math.max(0, receipt.items.length - maxShown);

  const lines = [
    'LAPORAN TERIMA BARANG',
    branch,
    receipt.receivedAtText || formatIdLongDate(receipt.receivedAtISO),
    '',
    `No. Dokumen : ${receipt.docNumber || receipt.id} (${receipt.docType})`,
    `Supplier : ${receipt.supplier || '-'}`,
    `Penerima : ${receipt.receiverName || '-'}${receipt.receiverRole ? ` (${receipt.receiverRole})` : ''}`,
    `Kondisi : ${receipt.overallQuality}`,
    `Status Stok : ${receipt.stockUpdated ? 'Stok gudang diperbarui' : 'Arsip dokumentasi'}`,
  ];

  if (shownItems.length > 0) {
    lines.push('', `Rincian Barang (${totalQty} unit):`);
    for (const item of shownItems) {
      const batchExp = [item.batch ? `Batch ${item.batch}` : '', item.expDate ? `Exp ${item.expDate}` : '']
        .filter(Boolean)
        .join(' · ');
      const extra = batchExp ? ` · ${batchExp}` : '';
      lines.push(
        `• ${item.productName || '-'} — ${item.qty} ${item.unit || 'unit'} (${item.quality}${extra})`
      );
    }
    if (remaining > 0) {
      lines.push(`• ... dan ${remaining} jenis barang lainnya`);
    }
  }

  if (receipt.notes && receipt.notes.trim()) {
    lines.push('', `Catatan : ${receipt.notes.trim()}`);
  }

  if (ccLine) {
    lines.push('', ccLine);
  }
  return lines.join('\n');
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export interface CollagePhotoSlot {
  label: string;
  src?: string;
}

/** Draws a crisp 2x2 high-resolution JPEG collage of up to 4 watermarked photos */
export async function buildWaCollageDataUrl(
  slots: CollagePhotoSlot[],
  title?: string
): Promise<string | null> {
  const size = 1080;
  const gap = 8;
  const headerH = title ? 0 : 0;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size + headerH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const cellW = Math.floor((size - gap * 3) / 2);
  const cellH = Math.floor((size - gap * 3) / 2);
  const positions = [
    { x: gap, y: headerH + gap },
    { x: gap * 2 + cellW, y: headerH + gap },
    { x: gap, y: headerH + gap * 2 + cellH },
    { x: gap * 2 + cellW, y: headerH + gap * 2 + cellH },
  ];

  const four = slots.slice(0, 4);
  for (let i = 0; i < 4; i += 1) {
    const slot = four[i] || { label: `Foto ${i + 1}` };
    const pos = positions[i];
    ctx.fillStyle = '#F1F5F9';
    ctx.fillRect(pos.x, pos.y, cellW, cellH);

    if (slot.src) {
      const img = await loadImageElement(slot.src);
      if (img && img.width > 0 && img.height > 0) {
        const scale = Math.max(cellW / img.width, cellH / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        const dx = pos.x + (cellW - drawW) / 2;
        const dy = pos.y + (cellH - drawH) / 2;
        ctx.save();
        ctx.beginPath();
        ctx.rect(pos.x, pos.y, cellW, cellH);
        ctx.clip();
        ctx.drawImage(img, dx, dy, drawW, drawH);
        ctx.restore();
        continue;
      }
    }

    ctx.fillStyle = '#64748B';
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(slot.label, pos.x + cellW / 2, pos.y + cellH / 2 - 12);
    ctx.fillStyle = '#94A3B8';
    ctx.font = '18px sans-serif';
    ctx.fillText('Belum ada foto', pos.x + cellW / 2, pos.y + cellH / 2 + 22);
  }

  return canvas.toDataURL('image/jpeg', 0.88);
}

/** Converts a data:image/* URL into a File object suitable for navigator.share */
export function dataUrlToFile(dataUrl: string, fileName: string): File | null {
  try {
    const parts = dataUrl.split(',');
    if (parts.length < 2) return null;
    const mimeMatch = parts[0].match(/^data:(image\/[a-zA-Z0-9+.-]+);base64$/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const bstr = atob(parts[1]);
    const arr = new Uint8Array(bstr.length);
    for (let i = 0; i < bstr.length; i += 1) {
      arr[i] = bstr.charCodeAt(i);
    }
    return new File([arr], fileName, { type: mime });
  } catch {
    return null;
  }
}

export async function shareToWhatsAppNative(params: {
  text: string;
  images: Array<{ dataUrl: string; fileName: string }>;
  title: string;
}): Promise<{ ok: boolean; reason?: 'unsupported' | 'cancelled' | 'error' }> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return { ok: false, reason: 'unsupported' };
  }
  const files = params.images
    .map((img) => dataUrlToFile(img.dataUrl, img.fileName))
    .filter((f): f is File => Boolean(f));
  try {
    if (
      files.length > 0 &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files })
    ) {
      await navigator.share({
        title: params.title,
        text: params.text,
        files,
      });
      return { ok: true };
    }
    await navigator.share({ title: params.title, text: params.text });
    return { ok: true };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, reason: 'cancelled' };
    }
    return { ok: false, reason: 'error' };
  }
}

export interface TelegramGatewayStatus {
  configured: boolean;
  hasAbsenGroup: boolean;
  hasCloseShiftGroup: boolean;
  hasGoodsReceiptGroup: boolean;
  defaultCcTags?: string;
}

export async function fetchTelegramStatus(): Promise<TelegramGatewayStatus | null> {
  try {
    const resp = await fetch('/api/telegram/status');
    if (!resp.ok) return null;
    const json = (await resp.json().catch(() => null)) as
      | (TelegramGatewayStatus & { ok?: boolean })
      | null;
    if (!json?.ok) return null;
    return {
      configured: Boolean(json.configured),
      hasAbsenGroup: Boolean(json.hasAbsenGroup),
      hasCloseShiftGroup: Boolean(json.hasCloseShiftGroup),
      hasGoodsReceiptGroup: Boolean(json.hasGoodsReceiptGroup),
      defaultCcTags: typeof json.defaultCcTags === 'string' ? json.defaultCcTags.trim() : '',
    };
  } catch {
    return null;
  }
}

export async function sendTelegramReport(params: {
  reportKind: 'attendance' | 'close-shift' | 'goods-receipt';
  caption: string;
  images: Array<{ dataUrl: string; fileName: string }>;
}): Promise<{ ok: boolean; error?: string; photoCount?: number }> {
  try {
    const validImages = params.images
      .filter((img) => img.dataUrl && img.dataUrl.startsWith('data:image/'))
      .slice(0, 4);
    const resp = await fetch('/api/telegram/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reportKind: params.reportKind,
        caption: params.caption,
        images: validImages,
      }),
    });
    const json = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      error?: string;
      photoCount?: number;
    } | null;
    if (!resp.ok || !json?.ok) {
      return { ok: false, error: json?.error || 'Gagal mengirim laporan ke Telegram.' };
    }
    return { ok: true, photoCount: json.photoCount };
  } catch {
    return { ok: false, error: 'Koneksi ke server Telegram gagal.' };
  }
}

