import type { RdkkRecipient } from '../types';
import { compressImageFile } from './format';

export interface ParsedRdkkCandidate {
  nik: string;
  nama: string;
  noKk: string;
  kelompokTani: string;
  gapoktan: string;
  desa: string;
  kecamatan: string;
  komoditas: string;
  luasLahanHa: number;
  musimTanam: string;
  kuotaUreaKg: number;
  kuotaNpkKg: number;
  kuotaNpkKhususKg: number;
  kuotaOrganikKg: number;
  confidence: 'tinggi' | 'sedang' | 'perlu_cek';
  sourceNote: string;
}

export interface RdkkParseResult {
  method: 'local' | 'ai';
  summary: string;
  warnings: string[];
  records: ParsedRdkkCandidate[];
}

function cleanText(val: unknown, maxLen = 120): string {
  return String(val ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function cleanDigits(val: unknown, maxLen = 16): string {
  return String(val ?? '')
    .replace(/\D/g, '')
    .slice(0, maxLen);
}

function parseFlexibleNumber(val: unknown): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) && val >= 0 ? val : 0;
  }
  const s = String(val ?? '').trim();
  if (!s || s === '-' || /^n\/a$/i.test(s)) return 0;
  // Handle Indonesian decimal/thousand separators cleanly
  let norm = s.replace(/[^\d.,-]/g, '');
  if (!norm) return 0;
  // Case "1.250" (thousand) vs "0.50" or "1,25"
  if (/^\d{1,3}(\.\d{3})+$/.test(norm)) {
    norm = norm.replace(/\./g, '');
  } else if (norm.includes(',') && !norm.includes('.')) {
    norm = norm.replace(',', '.');
  } else if (norm.includes('.') && norm.includes(',')) {
    if (norm.lastIndexOf(',') > norm.lastIndexOf('.')) {
      norm = norm.replace(/\./g, '').replace(',', '.');
    } else {
      norm = norm.replace(/,/g, '');
    }
  }
  const num = Number(norm);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

function detectHeaderRowIndex(matrix: string[][]): number {
  const maxScan = Math.min(matrix.length, 25);
  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < maxScan; i++) {
    const row = matrix[i] || [];
    const joined = row.map((c) => c.toLowerCase()).join(' | ');
    let score = 0;
    if (/\bnik\b|no\.?\s*ktp|nomor\s*induk/.test(joined)) score += 5;
    if (/nama\s*(petani|penerima|anggota|lengkap)?/.test(joined)) score += 3;
    if (/poktan|kelompok\s*tani/.test(joined)) score += 3;
    if (/urea|npk|phonska|organik|kuota|alokasi/.test(joined)) score += 3;
    if (/luas|komoditas|gapoktan|desa|kecamatan/.test(joined)) score += 2;
    const nonEmptyCount = row.filter((c) => c.trim() !== '').length;
    if (nonEmptyCount < 3) score -= 3;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestScore >= 4 ? bestIdx : 0;
}

function extractContextFromPreHeader(matrix: string[][], headerIdx: number): {
  kelompokTani: string;
  gapoktan: string;
  desa: string;
  kecamatan: string;
  musimTanam: string;
} {
  const ctx = {
    kelompokTani: '',
    gapoktan: '',
    desa: '',
    kecamatan: '',
    musimTanam: '',
  };
  for (let i = 0; i < headerIdx; i++) {
    const line = (matrix[i] || []).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    if (!line) continue;
    const poktanMatch = line.match(/(?:kelompok\s*tani|poktan)\s*[:=-]?\s*([A-Za-z0-9\s.'-]{2,60})/i);
    if (poktanMatch && !ctx.kelompokTani) ctx.kelompokTani = cleanText(poktanMatch[1], 80);
    const gapMatch = line.match(/gapoktan\s*[:=-]?\s*([A-Za-z0-9\s.'-]{2,60})/i);
    if (gapMatch && !ctx.gapoktan) ctx.gapoktan = cleanText(gapMatch[1], 80);
    const desaMatch = line.match(/(?:desa|kelurahan)\s*[:=-]?\s*([A-Za-z0-9\s.'-]{2,60})/i);
    if (desaMatch && !ctx.desa) ctx.desa = cleanText(desaMatch[1], 60);
    const kecMatch = line.match(/kecamatan\s*[:=-]?\s*([A-Za-z0-9\s.'-]{2,60})/i);
    if (kecMatch && !ctx.kecamatan) ctx.kecamatan = cleanText(kecMatch[1], 60);
    const thnMatch = line.match(/(?:tahun|mt|musim\s*tanam)\s*[:=-]?\s*((?:20\d{2}|mt\s*\d)[^,;]{0,20})/i);
    if (thnMatch && !ctx.musimTanam) ctx.musimTanam = cleanText(thnMatch[1], 30);
  }
  return ctx;
}

/**
 * Try fast deterministic RDKK parsing on tabular headers+rows (supports MT1+MT2+MT3 multi-columns).
 */
export function tryDeterministicRdkkTableParse(
  matrix: string[][]
): ParsedRdkkCandidate[] | null {
  if (!matrix || matrix.length < 2) return null;
  const headerIdx = detectHeaderRowIndex(matrix);
  const rawHeaders = (matrix[headerIdx] || []).map((h) => cleanText(h, 120));
  const context = extractContextFromPreHeader(matrix, headerIdx);

  // Also check if row immediately below headerIdx is a sub-header (e.g., MT1 | MT2 | MT3 under Urea / NPK)
  let dataStartIdx = headerIdx + 1;
  const maybeSubHeader = matrix[dataStartIdx] || [];
  const hasSubHeader =
    maybeSubHeader.some((cell) => /mt\s*[123]|sub\s*total|jml|jumlah|\(kg\)|\(ha\)/i.test(cell)) &&
    maybeSubHeader.every((cell) => cleanDigits(cell, 16).length !== 16);

  const combinedHeaders = rawHeaders.map((h, idx) => {
    const sub = hasSubHeader ? cleanText(maybeSubHeader[idx] || '', 60) : '';
    let base = h;
    // Propagate merged parent header leftward if blank above MT2/MT3
    if (!base && hasSubHeader && idx > 0) {
      for (let k = idx - 1; k >= 0; k--) {
        if (rawHeaders[k]) {
          base = rawHeaders[k];
          break;
        }
      }
    }
    return `${base} ${sub}`.trim();
  });

  if (hasSubHeader) {
    dataStartIdx += 1;
  }

  let nikCol = -1;
  let kkCol = -1;
  let namaCol = -1;
  let poktanCol = -1;
  let gapoktanCol = -1;
  let desaCol = -1;
  let kecCol = -1;
  let komoditasCol = -1;
  let luasCol = -1;
  let musimCol = -1;
  const ureaCols: number[] = [];
  const npkCols: number[] = [];
  const npkKhususCols: number[] = [];
  const organikCols: number[] = [];

  combinedHeaders.forEach((hdr, idx) => {
    const h = hdr.toLowerCase();
    if (!h) return;
    if (nikCol === -1 && /\bnik\b|no\.?\s*ktp|nomor\s*induk/.test(h)) {
      nikCol = idx;
      return;
    }
    if (kkCol === -1 && /\bno\.?\s*kk\b|nomor\s*kk|kartu\s*keluarga/.test(h)) {
      kkCol = idx;
      return;
    }
    if (namaCol === -1 && /nama/.test(h) && !/kelompok|poktan|gapoktan|desa|kios|pengecer/.test(h)) {
      namaCol = idx;
      return;
    }
    if (gapoktanCol === -1 && /gapoktan/.test(h)) {
      gapoktanCol = idx;
      return;
    }
    if (poktanCol === -1 && (/poktan|kelompok\s*tani|kel\.?\s*tani/.test(h))) {
      poktanCol = idx;
      return;
    }
    if (desaCol === -1 && /desa|kelurahan|kel\.?/.test(h) && !/kelompok/.test(h)) {
      desaCol = idx;
      return;
    }
    if (kecCol === -1 && /kecamatan|kec\.?/.test(h)) {
      kecCol = idx;
      return;
    }
    if (komoditasCol === -1 && /komoditas|tanaman|subsektor/.test(h)) {
      komoditasCol = idx;
      return;
    }
    if (luasCol === -1 && /luas|lahan|\bha\b/.test(h) && !/urea|npk|organik/.test(h)) {
      luasCol = idx;
      return;
    }
    if (musimCol === -1 && /musim|tahun|\bmt\b/.test(h) && !/urea|npk|organik|phonska/.test(h)) {
      musimCol = idx;
      return;
    }

    // Ignore aggregate "jumlah/total" column if individual MT columns are also present later (we handle dedup below)
    if (/urea/.test(h)) {
      ureaCols.push(idx);
    } else if (/npk.*khusus|formula\s*khusus|kakao|npk-?k/.test(h)) {
      npkKhususCols.push(idx);
    } else if (/npk|phonska/.test(h)) {
      npkCols.push(idx);
    } else if (/organik|petroganik|\bpo\b|kompos/.test(h)) {
      organikCols.push(idx);
    }
  });

  // Require at least (NIK or Nama) and (Poktan or any fertilizer quota column)
  const hasFertilizerCols =
    ureaCols.length > 0 || npkCols.length > 0 || npkKhususCols.length > 0 || organikCols.length > 0;
  if ((nikCol === -1 && namaCol === -1) || (!hasFertilizerCols && poktanCol === -1)) {
    return null;
  }

  // If a fertilizer type has both MT1/MT2/MT3 columns and a TOTAL/JUMLAH column, keep only non-total columns unless only total exists
  const filterSumCols = (cols: number[]) => {
    if (cols.length <= 1) return cols;
    const withoutTotal = cols.filter(
      (idx) => !/total|jumlah|jml|rekap/i.test(combinedHeaders[idx] || '')
    );
    return withoutTotal.length > 0 ? withoutTotal : cols;
  };
  const finalUreaCols = filterSumCols(ureaCols);
  const finalNpkCols = filterSumCols(npkCols);
  const finalNpkKhususCols = filterSumCols(npkKhususCols);
  const finalOrganikCols = filterSumCols(organikCols);

  const sumCols = (row: string[], cols: number[], unitMultiplier = 1): number => {
    let total = 0;
    for (const c of cols) {
      const hdr = (combinedHeaders[c] || '').toLowerCase();
      let mult = unitMultiplier;
      if (/\bton\b/.test(hdr)) mult = 1000;
      else if (/\bsak\b/.test(hdr)) mult = hdr.includes('organik') ? 40 : 50;
      total += parseFlexibleNumber(row[c]) * mult;
    }
    return Math.max(0, Math.round(total));
  };

  const results: ParsedRdkkCandidate[] = [];
  for (let r = dataStartIdx; r < matrix.length; r++) {
    const row = matrix[r] || [];
    const rowJoined = row.join(' ').trim();
    if (!rowJoined) continue;
    if (/^(total|jumlah|grand\s*total|rekapitulasi|mengetahui|kepala|penyuluh)/i.test(rowJoined)) {
      continue;
    }

    const nikDigits = nikCol >= 0 ? cleanDigits(row[nikCol], 16) : '';
    const kkDigits = kkCol >= 0 ? cleanDigits(row[kkCol], 16) : '';
    const nama = namaCol >= 0 ? cleanText(row[namaCol], 120) : '';

    if (!nama && !nikDigits) continue;
    if (/^(total|jumlah)$/i.test(nama)) continue;

    const poktan =
      (poktanCol >= 0 ? cleanText(row[poktanCol], 120) : '') || context.kelompokTani || 'Umum';
    const gapoktan = (gapoktanCol >= 0 ? cleanText(row[gapoktanCol], 120) : '') || context.gapoktan;
    const desa = (desaCol >= 0 ? cleanText(row[desaCol], 100) : '') || context.desa;
    const kecamatan = (kecCol >= 0 ? cleanText(row[kecCol], 100) : '') || context.kecamatan;
    const komoditas = komoditasCol >= 0 ? cleanText(row[komoditasCol], 100) : '';
    const luasLahanHa = luasCol >= 0 ? Math.round(parseFlexibleNumber(row[luasCol]) * 100) / 100 : 0;
    const musimTanam =
      (musimCol >= 0 ? cleanText(row[musimCol], 40) : '') || context.musimTanam || '';

    const kuotaUreaKg = sumCols(row, finalUreaCols);
    const kuotaNpkKg = sumCols(row, finalNpkCols);
    const kuotaNpkKhususKg = sumCols(row, finalNpkKhususCols);
    const kuotaOrganikKg = sumCols(row, finalOrganikCols);

    results.push({
      nik: nikDigits,
      nama: nama || 'Petani RDKK',
      noKk: kkDigits,
      kelompokTani: poktan,
      gapoktan,
      desa,
      kecamatan,
      komoditas,
      luasLahanHa,
      musimTanam,
      kuotaUreaKg,
      kuotaNpkKg,
      kuotaNpkKhususKg,
      kuotaOrganikKg,
      confidence: nikDigits.length === 16 ? 'tinggi' : 'perlu_cek',
      sourceNote:
        nikDigits.length === 16
          ? `Tabel baris ${r + 1}`
          : `Baris ${r + 1} (NIK ${nikDigits.length} digit — cek manual)`,
    });
  }

  return results.length > 0 ? results : null;
}

async function callParseRdkkAiEndpoint(
  payload: Record<string, unknown>,
  adminToken?: string | null
): Promise<{ summary: string; warnings: string[]; records: ParsedRdkkCandidate[] }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (adminToken) {
    headers['x-kdkmp-admin-token'] = adminToken;
  }

  const res = await fetch('/api/parse-rdkk-ai', {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify(payload),
  });
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    summary?: string;
    warnings?: string[];
    records?: ParsedRdkkCandidate[];
  };
  if (!res.ok || !json.ok) {
    throw new Error(json.error || `Gagal memproses AI RDKK (${res.status}).`);
  }
  return {
    summary: json.summary || '',
    warnings: Array.isArray(json.warnings) ? json.warnings : [],
    records: Array.isArray(json.records) ? json.records : [],
  };
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      resolve(res);
    };
    reader.onerror = () => reject(new Error('Gagal membaca file.'));
    reader.readAsDataURL(file);
  });
}

async function extractDocxText(file: File): Promise<string> {
  const JSZip = (await import('jszip')).default;
  const buf = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buf);
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('File Word (.docx) tidak valid atau tidak berisi word/document.xml.');
  }
  const xmlText = await docFile.async('string');
  const parser = new DOMParser();
  const xml = parser.parseFromString(xmlText, 'application/xml');

  const lines: string[] = [];
  const paragraphs = Array.from(xml.getElementsByTagName('w:p'));
  if (paragraphs.length > 0) {
    for (const p of paragraphs) {
      const texts = Array.from(p.getElementsByTagName('w:t')).map((t) => t.textContent || '');
      const line = texts.join('').replace(/\s+/g, ' ').trim();
      if (line) lines.push(line);
    }
  } else {
    const plain = xmlText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (plain) lines.push(plain);
  }
  return lines.join('\n');
}

/**
 * Parse ANY RDKK file (Excel, CSV, TSV, PDF, Image, DOCX, JSON, TXT) into normalized RDKK candidates.
 */
export async function parseAnyRdkkFile(params: {
  file?: File;
  rawText?: string;
  hint?: string;
  forceAi?: boolean;
  adminToken?: string | null;
}): Promise<RdkkParseResult> {
  const { file, rawText, hint, forceAi = false, adminToken } = params;

  // Case 1: Pasted free-form text
  if (!file && rawText) {
    const trimmed = rawText.trim();
    // Try JSON directly if pasted as JSON array
    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      try {
        const parsedJson = JSON.parse(trimmed) as unknown;
        const arr = Array.isArray(parsedJson)
          ? parsedJson
          : Array.isArray((parsedJson as Record<string, unknown>)?.records)
            ? ((parsedJson as Record<string, unknown>).records as unknown[])
            : null;
        if (arr && arr.length > 0) {
          const rows = arr
            .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
            .map((obj) => Object.values(obj).map((v) => String(v ?? '')));
          const headers =
            arr[0] && typeof arr[0] === 'object' ? Object.keys(arr[0] as Record<string, unknown>) : [];
          const fast = !forceAi ? tryDeterministicRdkkTableParse([headers, ...rows]) : null;
          if (fast) {
            return {
              method: 'local',
              summary: `Berhasil membaca ${fast.length} petani RDKK dari teks JSON.`,
              warnings: [],
              records: fast,
            };
          }
        }
      } catch {
        // Fallback to AI text parsing
      }
    }

    const aiRes = await callParseRdkkAiEndpoint(
      {
        sourceType: 'text',
        fileName: 'Teks Tempelan RDKK',
        hint,
        rawText: trimmed.slice(0, 85000),
      },
      adminToken
    );
    return { method: 'ai', ...aiRes };
  }

  if (!file) {
    throw new Error('Pilih file atau tempelkan teks data RDKK terlebih dahulu.');
  }

  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const mime = (file.type || '').toLowerCase();

  // Case 2: Images (.jpg, .jpeg, .png, .webp, etc.)
  if (mime.startsWith('image/') || /^(jpg|jpeg|png|webp|bmp|heic|heif)$/.test(ext)) {
    const compressed = await compressImageFile(file, 1400, 0.85);
    const aiRes = await callParseRdkkAiEndpoint(
      {
        sourceType: 'image',
        fileName: file.name,
        hint,
        images: [{ imageBase64: compressed, mimeType: 'image/jpeg' }],
      },
      adminToken
    );
    return { method: 'ai', ...aiRes };
  }

  // Case 3: PDF
  if (mime === 'application/pdf' || ext === 'pdf') {
    if (file.size > 12 * 1024 * 1024) {
      throw new Error('Ukuran PDF maksimal 12 MB. Kompres atau pecah per kelompok tani terlebih dahulu.');
    }
    const base64 = await fileToBase64(file);
    const aiRes = await callParseRdkkAiEndpoint(
      {
        sourceType: 'document',
        fileName: file.name,
        hint,
        document: { base64, mimeType: 'application/pdf' },
      },
      adminToken
    );
    return { method: 'ai', ...aiRes };
  }

  // Case 4: Word DOCX
  if (
    ext === 'docx' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const docText = await extractDocxText(file);
    if (!docText.trim()) {
      throw new Error('Dokumen Word (.docx) tidak berisi teks tabel yang terbaca.');
    }
    const aiRes = await callParseRdkkAiEndpoint(
      {
        sourceType: 'text',
        fileName: file.name,
        hint,
        rawText: docText.slice(0, 85000),
      },
      adminToken
    );
    return { method: 'ai', ...aiRes };
  }

  // Case 5: Spreadsheets (.xlsx, .xls, .xlsb, .ods, .csv, .tsv)
  if (/^(xlsx|xls|xlsb|ods|csv|tsv)$/.test(ext) || /spreadsheet|excel|csv/.test(mime)) {
    const XLSX = await import('xlsx');
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', raw: false });
    const allRecords: ParsedRdkkCandidate[] = [];
    const warnings: string[] = [];
    let usedAi = false;

    for (const sheetName of wb.SheetNames) {
      const sheet = wb.Sheets[sheetName];
      if (!sheet) continue;
      const matrix = XLSX.utils.sheet_to_json<string[]>(sheet, {
        header: 1,
        defval: '',
        raw: false,
      }) as string[][];
      const nonEmptyMatrix = matrix.filter((r) => Array.isArray(r) && r.some((c) => String(c || '').trim() !== ''));
      if (nonEmptyMatrix.length < 2) continue;

      if (!forceAi) {
        const localParsed = tryDeterministicRdkkTableParse(nonEmptyMatrix);
        if (localParsed && localParsed.length > 0) {
          allRecords.push(
            ...localParsed.map((rec) => ({
              ...rec,
              kelompokTani:
                rec.kelompokTani === 'Umum' && sheetName && !/^sheet\s*\d+$/i.test(sheetName)
                  ? sheetName
                  : rec.kelompokTani,
            }))
          );
          continue;
        }
      }

      // Fallback / forced AI chunked in 120-row slices
      usedAi = true;
      const headers = nonEmptyMatrix[0] || [];
      const bodyRows = nonEmptyMatrix.slice(1);
      for (let offset = 0; offset < bodyRows.length; offset += 120) {
        const chunk = bodyRows.slice(offset, offset + 120).map((r) => r.map((c) => cleanText(c, 280)));
        const aiRes = await callParseRdkkAiEndpoint(
          {
            sourceType: 'table',
            fileName: file.name,
            sheetName,
            hint,
            headers: headers.map((h) => cleanText(h, 140)),
            rows: chunk,
          },
          adminToken
        );
        allRecords.push(...aiRes.records);
        warnings.push(...aiRes.warnings);
      }
    }

    if (allRecords.length === 0) {
      throw new Error(
        'Tidak ditemukan baris data petani RDKK yang valid di spreadsheet ini. Coba aktifkan opsi "Paksa Baca Dengan AI".'
      );
    }

    return {
      method: usedAi ? 'ai' : 'local',
      summary: `Berhasil membaca ${allRecords.length} baris petani RDKK dari ${file.name}${
        usedAi ? ' (dibantu AI)' : ' (pembacaan tabel cepat)'
      }.`,
      warnings: Array.from(new Set(warnings)).slice(0, 10),
      records: allRecords,
    };
  }

  // Case 6: JSON / TXT / HTML / XML / any plain text file fallback
  const textContent = await file.text();
  if (!textContent.trim()) {
    throw new Error('File yang dipilih kosong.');
  }
  if (!forceAi && (ext === 'json' || textContent.trim().startsWith('['))) {
    try {
      return await parseAnyRdkkFile({ rawText: textContent, hint, forceAi: false, adminToken });
    } catch {
      // fall through to AI
    }
  }
  const aiRes = await callParseRdkkAiEndpoint(
    {
      sourceType: 'text',
      fileName: file.name,
      hint,
      rawText: textContent.slice(0, 85000),
    },
    adminToken
  );
  return { method: 'ai', ...aiRes };
}

export function mergeRdkkCandidatesIntoState(params: {
  existing: RdkkRecipient[];
  candidates: ParsedRdkkCandidate[];
  mode: 'upsert' | 'replace';
  uploadedBy: string;
}): { nextList: RdkkRecipient[]; added: number; updated: number; skippedInvalid: number } {
  const { existing, candidates, mode, uploadedBy } = params;
  const now = new Date().toISOString();
  const baseList = mode === 'replace' ? [] : existing.map((x) => ({ ...x }));
  const byNik = new Map<string, RdkkRecipient>();
  for (const item of baseList) {
    const clean = cleanDigits(item.nik, 16);
    if (clean) byNik.set(clean, item);
  }

  let added = 0;
  let updated = 0;
  let skippedInvalid = 0;

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    const nikDigits = cleanDigits(c.nik, 16);
    if (nikDigits.length !== 16) {
      skippedInvalid += 1;
      continue;
    }

    const existingItem = byNik.get(nikDigits);
    if (existingItem) {
      const merged: RdkkRecipient = {
        ...existingItem,
        nama: cleanText(c.nama, 120) || existingItem.nama,
        noKk: cleanDigits(c.noKk, 16) || existingItem.noKk || '',
        kelompokTani: cleanText(c.kelompokTani, 120) || existingItem.kelompokTani,
        gapoktan: cleanText(c.gapoktan, 120) || existingItem.gapoktan,
        desa: cleanText(c.desa, 100) || existingItem.desa,
        kecamatan: cleanText(c.kecamatan, 100) || existingItem.kecamatan,
        komoditas: cleanText(c.komoditas, 100) || existingItem.komoditas,
        luasLahanHa: c.luasLahanHa > 0 ? c.luasLahanHa : existingItem.luasLahanHa,
        musimTanam: cleanText(c.musimTanam, 40) || existingItem.musimTanam,
        kuotaUreaKg: Math.max(0, Math.round(c.kuotaUreaKg)),
        kuotaNpkKg: Math.max(0, Math.round(c.kuotaNpkKg)),
        kuotaNpkKhususKg: Math.max(0, Math.round(c.kuotaNpkKhususKg)),
        kuotaOrganikKg: Math.max(0, Math.round(c.kuotaOrganikKg)),
        aktif: true,
        catatan: cleanText(c.sourceNote, 180) || existingItem.catatan,
        uploadedAt: now,
        uploadedBy,
        syncStatus: 'pending',
      };
      byNik.set(nikDigits, merged);
      updated += 1;
    } else {
      const created: RdkkRecipient = {
        id: `RDKK-${nikDigits}`,
        nik: nikDigits,
        nama: cleanText(c.nama, 120) || 'Petani RDKK',
        noKk: cleanDigits(c.noKk, 16) || undefined,
        kelompokTani: cleanText(c.kelompokTani, 120) || 'Umum',
        gapoktan: cleanText(c.gapoktan, 120) || undefined,
        desa: cleanText(c.desa, 100) || undefined,
        kecamatan: cleanText(c.kecamatan, 100) || undefined,
        komoditas: cleanText(c.komoditas, 100) || undefined,
        luasLahanHa: c.luasLahanHa > 0 ? c.luasLahanHa : undefined,
        musimTanam: cleanText(c.musimTanam, 40) || undefined,
        kuotaUreaKg: Math.max(0, Math.round(c.kuotaUreaKg)),
        kuotaNpkKg: Math.max(0, Math.round(c.kuotaNpkKg)),
        kuotaNpkKhususKg: Math.max(0, Math.round(c.kuotaNpkKhususKg)),
        kuotaOrganikKg: Math.max(0, Math.round(c.kuotaOrganikKg)),
        aktif: true,
        catatan: cleanText(c.sourceNote, 180) || undefined,
        uploadedAt: now,
        uploadedBy,
        syncStatus: 'pending',
      };
      byNik.set(nikDigits, created);
      added += 1;
    }
  }

  return {
    nextList: Array.from(byNik.values()).sort((a, b) =>
      `${a.kelompokTani}-${a.nama}`.localeCompare(`${b.kelompokTani}-${b.nama}`, 'id')
    ),
    added,
    updated,
    skippedInvalid,
  };
}

export async function downloadRdkkExcelTemplate(existing: RdkkRecipient[] = []): Promise<void> {
  const XLSX = await import('xlsx');
  const rows =
    existing.length > 0
      ? existing.map((r, idx) => ({
          No: idx + 1,
          NIK: r.nik,
          Nama_Petani: r.nama,
          No_KK: r.noKk || '',
          Kelompok_Tani: r.kelompokTani,
          Gapoktan: r.gapoktan || '',
          Desa: r.desa || '',
          Kecamatan: r.kecamatan || '',
          Komoditas: r.komoditas || 'Padi',
          Luas_Lahan_Ha: r.luasLahanHa || 0,
          Musim_Tanam: r.musimTanam || '2026',
          Kuota_Urea_Kg: r.kuotaUreaKg,
          Kuota_NPK_Phonska_Kg: r.kuotaNpkKg,
          Kuota_NPK_Khusus_Kg: r.kuotaNpkKhususKg || 0,
          Kuota_Organik_Kg: r.kuotaOrganikKg || 0,
          Aktif: r.aktif ? 'YA' : 'TIDAK',
        }))
      : [
          {
            No: 1,
            NIK: '3510080101850001',
            Nama_Petani: 'Contoh Slamet Riyadi',
            No_KK: '3510080101100001',
            Kelompok_Tani: 'Poktan Tani Makmur',
            Gapoktan: 'Gapoktan Sumber Rejeki',
            Desa: 'Desa Contoh',
            Kecamatan: 'Kecamatan Contoh',
            Komoditas: 'Padi',
            Luas_Lahan_Ha: 1.0,
            Musim_Tanam: '2026',
            Kuota_Urea_Kg: 250,
            Kuota_NPK_Phonska_Kg: 200,
            Kuota_NPK_Khusus_Kg: 0,
            Kuota_Organik_Kg: 120,
            Aktif: 'YA',
          },
        ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'eRDKK_Pupuk');
  XLSX.writeFile(
    wb,
    existing.length > 0 ? 'Data_eRDKK_Pupuk_Bersubsidi.xlsx' : 'Template_eRDKK_Pupuk_Bersubsidi.xlsx'
  );
}
