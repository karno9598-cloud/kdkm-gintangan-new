import type { ReportAiAnalysis } from '../types';
import { cleanFileName, formatDateTimeID, formatRp, triggerDownloadBlob } from './format';
import type { ComprehensiveReportData } from './reports';

const A4_W = 595.28;
const A4_H = 841.89;
const MARGIN_X = 34;
const CONTENT_W = A4_W - MARGIN_X * 2;
const TOP_Y = A4_H - 36;
const BOTTOM_Y = 42;

function sanitizePdfText(input: string | number | undefined | null): string {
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
    if ((code >= 32 && code <= 126) || (code >= 160 && code <= 255)) {
      out += normalized[i];
    } else {
      out += ' ';
    }
  }
  return out;
}

function pdfEscape(text: string | number | undefined | null): string {
  return sanitizePdfText(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function approxTextWidth(text: string, fontSize: number, bold = false): number {
  const factor = bold ? 0.55 : 0.5;
  return sanitizePdfText(text).length * fontSize * factor;
}

function wrapText(text: string, maxW: number, fontSize: number, bold = false, maxLines = 12): string[] {
  const clean = sanitizePdfText(text);
  if (!clean) return ['-'];
  const words = clean.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  const pushLongWord = (word: string) => {
    const maxChars = Math.max(4, Math.floor(maxW / (fontSize * (bold ? 0.56 : 0.52))));
    let idx = 0;
    while (idx < word.length && lines.length < maxLines) {
      lines.push(word.slice(idx, idx + maxChars));
      idx += maxChars;
    }
  };

  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (approxTextWidth(candidate, fontSize, bold) <= maxW) {
      current = candidate;
    } else if (!current) {
      pushLongWord(w);
    } else {
      lines.push(current);
      if (lines.length >= maxLines) {
        current = '';
        break;
      }
      if (approxTextWidth(w, fontSize, bold) > maxW) {
        pushLongWord(w);
        current = '';
      } else {
        current = w;
      }
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines.length > 0 ? lines : ['-'];
}

function clipText(text: string, maxW: number, fontSize: number, bold = false): string {
  const clean = sanitizePdfText(text);
  if (approxTextWidth(clean, fontSize, bold) <= maxW) return clean;
  const maxChars = Math.max(4, Math.floor(maxW / (fontSize * (bold ? 0.56 : 0.51))) - 2);
  return `${clean.slice(0, maxChars)}..`;
}

class PdfDocWriter {
  private pages: string[] = [];
  private ops: string[] = [];
  public y = TOP_Y;
  private titleLine: string;
  private subtitleLine: string;

  constructor(titleLine: string, subtitleLine: string) {
    this.titleLine = titleLine;
    this.subtitleLine = subtitleLine;
    this.startPage(true);
  }

  private startPage(isFirst: boolean): void {
    if (!isFirst) {
      this.pages.push(this.ops.join('\n'));
      this.ops = [];
    }
    this.y = TOP_Y;
    if (!isFirst) {
      // Compact continuation header
      this.rectFill(MARGIN_X, this.y - 16, CONTENT_W, 18, '0.96 0.97 0.99');
      this.text(MARGIN_X + 8, this.y - 10.5, this.titleLine, 7.5, true, '0.15 0.23 0.36');
      this.textRight(MARGIN_X + CONTENT_W - 8, this.y - 10.5, this.subtitleLine, 7.2, false, '0.39 0.45 0.55');
      this.y -= 28;
    }
  }

  public ensureSpace(neededHeight: number): void {
    if (this.y - neededHeight < BOTTOM_Y) {
      this.startPage(false);
    }
  }

  public rectFill(x: number, y: number, w: number, h: number, rgb: string): void {
    this.ops.push(`q ${rgb} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f Q`);
  }

  public rectStroke(x: number, y: number, w: number, h: number, rgb = '0.85 0.88 0.92', lineW = 0.6): void {
    this.ops.push(`q ${lineW.toFixed(2)} w ${rgb} RG ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S Q`);
  }

  public line(x1: number, y1: number, x2: number, y2: number, rgb = '0.85 0.88 0.92', lineW = 0.6): void {
    this.ops.push(`q ${lineW.toFixed(2)} w ${rgb} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S Q`);
  }

  public text(
    x: number,
    y: number,
    str: string | number | undefined | null,
    size = 8,
    bold = false,
    rgb = '0.12 0.16 0.23'
  ): void {
    const font = bold ? '/F2' : '/F1';
    this.ops.push(`BT ${font} ${size.toFixed(2)} Tf ${rgb} rg ${x.toFixed(2)} ${y.toFixed(2)} Td (${pdfEscape(str)}) Tj ET`);
  }

  public textRight(
    rightX: number,
    y: number,
    str: string | number | undefined | null,
    size = 8,
    bold = false,
    rgb = '0.12 0.16 0.23'
  ): void {
    const s = sanitizePdfText(str);
    const w = approxTextWidth(s, size, bold);
    this.text(rightX - w, y, s, size, bold, rgb);
  }

  public sectionTitle(title: string, badge?: string): void {
    this.ensureSpace(34);
    this.y -= 6;
    this.rectFill(MARGIN_X, this.y - 16, 4, 16, '0.73 0.11 0.11');
    this.text(MARGIN_X + 10, this.y - 11.5, title, 10, true, '0.09 0.14 0.22');
    if (badge) {
      this.textRight(MARGIN_X + CONTENT_W, this.y - 11, badge, 7.5, true, '0.39 0.45 0.55');
    }
    this.line(MARGIN_X, this.y - 19, MARGIN_X + CONTENT_W, this.y - 19, '0.88 0.90 0.94', 0.8);
    this.y -= 26;
  }

  public drawTable(
    headers: Array<{ label: string; width: number; align?: 'left' | 'right' }>,
    rows: Array<Array<string | number>>,
    emptyMessage = 'Belum ada data pada periode ini.'
  ): void {
    const headerH = 18;
    const rowH = 15.5;
    this.ensureSpace(headerH + rowH + 6);

    const drawHeader = () => {
      this.rectFill(MARGIN_X, this.y - headerH, CONTENT_W, headerH, '0.12 0.19 0.30');
      let cx = MARGIN_X;
      for (const h of headers) {
        if (h.align === 'right') {
          this.textRight(cx + h.width - 5, this.y - 12, clipText(h.label, h.width - 8, 7.2, true), 7.2, true, '1 1 1');
        } else {
          this.text(cx + 5, this.y - 12, clipText(h.label, h.width - 8, 7.2, true), 7.2, true, '1 1 1');
        }
        cx += h.width;
      }
      this.y -= headerH;
    };

    drawHeader();

    if (rows.length === 0) {
      this.rectFill(MARGIN_X, this.y - rowH, CONTENT_W, rowH, '0.98 0.99 1.00');
      this.rectStroke(MARGIN_X, this.y - rowH, CONTENT_W, rowH, '0.88 0.90 0.94', 0.4);
      this.text(MARGIN_X + 8, this.y - 10.5, emptyMessage, 7.2, false, '0.45 0.50 0.58');
      this.y -= rowH + 8;
      return;
    }

    rows.forEach((row, idx) => {
      if (this.y - rowH < BOTTOM_Y) {
        this.startPage(false);
        drawHeader();
      }
      if (idx % 2 === 1) {
        this.rectFill(MARGIN_X, this.y - rowH, CONTENT_W, rowH, '0.97 0.98 0.99');
      }
      this.rectStroke(MARGIN_X, this.y - rowH, CONTENT_W, rowH, '0.90 0.92 0.95', 0.35);
      let cx = MARGIN_X;
      headers.forEach((h, cIdx) => {
        const val = String(row[cIdx] ?? '-');
        const clipped = clipText(val, h.width - 10, 7.1, false);
        if (h.align === 'right') {
          this.textRight(cx + h.width - 5, this.y - 10.5, clipped, 7.1, false, '0.16 0.21 0.29');
        } else {
          this.text(cx + 5, this.y - 10.5, clipped, 7.1, false, '0.16 0.21 0.29');
        }
        cx += h.width;
      });
      this.y -= rowH;
    });
    this.y -= 8;
  }

  public drawInfoBox(title: string, body: string, tone: 'neutral' | 'red' | 'green' | 'amber' | 'blue' = 'neutral'): void {
    const lines = wrapText(body, CONTENT_W - 22, 7.8, false, 14);
    const boxH = 22 + lines.length * 10.5;
    this.ensureSpace(boxH + 6);
    const fill =
      tone === 'red'
        ? '0.99 0.95 0.95'
        : tone === 'green'
          ? '0.94 0.99 0.96'
          : tone === 'amber'
            ? '1.00 0.98 0.92'
            : tone === 'blue'
              ? '0.94 0.97 1.00'
              : '0.97 0.98 0.99';
    const accent =
      tone === 'red'
        ? '0.73 0.11 0.11'
        : tone === 'green'
          ? '0.05 0.55 0.35'
          : tone === 'amber'
            ? '0.78 0.45 0.05'
            : tone === 'blue'
              ? '0.14 0.39 0.92'
              : '0.35 0.42 0.52';

    this.rectFill(MARGIN_X, this.y - boxH, CONTENT_W, boxH, fill);
    this.rectFill(MARGIN_X, this.y - boxH, 3.5, boxH, accent);
    this.rectStroke(MARGIN_X, this.y - boxH, CONTENT_W, boxH, '0.86 0.89 0.93', 0.45);
    this.text(MARGIN_X + 10, this.y - 12, title, 8, true, accent);
    let ly = this.y - 23;
    for (const ln of lines) {
      this.text(MARGIN_X + 10, ly, ln, 7.6, false, '0.18 0.23 0.31');
      ly -= 10.5;
    }
    this.y -= boxH + 7;
  }

  public finalize(footerLeft: string): Blob {
    this.pages.push(this.ops.join('\n'));
    const totalPages = this.pages.length;

    const finalContents = this.pages.map((pageContent, idx) => {
      const footerOps = [
        `q 0.50 w 0.85 0.88 0.92 RG ${MARGIN_X.toFixed(2)} 28.00 m ${(A4_W - MARGIN_X).toFixed(2)} 28.00 l S Q`,
        `BT /F1 6.80 Tf 0.42 0.47 0.56 rg ${MARGIN_X.toFixed(2)} 18.00 Td (${pdfEscape(footerLeft)}) Tj ET`,
        (() => {
          const rightStr = `Halaman ${idx + 1} dari ${totalPages}`;
          const w = approxTextWidth(rightStr, 6.8, true);
          return `BT /F2 6.80 Tf 0.28 0.34 0.44 rg ${(A4_W - MARGIN_X - w).toFixed(2)} 18.00 Td (${pdfEscape(rightStr)}) Tj ET`;
        })(),
      ].join('\n');
      return `${pageContent}\n${footerOps}`;
    });

    const encoder = new TextEncoder();
    const chunks: Uint8Array[] = [];
    let byteLen = 0;
    const offsets: number[] = [];

    const pushStr = (s: string) => {
      const bytes = encoder.encode(s);
      chunks.push(bytes);
      byteLen += bytes.length;
    };

    pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

    let nextObj = 5;
    const pageObjNums: number[] = [];
    const dynObjects: Array<{ id: number; body: string }> = [];

    for (const content of finalContents) {
      const contentBytes = encoder.encode(content);
      const contentObjNum = nextObj;
      nextObj += 1;
      dynObjects.push({
        id: contentObjNum,
        body: `<< /Length ${contentBytes.length} >>\nstream\n${content}\nendstream`,
      });

      const pageObjNum = nextObj;
      nextObj += 1;
      pageObjNums.push(pageObjNum);
      dynObjects.push({
        id: pageObjNum,
        body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4_W.toFixed(2)} ${A4_H.toFixed(2)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjNum} 0 R >>`,
      });
    }

    const allObjects = [
      { id: 1, body: `<< /Type /Catalog /Pages 2 0 R >>` },
      {
        id: 2,
        body: `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>`,
      },
      { id: 3, body: `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>` },
      { id: 4, body: `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>` },
      ...dynObjects,
    ].sort((a, b) => a.id - b.id);

    for (const obj of allObjects) {
      offsets[obj.id] = byteLen;
      pushStr(`${obj.id} 0 obj\n${obj.body}\nendobj\n`);
    }

    const xrefOffset = byteLen;
    pushStr(`xref\n0 ${nextObj}\n0000000000 65535 f \n`);
    for (let id = 1; id < nextObj; id += 1) {
      pushStr(`${String(offsets[id] ?? 0).padStart(10, '0')} 00000 n \n`);
    }
    pushStr(`trailer\n<< /Size ${nextObj} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);

    return new Blob(chunks as BlobPart[], { type: 'application/pdf' });
  }
}

export function buildExecutiveReportPdfBlob(
  data: ComprehensiveReportData,
  aiAnalysis?: ReportAiAnalysis | null
): Blob {
  const modeLabel = data.exportMode === 'auto' ? 'EKSPOR OTOMATIS' : 'EKSPOR MANUAL';
  const periodUpper = data.period.toUpperCase();
  const writer = new PdfDocWriter(
    `LAPORAN ${periodUpper} KDKMP GINTANGAN BLIMBINGSARI`,
    `${data.displayRange} | ${modeLabel}`
  );

  // Executive Banner Header
  const bannerH = 66;
  writer.rectFill(MARGIN_X, writer.y - bannerH, CONTENT_W, bannerH, '0.11 0.17 0.27');
  writer.rectFill(MARGIN_X, writer.y - 5, CONTENT_W, 5, '0.73 0.11 0.11');
  writer.text(MARGIN_X + 14, writer.y - 24, 'KOPERASI DESA MERAH PUTIH (KDKMP) GINTANGAN', 8.5, true, '0.96 0.72 0.72');
  writer.text(MARGIN_X + 14, writer.y - 40, `LAPORAN EKSEKUTIF ${periodUpper}`, 15, true, '1 1 1');
  writer.text(
    MARGIN_X + 14,
    writer.y - 54,
    `Periode: ${data.displayRange} (${data.label})  |  Dicetak: ${formatDateTimeID(new Date().toISOString())}`,
    7.6,
    false,
    '0.82 0.87 0.93'
  );
  writer.rectFill(MARGIN_X + CONTENT_W - 108, writer.y - 31, 94, 18, data.exportMode === 'auto' ? '0.06 0.45 0.65' : '0.05 0.55 0.35');
  writer.text(MARGIN_X + CONTENT_W - 99, writer.y - 24.5, modeLabel, 6.8, true, '1 1 1');
  writer.y -= bannerH + 14;

  // KPI Grid (2 rows x 4 cols)
  const kpiItems = [
    { label: 'OMZET POS', value: formatRp(data.sales.omzetTotal), sub: `${data.sales.txCount} transaksi | ${data.sales.totalUnitsSold} unit`, color: '0.04 0.52 0.34' },
    { label: 'SALDO TOTAL KAS', value: formatRp(data.finance.totalCash), sub: `Masuk ${formatRp(data.finance.cashInPeriod)}`, color: '0.14 0.39 0.92' },
    { label: 'SIMPANAN ANGGOTA', value: formatRp(data.finance.totalSimpananAnggota), sub: `${data.finance.memberCount} anggota | ${data.finance.activeLoanCount} pinj. aktif`, color: '0.32 0.25 0.68' },
    { label: 'PENYALURAN SUBSIDI', value: `${data.subsidy.totalUnits} unit`, sub: `${formatRp(data.subsidy.totalValue)} | ${data.subsidy.uniqueRecipients} penerima`, color: '0.73 0.11 0.11' },
    { label: 'ABSENSI & SDM', value: `${data.attendance.totalLogs} log`, sub: `${data.attendance.totalEmployeesActive} aktif | Izin: ${data.attendance.izinCount}`, color: '0.18 0.24 0.33' },
    { label: 'NILAI STOK GUDANG', value: formatRp(data.inventory.totalStockValue), sub: `${data.inventory.skuCount} SKU | Menipis: ${data.inventory.lowStockItems.length}`, color: '0.78 0.45 0.05' },
    { label: 'SARPRAS & ASET', value: `${data.sarpras.baikCount}/${data.sarpras.totalItems} Baik`, sub: `Perbaikan: ${data.sarpras.perluPerbaikanCount} | Rusak: ${data.sarpras.rusakCount}`, color: '0.10 0.48 0.56' },
    { label: 'ARMADA & BBM', value: formatRp(data.vehicles.bbmCost + data.vehicles.serviceCost), sub: `BBM ${data.vehicles.bbmLiters}L | Servis ${data.vehicles.serviceCount}x`, color: '0.45 0.26 0.12' },
  ];

  const gap = 7;
  const cardW = (CONTENT_W - gap * 3) / 4;
  const cardH = 44;
  for (let row = 0; row < 2; row += 1) {
    writer.ensureSpace(cardH + 8);
    for (let col = 0; col < 4; col += 1) {
      const item = kpiItems[row * 4 + col];
      const cx = MARGIN_X + col * (cardW + gap);
      writer.rectFill(cx, writer.y - cardH, cardW, cardH, '0.98 0.99 1.00');
      writer.rectFill(cx, writer.y - 3, cardW, 3, item.color);
      writer.rectStroke(cx, writer.y - cardH, cardW, cardH, '0.86 0.89 0.93', 0.5);
      writer.text(cx + 7, writer.y - 13, item.label, 6.2, true, '0.42 0.48 0.57');
      writer.text(cx + 7, writer.y - 26, clipText(item.value, cardW - 14, 9.2, true), 9.2, true, item.color);
      writer.text(cx + 7, writer.y - 37, clipText(item.sub, cardW - 14, 6.2, false), 6.2, false, '0.39 0.45 0.55');
    }
    writer.y -= cardH + 8;
  }

  // AI Analysis & Solutions Section
  writer.sectionTitle(
    '1. ANALISIS & SOLUSI AI',
    aiAnalysis ? `Skor Kesehatan: ${aiAnalysis.skorKesehatan}/100 (${aiAnalysis.labelKesehatan})` : 'Belum Tersedia'
  );
  if (aiAnalysis) {
    const scoreTone =
      aiAnalysis.skorKesehatan >= 80 ? 'green' : aiAnalysis.skorKesehatan >= 60 ? 'amber' : 'red';
    writer.drawInfoBox(
      `Ringkasan Eksekutif AI  |  Skor ${aiAnalysis.skorKesehatan}/100 (${aiAnalysis.labelKesehatan})  |  Model: ${aiAnalysis.model}`,
      aiAnalysis.ringkasanEksekutif || '-',
      scoreTone
    );

    if (aiAnalysis.temuanUtama.length > 0) {
      writer.drawTable(
        [
          { label: 'Tingkat', width: 72 },
          { label: 'Kategori', width: 82 },
          { label: 'Temuan Utama', width: 145 },
          { label: 'Penjelasan', width: CONTENT_W - 299 },
        ],
        aiAnalysis.temuanUtama.map((t) => [t.tingkat, t.kategori, t.judul, t.detail])
      );
    }

    if (aiAnalysis.analisisPerBidang.length > 0) {
      for (const b of aiAnalysis.analisisPerBidang) {
        const tone = b.status === 'Baik' ? 'green' : b.status === 'Kritis' ? 'red' : 'amber';
        const detail = `${b.ringkasan}${b.poinKunci.length > 0 ? ' Poin kunci: ' + b.poinKunci.join(' | ') : ''}`;
        writer.drawInfoBox(`${b.bidang} — Status: ${b.status}`, detail, tone);
      }
    }

    if (aiAnalysis.solusiRekomendasi.length > 0) {
      writer.drawTable(
        [
          { label: 'Prioritas', width: 52 },
          { label: 'Masalah / Area', width: 120 },
          { label: 'Solusi Rekomendasi', width: 205 },
          { label: 'Target', width: 65 },
          { label: 'Dampak', width: CONTENT_W - 442 },
        ],
        aiAnalysis.solusiRekomendasi.map((s) => [s.prioritas, s.masalah, s.solusi, s.targetWaktu, s.dampak])
      );
    }

    if (aiAnalysis.rencanaTindakLanjut.length > 0) {
      writer.drawInfoBox(
        'Rencana Tindak Lanjut Prioritas',
        aiAnalysis.rencanaTindakLanjut.map((s, i) => `${i + 1}. ${s}`).join('   '),
        'blue'
      );
    }
  } else {
    writer.drawInfoBox(
      'Catatan Analisis AI',
      'Analisis AI belum dijalankan untuk laporan ini. Pastikan GEMINI_API_KEY sudah diatur pada Settings > Secrets server lalu klik tombol Analisis AI pada menu Laporan untuk menghasilkan evaluasi dan solusi otomatis.',
      'amber'
    );
  }

  // Section 2: Penjualan POS
  writer.sectionTitle(
    '2. ANALISIS PENJUALAN & POS',
    `Tunai: ${formatRp(data.sales.tunaiTotal)} | Non-Tunai: ${formatRp(data.sales.nonTunaiTotal)} | Rata-rata: ${formatRp(data.sales.avgBasket)}`
  );
  writer.drawTable(
    [
      { label: '#', width: 24 },
      { label: 'Produk Terlaris (Top 10)', width: 265 },
      { label: 'Qty Terjual', width: 90, align: 'right' },
      { label: 'Total Omzet (Rp)', width: CONTENT_W - 379, align: 'right' },
    ],
    data.sales.topProducts.map((p, idx) => [idx + 1, p.nama, p.qty, formatRp(p.omzet)]),
    'Belum ada transaksi POS pada periode ini.'
  );

  if (data.sales.byCashier.length > 0) {
    writer.drawTable(
      [
        { label: 'Nama Kasir / Petugas', width: 260 },
        { label: 'Jumlah Trx', width: 100, align: 'right' },
        { label: 'Total Omzet (Rp)', width: CONTENT_W - 360, align: 'right' },
      ],
      data.sales.byCashier.map((c) => [c.kasir, c.txCount, formatRp(c.omzet)])
    );
  }

  // Section 3: Absensi & SDM
  writer.sectionTitle(
    '3. REKAP ABSENSI & SDM',
    `Aktif: ${data.attendance.totalEmployeesActive} orang | Login Portal: ${data.attendance.loginPortalCount}`
  );
  writer.drawTable(
    [
      { label: 'Nama Karyawan', width: 155 },
      { label: 'Posisi', width: 105 },
      { label: 'Masuk', width: 45, align: 'right' },
      { label: 'Pulang', width: 45, align: 'right' },
      { label: 'Hadir', width: 42, align: 'right' },
      { label: 'Izin', width: 40, align: 'right' },
      { label: 'Login', width: 42, align: 'right' },
      { label: 'Total', width: CONTENT_W - 474, align: 'right' },
    ],
    data.attendance.perEmployee.map((e) => [
      e.nama,
      e.posisi,
      e.masuk,
      e.pulang,
      e.hadir,
      e.izin,
      e.loginPortal,
      e.totalLog,
    ]),
    'Belum ada data absensi karyawan pada periode ini.'
  );

  // Section 4: Sarpras & Aset
  writer.sectionTitle(
    '4. SARANA & PRASARANA (SARPRAS)',
    `Baik: ${data.sarpras.baikCount} | Perbaikan: ${data.sarpras.perluPerbaikanCount} | Rusak: ${data.sarpras.rusakCount}`
  );
  writer.drawTable(
    [
      { label: 'Kode', width: 65 },
      { label: 'Nama Aset', width: 145 },
      { label: 'Lokasi', width: 95 },
      { label: 'Kondisi', width: 78 },
      { label: 'Catatan / Tindak Lanjut', width: CONTENT_W - 383 },
    ],
    (data.sarpras.issues.length > 0 ? data.sarpras.issues : data.sarpras.items.slice(0, 12)).map((s) => [
      s.kode,
      s.nama,
      s.lokasi,
      s.kondisi,
      s.catatan,
    ]),
    'Belum ada data inventaris sarpras.'
  );

  // Section 5: Kendaraan & Armada
  writer.sectionTitle(
    '5. KENDARAAN, BBM & PERAWATAN ARMADA',
    `Siap: ${data.vehicles.readyCount}/${data.vehicles.totalFleet} | BBM: ${data.vehicles.bbmLiters}L (${formatRp(data.vehicles.bbmCost)}) | Servis: ${formatRp(data.vehicles.serviceCost)}`
  );
  writer.drawTable(
    [
      { label: 'Kode', width: 55 },
      { label: 'Kendaraan / Nopol', width: 135 },
      { label: 'Driver', width: 90 },
      { label: 'Odo (KM)', width: 58, align: 'right' },
      { label: 'Status', width: 88 },
      { label: 'STNK / Servis', width: CONTENT_W - 426 },
    ],
    data.vehicles.fleet.map((v) => [
      v.kode,
      `${v.nama} (${v.nopol})`,
      v.driver,
      v.odometerKm,
      v.status,
      `STNK: ${v.masaStnk} | Srv: ${v.servisBerikutnyaTgl}`,
    ]),
    'Belum ada data armada kendaraan.'
  );
  if (data.vehicles.alerts.length > 0) {
    writer.drawInfoBox(
      `Peringatan Armada (${data.vehicles.alerts.length} item)`,
      data.vehicles.alerts.map((a) => `${a.nama} (${a.nopol}): ${a.pesan}`).join('  |  '),
      'red'
    );
  }

  // Section 6: Stok, Subsidi, Simpan Pinjam & Close Shift
  writer.sectionTitle(
    '6. STOK GUDANG, SUBSIDI & TUTUP SHIFT',
    `STB: ${data.inventory.goodsReceiptsCount} dok | Close Shift: ${data.shifts.closeShiftCount} | Selisih Bersih: ${formatRp(data.shifts.totalSelisih)}`
  );
  writer.drawTable(
    [
      { label: 'SKU', width: 68 },
      { label: 'Barang Stok Menipis', width: 220 },
      { label: 'Stok Saat Ini', width: 85, align: 'right' },
      { label: 'Batas Min', width: 70, align: 'right' },
      { label: 'Satuan', width: CONTENT_W - 443 },
    ],
    data.inventory.lowStockItems.slice(0, 12).map((ls) => [ls.sku, ls.nama, ls.stok, ls.minStok, ls.satuan]),
    'Semua stok barang berada di atas batas minimum.'
  );

  writer.drawTable(
    [
      { label: 'ID Shift', width: 88 },
      { label: 'Tanggal Selesai', width: 95 },
      { label: 'Petugas', width: 100 },
      { label: 'Tunai Sistem', width: 75, align: 'right' },
      { label: 'Fisik', width: 75, align: 'right' },
      { label: 'Selisih', width: CONTENT_W - 433, align: 'right' },
    ],
    data.shifts.records.slice(0, 12).map((sh) => [
      sh.id,
      sh.tanggal,
      sh.petugas,
      formatRp(sh.tunai),
      formatRp(sh.fisik),
      formatRp(sh.selisih),
    ]),
    'Belum ada riwayat tutup shift pada periode ini.'
  );

  // Signature Footer
  writer.ensureSpace(78);
  writer.y -= 8;
  writer.line(MARGIN_X, writer.y, MARGIN_X + CONTENT_W, writer.y, '0.82 0.85 0.90', 0.6);
  writer.y -= 16;
  writer.text(MARGIN_X + 20, writer.y, 'Disusun / Mengetahui,', 7.8, false, '0.35 0.42 0.52');
  writer.text(MARGIN_X + 20, writer.y - 10, 'Pengurus / Data Manager KDKMP', 7.8, true, '0.12 0.16 0.23');
  writer.textRight(MARGIN_X + CONTENT_W - 20, writer.y, 'Diperiksa Oleh,', 7.8, false, '0.35 0.42 0.52');
  writer.textRight(MARGIN_X + CONTENT_W - 20, writer.y - 10, 'Pengawas Koperasi', 7.8, true, '0.12 0.16 0.23');
  writer.y -= 44;
  writer.text(MARGIN_X + 20, writer.y, '(__________________________)', 7.8, false, '0.35 0.42 0.52');
  writer.textRight(MARGIN_X + CONTENT_W - 20, writer.y, '(__________________________)', 7.8, false, '0.35 0.42 0.52');

  return writer.finalize(`KDKMP Gintangan Blimbingsari | Laporan ${data.period} (${data.label}) | ${modeLabel}`);
}

export function exportExecutiveReportToPdf(
  data: ComprehensiveReportData,
  aiAnalysis?: ReportAiAnalysis | null
): string {
  const blob = buildExecutiveReportPdfBlob(data, aiAnalysis);
  const fileName = `Laporan_KDKMP_${cleanFileName(data.period)}_${cleanFileName(data.label)}.pdf`;
  triggerDownloadBlob(blob, fileName);
  return fileName;
}
