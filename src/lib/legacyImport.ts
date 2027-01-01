import * as XLSX from 'xlsx';
import type {
  AppState,
  AttendanceRecord,
  CashLog,
  Employee,
  Loan,
  Member,
  Product,
  SarprasItem,
  ShiftRecord,
  StockLog,
  SubsidyRecord,
  Transaction,
  VehicleItem,
  VehicleLog,
} from '../types';
import { cleanFileName, formatDateTimeID, safeNum } from './format';
import { getWibDateKey } from './schedule';

export type LegacyCategory =
  | 'produk'
  | 'pos'
  | 'subsidi'
  | 'simpin'
  | 'pinjaman'
  | 'kas'
  | 'karyawan'
  | 'absensi'
  | 'gudang'
  | 'sarpras'
  | 'kendaraan'
  | 'armada'
  | 'shift';

export type LegacyCategoryOption = 'auto' | LegacyCategory;

export interface LegacyCategoryMeta {
  id: LegacyCategory;
  label: string;
  short: string;
  sheetName: string;
  description: string;
  columns: Array<{ key: string; label: string; type?: 'text' | 'number' | 'select'; options?: string[] }>;
}

export const LEGACY_CATEGORY_META: Record<LegacyCategory, LegacyCategoryMeta> = {
  produk: {
    id: 'produk',
    label: 'Produk & Stok Gudang',
    short: 'Produk',
    sheetName: 'Stok_Barang_Gudang',
    description: 'Daftar barang, harga beli, harga jual, stok, satuan, batch & kadaluarsa',
    columns: [
      { key: 'sku', label: 'SKU' },
      { key: 'name', label: 'Nama Barang' },
      { key: 'category', label: 'Kategori', type: 'select', options: ['Reguler', 'Subsidi'] },
      { key: 'buyPrice', label: 'Harga Beli', type: 'number' },
      { key: 'sellPrice', label: 'Harga Jual', type: 'number' },
      { key: 'stock', label: 'Stok', type: 'number' },
      { key: 'unit', label: 'Satuan' },
    ],
  },
  pos: {
    id: 'pos',
    label: 'Riwayat Penjualan POS',
    short: 'POS',
    sheetName: 'POS',
    description: 'Transaksi kasir lama (tunai, QRIS, transfer, daftar belanja)',
    columns: [
      { key: 'date', label: 'Tanggal' },
      { key: 'cashier', label: 'Kasir' },
      { key: 'method', label: 'Metode', type: 'select', options: ['Tunai', 'QRIS', 'Transfer'] },
      { key: 'itemsText', label: 'Rincian Barang' },
      { key: 'total', label: 'Total (Rp)', type: 'number' },
    ],
  },
  subsidi: {
    id: 'subsidi',
    label: 'Penyaluran Subsidi',
    short: 'Subsidi',
    sheetName: 'Subsidi',
    description: 'Rekap penerima LPG 3 Kg / Beras SPHP lengkap NIK & KK',
    columns: [
      { key: 'date', label: 'Tanggal' },
      { key: 'name', label: 'Nama Penerima' },
      { key: 'nik', label: 'NIK' },
      { key: 'kk', label: 'No. KK' },
      { key: 'itemName', label: 'Barang' },
      { key: 'qty', label: 'Qty', type: 'number' },
      { key: 'total', label: 'Total (Rp)', type: 'number' },
    ],
  },
  simpin: {
    id: 'simpin',
    label: 'Anggota Simpan Pinjam',
    short: 'Anggota',
    sheetName: 'Simpan_Pinjam',
    description: 'Daftar anggota & saldo simpanan pokok, wajib, sukarela',
    columns: [
      { key: 'name', label: 'Nama Anggota' },
      { key: 'nik', label: 'NIK' },
      { key: 'phone', label: 'No. HP' },
      { key: 'pokok', label: 'Pokok', type: 'number' },
      { key: 'wajib', label: 'Wajib', type: 'number' },
      { key: 'sukarela', label: 'Sukarela', type: 'number' },
    ],
  },
  pinjaman: {
    id: 'pinjaman',
    label: 'Pinjaman Anggota',
    short: 'Pinjaman',
    sheetName: 'Pinjaman_Anggota',
    description: 'Daftar pinjaman koperasi, angsuran terbayar, tenor & status',
    columns: [
      { key: 'memberName', label: 'Nama Anggota' },
      { key: 'amount', label: 'Plafon (Rp)', type: 'number' },
      { key: 'paidAmount', label: 'Terbayar (Rp)', type: 'number' },
      { key: 'tenor', label: 'Tenor (Bln)', type: 'number' },
      { key: 'status', label: 'Status', type: 'select', options: ['Aktif', 'Lunas'] },
      { key: 'purpose', label: 'Keperluan' },
    ],
  },
  kas: {
    id: 'kas',
    label: 'Buku Kas',
    short: 'Kas',
    sheetName: 'Buku_Kas',
    description: 'Arus kas masuk/keluar buku Retail, Simpan Pinjam, atau Subsidi',
    columns: [
      { key: 'date', label: 'Tanggal' },
      { key: 'book', label: 'Buku', type: 'select', options: ['retail', 'simpin', 'subsidi'] },
      { key: 'type', label: 'Jenis', type: 'select', options: ['Masuk', 'Keluar'] },
      { key: 'amount', label: 'Nominal (Rp)', type: 'number' },
      { key: 'note', label: 'Keterangan' },
    ],
  },
  karyawan: {
    id: 'karyawan',
    label: 'Data Karyawan',
    short: 'Karyawan',
    sheetName: 'Daftar_Karyawan',
    description: 'Nama, jabatan, nomor HP, NIK, KK, shift utama & rekening',
    columns: [
      { key: 'name', label: 'Nama' },
      { key: 'role', label: 'Jabatan' },
      { key: 'phone', label: 'No. HP' },
      { key: 'nik', label: 'NIK' },
      { key: 'defaultShift', label: 'Shift' },
    ],
  },
  absensi: {
    id: 'absensi',
    label: 'Riwayat Absensi',
    short: 'Absensi',
    sheetName: 'Absensi',
    description: 'Catatan hadir, masuk, pulang & izin/sakit lama',
    columns: [
      { key: 'date', label: 'Tanggal' },
      { key: 'time', label: 'Jam' },
      { key: 'employeeName', label: 'Nama Karyawan' },
      { key: 'status', label: 'Status', type: 'select', options: ['Masuk', 'Pulang', 'Izin / Sakit', 'Hadir'] },
      { key: 'location', label: 'Lokasi' },
      { key: 'note', label: 'Catatan' },
    ],
  },
  gudang: {
    id: 'gudang',
    label: 'Log Mutasi Stok Gudang',
    short: 'Mutasi',
    sheetName: 'Gudang',
    description: 'Riwayat barang masuk, keluar, rusak & stock opname',
    columns: [
      { key: 'date', label: 'Tanggal' },
      { key: 'productName', label: 'Nama Barang' },
      { key: 'type', label: 'Jenis', type: 'select', options: ['Masuk', 'Keluar', 'Rusak', 'Opname'] },
      { key: 'qty', label: 'Qty', type: 'number' },
      { key: 'batch', label: 'Batch' },
      { key: 'note', label: 'Catatan' },
    ],
  },
  sarpras: {
    id: 'sarpras',
    label: 'Aset Sarana Prasarana',
    short: 'Sarpras',
    sheetName: 'Sarpras',
    description: 'Inventaris peralatan toko, lokasi & kondisi aset',
    columns: [
      { key: 'kode', label: 'Kode' },
      { key: 'nama', label: 'Nama Aset' },
      { key: 'kategori', label: 'Kategori' },
      { key: 'jumlah', label: 'Jumlah', type: 'number' },
      { key: 'lokasi', label: 'Lokasi' },
      { key: 'kondisi', label: 'Kondisi', type: 'select', options: ['Baik', 'Perlu Perbaikan', 'Rusak'] },
    ],
  },
  armada: {
    id: 'armada',
    label: 'Master Armada Kendaraan',
    short: 'Armada',
    sheetName: 'Armada_Kendaraan',
    description: 'Data unit mobil/motor operasional, nopol, driver & kilometer',
    columns: [
      { key: 'kode', label: 'Kode' },
      { key: 'nama', label: 'Nama Unit' },
      { key: 'nopol', label: 'No. Polisi' },
      { key: 'jenis', label: 'Jenis' },
      { key: 'driverUtama', label: 'Driver' },
      { key: 'odometerKm', label: 'Odometer', type: 'number' },
    ],
  },
  kendaraan: {
    id: 'kendaraan',
    label: 'Log Kendaraan (BBM / Servis)',
    short: 'Log Unit',
    sheetName: 'Kendaraan',
    description: 'Riwayat BBM, perawatan berkala, inspeksi & rute armada',
    columns: [
      { key: 'date', label: 'Tanggal' },
      { key: 'vehicleName', label: 'Unit / Nopol' },
      { key: 'type', label: 'Jenis', type: 'select', options: ['BBM', 'Perawatan', 'Cek Kendaraan', 'Operasional'] },
      { key: 'driverName', label: 'Driver' },
      { key: 'liters', label: 'Liter', type: 'number' },
      { key: 'cost', label: 'Biaya (Rp)', type: 'number' },
    ],
  },
  shift: {
    id: 'shift',
    label: 'Riwayat Close Shift',
    short: 'Shift',
    sheetName: 'Tutup_Shift',
    description: 'Arsip serah terima pagi & close shift kasir sebelumnya',
    columns: [
      { key: 'date', label: 'Tanggal' },
      { key: 'shiftName', label: 'Shift' },
      { key: 'cashier', label: 'Petugas' },
      { key: 'modalAwal', label: 'Modal', type: 'number' },
      { key: 'tunai', label: 'Tunai', type: 'number' },
      { key: 'nonTunai', label: 'Non-Tunai', type: 'number' },
      { key: 'fisik', label: 'Fisik Laci', type: 'number' },
    ],
  },
};

export const LEGACY_CATEGORY_LIST: LegacyCategoryMeta[] = Object.values(LEGACY_CATEGORY_META);

export interface ParsedExcelWorkbook {
  fileName: string;
  sheets: Array<{
    name: string;
    headers: string[];
    rows: string[][];
    totalRawRows: number;
  }>;
}

export interface LegacyPreviewRow {
  rowId: string;
  selected: boolean;
  confidence: 'tinggi' | 'sedang' | 'perlu_cek';
  duplicateReason?: string;
  sourceNote: string;
  data: Record<string, unknown>;
}

export interface LegacyCleanResult {
  category: LegacyCategory;
  summary: string;
  warnings: string[];
  usedAi: boolean;
  model?: string;
  rows: LegacyPreviewRow[];
}

const ID_MONTHS: Record<string, number> = {
  jan: 1, januari: 1,
  feb: 2, peb: 2, februari: 2, pebruari: 2,
  mar: 3, maret: 3,
  apr: 4, april: 4,
  mei: 5, may: 5,
  jun: 6, juni: 6,
  jul: 7, juli: 7,
  agu: 8, ags: 8, aug: 8, agustus: 8,
  sep: 9, sept: 9, september: 9,
  okt: 10, oct: 10, oktober: 10,
  nov: 11, nop: 11, november: 11, nopember: 11,
  des: 12, dec: 12, desember: 12,
};

export function parseMessyNumber(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  let s = String(raw ?? '').trim().toLowerCase();
  if (!s || s === '-' || /^#(ref|n\/a|div\/0|value|name|num)!?$/.test(s) || s === 'n/a') return 0;

  // Handle accounting parentheses: (50.000) -> -50000? Keep magnitude if positive-expected or strip cleanly
  const isParenNeg = /^\(.*\)$/.test(s);
  if (isParenNeg) s = s.slice(1, -1).trim();

  // Handle shorthand suffixes: 15rb / 15k / 1,5jt / 2.5jt
  const multMatch = s.match(/^[^\d-]*(-?[\d.,]+)\s*(jt|juta|rb|ribu|k)\b/);
  if (multMatch) {
    let baseStr = multMatch[1].trim();
    if (/^\-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(baseStr)) {
      baseStr = baseStr.replace(/\./g, '').replace(',', '.');
    } else if (/^\-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(baseStr)) {
      baseStr = baseStr.replace(/,/g, '');
    } else if (baseStr.includes(',') && !baseStr.includes('.')) {
      baseStr = baseStr.replace(',', '.');
    }
    const baseVal = Number(baseStr);
    if (Number.isFinite(baseVal)) {
      const unit = multMatch[2];
      const mult = unit === 'jt' || unit === 'juta' ? 1_000_000 : 1_000;
      const out = Math.round(baseVal * mult);
      return out;
    }
  }

  // Extract first currency/number token so trailing units like "/pcs", "pcs", "kg", "sak", "L" never break thousands separators
  s = s.replace(/rp\.?|idr/g, '').replace(/,-$/g, '').trim();
  const tokenMatch = s.match(/-?\d[\d.,]*/);
  if (!tokenMatch) return 0;
  let numStr = tokenMatch[0];

  // Handle Indonesian thousand dots & decimal comma: 15.000,50 or 15.000
  if (/^\-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(numStr)) {
    numStr = numStr.replace(/\./g, '').replace(',', '.');
  } else if (/^\-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(numStr)) {
    numStr = numStr.replace(/,/g, '');
  } else if (numStr.includes('.') && numStr.includes(',')) {
    const lastDot = numStr.lastIndexOf('.');
    const lastComma = numStr.lastIndexOf(',');
    if (lastComma > lastDot) {
      numStr = numStr.replace(/\./g, '').replace(',', '.');
    } else {
      numStr = numStr.replace(/,/g, '');
    }
  } else if (numStr.includes(',') && !numStr.includes('.')) {
    const parts = numStr.split(',');
    numStr = parts.length === 2 && parts[1].length <= 2 ? numStr.replace(',', '.') : numStr.replace(/,/g, '');
  }
  const n = Number(numStr);
  if (!Number.isFinite(n)) return 0;
  return isParenNeg ? Math.abs(Math.round(n)) : Math.round(n);
}

export function parseMessyFloat(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw * 100) / 100;
  const rawStr = String(raw ?? '').trim().toLowerCase();
  const tokenMatch = rawStr.match(/-?\d[\d.,]*/);
  if (!tokenMatch) return 0;
  let s = tokenMatch[0];
  if (s.includes(',') && !s.includes('.')) {
    s = s.replace(',', '.');
  } else if (s.includes('.') && s.includes(',')) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  }
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function formatValidCalendarDate(y: number, m: number, d: number): string | null {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function parseMessyDate(raw: unknown): string {
  const fallback = getWibDateKey();
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) return getWibDateKey(raw);
  const s = String(raw ?? '').trim();
  if (!s || s === '-') return fallback;

  // Excel serial number (e.g. 45678)
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial > 30000 && serial < 70000) {
      const utc = new Date(Math.round((serial - 25569) * 86400 * 1000));
      if (!Number.isNaN(utc.getTime())) return utc.toISOString().slice(0, 10);
    }
  }

  // Already YYYY-MM-DD (or ISO)
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const valid = formatValidCalendarDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    if (valid) return valid;
    return fallback;
  }

  // DD/MM/YYYY or DD-MM-YY
  const dmyMatch = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (dmyMatch) {
    let y = Number(dmyMatch[3]);
    if (y < 100) y += 2000;
    const valid = formatValidCalendarDate(y, Number(dmyMatch[2]), Number(dmyMatch[1]));
    if (valid) return valid;
    return fallback;
  }

  // "12 Mei 2026", "12-Des-25", or "12/Mei/2026"
  const textMatch = s.toLowerCase().match(/(\d{1,2})[\s\-/]+([a-z]{3,9})[\s\-/]+(\d{2,4})/);
  if (textMatch) {
    const d = Number(textMatch[1]);
    const m = ID_MONTHS[textMatch[2]];
    let y = Number(textMatch[3]);
    if (y < 100) y += 2000;
    if (m) {
      const valid = formatValidCalendarDate(y, m, d);
      if (valid) return valid;
    }
    return fallback;
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) return getWibDateKey(parsed);
  return fallback;
}

export function cleanDigits(raw: unknown, maxLen = 20): string {
  const s = String(raw ?? '').replace(/^'/, '').trim();
  if (!s || s === '-') return '';
  // Guard Excel scientific notation e.g. 3.51E+15
  if (/^\d+(\.\d+)?e\+\d+$/i.test(s)) {
    const num = Number(s);
    if (Number.isFinite(num)) return String(Math.round(num)).slice(0, maxLen);
  }
  return s.replace(/\D/g, '').slice(0, maxLen);
}

function isTotalOrNoiseRow(cells: string[]): boolean {
  const joined = cells.join(' ').trim().toLowerCase();
  if (!joined) return true;
  const nonEmpty = cells.filter((c) => c.trim().length > 0);
  if (nonEmpty.length === 0) return true;
  const firstText = (nonEmpty[0] || '').trim().toLowerCase();
  if (/^(total|jumlah|sub\s*total|subtotal|grand\s*total|rekapitulasi|catatan|keterangan\s*:)/.test(firstText)) {
    return true;
  }
  return false;
}

const HEADER_KEYWORD_RE =
  /\b(no|sku|kode|code|id|nama|nm|barang|brg|produk|item|uraian|kategori|ktg|jenis|harga|hrg|beli|jual|hpp|modal|stok|stock|sisa|qty|jumlah|satuan|sat|unit|batch|exp|tgl|tanggal|date|waktu|jam|kasir|petugas|operator|metode|bayar|pembayaran|total|omset|omzet|nominal|kembalian|nik|ktp|kk|keluarga|penerima|warga|alamat|anggota|member|hp|wa|telp|pokok|wajib|sukarela|plafon|pinjam|terbayar|angsur|tenor|status|keperluan|tujuan|buku|akun|debit|kredit|masuk|keluar|dk|keterangan|ket|jabatan|posisi|divisi|pegawai|karyawan|shift|bank|rekening|kehadiran|lokasi|tempat|mutasi|opname|aset|sarpras|inventaris|kondisi|ruang|nopol|plat|driver|supir|odometer|km|bbm|liter|biaya|bengkel|rute|fisik|laci)\b/i;

function scoreHeaderRow(row: string[]): number {
  let score = 0;
  let nonEmpty = 0;
  for (const raw of row) {
    const c = raw.trim();
    if (!c) continue;
    nonEmpty++;
    if (/^\d+([.,]\d+)?$/.test(c)) {
      score -= 0.5;
      continue;
    }
    if (/^rp\.?\s*\d/i.test(c) || /^\d[\d.,]*\s*(rb|ribu|jt|juta|k|pcs|kg|sak|l)\b/i.test(c)) {
      score -= 1.5;
      continue;
    }
    if (/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(c) || /^\d{4}-\d{2}-\d{2}$/.test(c)) {
      score -= 1.5;
      continue;
    }
    if (HEADER_KEYWORD_RE.test(c)) {
      score += 3;
    } else if (c.length <= 32) {
      score += 0.8;
    }
  }
  if (nonEmpty <= 1) return -10;
  return score;
}

/** Parses .xlsx / .xls / .csv in browser memory and detects real header rows even with messy merged titles */
export async function parseExcelFile(file: File): Promise<ParsedExcelWorkbook> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const ext = (file.name.split('.').pop() || '').toLowerCase();

  // Guard corrupt / arbitrary binary files disguised as .xlsx or .xls
  if (bytes.length > 0 && (ext === 'xlsx' || ext === 'xls')) {
    const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b; // PK..
    const isOle = bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
    const isXmlOrHtml = bytes[0] === 0x3c; // '<' (XML spreadsheet export)
    if (!isZip && !isOle && !isXmlOrHtml) {
      throw new Error('File Excel rusak atau bukan format .xlsx/.xls yang valid.');
    }
  }

  const wb = XLSX.read(buffer, { type: 'array', cellDates: true });
  const sheets: ParsedExcelWorkbook['sheets'] = [];

  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws) continue;
    const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      blankrows: false,
      raw: false,
    });
    const cleanedMatrix = rawMatrix
      .map((row) =>
        (Array.isArray(row) ? row : []).map((cell) => {
          if (cell instanceof Date && !Number.isNaN(cell.getTime())) return getWibDateKey(cell);
          return String(cell ?? '').trim();
        })
      )
      .filter((row) => row.some((c) => c.length > 0));

    if (cleanedMatrix.length === 0) continue;

    // Pick the best header row within the first 20 rows using keyword & data-shape scoring
    let headerIdx = 0;
    let bestScore = -999;
    const scanLimit = Math.min(20, cleanedMatrix.length);
    for (let i = 0; i < scanLimit; i++) {
      const s = scoreHeaderRow(cleanedMatrix[i]);
      if (s > bestScore) {
        bestScore = s;
        headerIdx = i;
      }
    }

    const maxCols = Math.min(
      80,
      cleanedMatrix.reduce((m, r) => Math.max(m, r.length), 0)
    );
    const headers = Array.from({ length: maxCols }, (_, c) => {
      const h = (cleanedMatrix[headerIdx]?.[c] || '').trim();
      return h || `Kolom_${c + 1}`;
    });

    const dataRows = cleanedMatrix
      .slice(headerIdx + 1)
      .map((row) => Array.from({ length: maxCols }, (_, c) => (row[c] || '').slice(0, 300)))
      .filter((row) => !isTotalOrNoiseRow(row));

    sheets.push({
      name,
      headers,
      rows: dataRows,
      totalRawRows: cleanedMatrix.length,
    });
  }

  return { fileName: file.name, sheets };
}

/** Compresses uploaded image (receipt, notebook, screenshot, ledger) safely under payload limits */
export async function compressLegacyImage(file: File): Promise<{ dataUrl: string; mimeType: 'image/jpeg' }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Gagal membaca file ${file.name}.`));
    reader.readAsDataURL(file);
  });

  if (typeof Image === 'undefined' || typeof document === 'undefined') {
    return { dataUrl, mimeType: 'image/jpeg' };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1600;
      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (w > maxDim || h > maxDim) {
        if (w >= h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ dataUrl, mimeType: 'image/jpeg' });
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve({ dataUrl: canvas.toDataURL('image/jpeg', 0.82), mimeType: 'image/jpeg' });
    };
    img.onerror = () => resolve({ dataUrl, mimeType: 'image/jpeg' });
    img.src = dataUrl;
  });
}

function normKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function detectCategoryFromHeaders(headers: string[], sheetName: string): LegacyCategory {
  const text = normKey(`${sheetName} ${headers.join(' ')}`);
  if (/(absen|jam masuk|jam pulang|kehadiran|izin|sakit)/.test(text)) return 'absensi';
  if (/(jabatan|posisi|karyawan|rekening|bpjs|mulai kerja|tgl lahir|pegawai|divisi)/.test(text)) return 'karyawan';
  if (/(pinjam|plafon|tenor|angsuran|sisa tagihan)/.test(text)) return 'pinjaman';
  if (/(simpanan|pokok|wajib|sukarela)/.test(text)) return 'simpin';
  if (
    /(subsidi|lpg|sphp|tabung)/.test(text) ||
    (/(nik|kk|ktp|keluarga)/.test(text) && /(penerima|warga|subsidi|lpg|sphp|tabung|beras|keluarga|ktp)/.test(text))
  ) {
    return 'subsidi';
  }
  if (/(harga beli|harga jual|hrg bli|hrg jl|sku|buyprice|sellprice|hpp|stok min|nm brg)/.test(text)) return 'produk';
  if (/(close shift|tutup shift|modal awal|uang fisik|selisih|token listrik|omset struk)/.test(text)) return 'shift';
  if (/(nopol|plat|odometer|bbm|liter|servis|bengkel|pertalite|solar)/.test(text)) {
    return /(liter|bbm|biaya|servis|rute|perawatan|bengkel|cek)/.test(text) ? 'kendaraan' : 'armada';
  }
  if (/(sarpras|aset|inventaris|kondisi|etalase|rak|timbangan)/.test(text)) return 'sarpras';
  if (/(mutasi|barang masuk|barang keluar|opname|rusak|batch)/.test(text)) return 'gudang';
  if (
    /(buku kas|kas masuk|kas keluar|debit|debet|kredit|saldo|pengeluaran|pemasukan)/.test(text) ||
    (/\bbuku\b/.test(text) && /(nominal|jumlah|masuk|keluar|dk|keterangan|uraian)/.test(text))
  ) {
    return 'kas';
  }
  if (/(kasir|qris|kembalian|total belanja|struk|metode bayar|pos|penjualan)/.test(text)) return 'pos';
  return 'produk';
}

function makeDedupKey(category: LegacyCategory, data: Record<string, unknown>): string | null {
  const norm = (v: unknown) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  switch (category) {
    case 'produk': {
      const sku = norm(data.sku);
      const name = norm(data.name);
      if (sku && !sku.startsWith('imp-')) return `sku:${sku}`;
      return name ? `name:${name}` : null;
    }
    case 'karyawan':
    case 'simpin': {
      const nik = cleanDigits(data.nik, 16);
      const name = norm(data.name);
      if (nik.length >= 10) return `nik:${nik}`;
      return name ? `name:${name}` : null;
    }
    case 'armada': {
      const nopol = norm(data.nopol).replace(/\s+/g, '');
      return nopol && nopol !== '-' ? `nopol:${nopol}` : null;
    }
    case 'sarpras': {
      const nama = norm(data.nama);
      return nama ? `nama:${nama}` : null;
    }
    case 'subsidi': {
      const nik = cleanDigits(data.nik, 16);
      const d = norm(data.date);
      const item = norm(data.itemName);
      return nik && d ? `sub:${d}|${nik}|${item}` : null;
    }
    case 'pos': {
      const d = norm(data.date);
      const tot = Number(data.total) || 0;
      const items = norm(data.itemsText);
      const method = norm(data.method);
      return d && tot > 0 && items ? `pos:${d}|${method}|${tot}|${items}` : null;
    }
    default:
      return null;
  }
}

function findCol(headers: string[], patterns: RegExp[]): number {
  const normalized = headers.map((h) => normKey(h));
  for (const pat of patterns) {
    const idx = normalized.findIndex((h) => pat.test(h));
    if (idx >= 0) return idx;
  }
  return -1;
}

/** Deterministic offline/fallback cleaner for messy Excel/CSV files */
export function cleanExcelLocally(params: {
  headers: string[];
  rows: string[][];
  sheetName: string;
  categoryOption: LegacyCategoryOption;
  existingState: AppState;
}): LegacyCleanResult {
  const category: LegacyCategory =
    params.categoryOption === 'auto'
      ? detectCategoryFromHeaders(params.headers, params.sheetName)
      : params.categoryOption;
  const h = params.headers;
  const cell = (row: string[], patterns: RegExp[], fallback = ''): string => {
    const idx = findCol(h, patterns);
    return idx >= 0 ? String(row[idx] ?? '').trim() : fallback;
  };

  const out: LegacyPreviewRow[] = [];
  const seenKeys = new Set<string>();
  params.rows.forEach((row, idx) => {
    let data: Record<string, unknown> = {};
    let note = 'Dirapikan otomatis (Lokal)';
    let conf: LegacyPreviewRow['confidence'] = 'tinggi';

    switch (category) {
      case 'produk': {
        const name = cell(row, [/nama/, /nm\s*brg/, /brg/, /barang/, /produk/, /item/, /uraian/]);
        if (!name) return;
        const buyPrice = parseMessyNumber(cell(row, [/beli/, /bli/, /modal/, /hpp/, /buy/]));
        const sellPrice = parseMessyNumber(cell(row, [/jual/, /hrg\s*jl/, /harga/, /sell/, /price/]));
        const stock = Math.max(0, parseMessyNumber(cell(row, [/stok/, /qty/, /jumlah/, /sisa/, /stock/])));
        data = {
          sku: cell(row, [/sku/, /kode/, /code/]) || `IMP-${String(idx + 1).padStart(3, '0')}`,
          name,
          category: /subsidi|lpg|sphp/i.test(`${name} ${cell(row, [/kategori/, /jenis/])}`) ? 'Subsidi' : 'Reguler',
          buyPrice,
          sellPrice,
          stock,
          minStock: Math.max(1, parseMessyNumber(cell(row, [/min/])) || 5),
          unit: cell(row, [/satuan/, /unit/]) || 'Pcs',
          batch: cell(row, [/batch/]),
          expDate: cell(row, [/exp/, /kadaluarsa/]) ? parseMessyDate(cell(row, [/exp/, /kadaluarsa/])) : '',
        };
        if (sellPrice <= 0) {
          conf = 'perlu_cek';
          note = 'Harga jual kosong — mohon periksa.';
        }
        break;
      }
      case 'pos': {
        const total = parseMessyNumber(cell(row, [/total/, /omzet/, /omset/, /nominal/, /jumlah/, /rp/]));
        const itemsText = cell(row, [/item/, /barang/, /rincian/, /belanja/, /keterangan/, /produk/]) || 'Transaksi Lama';
        if (total <= 0 && !itemsText) return;
        const rawMethod = cell(row, [/metode/, /bayar/, /method/, /pembayaran/]).toLowerCase();
        const method = rawMethod.includes('qris') ? 'QRIS' : /tf|transfer|bank|debit/.test(rawMethod) ? 'Transfer' : 'Tunai';
        data = {
          date: parseMessyDate(cell(row, [/tgl/, /tanggal/, /date/, /waktu/])),
          cashier: cell(row, [/kasir/, /petugas/, /cashier/, /operator/]) || 'Data Lama',
          method,
          itemsText,
          total,
          paid: parseMessyNumber(cell(row, [/bayar/, /paid/, /terima/])) || total,
          change: parseMessyNumber(cell(row, [/kembali/, /change/])),
          note: cell(row, [/catatan/, /note/, /ket/]),
        };
        if (total <= 0) {
          conf = 'perlu_cek';
          note = 'Nominal total belum terdeteksi.';
        }
        break;
      }
      case 'subsidi': {
        const name = cell(row, [/nama/, /penerima/, /pembeli/, /warga/]);
        const nik = cleanDigits(cell(row, [/nik/, /ktp/]), 16);
        const kk = cleanDigits(cell(row, [/kk/, /keluarga/]), 16);
        if (!name && !nik) return;
        const qty = Math.max(1, parseMessyNumber(cell(row, [/qty/, /jumlah/, /unit/, /tabung/, /sak/])) || 1);
        const itemName = cell(row, [/barang/, /produk/, /item/, /jenis/]) || 'LPG 3 Kg';
        data = {
          date: parseMessyDate(cell(row, [/tgl/, /tanggal/, /date/])),
          name: name || 'Warga',
          nik,
          kk,
          address: cell(row, [/alamat/, /desa/, /dusun/, /rt/]),
          itemName,
          qty,
          total: parseMessyNumber(cell(row, [/total/, /harga/, /bayar/, /rp/])),
          verifiedBy: cell(row, [/petugas/, /verif/, /kasir/]) || 'Data Lama',
        };
        if (nik.length < 16 || kk.length < 16) {
          conf = 'sedang';
          note = 'NIK/KK kurang dari 16 digit — cek bila perlu.';
        }
        break;
      }
      case 'simpin': {
        const name = cell(row, [/nama/, /anggota/, /member/]);
        if (!name) return;
        data = {
          name,
          nik: cleanDigits(cell(row, [/nik/, /ktp/]), 16),
          kk: cleanDigits(cell(row, [/kk/]), 16),
          phone: cleanDigits(cell(row, [/hp/, /telp/, /wa/, /phone/]), 15),
          address: cell(row, [/alamat/, /address/, /dusun/]),
          pokok: parseMessyNumber(cell(row, [/pokok/])),
          wajib: parseMessyNumber(cell(row, [/wajib/])),
          sukarela: parseMessyNumber(cell(row, [/sukarela/, /tabungan/, /saldo/])),
        };
        break;
      }
      case 'pinjaman': {
        const memberName = cell(row, [/nama/, /anggota/, /peminjam/, /member/]);
        const amount = parseMessyNumber(cell(row, [/plafon/, /jumlah/, /pinjam/, /amount/, /pokok/]));
        if (!memberName || amount <= 0) return;
        const paidAmount = parseMessyNumber(cell(row, [/terbayar/, /dibayar/, /angsur/, /paid/]));
        const rawStatus = cell(row, [/status/, /ket/]).toLowerCase();
        data = {
          memberName,
          amount,
          paidAmount,
          tenor: Math.max(1, parseMessyNumber(cell(row, [/tenor/, /bulan/, /lama/])) || 12),
          status: rawStatus.includes('lunas') || paidAmount >= amount ? 'Lunas' : 'Aktif',
          purpose: cell(row, [/keperluan/, /tujuan/, /purpose/, /ket/]) || 'Pinjaman Lama',
          createdAt: parseMessyDate(cell(row, [/tgl/, /tanggal/, /date/])),
        };
        break;
      }
      case 'kas': {
        const masuk = parseMessyNumber(cell(row, [/masuk/, /debit/, /debet/, /in/, /pemasukan/]));
        const keluar = parseMessyNumber(cell(row, [/keluar/, /kredit/, /out/, /pengeluaran/]));
        const singleAmt = parseMessyNumber(cell(row, [/nominal/, /jumlah/, /amount/, /rp/]));
        const rawType = cell(row, [/jenis/, /tipe/, /type/, /dk/]).toLowerCase();
        const isOut = keluar > 0 || /keluar|kredit|pengeluaran|out|k\b/.test(rawType);
        const amount = isOut ? keluar || singleAmt : masuk || singleAmt;
        if (amount <= 0) return;
        const rawBook = cell(row, [/buku/, /unit/, /akun/, /book/]).toLowerCase();
        const book = rawBook.includes('simpin') || rawBook.includes('sp') ? 'simpin' : rawBook.includes('sub') ? 'subsidi' : 'retail';
        data = {
          date: parseMessyDate(cell(row, [/tgl/, /tanggal/, /date/])),
          book,
          type: isOut ? 'Keluar' : 'Masuk',
          amount,
          refId: cell(row, [/ref/, /bukti/, /nota/, /kode/]) || `KAS-IMP-${idx + 1}`,
          note: cell(row, [/ket/, /uraian/, /deskripsi/, /note/, /catatan/]) || 'Catatan Kas Lama',
        };
        break;
      }
      case 'karyawan': {
        const name = cell(row, [/nama/, /karyawan/, /pegawai/, /name/]);
        if (!name) return;
        data = {
          name,
          role: cell(row, [/jabatan/, /posisi/, /role/, /divisi/]) || 'Pramuniaga',
          phone: cleanDigits(cell(row, [/hp/, /telp/, /wa/, /phone/]), 15),
          nik: cleanDigits(cell(row, [/nik/, /ktp/]), 16),
          noKk: cleanDigits(cell(row, [/kk/]), 16),
          alamatKtp: cell(row, [/alamat/]),
          defaultShift: cell(row, [/shift/]) || 'Shift Pagi',
          bankName: cell(row, [/bank/]),
          noRekening: cleanDigits(cell(row, [/rekening/, /rek/]), 24),
          tanggalMulaiKerja: cell(row, [/mulai/, /masuk/, /join/]) ? parseMessyDate(cell(row, [/mulai/, /masuk/, /join/])) : '',
          active: !/non|resign|keluar|berhenti/i.test(cell(row, [/status/, /aktif/])),
        };
        break;
      }
      case 'absensi': {
        const employeeName = cell(row, [/nama/, /karyawan/, /pegawai/]);
        if (!employeeName) return;
        const rawSt = cell(row, [/status/, /jenis/, /ket/]).toLowerCase();
        const status = /izin|sakit/.test(rawSt)
          ? 'Izin / Sakit'
          : rawSt.includes('pulang') || rawSt.includes('out')
            ? 'Pulang'
            : rawSt.includes('masuk') || rawSt.includes('in')
              ? 'Masuk'
              : 'Hadir';
        data = {
          date: parseMessyDate(cell(row, [/tgl/, /tanggal/, /date/])),
          time: cell(row, [/jam/, /waktu/, /time/]) || '08:00',
          employeeName,
          status,
          location: cell(row, [/lokasi/, /tempat/]) || 'KDKMP Gintangan',
          note: cell(row, [/catatan/, /note/, /ket/]),
        };
        break;
      }
      case 'gudang': {
        const productName = cell(row, [/nama/, /barang/, /produk/]);
        if (!productName) return;
        const rawT = cell(row, [/jenis/, /tipe/, /status/, /type/]).toLowerCase();
        const type = rawT.includes('keluar') ? 'Keluar' : rawT.includes('rusak') ? 'Rusak' : rawT.includes('opname') ? 'Opname' : 'Masuk';
        data = {
          date: parseMessyDate(cell(row, [/tgl/, /tanggal/, /date/])),
          productName,
          type,
          qty: parseMessyNumber(cell(row, [/qty/, /jumlah/, /stok/])),
          batch: cell(row, [/batch/]),
          note: cell(row, [/catatan/, /note/, /ket/]) || 'Mutasi Lama',
        };
        break;
      }
      case 'sarpras': {
        const nama = cell(row, [/nama/, /aset/, /inventaris/, /barang/, /sarpras/]);
        if (!nama) return;
        const rawK = cell(row, [/kondisi/]).toLowerCase();
        const kondisi = rawK.includes('rusak') ? 'Rusak' : /perbaik|kurang|perlu/.test(rawK) ? 'Perlu Perbaikan' : 'Baik';
        data = {
          kode: cell(row, [/kode/, /id/]) || `SRP-IMP-${idx + 1}`,
          nama,
          kategori: cell(row, [/kategori/, /jenis/]) || 'Peralatan Toko',
          jumlah: Math.max(1, parseMessyNumber(cell(row, [/jumlah/, /qty/])) || 1),
          lokasi: cell(row, [/lokasi/, /ruang/, /tempat/]) || 'Toko',
          kondisi,
          tglCekTerakhir: parseMessyDate(cell(row, [/tgl/, /tanggal/, /cek/])),
          catatan: cell(row, [/catatan/, /ket/, /note/]),
        };
        break;
      }
      case 'armada': {
        const nama = cell(row, [/nama/, /unit/, /kendaraan/, /mobil/, /motor/]);
        const nopol = cell(row, [/nopol/, /plat/, /polisi/]);
        if (!nama && !nopol) return;
        data = {
          kode: cell(row, [/kode/]) || `ARM-IMP-${idx + 1}`,
          nama: nama || nopol,
          nopol: nopol || '-',
          jenis: cell(row, [/jenis/, /tipe/]) || 'Mobil Box / Pick Up',
          driverUtama: cell(row, [/driver/, /supir/, /pengemudi/]),
          odometerKm: Math.max(0, parseMessyNumber(cell(row, [/km/, /odo/]))),
          status: 'Siap Operasional',
          masaStnk: cell(row, [/stnk/, /pajak/]),
          catatan: cell(row, [/catatan/, /ket/]),
        };
        break;
      }
      case 'kendaraan': {
        const vehicleName = cell(row, [/unit/, /kendaraan/, /mobil/, /motor/, /nopol/, /plat/]);
        if (!vehicleName) return;
        const rawT = cell(row, [/jenis/, /tipe/, /kegiatan/, /type/]).toLowerCase();
        const type = /servis|rawat|oli|ban|bengkel/.test(rawT)
          ? 'Perawatan'
          : /cek|inspek/.test(rawT)
            ? 'Cek Kendaraan'
            : /bbm|bensin|solar|pertalite|pertamax|dex/.test(rawT)
              ? 'BBM'
              : 'Operasional';
        data = {
          date: parseMessyDate(cell(row, [/tgl/, /tanggal/, /date/])),
          vehicleName,
          nopol: cell(row, [/nopol/, /plat/]),
          type,
          driverName: cell(row, [/driver/, /supir/, /petugas/]),
          odometerKm: parseMessyNumber(cell(row, [/km/, /odo/])),
          fuelType: cell(row, [/bbm/, /bahan bakar/, /fuel/]) || 'Pertalite',
          liters: parseMessyFloat(cell(row, [/liter/])),
          cost: parseMessyNumber(cell(row, [/biaya/, /harga/, /nominal/, /rp/, /cost/])),
          workshop: cell(row, [/bengkel/, /workshop/]),
          rute: cell(row, [/rute/, /tujuan/]),
          note: cell(row, [/catatan/, /ket/, /note/]),
        };
        break;
      }
      case 'shift': {
        const cashier = cell(row, [/kasir/, /petugas/, /nama/]) || 'Data Lama';
        const shiftName = cell(row, [/shift/]) || 'Shift Siang';
        const isMorning = /pagi/i.test(shiftName);
        data = {
          date: parseMessyDate(cell(row, [/tgl/, /tanggal/, /date/])),
          shiftName,
          closeType: isMorning ? 'handover' : 'full',
          cashier,
          modalAwal: parseMessyNumber(cell(row, [/modal/])),
          tunai: parseMessyNumber(cell(row, [/tunai/, /cash/, /kas/])),
          nonTunai: parseMessyNumber(cell(row, [/qris/, /transfer/, /non/])),
          fisik: parseMessyNumber(cell(row, [/fisik/, /laci/])),
          totalOmsetStruk: parseMessyNumber(cell(row, [/omset/, /omzet/, /struk/, /sales/])),
          sisaTokenListrik: cell(row, [/token/, /kwh/]),
          alasan: cell(row, [/alasan/, /selisih/]),
          catatanPenting: cell(row, [/catatan/, /note/, /ket/]),
        };
        break;
      }
    }

    let duplicateReason = detectDuplicate(category, data, params.existingState);
    const dedupKey = makeDedupKey(category, data);
    if (!duplicateReason && dedupKey) {
      if (seenKeys.has(dedupKey)) {
        duplicateReason = 'Duplikat di dalam file ini';
      } else {
        seenKeys.add(dedupKey);
      }
    }
    out.push({
      rowId: `row-${Date.now()}-${idx}`,
      selected: !duplicateReason,
      confidence: conf,
      duplicateReason,
      sourceNote: duplicateReason || note,
      data,
    });
  });

  const warnings: string[] = [];
  if (out.length === 0) {
    warnings.push('Tidak ada baris yang cocok dengan kolom standar. Coba aktifkan "Rapikan dengan AI" agar kolom acak terbaca otomatis.');
  }
  const dupCount = out.filter((r) => Boolean(r.duplicateReason)).length;
  if (dupCount > 0) warnings.push(`${dupCount} baris terdeteksi mirip data yang sudah ada dan otomatis tidak dicentang.`);

  return {
    category,
    summary: `Mode lokal merapikan ${out.length} baris ke kategori ${LEGACY_CATEGORY_META[category].label}.`,
    warnings,
    usedAi: false,
    rows: out,
  };
}

export function detectDuplicate(
  category: LegacyCategory,
  data: Record<string, unknown>,
  state: AppState
): string | undefined {
  const norm = (v: unknown) => String(v ?? '').trim().toLowerCase();
  switch (category) {
    case 'produk': {
      const sku = norm(data.sku);
      const name = norm(data.name);
      const hit = state.products.find(
        (p) => (sku && !sku.startsWith('imp-') && norm(p.sku) === sku) || (name && norm(p.name) === name)
      );
      return hit ? `Produk "${hit.name}" sudah ada` : undefined;
    }
    case 'karyawan': {
      const nik = cleanDigits(data.nik, 16);
      const name = norm(data.name);
      const hit = state.employees.find(
        (e) => (nik && cleanDigits(e.nik, 16) === nik) || (name && norm(e.name) === name)
      );
      return hit ? `Karyawan "${hit.name}" sudah terdaftar` : undefined;
    }
    case 'simpin': {
      const nik = cleanDigits(data.nik, 16);
      const name = norm(data.name);
      const hit = state.members.find(
        (m) => (nik && cleanDigits(m.nik, 16) === nik) || (name && norm(m.name) === name)
      );
      return hit ? `Anggota "${hit.name}" sudah ada` : undefined;
    }
    case 'armada': {
      const nopol = norm(data.nopol).replace(/\s+/g, '');
      if (!nopol || nopol === '-') return undefined;
      const hit = (state.vehicles || []).find((v) => norm(v.nopol).replace(/\s+/g, '') === nopol);
      return hit ? `Armada ${hit.nopol} sudah ada` : undefined;
    }
    case 'sarpras': {
      const nama = norm(data.nama);
      const hit = state.sarpras.find((s) => nama && norm(s.nama) === nama);
      return hit ? `Aset "${hit.nama}" sudah ada` : undefined;
    }
    default:
      return undefined;
  }
}

/** Calls Admin-protected /api/import-legacy-ai (chunks large Excel files cleanly) */
export async function cleanLegacyWithAi(params: {
  adminToken: string;
  categoryOption: LegacyCategoryOption;
  sourceType: 'excel' | 'image';
  fileName: string;
  sheetName?: string;
  hint?: string;
  headers?: string[];
  rows?: string[][];
  images?: Array<{ imageBase64: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' }>;
  existingState: AppState;
  onProgress?: (msg: string) => void;
}): Promise<{ ok: true; result: LegacyCleanResult } | { ok: false; error: string }> {
  const chunks: Array<string[][]> =
    params.sourceType === 'excel'
      ? (() => {
          const all = params.rows || [];
          const out: string[][][] = [];
          const size = 90;
          for (let i = 0; i < all.length; i += size) out.push(all.slice(i, i + size));
          return out.length > 0 ? out : [[]];
        })()
      : [[]];

  let resolvedCategory: LegacyCategory | null =
    params.categoryOption === 'auto' ? null : params.categoryOption;
  const allRows: LegacyPreviewRow[] = [];
  const allWarnings = new Set<string>();
  const summaries: string[] = [];
  let usedModel = '';

  for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
    if (params.sourceType === 'excel' && chunks.length > 1) {
      params.onProgress?.(`AI merapikan bagian ${cIdx + 1} dari ${chunks.length}...`);
    } else {
      params.onProgress?.(
        params.sourceType === 'image'
          ? 'AI membaca & merapikan data dari gambar...'
          : 'AI menganalisis & merapikan struktur data...'
      );
    }

    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => controller.abort(), 50000);
    try {
      const res = await fetch('/api/import-legacy-ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.adminToken}`,
        },
        body: JSON.stringify({
          category: resolvedCategory ?? params.categoryOption,
          sourceType: params.sourceType,
          fileName: params.fileName,
          sheetName: params.sheetName,
          hint: params.hint,
          ...(params.sourceType === 'excel'
            ? { headers: params.headers, rows: chunks[cIdx] }
            : { images: params.images }),
        }),
        signal: controller.signal,
      });

      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        model?: string;
        detectedCategory?: LegacyCategory;
        summary?: string;
        warnings?: string[];
        records?: Array<{
          confidence?: 'tinggi' | 'sedang' | 'perlu_cek';
          sourceNote?: string;
          data?: Record<string, unknown>;
        }>;
      } | null;

      if (!res.ok || !json?.ok) {
        return {
          ok: false,
          error: json?.error || 'Pemrosesan AI gagal. Coba ulang atau gunakan mode Rapikan Lokal.',
        };
      }

      if (json.model) usedModel = json.model;
      if (!resolvedCategory && json.detectedCategory && LEGACY_CATEGORY_META[json.detectedCategory]) {
        resolvedCategory = json.detectedCategory;
      }
      if (json.summary) summaries.push(json.summary);
      for (const w of json.warnings || []) allWarnings.add(w);

      const catForDup = resolvedCategory || 'produk';
      const seenBatchKeys = new Set<string>();
      for (const prevRow of allRows) {
        const pk = makeDedupKey(catForDup, prevRow.data);
        if (pk) seenBatchKeys.add(pk);
      }
      (json.records || []).forEach((rec, i) => {
        const data = rec.data || {};
        let dup = detectDuplicate(catForDup, data, params.existingState);
        const batchKey = makeDedupKey(catForDup, data);
        if (!dup && batchKey) {
          if (seenBatchKeys.has(batchKey)) {
            dup = 'Duplikat di dalam kumpulan foto/file ini';
          } else {
            seenBatchKeys.add(batchKey);
          }
        }
        allRows.push({
          rowId: `ai-${Date.now()}-${cIdx}-${i}`,
          selected: !dup,
          confidence: rec.confidence || 'sedang',
          duplicateReason: dup,
          sourceNote: dup || rec.sourceNote || 'Dirapikan AI',
          data,
        });
      });
    } catch (err) {
      const isAbort =
        err instanceof Error &&
        (err.name === 'AbortError' || err.name === 'TimeoutError' || /aborted|timeout/i.test(err.message));
      return {
        ok: false,
        error: isAbort
          ? 'Pemrosesan AI melewati batas waktu (timeout). Coba kurangi jumlah foto atau gunakan mode Rapikan Lokal.'
          : 'Tidak dapat menghubungi layanan AI di server. Pastikan koneksi stabil lalu coba lagi.',
      };
    } finally {
      globalThis.clearTimeout(timer);
    }
  }

  const finalCat = resolvedCategory || 'produk';
  const dupCount = allRows.filter((r) => Boolean(r.duplicateReason)).length;
  if (dupCount > 0) {
    allWarnings.add(`${dupCount} baris terdeteksi mirip data yang sudah ada dan otomatis tidak dicentang.`);
  }

  return {
    ok: true,
    result: {
      category: finalCat,
      summary:
        summaries[0] || `AI berhasil merapikan ${allRows.length} baris ke kategori ${LEGACY_CATEGORY_META[finalCat].label}.`,
      warnings: Array.from(allWarnings).slice(0, 10),
      usedAi: true,
      model: usedModel,
      rows: allRows,
    },
  };
}

function makeImpId(prefix: string, idx: number): string {
  return `${prefix}-${Date.now().toString(36)}-${idx}-${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
}

/** Converts checked preview rows into valid typed records with syncStatus='pending' */
export function applyLegacyImportToState(params: {
  state: AppState;
  category: LegacyCategory;
  rows: LegacyPreviewRow[];
  actorName: string;
  fileName: string;
}): { nextState: AppState; delta: Partial<AppState>; importedCount: number; droppedCount: number } {
  const activeRows = params.rows.filter((r) => r.selected);
  const next: AppState = { ...params.state };
  const delta: Partial<AppState> = {};
  const nowIso = new Date().toISOString();
  const stamp = `Import: ${params.fileName}`;
  let droppedCount = 0;

  switch (params.category) {
    case 'produk': {
      const added: Product[] = activeRows.map((r, i) => ({
        id: makeImpId('PRD', i),
        sku: String(r.data.sku || `IMP-${i + 1}`),
        name: String(r.data.name || 'Barang Lama'),
        category: r.data.category === 'Subsidi' ? 'Subsidi' : 'Reguler',
        buyPrice: Math.max(0, safeNum(r.data.buyPrice, 0)),
        sellPrice: Math.max(0, safeNum(r.data.sellPrice, 0)),
        stock: Math.max(0, safeNum(r.data.stock, 0)),
        inTransit: 0,
        minStock: Math.max(1, safeNum(r.data.minStock, 5)),
        unit: String(r.data.unit || 'Pcs'),
        batch: String(r.data.batch || ''),
        expDate: r.data.expDate ? parseMessyDate(r.data.expDate) : '',
        syncStatus: 'pending',
      }));
      next.products = [...next.products, ...added];
      delta.products = added;
      break;
    }
    case 'pos': {
      const added: Transaction[] = activeRows.map((r, i) => {
        const total = Math.max(0, safeNum(r.data.total, 0));
        const paid = Math.max(total, safeNum(r.data.paid, total));
        const methodRaw = String(r.data.method || 'Tunai');
        const method: Transaction['method'] =
          methodRaw === 'QRIS' || methodRaw === 'Transfer' ? methodRaw : 'Tunai';
        const dKey = parseMessyDate(r.data.date);
        return {
          id: makeImpId('POS', i),
          date: `${dKey}T10:00:00+07:00`,
          items: [{ id: `IMP-${i + 1}`, name: String(r.data.itemsText || 'Penjualan Lama'), qty: 1, price: total }],
          total,
          paid,
          change: Math.max(0, safeNum(r.data.change, paid - total)),
          method,
          cashier: String(r.data.cashier || params.actorName || 'Data Lama'),
          paymentNote: [r.data.note, stamp].filter(Boolean).join(' · '),
          syncStatus: 'pending',
        };
      });
      const mergedTx = [...added, ...next.transactions];
      if (mergedTx.length > 5000) droppedCount = mergedTx.length - 5000;
      next.transactions = mergedTx.slice(0, 5000);
      delta.transactions = added;
      break;
    }
    case 'subsidi': {
      const added: SubsidyRecord[] = activeRows.map((r, i) => {
        const dKey = parseMessyDate(r.data.date);
        const itemName = String(r.data.itemName || 'LPG 3 Kg');
        const isBeras = /beras|sphp/i.test(itemName);
        return {
          id: makeImpId('SUB', i),
          date: `${dKey}T10:00:00+07:00`,
          monthKey: dKey.slice(0, 7),
          nik: cleanDigits(r.data.nik, 16),
          kk: cleanDigits(r.data.kk, 16),
          name: String(r.data.name || 'Warga'),
          address: String(r.data.address || '-'),
          itemId: isBeras ? 'P001' : 'P002',
          itemName,
          qty: Math.max(1, safeNum(r.data.qty, 1)),
          total: Math.max(0, safeNum(r.data.total, 0)),
          ktpPhoto: '',
          kkPhoto: '',
          verifiedBy: String(r.data.verifiedBy || params.actorName || 'Data Lama'),
          syncStatus: 'pending',
        };
      });
      const mergedSub = [...added, ...next.subsidyRecords];
      if (mergedSub.length > 3000) droppedCount = mergedSub.length - 3000;
      next.subsidyRecords = mergedSub.slice(0, 3000);
      delta.subsidyRecords = added;
      break;
    }
    case 'simpin': {
      const added: Member[] = activeRows.map((r, i) => ({
        id: makeImpId('MEM', i),
        name: String(r.data.name || 'Anggota'),
        nik: cleanDigits(r.data.nik, 16),
        kk: cleanDigits(r.data.kk, 16),
        phone: cleanDigits(r.data.phone, 15),
        address: String(r.data.address || '-'),
        savings: {
          pokok: Math.max(0, safeNum(r.data.pokok, 0)),
          wajib: Math.max(0, safeNum(r.data.wajib, 0)),
          sukarela: Math.max(0, safeNum(r.data.sukarela, 0)),
        },
        syncStatus: 'pending',
      }));
      next.members = [...next.members, ...added];
      delta.members = added;
      break;
    }
    case 'pinjaman': {
      const memberByName = new Map(next.members.map((m) => [m.name.trim().toLowerCase(), m.id]));
      const added: Loan[] = activeRows.map((r, i) => {
        const mName = String(r.data.memberName || '').trim();
        const amount = Math.max(0, safeNum(r.data.amount, 0));
        const paidAmount = Math.max(0, safeNum(r.data.paidAmount, 0));
        return {
          id: makeImpId('LON', i),
          memberId: memberByName.get(mName.toLowerCase()) || mName || `ANG-${i + 1}`,
          amount,
          paidAmount,
          tenor: Math.max(1, safeNum(r.data.tenor, 12)),
          status: r.data.status === 'Lunas' || paidAmount >= amount ? 'Lunas' : 'Aktif',
          purpose: String(r.data.purpose || stamp),
          createdAt: parseMessyDate(r.data.createdAt),
          syncStatus: 'pending',
        };
      });
      next.loans = [...added, ...next.loans];
      delta.loans = added;
      break;
    }
    case 'kas': {
      const added: CashLog[] = activeRows.map((r, i) => {
        const bookRaw = String(r.data.book || 'retail');
        const book: CashLog['book'] =
          bookRaw === 'simpin' || bookRaw === 'subsidi' ? bookRaw : 'retail';
        const dKey = parseMessyDate(r.data.date);
        return {
          id: makeImpId('KAS', i),
          date: `${dKey}T10:00:00+07:00`,
          book,
          type: r.data.type === 'Keluar' ? 'Keluar' : 'Masuk',
          amount: Math.max(0, safeNum(r.data.amount, 0)),
          refId: String(r.data.refId || `IMP-${i + 1}`),
          note: String(r.data.note || stamp),
          syncStatus: 'pending',
        };
      });
      const mergedCash = [...added, ...next.cashLogs];
      if (mergedCash.length > 3000) droppedCount = mergedCash.length - 3000;
      next.cashLogs = mergedCash.slice(0, 3000);
      delta.cashLogs = added;
      break;
    }
    case 'karyawan': {
      const added: Employee[] = activeRows.map((r, i) => ({
        id: makeImpId('EMP', i),
        name: String(r.data.name || 'Karyawan'),
        role: String(r.data.role || 'Pramuniaga'),
        phone: cleanDigits(r.data.phone, 15),
        nik: cleanDigits(r.data.nik, 16),
        noKk: cleanDigits(r.data.noKk, 16),
        alamatKtp: String(r.data.alamatKtp || ''),
        defaultShift: String(r.data.defaultShift || 'Shift Pagi'),
        bankName: String(r.data.bankName || ''),
        noRekening: cleanDigits(r.data.noRekening, 24),
        tanggalMulaiKerja: r.data.tanggalMulaiKerja ? parseMessyDate(r.data.tanggalMulaiKerja) : '',
        workDays: [1, 2, 3, 4, 5],
        dateOverrides: {},
        active: r.data.active !== false,
        updatedAt: nowIso,
        syncStatus: 'pending',
      }));
      next.employees = [...next.employees, ...added];
      delta.employees = added;
      break;
    }
    case 'absensi': {
      const empByName = new Map(next.employees.map((e) => [e.name.trim().toLowerCase(), e.id]));
      const added: AttendanceRecord[] = activeRows.map((r, i) => {
        const dKey = parseMessyDate(r.data.date);
        const time = String(r.data.time || '08:00').replace(/[^0-9:]/g, '').slice(0, 5) || '08:00';
        const empName = String(r.data.employeeName || 'Karyawan');
        const stRaw = String(r.data.status || 'Hadir');
        const status: AttendanceRecord['status'] =
          stRaw === 'Masuk' || stRaw === 'Pulang' || stRaw === 'Izin / Sakit' || stRaw === 'Hadir'
            ? stRaw
            : 'Hadir';
        const ts = `${dKey}T${time}:00+07:00`;
        return {
          id: makeImpId('ABS', i),
          employeeId: empByName.get(empName.trim().toLowerCase()) || '',
          employeeName: empName,
          status,
          timestampISO: ts,
          timestampText: formatDateTimeID(ts),
          location: String(r.data.location || 'KDKMP Gintangan'),
          lat: null,
          lng: null,
          note: [r.data.note, stamp].filter(Boolean).join(' · '),
          photo: '',
          syncStatus: 'pending',
        };
      });
      const mergedAtt = [...added, ...next.attendance];
      if (mergedAtt.length > 3000) droppedCount = mergedAtt.length - 3000;
      next.attendance = mergedAtt.slice(0, 3000);
      delta.attendance = added;
      break;
    }
    case 'gudang': {
      const prodByName = new Map(next.products.map((p) => [p.name.trim().toLowerCase(), p.id]));
      const added: StockLog[] = activeRows.map((r, i) => {
        const dKey = parseMessyDate(r.data.date);
        const pName = String(r.data.productName || 'Barang');
        const tRaw = String(r.data.type || 'Masuk');
        const type: StockLog['type'] =
          tRaw === 'Keluar' || tRaw === 'Rusak' || tRaw === 'Opname' ? tRaw : 'Masuk';
        return {
          id: makeImpId('STK', i),
          date: `${dKey}T10:00:00+07:00`,
          productId: prodByName.get(pName.trim().toLowerCase()) || '',
          productName: pName,
          type,
          qty: safeNum(r.data.qty, 0),
          note: String(r.data.note || stamp),
          batch: String(r.data.batch || ''),
          syncStatus: 'pending',
        };
      });
      const mergedStk = [...added, ...next.stockLogs];
      if (mergedStk.length > 3000) droppedCount = mergedStk.length - 3000;
      next.stockLogs = mergedStk.slice(0, 3000);
      delta.stockLogs = added;
      break;
    }
    case 'sarpras': {
      const added: SarprasItem[] = activeRows.map((r, i) => {
        const kRaw = String(r.data.kondisi || 'Baik');
        const kondisi: SarprasItem['kondisi'] =
          kRaw === 'Rusak' || kRaw === 'Perlu Perbaikan' ? kRaw : 'Baik';
        return {
          id: makeImpId('SRP', i),
          kode: String(r.data.kode || `SRP-IMP-${i + 1}`),
          nama: String(r.data.nama || 'Aset'),
          kategori: String(r.data.kategori || 'Peralatan Toko'),
          jumlah: Math.max(1, safeNum(r.data.jumlah, 1)),
          lokasi: String(r.data.lokasi || 'Toko'),
          kondisi,
          tglCekTerakhir: parseMessyDate(r.data.tglCekTerakhir),
          catatan: String(r.data.catatan || stamp),
          foto: '',
          syncStatus: 'pending',
        };
      });
      next.sarpras = [...next.sarpras, ...added];
      delta.sarpras = added;
      break;
    }
    case 'armada': {
      const added: VehicleItem[] = activeRows.map((r, i) => {
        const jRaw = String(r.data.jenis || 'Mobil Box / Pick Up');
        const jenis: VehicleItem['jenis'] =
          jRaw === 'Motor Operasional' || jRaw === 'Truk / Angkutan' || jRaw === 'Lainnya'
            ? jRaw
            : 'Mobil Box / Pick Up';
        const sRaw = String(r.data.status || 'Siap Operasional');
        const status: VehicleItem['status'] =
          sRaw === 'Dalam Perjalanan' || sRaw === 'Servis / Perawatan' || sRaw === 'Rusak'
            ? sRaw
            : 'Siap Operasional';
        return {
          id: makeImpId('ARM', i),
          kode: String(r.data.kode || `ARM-IMP-${i + 1}`),
          nama: String(r.data.nama || 'Unit Operasional'),
          nopol: String(r.data.nopol || '-'),
          jenis,
          driverUtama: String(r.data.driverUtama || '-'),
          odometerKm: Math.max(0, safeNum(r.data.odometerKm, 0)),
          status,
          masaStnk: String(r.data.masaStnk || ''),
          catatan: String(r.data.catatan || stamp),
          foto: '',
          syncStatus: 'pending',
        };
      });
      next.vehicles = [...(next.vehicles || []), ...added];
      delta.vehicles = added;
      break;
    }
    case 'kendaraan': {
      const vByName = new Map(
        (next.vehicles || []).map((v) => [v.nopol.trim().toLowerCase(), v])
      );
      const added: VehicleLog[] = activeRows.map((r, i) => {
        const dKey = parseMessyDate(r.data.date);
        const nopol = String(r.data.nopol || '').trim();
        const vName = String(r.data.vehicleName || nopol || 'Armada');
        const matched = vByName.get(nopol.toLowerCase());
        const tRaw = String(r.data.type || 'BBM');
        const type: VehicleLog['type'] =
          tRaw === 'Perawatan' || tRaw === 'Cek Kendaraan' || tRaw === 'Operasional' ? tRaw : 'BBM';
        return {
          id: makeImpId('VLG', i),
          vehicleId: matched?.id || '',
          vehicleName: matched?.nama || vName,
          nopol: matched?.nopol || nopol || '-',
          date: `${dKey}T10:00:00+07:00`,
          type,
          driverName: String(r.data.driverName || '-'),
          odometerKm: Math.max(0, safeNum(r.data.odometerKm, 0)),
          liters: r.data.liters !== undefined ? safeNum(r.data.liters, 0) : undefined,
          cost: Math.max(0, safeNum(r.data.cost, 0)),
          workshop: r.data.workshop ? String(r.data.workshop) : undefined,
          rute: r.data.rute ? String(r.data.rute) : undefined,
          note: String(r.data.note || stamp),
          photo: '',
          syncStatus: 'pending',
        };
      });
      const mergedVlg = [...added, ...(next.vehicleLogs || [])];
      if (mergedVlg.length > 3000) droppedCount = mergedVlg.length - 3000;
      next.vehicleLogs = mergedVlg.slice(0, 3000);
      delta.vehicleLogs = added;
      break;
    }
    case 'shift': {
      const added: ShiftRecord[] = activeRows.map((r, i) => {
        const dKey = parseMessyDate(r.data.date);
        const shiftName = String(r.data.shiftName || 'Shift Siang');
        const closeType: ShiftRecord['closeType'] = r.data.closeType === 'handover' ? 'handover' : 'full';
        const modalAwal = Math.max(0, safeNum(r.data.modalAwal, 0));
        const tunai = Math.max(0, safeNum(r.data.tunai, 0));
        const nonTunai = Math.max(0, safeNum(r.data.nonTunai, 0));
        const fisik = Math.max(0, safeNum(r.data.fisik, 0));
        const diff = fisik - (modalAwal + tunai);
        const ts = `${dKey}T17:00:00+07:00`;
        return {
          id: makeImpId('SHF', i),
          date: ts,
          periodStart: `${dKey}T08:00:00+07:00`,
          periodEnd: ts,
          role: 'kasir',
          cashier: String(r.data.cashier || params.actorName || 'Data Lama'),
          closeType,
          shiftName,
          modalAwal,
          txCount: 0,
          tunai,
          nonTunai,
          fisik,
          diff,
          alasan: String(r.data.alasan || stamp),
          catatanPenting: String(r.data.catatanPenting || ''),
          totalOmsetStruk: Math.max(0, safeNum(r.data.totalOmsetStruk, tunai + nonTunai)),
          sisaTokenListrik: r.data.sisaTokenListrik ? String(r.data.sisaTokenListrik) : undefined,
          syncStatus: 'pending',
        };
      });
      const mergedShf = [...added, ...next.shifts];
      if (mergedShf.length > 2000) droppedCount = mergedShf.length - 2000;
      next.shifts = mergedShf.slice(0, 2000);
      delta.shifts = added;
      break;
    }
  }

  const auditEntry = {
    id: makeImpId('AUD', 0),
    date: nowIso,
    role: 'admin',
    action: 'IMPORT_DATA_LAMA',
    refId: params.category.toUpperCase(),
    detail: `Import ${activeRows.length} data ${LEGACY_CATEGORY_META[params.category].label} dari "${params.fileName}"${droppedCount > 0 ? ` (${droppedCount} melebihi batas lokal)` : ''}`,
    userName: params.actorName,
    userPosition: 'Admin / Manager',
    syncStatus: 'pending' as const,
  };
  next.auditLogs = [auditEntry, ...next.auditLogs].slice(0, 3000);
  delta.auditLogs = [auditEntry];

  return { nextState: next, delta, importedCount: activeRows.length, droppedCount };
}

/** Converts a raw File into base64 for archiving in Google Drive */
export async function fileToDriveArchivePayload(
  file: File,
  categoryLabel: string
): Promise<{
  fileName: string;
  mimeType: string;
  base64: string;
  description: string;
}> {
  const dKey = getWibDateKey();
  const safeName = cleanFileName(file.name.replace(/\.[^.]+$/, ''));
  const extMatch = file.name.match(/\.([a-zA-Z0-9]+)$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'dat';
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal menyiapkan file untuk arsip Google Drive.'));
    reader.readAsDataURL(file);
  });
  return {
    fileName: `${dKey}_IMPORT_${cleanFileName(categoryLabel)}_${safeName}.${ext}`,
    mimeType: file.type || (ext === 'csv' ? 'text/csv' : ext === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/octet-stream'),
    base64,
    description: `Arsip asli Import Data Lama\nKategori: ${categoryLabel}\nNama File Asli: ${file.name}\nTanggal Import: ${dKey}`,
  };
}
