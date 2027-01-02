import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import type {
  AppState,
  ReportAiAnalysis,
  ReportArchive,
  ReportDetailRow,
  ReportKPI,
} from '../types';
import {
  cleanFileName,
  formatDateTimeID,
  formatRp,
  maskId,
  safeNum,
  triggerDownloadBlob,
} from './format';
import {
  computeEmployeeDailySyncStatus,
  formatWorkDaysSummary,
  getWibDateKey,
} from './schedule';

export type ReportPeriod = 'mingguan' | 'bulanan' | 'tahunan';

export interface ReportRef {
  weekDate: string;
  month: string;
  year: string;
}

export interface ReportSnapshot {
  period: ReportPeriod;
  label: string;
  displayRange: string;
  start: Date;
  end: Date;
  kpi: ReportKPI;
  details: ReportDetailRow[];
}

function getWibDateParts(isoOrDate?: string | null): { date: string; month: string; time: string } {
  const raw = (isoOrDate || '').trim();
  const parsed = raw ? new Date(raw) : new Date();
  if (!Number.isNaN(parsed.getTime())) {
    const dKey = getWibDateKey(parsed);
    const tStr = parsed
      .toLocaleTimeString('en-GB', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
      .replace(':', '-');
    return { date: dKey, month: dKey.slice(0, 7), time: tStr };
  }
  const today = getWibDateKey();
  return { date: today, month: today.slice(0, 7), time: '00-00' };
}

function buildStyledSheet(
  rows: Array<Record<string, unknown>>,
  options?: {
    emptyRow?: Record<string, unknown>;
    currencyCols?: string[];
    decimalCols?: string[];
  }
): XLSX.WorkSheet {
  const safeRows =
    rows.length > 0
      ? rows
      : [options?.emptyRow || { Info: 'Belum ada data tercatat' }];
  const ws = XLSX.utils.json_to_sheet(safeRows);
  const keys = Object.keys(safeRows[0] || {});
  const currencySet = new Set(options?.currencyCols || []);
  const decimalSet = new Set(options?.decimalCols || []);

  // Auto-fit column widths
  ws['!cols'] = keys.map((k) => {
    let maxLen = k.length + 3;
    for (const r of safeRows) {
      const valStr = String(r[k] ?? '');
      if (valStr.length > maxLen) maxLen = valStr.length;
    }
    return { wch: Math.min(48, Math.max(12, maxLen + 2)) };
  });

  // Enable AutoFilter on full range
  if (ws['!ref']) {
    ws['!autofilter'] = { ref: ws['!ref'] };
  }

  // Format numeric currency & decimal columns cleanly
  const range = ws['!ref'] ? XLSX.utils.decode_range(ws['!ref']) : null;
  if (range) {
    for (let c = 0; c < keys.length; c++) {
      const colName = keys[c];
      const isCurr =
        currencySet.has(colName) ||
        /_(Rp|Modal|Tunai|NonTunai|Fisik|Selisih|Nominal|Pokok|Wajib|Sukarela|Nilai)$/i.test(colName);
      const isDec = decimalSet.has(colName) || /Efisiensi|Liter/i.test(colName);
      if (!isCurr && !isDec) continue;
      for (let r = 1; r <= range.e.r; r++) {
        const addr = XLSX.utils.encode_cell({ c, r });
        const cell = ws[addr];
        if (cell && typeof cell.v === 'number') {
          cell.z = isDec ? '#,##0.00' : '#,##0';
        }
      }
    }
  }

  return ws;
}

export function getReportRange(period: ReportPeriod, ref: ReportRef): {
  period: ReportPeriod;
  start: Date;
  end: Date;
  label: string;
  displayRange: string;
} {
  const pad = (n: number) => String(n).padStart(2, '0');
  const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  let start: Date;
  let end: Date;
  let label: string;

  if (period === 'mingguan') {
    const base = new Date(`${ref.weekDate || getWibDateKey()}T00:00:00`);
    const day = base.getDay();
    const diffToMon = day === 0 ? -6 : 1 - day;
    start = new Date(base);
    start.setDate(base.getDate() + diffToMon);
    start.setHours(0, 0, 0, 0);
    end = new Date(start);
    end.setDate(start.getDate() + 6);
    end.setHours(23, 59, 59, 999);
    label = `${fmt(start)}_sd_${fmt(end)}`;
  } else if (period === 'tahunan') {
    const yr = parseInt(ref.year, 10) || new Date().getFullYear();
    start = new Date(yr, 0, 1, 0, 0, 0, 0);
    end = new Date(yr, 11, 31, 23, 59, 59, 999);
    label = String(yr);
  } else {
    const parts = (ref.month || getWibDateKey().slice(0, 7)).split('-');
    const yr = parseInt(parts[0], 10) || new Date().getFullYear();
    const mo = Math.max(0, Math.min(11, (parseInt(parts[1], 10) || 1) - 1));
    start = new Date(yr, mo, 1, 0, 0, 0, 0);
    end = new Date(yr, mo + 1, 0, 23, 59, 59, 999);
    label = `${yr}-${pad(mo + 1)}`;
  }

  return {
    period,
    start,
    end,
    label,
    displayRange: `${start.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })} s/d ${end.toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })}`,
  };
}

function isInRange(dateStr: string | undefined, start: Date, end: Date): boolean {
  if (!dateStr) return false;
  const trimmed = String(dateStr).trim();
  const d = new Date(trimmed);
  if (!Number.isNaN(d.getTime())) return d >= start && d <= end;
  // iOS Safari rejects space-separated "YYYY-MM-DD HH:mm(:ss)" — convert to ISO "T"
  const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})[ ](\d{2}:\d{2}(?::\d{2})?)/);
  if (isoMatch) {
    const parsed = new Date(`${isoMatch[1]}T${isoMatch[2]}+07:00`);
    if (!Number.isNaN(parsed.getTime())) return parsed >= start && parsed <= end;
  }
  const m = trimmed.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) {
    const parsed = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), 12, 0, 0);
    return parsed >= start && parsed <= end;
  }
  return false;
}

export function computeReportSnapshot(
  state: AppState,
  period: ReportPeriod,
  ref: ReportRef,
  options?: { includeAudit?: boolean }
): ReportSnapshot {
  const includeAudit = options?.includeAudit !== false;
  const range = getReportRange(period, ref);
  const posList = state.transactions.filter((t) => isInRange(t.date, range.start, range.end));
  const subList = state.subsidyRecords.filter((r) => isInRange(r.date, range.start, range.end));
  const attList = state.attendance.filter((a) =>
    isInRange(a.timestampISO || a.timestampText, range.start, range.end)
  );
  const srpList = state.sarpras.filter((s) => isInRange(s.tglCekTerakhir, range.start, range.end));
  const audList = includeAudit
    ? state.auditLogs.filter((a) => isInRange(a.date, range.start, range.end))
    : [];
  const simpinLogs = state.cashLogs.filter(
    (c) => c.book === 'simpin' && isInRange(c.date, range.start, range.end)
  );

  const kpi: ReportKPI = {
    posCount: posList.length,
    posTotal: posList.reduce((s, t) => s + safeNum(t.total), 0),
    simpinCount: simpinLogs.length,
    simpinTotal: simpinLogs.reduce((s, c) => s + safeNum(c.amount), 0),
    subsidyCount: subList.length,
    subsidyUnits: subList.reduce((s, r) => s + safeNum(r.qty), 0),
    attendanceCount: attList.length,
    sarprasCount: srpList.length,
    auditCount: audList.length,
  };

  const details: ReportDetailRow[] = [];
  for (const t of posList) {
    details.push({
      id: t.id,
      tanggal: formatDateTimeID(t.date),
      modul: 'POS',
      ringkasan: `${t.method} (${t.items.length} item) - ${t.cashier}`,
      nominal: formatRp(t.total),
      status: t.syncStatus,
    });
  }
  for (const c of simpinLogs) {
    details.push({
      id: c.id,
      tanggal: formatDateTimeID(c.date),
      modul: 'Simpan Pinjam',
      ringkasan: `${c.type}: ${c.note}`,
      nominal: formatRp(c.amount),
      status: c.syncStatus || 'tercatat',
    });
  }
  for (const r of subList) {
    details.push({
      id: r.id,
      tanggal: formatDateTimeID(r.date),
      modul: 'Subsidi',
      ringkasan: `${r.name} - ${r.itemName} x${r.qty} (${maskId(r.kk)})`,
      nominal: formatRp(r.total),
      status: r.syncStatus,
    });
  }
  for (const a of attList) {
    details.push({
      id: a.id,
      tanggal: a.timestampText || '-',
      modul: 'Absensi',
      ringkasan: `${a.employeeName} (${a.location})`,
      nominal: a.status,
      status: a.syncStatus,
    });
  }
  for (const s of srpList) {
    details.push({
      id: s.kode,
      tanggal: s.tglCekTerakhir || '-',
      modul: 'Sarpras',
      ringkasan: `${s.nama} - ${s.lokasi}`,
      nominal: s.kondisi,
      status: s.syncStatus,
    });
  }
  if (includeAudit) {
    for (const a of audList) {
      details.push({
        id: a.id,
        tanggal: formatDateTimeID(a.date),
        modul: 'Audit',
        ringkasan: `${a.action} - ${a.detail}`,
        nominal: a.role,
        status: a.syncStatus,
      });
    }
  }

  return {
    period: range.period,
    label: range.label,
    displayRange: range.displayRange,
    start: range.start,
    end: range.end,
    kpi,
    details,
  };
}

export function exportAllToExcel(state: AppState): void {
  const wb = XLSX.utils.book_new();
  const todayKey = getWibDateKey();

  // Compute Executive KPI Metrics for Pusat
  const posTunaiTotal = state.transactions
    .filter((t) => t.method === 'Tunai')
    .reduce((s, t) => s + safeNum(t.total), 0);
  const posNonTunaiTotal = state.transactions
    .filter((t) => t.method !== 'Tunai')
    .reduce((s, t) => s + safeNum(t.total), 0);
  const posTotal = posTunaiTotal + posNonTunaiTotal;

  const subTotalRp = state.subsidyRecords.reduce((s, r) => s + safeNum(r.total), 0);
  const subTotalQty = state.subsidyRecords.reduce((s, r) => s + safeNum(r.qty), 0);
  const subCitizenCount = new Set(
    state.subsidyRecords.map((r) => (r.nik || '').replace(/\D/g, '') || r.nik)
  ).size;

  const totalSimpanan = state.members.reduce(
    (s, m) => s + safeNum(m.savings.pokok) + safeNum(m.savings.wajib) + safeNum(m.savings.sukarela),
    0
  );
  const activeLoans = state.loans.filter((l) => l.status === 'Aktif');
  const outstandingLoan = activeLoans.reduce(
    (s, l) => s + Math.max(0, safeNum(l.amount) - safeNum(l.paidAmount)),
    0
  );

  const totalStockUnits = state.products.reduce((s, p) => s + safeNum(p.stock), 0);
  const totalStockValue = state.products.reduce(
    (s, p) => s + safeNum(p.stock) * safeNum(p.buyPrice),
    0
  );

  const bbmLogs = state.vehicleLogs.filter((v) => v.type === 'BBM');
  const srvLogs = state.vehicleLogs.filter((v) => v.type === 'Perawatan');
  const cekLogs = state.vehicleLogs.filter((v) => v.type === 'Cek Kendaraan');
  const totalBbmLiters = bbmLogs.reduce((s, v) => s + safeNum(v.liters), 0);
  const totalBbmCost = bbmLogs.reduce((s, v) => s + safeNum(v.cost), 0);
  const totalSrvCost = srvLogs.reduce((s, v) => s + safeNum(v.cost), 0);

  const execRows = [
    {
      Kategori: 'IDENTITAS UNIT',
      Indikator: 'Koperasi Desa Merah Putih (KDKMP) Digital',
      Nilai_Angka: 1,
      Satuan: 'Cabang',
      Keterangan: `Tanggal Tarik Data: ${formatDateTimeID(new Date().toISOString())}`,
    },
    {
      Kategori: 'SALDO KAS',
      Indikator: 'Saldo Kas Retail',
      Nilai_Angka: safeNum(state.cashBooks.retail),
      Satuan: 'Rp',
      Keterangan: 'Posisi buku kas unit retail',
    },
    {
      Kategori: 'SALDO KAS',
      Indikator: 'Saldo Kas Simpan Pinjam',
      Nilai_Angka: safeNum(state.cashBooks.simpin),
      Satuan: 'Rp',
      Keterangan: 'Posisi buku kas simpan pinjam',
    },
    {
      Kategori: 'SALDO KAS',
      Indikator: 'Saldo Kas Subsidi',
      Nilai_Angka: safeNum(state.cashBooks.subsidi),
      Satuan: 'Rp',
      Keterangan: 'Posisi buku kas program subsidi',
    },
    {
      Kategori: 'PENJUALAN POS',
      Indikator: 'Total Omzet Penjualan POS',
      Nilai_Angka: posTotal,
      Satuan: 'Rp',
      Keterangan: `${state.transactions.length} transaksi tercatat`,
    },
    {
      Kategori: 'PENJUALAN POS',
      Indikator: 'Omzet POS Tunai',
      Nilai_Angka: posTunaiTotal,
      Satuan: 'Rp',
      Keterangan: 'Pembayaran cash di kasir',
    },
    {
      Kategori: 'PENJUALAN POS',
      Indikator: 'Omzet POS Non-Tunai (QRIS & Transfer)',
      Nilai_Angka: posNonTunaiTotal,
      Satuan: 'Rp',
      Keterangan: 'Pembayaran QRIS / Transfer Bank',
    },
    {
      Kategori: 'SUBSIDI',
      Indikator: 'Total Penyaluran Barang Subsidi',
      Nilai_Angka: subTotalRp,
      Satuan: 'Rp',
      Keterangan: `${state.subsidyRecords.length} transaksi · ${subTotalQty} unit disalurkan`,
    },
    {
      Kategori: 'SUBSIDI',
      Indikator: 'Jumlah Penerima Manfaat Subsidi Unik',
      Nilai_Angka: subCitizenCount,
      Satuan: 'Orang/KK',
      Keterangan: 'Terdata beserta NIK & KK di sheet Master_Penerima_Subsidi',
    },
    {
      Kategori: 'SIMPAN PINJAM',
      Indikator: 'Total Simpanan Anggota (Pokok+Wajib+Sukarela)',
      Nilai_Angka: totalSimpanan,
      Satuan: 'Rp',
      Keterangan: `${state.members.length} anggota terdaftar`,
    },
    {
      Kategori: 'SIMPAN PINJAM',
      Indikator: 'Sisa Pinjaman Aktif Berjalan',
      Nilai_Angka: outstandingLoan,
      Satuan: 'Rp',
      Keterangan: `${activeLoans.length} rekening pinjaman aktif`,
    },
    {
      Kategori: 'GUDANG',
      Indikator: 'Nilai Persediaan Stok Gudang (Harga Beli)',
      Nilai_Angka: totalStockValue,
      Satuan: 'Rp',
      Keterangan: `${state.products.length} SKU · ${totalStockUnits} unit tersedia`,
    },
    {
      Kategori: 'ARMADA & BBM',
      Indikator: 'Total Biaya BBM Operasional',
      Nilai_Angka: totalBbmCost,
      Satuan: 'Rp',
      Keterangan: `${bbmLogs.length} pengisian · ${totalBbmLiters.toFixed(1)} Liter`,
    },
    {
      Kategori: 'ARMADA & SERVIS',
      Indikator: 'Total Biaya Servis & Perawatan Kendaraan',
      Nilai_Angka: totalSrvCost,
      Satuan: 'Rp',
      Keterangan: `${srvLogs.length} riwayat servis · ${cekLogs.length} inspeksi cek mesin`,
    },
    {
      Kategori: 'SDM & TUTUP SHIFT',
      Indikator: 'Jumlah Karyawan Aktif',
      Nilai_Angka: state.employees.filter((e) => e.active !== false).length,
      Satuan: 'Orang',
      Keterangan: `${state.attendance.length} log absensi · ${state.shifts.length} laporan tutup shift`,
    },
  ];
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(execRows, { currencyCols: ['Nilai_Angka'] }),
    'Ringkasan_Eksekutif'
  );

  // Sheet 2: POS Header
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      state.transactions.map((t) => {
        const dp = getWibDateParts(t.date);
        const itemsText = t.items.map((i) => `${i.name} x${i.qty}`).join('; ');
        const qtySum = t.items.reduce((s, i) => s + safeNum(i.qty), 0);
        return {
          ID: t.id,
          Tanggal: dp.date,
          Bulan: dp.month,
          Waktu_WIB: formatDateTimeID(t.date),
          Kasir: t.cashier,
          Metode_Bayar: t.method,
          Daftar_Item: itemsText || '-',
          Jumlah_Item: qtySum,
          Total_Belanja_Rp: safeNum(t.total),
          Nominal_Bayar_Rp: safeNum(t.paid),
          Kembalian_Rp: safeNum(t.change),
          Nominal_Transfer_Rp: safeNum(t.transferNominal, 0),
          Kode_Transaksi_Bukti: t.paymentRefCode || '-',
          Bank_Aplikasi: t.paymentChannel || '-',
          Waktu_Bukti: t.paymentTimeText || '-',
          Pengirim_Bukti: t.paymentSender || '-',
          Catatan_Bukti: t.paymentNote || '-',
          Link_Bukti_Drive: t.transferDriveUrl || '-',
          Status_Sync: t.syncStatus,
        };
      }),
      {
        emptyRow: { ID: '-', Status_Sync: 'Belum ada transaksi POS' },
        currencyCols: ['Total_Belanja_Rp', 'Nominal_Bayar_Rp', 'Kembalian_Rp', 'Nominal_Transfer_Rp'],
      }
    ),
    'POS'
  );

  // Sheet 3: POS Itemized Breakdown (Pivot-ready per SKU)
  const posItemRows: Array<Record<string, unknown>> = [];
  for (const t of state.transactions) {
    const dp = getWibDateParts(t.date);
    for (const it of t.items) {
      posItemRows.push({
        ID_Transaksi: t.id,
        Tanggal: dp.date,
        Bulan: dp.month,
        Kasir: t.cashier,
        Metode_Bayar: t.method,
        Kode_Barang: it.id,
        Nama_Barang: it.name,
        Qty: safeNum(it.qty),
        Harga_Satuan_Rp: safeNum(it.price),
        Subtotal_Rp: safeNum(it.qty) * safeNum(it.price),
      });
    }
  }
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(posItemRows, {
      emptyRow: { ID_Transaksi: '-', Nama_Barang: 'Belum ada detail item POS' },
      currencyCols: ['Harga_Satuan_Rp', 'Subtotal_Rp'],
    }),
    'POS_Detail_Item'
  );

  // Sheet 4: Subsidi & Sheet 5: Master_Penerima_Subsidi
  const citizenMap = new Map<
    string,
    {
      nik: string;
      kk: string;
      name: string;
      address: string;
      totalQty: number;
      totalRp: number;
      txCount: number;
      lastDate: string;
      ktpUrl: string;
      kkUrl: string;
    }
  >();
  for (const r of state.subsidyRecords) {
    const nikKey = String(r.nik || '').replace(/\D/g, '') || r.nik;
    const prev = citizenMap.get(nikKey);
    if (!prev) {
      citizenMap.set(nikKey, {
        nik: nikKey,
        kk: String(r.kk || '').replace(/\D/g, '') || r.kk,
        name: r.name,
        address: r.address,
        totalQty: safeNum(r.qty),
        totalRp: safeNum(r.total),
        txCount: 1,
        lastDate: r.date,
        ktpUrl: r.ktpDriveUrl || '',
        kkUrl: r.kkDriveUrl || '',
      });
    } else {
      prev.totalQty += safeNum(r.qty);
      prev.totalRp += safeNum(r.total);
      prev.txCount += 1;
      if (r.date > prev.lastDate) prev.lastDate = r.date;
      if (!prev.ktpUrl && r.ktpDriveUrl) prev.ktpUrl = r.ktpDriveUrl;
      if (!prev.kkUrl && r.kkDriveUrl) prev.kkUrl = r.kkDriveUrl;
    }
  }

  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      state.subsidyRecords.map((r) => {
        const dp = getWibDateParts(r.date);
        const isIpubers = r.programType === 'ipubers';
        return {
          ID: r.id,
          Program: isIpubers ? 'i-Pubers Pupuk' : 'Subsidi Umum',
          Tanggal: dp.date,
          Bulan: r.monthKey || dp.month,
          Waktu_WIB: formatDateTimeID(r.date),
          NIK: r.nik || '-',
          No_KK: r.kk || '-',
          Nama_Penerima: r.name,
          Kelompok_Tani: r.kelompokTani || '-',
          Alamat: r.address,
          Kode_Barang: r.itemId,
          Nama_Barang: r.itemName,
          Qty: safeNum(r.qty),
          Berat_Kg: isIpubers ? safeNum(r.qty) * (safeNum(r.unitKg) || 50) : '-',
          Total_Rp: safeNum(r.total),
          Petugas_Verifikasi: r.verifiedBy,
          Link_Foto_KTP: r.ktpDriveUrl || '-',
          Link_Foto_Selfie: r.selfieDriveUrl || '-',
          Link_Foto_KK: r.kkDriveUrl || '-',
          Status_Sync: r.syncStatus,
        };
      }),
      {
        emptyRow: { ID: '-', Nama_Penerima: 'Belum ada transaksi subsidi' },
        currencyCols: ['Total_Rp'],
      }
    ),
    'Subsidi'
  );

  if ((state.rdkkRecipients || []).length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      buildStyledSheet(
        (state.rdkkRecipients || []).map((r) => ({
          NIK: r.nik,
          Nama_Petani: r.nama,
          No_KK: r.noKk || '-',
          Kelompok_Tani: r.kelompokTani,
          Gapoktan: r.gapoktan || '-',
          Desa: r.desa || '-',
          Kecamatan: r.kecamatan || '-',
          Komoditas: r.komoditas || '-',
          Luas_Lahan_Ha: safeNum(r.luasLahanHa, 0),
          Musim_Tanam: r.musimTanam || '-',
          Kuota_Urea_Kg: safeNum(r.kuotaUreaKg, 0),
          Kuota_NPK_Kg: safeNum(r.kuotaNpkKg, 0),
          Kuota_NPK_Khusus_Kg: safeNum(r.kuotaNpkKhususKg, 0),
          Kuota_Organik_Kg: safeNum(r.kuotaOrganikKg, 0),
          Status: r.aktif ? 'Aktif' : 'Non-Aktif',
        }))
      ),
      'eRDKK_Pupuk'
    );
  }

  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      Array.from(citizenMap.values()).map((c) => ({
        NIK: c.nik,
        No_KK: c.kk,
        Nama_Penerima: c.name,
        Alamat: c.address,
        Jumlah_Transaksi: c.txCount,
        Total_Unit_Diterima: c.totalQty,
        Total_Nilai_Rp: c.totalRp,
        Transaksi_Terakhir: formatDateTimeID(c.lastDate),
        Folder_Drive: `${cleanFileName(c.name)}_NIK-${cleanFileName(c.nik)}_KK-${cleanFileName(c.kk)}`,
        Link_Foto_KTP: c.ktpUrl || '-',
        Link_Foto_KK: c.kkUrl || '-',
      })),
      {
        emptyRow: { NIK: '-', Nama_Penerima: 'Belum ada master penerima subsidi' },
        currencyCols: ['Total_Nilai_Rp'],
      }
    ),
    'Master_Penerima_Subsidi'
  );

  // Sheet 6 & 7: Simpan Pinjam & Pinjaman Anggota
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      state.members.map((m) => ({
        ID: m.id,
        Nama_Anggota: m.name,
        NIK: m.nik || '-',
        No_KK: m.kk || '-',
        No_HP: m.phone || '-',
        Alamat: m.address || '-',
        Simpanan_Pokok_Rp: safeNum(m.savings.pokok),
        Simpanan_Wajib_Rp: safeNum(m.savings.wajib),
        Simpanan_Sukarela_Rp: safeNum(m.savings.sukarela),
        Total_Simpanan_Rp:
          safeNum(m.savings.pokok) + safeNum(m.savings.wajib) + safeNum(m.savings.sukarela),
      })),
      {
        currencyCols: [
          'Simpanan_Pokok_Rp',
          'Simpanan_Wajib_Rp',
          'Simpanan_Sukarela_Rp',
          'Total_Simpanan_Rp',
        ],
      }
    ),
    'Simpan_Pinjam'
  );

  const memberNameMap = new Map(state.members.map((m) => [m.id, m.name]));
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      state.loans.map((l) => ({
        ID_Pinjaman: l.id,
        ID_Anggota: l.memberId,
        Nama_Anggota: memberNameMap.get(l.memberId) || l.memberId,
        Plafon_Pinjaman_Rp: safeNum(l.amount),
        Sudah_Dibayar_Rp: safeNum(l.paidAmount),
        Sisa_Tagihan_Rp: Math.max(0, safeNum(l.amount) - safeNum(l.paidAmount)),
        Tenor_Bulan: safeNum(l.tenor),
        Status: l.status,
        Keperluan: l.purpose,
        Tanggal_Pengajuan: l.createdAt ? formatDateTimeID(l.createdAt) : '-',
      })),
      {
        emptyRow: { ID_Pinjaman: '-', Status: 'Belum ada pinjaman' },
        currencyCols: ['Plafon_Pinjaman_Rp', 'Sudah_Dibayar_Rp', 'Sisa_Tagihan_Rp'],
      }
    ),
    'Pinjaman_Anggota'
  );

  // Sheet 8 & 9: Stok Gudang & Mutasi Gudang
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      state.products.map((p) => ({
        SKU: p.sku,
        ID: p.id,
        Nama_Barang: p.name,
        Kategori: p.category,
        Satuan: p.unit,
        Harga_Beli_Rp: safeNum(p.buyPrice),
        Harga_Jual_Rp: safeNum(p.sellPrice),
        Stok_Tersedia: safeNum(p.stock),
        In_Transit: safeNum(p.inTransit),
        Min_Stok: safeNum(p.minStock),
        Batch_Lot: p.batch,
        Exp_Date: p.expDate,
        Nilai_Stok_Rp: safeNum(p.stock) * safeNum(p.buyPrice),
      })),
      { currencyCols: ['Harga_Beli_Rp', 'Harga_Jual_Rp', 'Nilai_Stok_Rp'] }
    ),
    'Stok_Barang_Gudang'
  );

  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      state.stockLogs.map((l) => {
        const dp = getWibDateParts(l.date);
        return {
          ID: l.id,
          Tanggal: dp.date,
          Bulan: dp.month,
          Waktu_WIB: formatDateTimeID(l.date),
          ID_Produk: l.productId,
          Nama_Produk: l.productName,
          Jenis_Mutasi: l.type,
          Qty: safeNum(l.qty),
          Batch_Lot: l.batch,
          Catatan: l.note,
        };
      }),
      { emptyRow: { ID: '-', Nama_Produk: 'Belum ada mutasi stok' } }
    ),
    'Mutasi_Gudang'
  );

  // Sheet 10: Sarpras
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      state.sarpras.map((s) => ({
        Kode: s.kode,
        Nama_Aset: s.nama,
        Kategori: s.kategori,
        Jumlah: safeNum(s.jumlah),
        Lokasi: s.lokasi,
        Kondisi: s.kondisi,
        Tgl_Cek_Terakhir: s.tglCekTerakhir,
        Alamat: s.alamat || '-',
        Catatan: s.catatan,
        Link_Drive: s.driveUrl || '-',
      }))
    ),
    'Sarpras'
  );

  // Sheet 11 & 12: SDM (Daftar Karyawan & Jadwal Karyawan)
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      state.employees.map((emp) => ({
        ID: emp.id,
        Nama_Karyawan: emp.name,
        Posisi_Jabatan: emp.role,
        Shift_Utama: emp.defaultShift || 'Shift Pagi',
        Pola_Hari_Masuk: formatWorkDaysSummary(emp.workDays),
        Status_Aktif: emp.active === false ? 'Non-Aktif' : 'Aktif',
        NIK: emp.nik || '-',
        No_KK: emp.noKk || '-',
        Nama_Kepala_Keluarga: emp.namaKepalaKeluarga || '-',
        Tempat_Tgl_Lahir: [emp.tempatLahir, emp.tanggalLahir].filter(Boolean).join(', ') || '-',
        Jenis_Kelamin: emp.jenisKelamin || '-',
        Agama: emp.agama || '-',
        Status_Perkawinan: emp.statusPerkawinan || '-',
        Gol_Darah: emp.golonganDarah || '-',
        Pendidikan: emp.pendidikan || '-',
        Jurusan: emp.jurusan || '-',
        Alamat_KTP:
          [
            emp.alamatKtp,
            emp.rtRw ? `RT/RW ${emp.rtRw}` : '',
            emp.kelurahan,
            emp.kecamatan,
            emp.kotaKabupaten,
            emp.kodePos,
          ]
            .filter(Boolean)
            .join(', ') || '-',
        No_HP_Pribadi: emp.phone || '-',
        Email: emp.email || '-',
        Kontak_Darurat_Nama: emp.emergencyName || '-',
        Hubungan_Darurat: emp.emergencyRelation || '-',
        No_HP_Darurat: emp.emergencyPhone || '-',
        Alamat_Domisili: emp.homeAddress || '-',
        Koordinat_Rumah:
          emp.homeLat != null && emp.homeLng != null ? `${emp.homeLat}, ${emp.homeLng}` : '-',
        Link_Shareloc_Rumah: emp.homeSharelocUrl || '-',
        Tanggal_Mulai_Kerja: emp.tanggalMulaiKerja || '-',
        Bank: emp.bankName || '-',
        No_Rekening: emp.noRekening || '-',
        NPWP: emp.npwp || '-',
        BPJS_Kesehatan: emp.bpjsKesehatan || emp.bpjs || '-',
        BPJS_Ketenagakerjaan: emp.bpjsKetenagakerjaan || '-',
        Catatan_HR: emp.catatanHr || '-',
        Link_Foto_KTP: emp.ktpDriveUrl || '-',
        Link_Foto_KK: emp.kkDriveUrl || '-',
        Link_Foto_Wajah: emp.faceDriveUrl || '-',
        Terakhir_Diperbarui: emp.updatedAt ? formatDateTimeID(emp.updatedAt) : '-',
      }))
    ),
    'Daftar_Karyawan'
  );

  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      state.employees.map((emp) => {
        const synced = computeEmployeeDailySyncStatus(
          emp,
          todayKey,
          state.attendance,
          state.loginLogs
        );
        return {
          ID: emp.id,
          Nama_Karyawan: emp.name,
          Posisi: emp.role,
          Shift_Utama: emp.defaultShift || 'Shift Pagi',
          Pola_Mingguan: formatWorkDaysSummary(emp.workDays),
          Jadwal_Hari_Ini: synced.schedule.status,
          Status_Sync_Hari_Ini: synced.presenceLabel,
          Jam_Tercatat: synced.lastTimestampText || '-',
        };
      })
    ),
    'Jadwal_Karyawan'
  );

  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      state.attendance.map((att) => {
        const dp = getWibDateParts(att.timestampISO);
        return {
          ID: att.id,
          Tanggal: dp.date,
          Bulan: dp.month,
          Waktu_WIB: att.timestampText || formatDateTimeID(att.timestampISO),
          Nama_Karyawan: att.employeeName,
          Jenis_Absensi: att.status,
          Lokasi: att.location,
          Koordinat: att.lat !== null && att.lng !== null ? `${att.lat}, ${att.lng}` : '-',
          Alamat: att.alamat || '-',
          Catatan: att.note || '-',
          Mode: att.isRevised ? 'Revisi' : 'Otomatis',
          Link_Drive: att.driveUrl || '-',
        };
      }),
      { emptyRow: { ID: '-', Nama_Karyawan: 'Belum ada absensi' } }
    ),
    'Absensi'
  );

  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      (state.adminRequests || []).map((rq) => ({
        ID: rq.id,
        Waktu_Request: formatDateTimeID(rq.createdAt),
        Pemohon: rq.requesterName,
        Posisi: rq.requesterPosition,
        Kategori: rq.requestType,
        Jenis_Aksi: rq.actionKind,
        Karyawan_Target: rq.targetEmployeeName,
        Tanggal_Target: rq.targetDate || '-',
        Alasan: rq.reason,
        Status_Approval: rq.status,
        Diproses_Oleh: rq.reviewedBy || '-',
        Catatan_Admin: rq.adminNote || '-',
      })),
      { emptyRow: { ID: '-', Status_Approval: 'Belum ada pengajuan admin' } }
    ),
    'Request_Admin'
  );

  // Armada & Kendaraan Logs
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      state.vehicles.map((v) => ({
        Kode: v.kode,
        Nama_Kendaraan: v.nama,
        No_Polisi: v.nopol,
        Jenis: v.jenis,
        Driver_Utama: v.driverUtama,
        Odometer_KM: safeNum(v.odometerKm),
        Status: v.status,
        Servis_Terakhir: v.lastServiceDate ? formatDateTimeID(v.lastServiceDate) : '-',
        Servis_Berikutnya_KM: v.servisBerikutnyaKm ?? '-',
        Servis_Berikutnya_Tgl: v.servisBerikutnyaTgl || '-',
        Cek_Terakhir: v.lastCheckDate ? formatDateTimeID(v.lastCheckDate) : '-',
        Hasil_Cek_Terakhir: v.lastCheckResult || '-',
        Masa_STNK: v.masaStnk || '-',
        Catatan: v.catatan,
      }))
    ),
    'Kendaraan_Armada'
  );

  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      state.vehicleLogs.map((vl) => {
        const dp = getWibDateParts(vl.date);
        const passedItems = (vl.checklistItems || []).filter((c) => c.status === 'Baik').length;
        const totalItems = (vl.checklistItems || []).length;
        const distance =
          typeof vl.prevOdometerKm === 'number' && vl.odometerKm > vl.prevOdometerKm
            ? vl.odometerKm - vl.prevOdometerKm
            : 0;
        return {
          ID: vl.id,
          Tanggal: dp.date,
          Bulan: dp.month,
          Waktu_WIB: formatDateTimeID(vl.date),
          Nama_Kendaraan: vl.vehicleName,
          No_Polisi: vl.nopol,
          Jenis_Log: vl.type,
          Driver_Petugas: vl.driverName,
          Odometer_KM: safeNum(vl.odometerKm),
          Jarak_Tempuh_KM: distance,
          BBM_Jenis: vl.fuelType || '-',
          BBM_Liter: safeNum(vl.liters, 0),
          Efisiensi_Km_L:
            typeof vl.efficiencyKmPerLiter === 'number' ? vl.efficiencyKmPerLiter : '-',
          Kategori_Servis: vl.serviceCategory || '-',
          Bengkel_SPBU: vl.workshop || '-',
          Hasil_Cek_Kendaraan: vl.checkResult || '-',
          Skor_Checklist: totalItems > 0 ? `${passedItems}/${totalItems} Baik` : '-',
          Uji_Mesin: vl.engineCheck
            ? `${vl.engineCheck.engineStarted ? 'Dihidupkan' : 'Tidak'} (${vl.engineCheck.warmUpSeconds || 0}s · ${vl.engineCheck.idleSound})`
            : '-',
          Biaya_Rp: safeNum(vl.cost),
          Keterangan: vl.note,
          Link_Drive: vl.driveUrl || '-',
        };
      }),
      {
        emptyRow: { ID: '-', Nama_Kendaraan: 'Belum ada log kendaraan' },
        currencyCols: ['Biaya_Rp'],
        decimalCols: ['BBM_Liter', 'Efisiensi_Km_L'],
      }
    ),
    'Log_BBM_Perawatan'
  );

  // Buku Kas & Tutup Shift
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      state.cashLogs.map((c) => {
        const dp = getWibDateParts(c.date);
        return {
          ID: c.id,
          Tanggal: dp.date,
          Bulan: dp.month,
          Waktu_WIB: formatDateTimeID(c.date),
          Buku_Kas: c.book,
          Arus: c.type,
          Nominal_Rp: safeNum(c.amount),
          Ref_ID: c.refId,
          Keterangan: c.note,
        };
      }),
      {
        emptyRow: { ID: '-', Keterangan: 'Belum ada mutasi buku kas' },
        currencyCols: ['Nominal_Rp'],
      }
    ),
    'Buku_Kas'
  );

  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      state.shifts.map((sh) => {
        const dp = getWibDateParts(sh.date);
        return {
          ID: sh.id,
          Tanggal: dp.date,
          Bulan: dp.month,
          Petugas_Close: sh.cashier,
          Peran: sh.role,
          Mulai: formatDateTimeID(sh.periodStart),
          Selesai: formatDateTimeID(sh.periodEnd),
          Modal_Awal_Rp: safeNum(sh.modalAwal, 0),
          Transaksi: safeNum(sh.txCount),
          Tunai_Sistem_Rp: safeNum(sh.tunai),
          NonTunai_Rp: safeNum(sh.nonTunai),
          Kas_Fisik_Rp: safeNum(sh.fisik),
          Selisih_Rp: safeNum(sh.diff),
          Nilai_Struk_Rp: safeNum(sh.nilaiStrukCloseShift, 0),
          Total_Kas_Struk_Rp: safeNum(sh.totalKasStruk, 0),
          Total_QRIS_Struk_Rp: safeNum(sh.totalQrisStruk, 0),
          Total_Omset_Struk_Rp: safeNum(sh.totalOmsetStruk, 0),
          Sisa_Token_kWh: sh.sisaTokenListrik || '-',
          Nominal_Transfer_Rp: safeNum(sh.nominalTransfer, 0),
          Link_Selfie: sh.closeSelfieDriveUrl || '-',
          Link_Struk: sh.strukDriveUrl || '-',
          Link_Token: sh.tokenDriveUrl || '-',
          Link_CCTV: sh.cctvDriveUrl || '-',
          Link_Transfer: sh.transferDriveUrl || '-',
          Alasan_Selisih: sh.alasan,
          Catatan_Penting: sh.catatanPenting || '-',
        };
      }),
      {
        emptyRow: { ID: '-', Petugas_Close: 'Belum ada tutup shift' },
        currencyCols: [
          'Modal_Awal_Rp',
          'Tunai_Sistem_Rp',
          'NonTunai_Rp',
          'Kas_Fisik_Rp',
          'Selisih_Rp',
          'Nilai_Struk_Rp',
          'Total_Kas_Struk_Rp',
          'Total_QRIS_Struk_Rp',
          'Total_Omset_Struk_Rp',
          'Nominal_Transfer_Rp',
        ],
      }
    ),
    'Tutup_Shift'
  );

  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      state.loginLogs.map((lg) => {
        const dp = getWibDateParts(lg.timestampISO);
        return {
          ID: lg.id,
          Tanggal: dp.date,
          Bulan: dp.month,
          Nama: lg.name,
          Posisi: lg.position,
          Shift: lg.shift,
          Waktu: lg.timestampText,
          Lokasi: lg.location,
          Alamat: lg.alamat || '-',
          Lat: lg.lat ?? '-',
          Lng: lg.lng ?? '-',
          Link_Drive: lg.driveUrl || '-',
          Status: lg.syncStatus,
        };
      }),
      { emptyRow: { ID: '-', Nama: 'Belum ada log login' } }
    ),
    'Login_Portal'
  );

  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      state.auditLogs.map((au) => {
        const dp = getWibDateParts(au.date);
        return {
          ID: au.id,
          Tanggal: dp.date,
          Bulan: dp.month,
          Waktu_WIB: formatDateTimeID(au.date),
          Shift_ID: au.shiftId || '-',
          Shift: au.shiftLabel || '-',
          Login_ID: au.loginId || '-',
          Petugas: au.userName || au.role,
          Posisi: au.userPosition || '-',
          Peran: au.role,
          Aksi: au.action,
          Ref_ID: au.refId,
          Detail: au.detail,
          Status: au.syncStatus,
        };
      })
    ),
    'Log_Aktivitas_Shift'
  );

  const logTerpadu = [
    ...state.transactions.map((t) => ({
      ID: t.id,
      Tanggal: getWibDateParts(t.date).date,
      Waktu: formatDateTimeID(t.date),
      Sumber: t.cashier,
      Kategori: 'POS',
      Ringkasan: `${t.method} ${formatRp(t.total)}`,
      Status: t.syncStatus,
    })),
    ...state.subsidyRecords.map((r) => ({
      ID: r.id,
      Tanggal: getWibDateParts(r.date).date,
      Waktu: formatDateTimeID(r.date),
      Sumber: r.name,
      Kategori: 'Subsidi',
      Ringkasan: `${r.itemName} x${r.qty} (${maskId(r.kk)})`,
      Status: r.syncStatus,
    })),
    ...state.attendance.map((a) => ({
      ID: a.id,
      Tanggal: getWibDateParts(a.timestampISO).date,
      Waktu: a.timestampText,
      Sumber: a.employeeName,
      Kategori: 'Absensi',
      Ringkasan: `${a.status} - ${a.location}`,
      Status: a.syncStatus,
    })),
    ...state.sarpras.map((s) => ({
      ID: s.kode,
      Tanggal: s.tglCekTerakhir,
      Waktu: s.tglCekTerakhir,
      Sumber: s.lokasi,
      Kategori: 'Sarpras',
      Ringkasan: `${s.nama} (${s.kondisi})`,
      Status: s.syncStatus,
    })),
    ...state.vehicleLogs.map((vl) => ({
      ID: vl.id,
      Tanggal: getWibDateParts(vl.date).date,
      Waktu: formatDateTimeID(vl.date),
      Sumber: `${vl.driverName} (${vl.nopol})`,
      Kategori: `Kendaraan (${vl.type})`,
      Ringkasan: `${vl.vehicleName} · ${vl.odometerKm} km · ${formatRp(vl.cost)}`,
      Status: vl.syncStatus,
    })),
  ];

  XLSX.utils.book_append_sheet(wb, buildStyledSheet(logTerpadu), 'Log_Terpadu');

  XLSX.writeFile(wb, `Laporan_Lengkap_KDKMP_Digital_${todayKey}.xlsx`);
}

export function exportSnapshotToExcel(
  periode: string,
  label: string,
  rentang: string,
  kpi: ReportKPI,
  details: ReportDetailRow[]
): void {
  const wb = XLSX.utils.book_new();
  const kpiRows = [
    { Kategori: 'INFO', Indikator: 'Periode Laporan', Nilai: periode.toUpperCase(), Satuan: '-' },
    { Kategori: 'INFO', Indikator: 'Rentang Tanggal', Nilai: rentang, Satuan: '-' },
    { Kategori: 'POS', Indikator: 'Omzet POS', Nilai: safeNum(kpi.posTotal), Satuan: 'Rp' },
    { Kategori: 'POS', Indikator: 'Jumlah Transaksi POS', Nilai: safeNum(kpi.posCount), Satuan: 'Trx' },
    { Kategori: 'SIMPIN', Indikator: 'Mutasi Simpan Pinjam', Nilai: safeNum(kpi.simpinTotal), Satuan: 'Rp' },
    { Kategori: 'SIMPIN', Indikator: 'Jumlah Mutasi Simpan Pinjam', Nilai: safeNum(kpi.simpinCount), Satuan: 'Trx' },
    { Kategori: 'SUBSIDI', Indikator: 'Distribusi Subsidi', Nilai: safeNum(kpi.subsidyUnits), Satuan: 'Unit' },
    { Kategori: 'SUBSIDI', Indikator: 'Jumlah Penerima Subsidi', Nilai: safeNum(kpi.subsidyCount), Satuan: 'KK/Trx' },
    { Kategori: 'SDM', Indikator: 'Jumlah Absensi Karyawan', Nilai: safeNum(kpi.attendanceCount), Satuan: 'Log' },
    { Kategori: 'ASET', Indikator: 'Jumlah Inspeksi Sarpras', Nilai: safeNum(kpi.sarprasCount), Satuan: 'Unit' },
    { Kategori: 'AUDIT', Indikator: 'Jumlah Log Audit Aktivitas', Nilai: safeNum(kpi.auditCount), Satuan: 'Log' },
  ];
  XLSX.utils.book_append_sheet(wb, buildStyledSheet(kpiRows, { currencyCols: ['Nilai'] }), 'Ringkasan_KPI');
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      details.length > 0
        ? details.map((d) => ({
            ID: d.id,
            Tanggal: d.tanggal,
            Modul: d.modul,
            Ringkasan: d.ringkasan,
            Nominal_Status: d.nominal,
            Status_Sync: d.status,
          }))
        : [
            {
              ID: '-',
              Tanggal: '-',
              Modul: '-',
              Ringkasan: 'Tidak ada data pada periode ini',
              Nominal_Status: '-',
              Status_Sync: '-',
            },
          ]
    ),
    'Detail_Log_Periode'
  );
  XLSX.writeFile(wb, `Laporan_KDKMP_${cleanFileName(periode)}_${cleanFileName(label)}.xlsx`);
}

export function exportArchiveToExcel(archive: ReportArchive): void {
  exportSnapshotToExcel(
    archive.periode,
    archive.label || archive.id,
    archive.rentangTanggal,
    archive.kpi,
    archive.details || []
  );
}

export interface ComprehensiveReportData {
  period: ReportPeriod;
  label: string;
  displayRange: string;
  start: Date;
  end: Date;
  exportMode: 'manual' | 'auto';
  kpi: ReportKPI;
  details: ReportDetailRow[];
  sales: {
    txCount: number;
    omzetTotal: number;
    tunaiTotal: number;
    tunaiCount: number;
    nonTunaiTotal: number;
    nonTunaiCount: number;
    avgBasket: number;
    totalUnitsSold: number;
    topProducts: Array<{
      nama: string;
      qty: number;
      omzet: number;
    }>;
    byCashier: Array<{
      kasir: string;
      txCount: number;
      omzet: number;
    }>;
    recentTransactions: Array<{
      id: string;
      tanggal: string;
      kasir: string;
      metode: string;
      itemCount: number;
      total: number;
      status: string;
    }>;
  };
  finance: {
    cashRetail: number;
    cashSimpin: number;
    cashSubsidi: number;
    totalCash: number;
    cashInPeriod: number;
    cashOutPeriod: number;
    simpinInPeriod: number;
    simpinOutPeriod: number;
    totalSimpananAnggota: number;
    memberCount: number;
    activeLoanCount: number;
    outstandingLoan: number;
  };
  subsidy: {
    txCount: number;
    totalUnits: number;
    totalValue: number;
    uniqueRecipients: number;
    records: Array<{
      id: string;
      tanggal: string;
      nama: string;
      nikMasked: string;
      kkMasked: string;
      barang: string;
      qty: number;
      total: number;
      petugas: string;
    }>;
  };
  attendance: {
    totalEmployeesActive: number;
    totalLogs: number;
    masukCount: number;
    pulangCount: number;
    izinCount: number;
    hadirCount: number;
    loginPortalCount: number;
    perEmployee: Array<{
      nama: string;
      posisi: string;
      masuk: number;
      pulang: number;
      izin: number;
      hadir: number;
      loginPortal: number;
      totalLog: number;
    }>;
  };
  inventory: {
    skuCount: number;
    totalStockUnits: number;
    totalStockValue: number;
    lowStockItems: Array<{
      sku: string;
      nama: string;
      stok: number;
      minStok: number;
      satuan: string;
    }>;
    stockMutationsCount: number;
    stockInUnits: number;
    stockOutUnits: number;
    stockDamagedUnits: number;
    goodsReceiptsCount: number;
    goodsReceiptsTotalValue: number;
    receipts: Array<{
      id: string;
      tanggal: string;
      docNumber: string;
      supplier: string;
      penerima: string;
      kualitas: string;
      total: number;
    }>;
  };
  sarpras: {
    totalItems: number;
    totalUnits: number;
    baikCount: number;
    perluPerbaikanCount: number;
    rusakCount: number;
    checkedInPeriod: number;
    issues: Array<{
      kode: string;
      nama: string;
      lokasi: string;
      kondisi: string;
      tglCek: string;
      catatan: string;
    }>;
    items: Array<{
      kode: string;
      nama: string;
      kategori: string;
      jumlah: number;
      lokasi: string;
      kondisi: string;
      tglCek: string;
      catatan: string;
    }>;
  };
  vehicles: {
    totalFleet: number;
    readyCount: number;
    maintenanceCount: number;
    brokenCount: number;
    logCount: number;
    bbmCount: number;
    bbmLiters: number;
    bbmCost: number;
    serviceCount: number;
    serviceCost: number;
    checkCount: number;
    operationalCount: number;
    alerts: Array<{
      kode: string;
      nama: string;
      nopol: string;
      pesan: string;
    }>;
    fleet: Array<{
      kode: string;
      nama: string;
      nopol: string;
      jenis: string;
      driver: string;
      odometerKm: number;
      status: string;
      hasilCek: string;
      masaStnk: string;
      servisBerikutnyaTgl: string;
    }>;
    logs: Array<{
      id: string;
      tanggal: string;
      kendaraan: string;
      nopol: string;
      jenis: string;
      driver: string;
      odometerKm: number;
      liter: number;
      biaya: number;
      hasilCek: string;
      catatan: string;
    }>;
  };
  shifts: {
    closeShiftCount: number;
    totalSelisih: number;
    absSelisihTotal: number;
    selisihBermasalahCount: number;
    auditCount: number;
    records: Array<{
      id: string;
      tanggal: string;
      petugas: string;
      peran: string;
      txCount: number;
      tunai: number;
      nonTunai: number;
      fisik: number;
      selisih: number;
      catatan: string;
    }>;
  };
}

export function getLastCompletedPeriodRef(
  period: ReportPeriod,
  now: Date = new Date()
): { period: ReportPeriod; ref: ReportRef; label: string; displayRange: string } {
  const pad = (n: number) => String(n).padStart(2, '0');
  const todayWibKey = getWibDateKey(now);
  const [yr, mo, dy] = todayWibKey.split('-').map((n) => parseInt(n, 10));
  const wibNoon = new Date(yr, (mo || 1) - 1, dy || 1, 12, 0, 0, 0);

  let ref: ReportRef;
  if (period === 'mingguan') {
    const prevWeekDate = new Date(wibNoon);
    prevWeekDate.setDate(prevWeekDate.getDate() - 7);
    const weekStr = `${prevWeekDate.getFullYear()}-${pad(prevWeekDate.getMonth() + 1)}-${pad(prevWeekDate.getDate())}`;
    ref = {
      weekDate: weekStr,
      month: `${yr}-${pad(mo)}`,
      year: String(yr),
    };
  } else if (period === 'bulanan') {
    const prevMonthDate = new Date(yr, (mo || 1) - 2, 15, 12, 0, 0, 0);
    const monthStr = `${prevMonthDate.getFullYear()}-${pad(prevMonthDate.getMonth() + 1)}`;
    ref = {
      weekDate: todayWibKey,
      month: monthStr,
      year: String(prevMonthDate.getFullYear()),
    };
  } else {
    const prevYear = String(yr - 1);
    ref = {
      weekDate: todayWibKey,
      month: `${prevYear}-12`,
      year: prevYear,
    };
  }

  const range = getReportRange(period, ref);
  return {
    period,
    ref,
    label: range.label,
    displayRange: range.displayRange,
  };
}

export function computeComprehensiveReportData(
  state: AppState,
  period: ReportPeriod,
  ref: ReportRef,
  options?: { includeAudit?: boolean; exportMode?: 'manual' | 'auto' }
): ComprehensiveReportData {
  const includeAudit = options?.includeAudit !== false;
  const exportMode = options?.exportMode || 'manual';
  const base = computeReportSnapshot(state, period, ref, { includeAudit });
  const { start, end } = base;

  // 1. Sales / POS
  const posList = state.transactions.filter((t) => isInRange(t.date, start, end));
  let tunaiTotal = 0;
  let tunaiCount = 0;
  let nonTunaiTotal = 0;
  let nonTunaiCount = 0;
  let totalUnitsSold = 0;
  const prodMap = new Map<string, { nama: string; qty: number; omzet: number }>();
  const cashierMap = new Map<string, { kasir: string; txCount: number; omzet: number }>();

  for (const t of posList) {
    const amt = safeNum(t.total);
    if (t.method === 'Tunai') {
      tunaiTotal += amt;
      tunaiCount += 1;
    } else {
      nonTunaiTotal += amt;
      nonTunaiCount += 1;
    }
    const kasirKey = (t.cashier || 'Kasir').trim();
    const prevCashier = cashierMap.get(kasirKey);
    if (prevCashier) {
      prevCashier.txCount += 1;
      prevCashier.omzet += amt;
    } else {
      cashierMap.set(kasirKey, { kasir: kasirKey, txCount: 1, omzet: amt });
    }
    for (const it of t.items || []) {
      const q = safeNum(it.qty);
      const lineTotal = q * safeNum(it.price);
      totalUnitsSold += q;
      const pKey = it.name || it.id;
      const prevProd = prodMap.get(pKey);
      if (prevProd) {
        prevProd.qty += q;
        prevProd.omzet += lineTotal;
      } else {
        prodMap.set(pKey, { nama: pKey, qty: q, omzet: lineTotal });
      }
    }
  }
  const omzetTotal = tunaiTotal + nonTunaiTotal;
  const topProducts = Array.from(prodMap.values())
    .sort((a, b) => b.omzet - a.omzet)
    .slice(0, 10);
  const byCashier = Array.from(cashierMap.values()).sort((a, b) => b.omzet - a.omzet);

  // 2. Finance & Simpin
  const cashPeriodLogs = state.cashLogs.filter((c) => isInRange(c.date, start, end));
  const cashInPeriod = cashPeriodLogs
    .filter((c) => c.type === 'Masuk')
    .reduce((s, c) => s + safeNum(c.amount), 0);
  const cashOutPeriod = cashPeriodLogs
    .filter((c) => c.type === 'Keluar')
    .reduce((s, c) => s + safeNum(c.amount), 0);
  const simpinPeriodLogs = cashPeriodLogs.filter((c) => c.book === 'simpin');
  const simpinInPeriod = simpinPeriodLogs
    .filter((c) => c.type === 'Masuk')
    .reduce((s, c) => s + safeNum(c.amount), 0);
  const simpinOutPeriod = simpinPeriodLogs
    .filter((c) => c.type === 'Keluar')
    .reduce((s, c) => s + safeNum(c.amount), 0);
  const totalSimpananAnggota = state.members.reduce(
    (s, m) => s + safeNum(m.savings.pokok) + safeNum(m.savings.wajib) + safeNum(m.savings.sukarela),
    0
  );
  const activeLoans = state.loans.filter((l) => l.status === 'Aktif');
  const outstandingLoan = activeLoans.reduce(
    (s, l) => s + Math.max(0, safeNum(l.amount) - safeNum(l.paidAmount)),
    0
  );
  const cashRetail = safeNum(state.cashBooks.retail);
  const cashSimpin = safeNum(state.cashBooks.simpin);
  const cashSubsidi = safeNum(state.cashBooks.subsidi);

  // 3. Subsidy (masked PII)
  const subList = state.subsidyRecords.filter((r) => isInRange(r.date, start, end));
  const uniqueRecipients = new Set(
    subList.map((r) => String(r.nik || r.kk || r.name).replace(/\D/g, '') || r.name)
  ).size;

  // 4. Attendance & SDM
  const attList = state.attendance.filter((a) =>
    isInRange(a.timestampISO || a.timestampText, start, end)
  );
  const loginList = state.loginLogs.filter((l) =>
    isInRange(l.timestampISO || l.timestampText, start, end)
  );
  const empStatsMap = new Map<
    string,
    {
      nama: string;
      posisi: string;
      masuk: number;
      pulang: number;
      izin: number;
      hadir: number;
      loginPortal: number;
      totalLog: number;
    }
  >();
  for (const emp of state.employees.filter((e) => e.active !== false)) {
    empStatsMap.set(emp.name.trim().toLowerCase(), {
      nama: emp.name,
      posisi: emp.role,
      masuk: 0,
      pulang: 0,
      izin: 0,
      hadir: 0,
      loginPortal: 0,
      totalLog: 0,
    });
  }
  let masukCount = 0;
  let pulangCount = 0;
  let izinCount = 0;
  let hadirCount = 0;
  for (const a of attList) {
    if (a.status === 'Masuk') masukCount += 1;
    else if (a.status === 'Pulang') pulangCount += 1;
    else if (a.status === 'Izin / Sakit') izinCount += 1;
    else hadirCount += 1;

    const k = (a.employeeName || 'Tidak Diketahui').trim().toLowerCase();
    const row = empStatsMap.get(k) || {
      nama: a.employeeName || 'Tidak Diketahui',
      posisi: '-',
      masuk: 0,
      pulang: 0,
      izin: 0,
      hadir: 0,
      loginPortal: 0,
      totalLog: 0,
    };
    if (a.status === 'Masuk') row.masuk += 1;
    else if (a.status === 'Pulang') row.pulang += 1;
    else if (a.status === 'Izin / Sakit') row.izin += 1;
    else row.hadir += 1;
    row.totalLog += 1;
    empStatsMap.set(k, row);
  }
  for (const lg of loginList) {
    const k = (lg.name || 'Tidak Diketahui').trim().toLowerCase();
    const row = empStatsMap.get(k) || {
      nama: lg.name || 'Tidak Diketahui',
      posisi: lg.position || '-',
      masuk: 0,
      pulang: 0,
      izin: 0,
      hadir: 0,
      loginPortal: 0,
      totalLog: 0,
    };
    row.loginPortal += 1;
    row.totalLog += 1;
    empStatsMap.set(k, row);
  }
  const perEmployee = Array.from(empStatsMap.values()).sort((a, b) => b.totalLog - a.totalLog);

  // 5. Inventory & Goods Receipts
  const totalStockUnits = state.products.reduce((s, p) => s + safeNum(p.stock), 0);
  const totalStockValue = state.products.reduce(
    (s, p) => s + safeNum(p.stock) * safeNum(p.buyPrice),
    0
  );
  const lowStockItems = state.products
    .filter((p) => safeNum(p.stock) <= safeNum(p.minStock))
    .map((p) => ({
      sku: p.sku,
      nama: p.name,
      stok: safeNum(p.stock),
      minStok: safeNum(p.minStock),
      satuan: p.unit,
    }))
    .sort((a, b) => a.stok - a.minStok - (b.stok - b.minStok));

  const stockPeriodLogs = state.stockLogs.filter((l) => isInRange(l.date, start, end));
  const stockInUnits = stockPeriodLogs
    .filter((l) => l.type === 'Masuk')
    .reduce((s, l) => s + safeNum(l.qty), 0);
  const stockOutUnits = stockPeriodLogs
    .filter((l) => l.type === 'Keluar')
    .reduce((s, l) => s + safeNum(l.qty), 0);
  const stockDamagedUnits = stockPeriodLogs
    .filter((l) => l.type === 'Rusak')
    .reduce((s, l) => s + safeNum(l.qty), 0);

  const receiptsPeriod = (state.goodsReceipts || []).filter((g) =>
    isInRange(g.receivedAtISO || g.receivedAtText, start, end)
  );
  const goodsReceiptsTotalValue = receiptsPeriod.reduce((s, g) => s + safeNum(g.totalAmount), 0);

  // 6. Sarpras
  const baikCount = state.sarpras.filter((s) => s.kondisi === 'Baik').length;
  const perluPerbaikanCount = state.sarpras.filter((s) => s.kondisi === 'Perlu Perbaikan').length;
  const rusakCount = state.sarpras.filter((s) => s.kondisi === 'Rusak').length;
  const totalSarprasUnits = state.sarpras.reduce((s, x) => s + safeNum(x.jumlah), 0);
  const sarprasCheckedPeriod = state.sarpras.filter((s) =>
    isInRange(s.tglCekTerakhir, start, end)
  ).length;
  const sarprasIssues = state.sarpras
    .filter((s) => s.kondisi !== 'Baik')
    .map((s) => ({
      kode: s.kode,
      nama: s.nama,
      lokasi: s.lokasi,
      kondisi: s.kondisi,
      tglCek: s.tglCekTerakhir || '-',
      catatan: s.catatan || '-',
    }));

  // 7. Vehicles & Fleet
  const vLogsPeriod = state.vehicleLogs.filter((v) => isInRange(v.date, start, end));
  const bbmLogs = vLogsPeriod.filter((v) => v.type === 'BBM');
  const srvLogs = vLogsPeriod.filter((v) => v.type === 'Perawatan');
  const chkLogs = vLogsPeriod.filter((v) => v.type === 'Cek Kendaraan');
  const opsLogs = vLogsPeriod.filter((v) => v.type === 'Operasional');

  const todayMs = Date.now();
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const vehicleAlerts: Array<{ kode: string; nama: string; nopol: string; pesan: string }> = [];
  for (const v of state.vehicles) {
    if (v.status === 'Rusak' || v.status === 'Servis / Perawatan') {
      vehicleAlerts.push({
        kode: v.kode,
        nama: v.nama,
        nopol: v.nopol,
        pesan: `Status armada: ${v.status}`,
      });
    }
    if (v.masaStnk) {
      const stnkDate = new Date(v.masaStnk).getTime();
      if (!Number.isNaN(stnkDate) && stnkDate - todayMs <= thirtyDaysMs) {
        vehicleAlerts.push({
          kode: v.kode,
          nama: v.nama,
          nopol: v.nopol,
          pesan:
            stnkDate < todayMs
              ? `STNK kedaluwarsa (${v.masaStnk})`
              : `STNK segera habis (${v.masaStnk})`,
        });
      }
    }
    if (v.servisBerikutnyaTgl) {
      const srvDate = new Date(v.servisBerikutnyaTgl).getTime();
      if (!Number.isNaN(srvDate) && srvDate - todayMs <= thirtyDaysMs) {
        vehicleAlerts.push({
          kode: v.kode,
          nama: v.nama,
          nopol: v.nopol,
          pesan:
            srvDate < todayMs
              ? `Jadwal servis lewat (${v.servisBerikutnyaTgl})`
              : `Jadwal servis dekat (${v.servisBerikutnyaTgl})`,
        });
      }
    }
    if (
      typeof v.servisBerikutnyaKm === 'number' &&
      v.servisBerikutnyaKm > 0 &&
      safeNum(v.odometerKm) >= v.servisBerikutnyaKm
    ) {
      vehicleAlerts.push({
        kode: v.kode,
        nama: v.nama,
        nopol: v.nopol,
        pesan: `Odometer (${safeNum(v.odometerKm)} km) sudah mencapai target servis (${v.servisBerikutnyaKm} km)`,
      });
    }
  }

  // 8. Close Shift & Audit
  const shiftList = state.shifts.filter((sh) => isInRange(sh.periodEnd || sh.date, start, end));
  const totalSelisih = shiftList.reduce((s, sh) => s + safeNum(sh.diff), 0);
  const absSelisihTotal = shiftList.reduce((s, sh) => s + Math.abs(safeNum(sh.diff)), 0);
  const selisihBermasalahCount = shiftList.filter((sh) => Math.abs(safeNum(sh.diff)) > 0).length;
  const auditCount = includeAudit
    ? state.auditLogs.filter((a) => isInRange(a.date, start, end)).length
    : 0;

  return {
    period: base.period,
    label: base.label,
    displayRange: base.displayRange,
    start,
    end,
    exportMode,
    kpi: {
      ...base.kpi,
      auditCount,
    },
    details: base.details,
    sales: {
      txCount: posList.length,
      omzetTotal,
      tunaiTotal,
      tunaiCount,
      nonTunaiTotal,
      nonTunaiCount,
      avgBasket: posList.length > 0 ? Math.round(omzetTotal / posList.length) : 0,
      totalUnitsSold,
      topProducts,
      byCashier,
      recentTransactions: posList.slice(0, 60).map((t) => ({
        id: t.id,
        tanggal: formatDateTimeID(t.date),
        kasir: t.cashier,
        metode: t.method,
        itemCount: (t.items || []).reduce((s, i) => s + safeNum(i.qty), 0),
        total: safeNum(t.total),
        status: t.syncStatus,
      })),
    },
    finance: {
      cashRetail,
      cashSimpin,
      cashSubsidi,
      totalCash: cashRetail + cashSimpin + cashSubsidi,
      cashInPeriod,
      cashOutPeriod,
      simpinInPeriod,
      simpinOutPeriod,
      totalSimpananAnggota,
      memberCount: state.members.length,
      activeLoanCount: activeLoans.length,
      outstandingLoan,
    },
    subsidy: {
      txCount: subList.length,
      totalUnits: subList.reduce((s, r) => s + safeNum(r.qty), 0),
      totalValue: subList.reduce((s, r) => s + safeNum(r.total), 0),
      uniqueRecipients,
      records: subList.map((r) => ({
        id: r.id,
        tanggal: formatDateTimeID(r.date),
        nama: r.name,
        nikMasked: maskId(r.nik),
        kkMasked: maskId(r.kk),
        barang: r.itemName,
        qty: safeNum(r.qty),
        total: safeNum(r.total),
        petugas: r.verifiedBy,
      })),
    },
    attendance: {
      totalEmployeesActive: state.employees.filter((e) => e.active !== false).length,
      totalLogs: attList.length,
      masukCount,
      pulangCount,
      izinCount,
      hadirCount,
      loginPortalCount: loginList.length,
      perEmployee,
    },
    inventory: {
      skuCount: state.products.length,
      totalStockUnits,
      totalStockValue,
      lowStockItems,
      stockMutationsCount: stockPeriodLogs.length,
      stockInUnits,
      stockOutUnits,
      stockDamagedUnits,
      goodsReceiptsCount: receiptsPeriod.length,
      goodsReceiptsTotalValue,
      receipts: receiptsPeriod.map((g) => ({
        id: g.id,
        tanggal: g.receivedAtText || formatDateTimeID(g.receivedAtISO),
        docNumber: g.docNumber,
        supplier: g.supplier,
        penerima: g.receiverName,
        kualitas: g.overallQuality,
        total: safeNum(g.totalAmount),
      })),
    },
    sarpras: {
      totalItems: state.sarpras.length,
      totalUnits: totalSarprasUnits,
      baikCount,
      perluPerbaikanCount,
      rusakCount,
      checkedInPeriod: sarprasCheckedPeriod,
      issues: sarprasIssues,
      items: state.sarpras.map((s) => ({
        kode: s.kode,
        nama: s.nama,
        kategori: s.kategori,
        jumlah: safeNum(s.jumlah),
        lokasi: s.lokasi,
        kondisi: s.kondisi,
        tglCek: s.tglCekTerakhir || '-',
        catatan: s.catatan || '-',
      })),
    },
    vehicles: {
      totalFleet: state.vehicles.length,
      readyCount: state.vehicles.filter((v) => v.status === 'Siap Operasional').length,
      maintenanceCount: state.vehicles.filter((v) => v.status === 'Servis / Perawatan').length,
      brokenCount: state.vehicles.filter((v) => v.status === 'Rusak').length,
      logCount: vLogsPeriod.length,
      bbmCount: bbmLogs.length,
      bbmLiters: Number(bbmLogs.reduce((s, v) => s + safeNum(v.liters), 0).toFixed(2)),
      bbmCost: bbmLogs.reduce((s, v) => s + safeNum(v.cost), 0),
      serviceCount: srvLogs.length,
      serviceCost: srvLogs.reduce((s, v) => s + safeNum(v.cost), 0),
      checkCount: chkLogs.length,
      operationalCount: opsLogs.length,
      alerts: vehicleAlerts,
      fleet: state.vehicles.map((v) => ({
        kode: v.kode,
        nama: v.nama,
        nopol: v.nopol,
        jenis: v.jenis,
        driver: v.driverUtama,
        odometerKm: safeNum(v.odometerKm),
        status: v.status,
        hasilCek: v.lastCheckResult || '-',
        masaStnk: v.masaStnk || '-',
        servisBerikutnyaTgl: v.servisBerikutnyaTgl || '-',
      })),
      logs: vLogsPeriod.map((v) => ({
        id: v.id,
        tanggal: formatDateTimeID(v.date),
        kendaraan: v.vehicleName,
        nopol: v.nopol,
        jenis: v.type,
        driver: v.driverName,
        odometerKm: safeNum(v.odometerKm),
        liter: safeNum(v.liters, 0),
        biaya: safeNum(v.cost),
        hasilCek: v.checkResult || '-',
        catatan: v.note || '-',
      })),
    },
    shifts: {
      closeShiftCount: shiftList.length,
      totalSelisih,
      absSelisihTotal,
      selisihBermasalahCount,
      auditCount,
      records: shiftList.map((sh) => ({
        id: sh.id,
        tanggal: formatDateTimeID(sh.periodEnd || sh.date),
        petugas: sh.cashier,
        peran: sh.role,
        txCount: safeNum(sh.txCount),
        tunai: safeNum(sh.tunai),
        nonTunai: safeNum(sh.nonTunai),
        fisik: safeNum(sh.fisik),
        selisih: safeNum(sh.diff),
        catatan: sh.catatanPenting || sh.alasan || '-',
      })),
    },
  };
}

/**
 * Builds an aggregated, PII-safe metrics payload for server-side Gemini AI analysis.
 * Never includes photos, base64 strings, or unmasked NIK/KK.
 */
export function buildReportAiMetrics(data: ComprehensiveReportData): Record<string, unknown> {
  return {
    periode: data.period,
    label: data.label,
    rentangTanggal: data.displayRange,
    penjualanPOS: {
      jumlahTransaksi: data.sales.txCount,
      totalOmzetRp: data.sales.omzetTotal,
      tunaiRp: data.sales.tunaiTotal,
      tunaiTrx: data.sales.tunaiCount,
      nonTunaiRp: data.sales.nonTunaiTotal,
      nonTunaiTrx: data.sales.nonTunaiCount,
      rataRataTransaksiRp: data.sales.avgBasket,
      totalUnitTerjual: data.sales.totalUnitsSold,
      topProduk: data.sales.topProducts.slice(0, 8),
      performaKasir: data.sales.byCashier.slice(0, 8),
    },
    keuanganDanSimpanPinjam: {
      saldoKasRetailRp: data.finance.cashRetail,
      saldoKasSimpinRp: data.finance.cashSimpin,
      saldoKasSubsidiRp: data.finance.cashSubsidi,
      totalSaldoKasRp: data.finance.totalCash,
      kasMasukPeriodeRp: data.finance.cashInPeriod,
      kasKeluarPeriodeRp: data.finance.cashOutPeriod,
      simpinMasukPeriodeRp: data.finance.simpinInPeriod,
      simpinKeluarPeriodeRp: data.finance.simpinOutPeriod,
      totalSimpananAnggotaRp: data.finance.totalSimpananAnggota,
      jumlahAnggota: data.finance.memberCount,
      pinjamanAktif: data.finance.activeLoanCount,
      sisaPinjamanAktifRp: data.finance.outstandingLoan,
    },
    subsidi: {
      jumlahTransaksi: data.subsidy.txCount,
      totalUnitDisalurkan: data.subsidy.totalUnits,
      totalNilaiRp: data.subsidy.totalValue,
      penerimaUnik: data.subsidy.uniqueRecipients,
    },
    absensiDanSDM: {
      karyawanAktif: data.attendance.totalEmployeesActive,
      totalLogAbsensi: data.attendance.totalLogs,
      masuk: data.attendance.masukCount,
      pulang: data.attendance.pulangCount,
      izinAtauSakit: data.attendance.izinCount,
      hadir: data.attendance.hadirCount,
      loginPortal: data.attendance.loginPortalCount,
      ringkasanPerKaryawan: data.attendance.perEmployee.slice(0, 15).map((e) => ({
        nama: e.nama,
        posisi: e.posisi,
        masuk: e.masuk,
        pulang: e.pulang,
        izin: e.izin,
        loginPortal: e.loginPortal,
      })),
    },
    stokGudangDanSTB: {
      totalSKU: data.inventory.skuCount,
      totalUnitStok: data.inventory.totalStockUnits,
      nilaiStokRp: data.inventory.totalStockValue,
      jumlahStokMenipis: data.inventory.lowStockItems.length,
      daftarStokMenipis: data.inventory.lowStockItems.slice(0, 10),
      mutasiStokPeriode: data.inventory.stockMutationsCount,
      barangMasukUnit: data.inventory.stockInUnits,
      barangKeluarUnit: data.inventory.stockOutUnits,
      barangRusakUnit: data.inventory.stockDamagedUnits,
      penerimaanSTBCount: data.inventory.goodsReceiptsCount,
      nilaiSTBRp: data.inventory.goodsReceiptsTotalValue,
    },
    sarpras: {
      totalJenisAset: data.sarpras.totalItems,
      totalUnitAset: data.sarpras.totalUnits,
      kondisiBaik: data.sarpras.baikCount,
      perluPerbaikan: data.sarpras.perluPerbaikanCount,
      rusak: data.sarpras.rusakCount,
      dicekPeriodeIni: data.sarpras.checkedInPeriod,
      daftarBermasalah: data.sarpras.issues.slice(0, 10),
    },
    kendaraanDanArmada: {
      totalArmada: data.vehicles.totalFleet,
      siapOperasional: data.vehicles.readyCount,
      sedangServis: data.vehicles.maintenanceCount,
      rusak: data.vehicles.brokenCount,
      totalLogPeriode: data.vehicles.logCount,
      pengisianBBMKali: data.vehicles.bbmCount,
      totalLiterBBM: data.vehicles.bbmLiters,
      totalBiayaBBMRp: data.vehicles.bbmCost,
      servisKali: data.vehicles.serviceCount,
      totalBiayaServisRp: data.vehicles.serviceCost,
      cekKendaraanKali: data.vehicles.checkCount,
      peringatanArmada: data.vehicles.alerts.slice(0, 10),
    },
    closeShiftDanAudit: {
      jumlahCloseShift: data.shifts.closeShiftCount,
      totalSelisihBersihRp: data.shifts.totalSelisih,
      totalSelisihAbsolutRp: data.shifts.absSelisihTotal,
      shiftDenganSelisih: data.shifts.selisihBermasalahCount,
      jumlahLogAudit: data.shifts.auditCount,
    },
  };
}

export function exportExecutiveReportToExcel(
  data: ComprehensiveReportData,
  aiAnalysis?: ReportAiAnalysis | null
): string {
  const wb = XLSX.utils.book_new();
  const modeLabel = data.exportMode === 'auto' ? 'OTOMATIS' : 'MANUAL';

  // Sheet 1: Ringkasan_Eksekutif
  const summaryRows: Array<Record<string, unknown>> = [
    { Kategori: 'IDENTITAS', Indikator: 'Unit Koperasi', Nilai_Angka: '', Keterangan: 'KDKMP Digital' },
    { Kategori: 'IDENTITAS', Indikator: 'Periode Laporan', Nilai_Angka: '', Keterangan: `${data.period.toUpperCase()} (${data.label}) — ${data.displayRange}` },
    { Kategori: 'IDENTITAS', Indikator: 'Mode Ekspor & Waktu', Nilai_Angka: '', Keterangan: `${modeLabel} · ${formatDateTimeID(new Date().toISOString())}` },
    { Kategori: 'PENJUALAN POS', Indikator: 'Total Omzet POS (Rp)', Nilai_Angka: data.sales.omzetTotal, Keterangan: `${data.sales.txCount} transaksi · ${data.sales.totalUnitsSold} unit terjual` },
    { Kategori: 'PENJUALAN POS', Indikator: 'Penjualan Tunai (Rp)', Nilai_Angka: data.sales.tunaiTotal, Keterangan: `${data.sales.tunaiCount} transaksi tunai` },
    { Kategori: 'PENJUALAN POS', Indikator: 'Penjualan Non-Tunai (Rp)', Nilai_Angka: data.sales.nonTunaiTotal, Keterangan: `${data.sales.nonTunaiCount} transaksi QRIS / Transfer` },
    { Kategori: 'PENJUALAN POS', Indikator: 'Rata-rata Nilai Transaksi (Rp)', Nilai_Angka: data.sales.avgBasket, Keterangan: 'Omzet dibagi jumlah transaksi POS' },
    { Kategori: 'KAS & SIMPIN', Indikator: 'Total Saldo Kas (Rp)', Nilai_Angka: data.finance.totalCash, Keterangan: `Retail ${formatRp(data.finance.cashRetail)} | Simpin ${formatRp(data.finance.cashSimpin)} | Subsidi ${formatRp(data.finance.cashSubsidi)}` },
    { Kategori: 'KAS & SIMPIN', Indikator: 'Arus Kas Masuk Periode (Rp)', Nilai_Angka: data.finance.cashInPeriod, Keterangan: 'Semua buku kas' },
    { Kategori: 'KAS & SIMPIN', Indikator: 'Arus Kas Keluar Periode (Rp)', Nilai_Angka: data.finance.cashOutPeriod, Keterangan: 'Semua buku kas' },
    { Kategori: 'KAS & SIMPIN', Indikator: 'Total Simpanan Anggota (Rp)', Nilai_Angka: data.finance.totalSimpananAnggota, Keterangan: `${data.finance.memberCount} anggota terdaftar` },
    { Kategori: 'KAS & SIMPIN', Indikator: 'Sisa Pinjaman Aktif (Rp)', Nilai_Angka: data.finance.outstandingLoan, Keterangan: `${data.finance.activeLoanCount} pinjaman aktif` },
    { Kategori: 'SUBSIDI', Indikator: 'Total Nilai Subsidi (Rp)', Nilai_Angka: data.subsidy.totalValue, Keterangan: `${data.subsidy.txCount} penyaluran · ${data.subsidy.totalUnits} unit · ${data.subsidy.uniqueRecipients} penerima unik` },
    { Kategori: 'ABSENSI & SDM', Indikator: 'Karyawan Aktif (Orang)', Nilai_Angka: data.attendance.totalEmployeesActive, Keterangan: `${data.attendance.totalLogs} log absensi · ${data.attendance.loginPortalCount} login portal` },
    { Kategori: 'ABSENSI & SDM', Indikator: 'Rincian Kehadiran (Log)', Nilai_Angka: data.attendance.masukCount + data.attendance.hadirCount, Keterangan: `Masuk: ${data.attendance.masukCount} | Pulang: ${data.attendance.pulangCount} | Hadir: ${data.attendance.hadirCount} | Izin/Sakit: ${data.attendance.izinCount}` },
    { Kategori: 'STOK GUDANG', Indikator: 'Nilai Persediaan Stok (Rp)', Nilai_Angka: data.inventory.totalStockValue, Keterangan: `${data.inventory.skuCount} SKU · ${data.inventory.totalStockUnits} unit · ${data.inventory.lowStockItems.length} SKU menipis` },
    { Kategori: 'STOK GUDANG', Indikator: 'Nilai Terima Barang STB (Rp)', Nilai_Angka: data.inventory.goodsReceiptsTotalValue, Keterangan: `${data.inventory.goodsReceiptsCount} dokumen STB/Faktur periode ini` },
    { Kategori: 'SARPRAS', Indikator: 'Total Unit Aset Sarpras', Nilai_Angka: data.sarpras.totalUnits, Keterangan: `Baik: ${data.sarpras.baikCount} | Perlu Perbaikan: ${data.sarpras.perluPerbaikanCount} | Rusak: ${data.sarpras.rusakCount}` },
    { Kategori: 'ARMADA & BBM', Indikator: 'Total Biaya BBM Periode (Rp)', Nilai_Angka: data.vehicles.bbmCost, Keterangan: `${data.vehicles.bbmCount} pengisian · ${data.vehicles.bbmLiters} Liter` },
    { Kategori: 'ARMADA & SERVIS', Indikator: 'Total Biaya Servis Periode (Rp)', Nilai_Angka: data.vehicles.serviceCost, Keterangan: `${data.vehicles.serviceCount} servis · ${data.vehicles.checkCount} inspeksi cek` },
    { Kategori: 'TUTUP SHIFT', Indikator: 'Jumlah Close Shift', Nilai_Angka: data.shifts.closeShiftCount, Keterangan: `Selisih bersih: ${formatRp(data.shifts.totalSelisih)} (${data.shifts.selisihBermasalahCount} shift selisih)` },
    { Kategori: 'AUDIT', Indikator: 'Total Log Audit Periode', Nilai_Angka: data.shifts.auditCount, Keterangan: 'Jejak aktivitas sistem' },
  ];
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(summaryRows, { currencyCols: ['Nilai_Angka'] }),
    'Ringkasan_Eksekutif'
  );

  // Sheet 2: Analisis_AI_Solusi
  const aiRows: Array<Record<string, unknown>> = [];
  if (aiAnalysis) {
    aiRows.push({
      Bagian: 'RINGKASAN AI',
      Kategori_Prioritas: `Skor ${aiAnalysis.skorKesehatan}/100 (${aiAnalysis.labelKesehatan})`,
      Judul_Masalah: 'Ringkasan Eksekutif',
      Detail_Solusi: aiAnalysis.ringkasanEksekutif,
      Target_Dampak: `Model: ${aiAnalysis.model} · ${formatDateTimeID(aiAnalysis.generatedAt)}`,
    });
    for (const f of aiAnalysis.temuanUtama) {
      aiRows.push({
        Bagian: 'TEMUAN UTAMA',
        Kategori_Prioritas: `${f.tingkat} · ${f.kategori}`,
        Judul_Masalah: f.judul,
        Detail_Solusi: f.detail,
        Target_Dampak: '-',
      });
    }
    for (const b of aiAnalysis.analisisPerBidang) {
      aiRows.push({
        Bagian: 'ANALISIS BIDANG',
        Kategori_Prioritas: `${b.status} · ${b.bidang}`,
        Judul_Masalah: b.bidang,
        Detail_Solusi: `${b.ringkasan} ${b.poinKunci.length > 0 ? '| ' + b.poinKunci.join('; ') : ''}`,
        Target_Dampak: '-',
      });
    }
    for (const s of aiAnalysis.solusiRekomendasi) {
      aiRows.push({
        Bagian: 'SOLUSI REKOMENDASI',
        Kategori_Prioritas: `Prioritas ${s.prioritas}`,
        Judul_Masalah: s.masalah,
        Detail_Solusi: s.solusi,
        Target_Dampak: `Target: ${s.targetWaktu} | Dampak: ${s.dampak}`,
      });
    }
    aiAnalysis.rencanaTindakLanjut.forEach((step, idx) => {
      aiRows.push({
        Bagian: 'TINDAK LANJUT',
        Kategori_Prioritas: `Langkah ${idx + 1}`,
        Judul_Masalah: 'Rencana Aksi',
        Detail_Solusi: step,
        Target_Dampak: '-',
      });
    });
  } else {
    aiRows.push({
      Bagian: 'INFO',
      Kategori_Prioritas: '-',
      Judul_Masalah: 'Analisis AI Belum Dijalankan',
      Detail_Solusi:
        'Jalankan tombol Analisis AI di menu Laporan (memerlukan GEMINI_API_KEY aktif di server) untuk mengisi analisis dan solusi otomatis.',
      Target_Dampak: '-',
    });
  }
  XLSX.utils.book_append_sheet(wb, buildStyledSheet(aiRows), 'Analisis_AI_Solusi');

  // Sheet 3: Penjualan_POS
  const posSheetRows: Array<Record<string, unknown>> = [
    ...data.sales.topProducts.map((p, idx) => ({
      Tipe: `TOP ${idx + 1} PRODUK`,
      ID_Ref: '-',
      Tanggal_Waktu: data.displayRange,
      Nama_Kasir_Produk: p.nama,
      Metode_Status: `${p.qty} unit`,
      Total_Rp: p.omzet,
    })),
    ...data.sales.byCashier.map((c) => ({
      Tipe: 'PERFORMA KASIR',
      ID_Ref: '-',
      Tanggal_Waktu: data.displayRange,
      Nama_Kasir_Produk: c.kasir,
      Metode_Status: `${c.txCount} transaksi`,
      Total_Rp: c.omzet,
    })),
    ...data.sales.recentTransactions.map((t) => ({
      Tipe: 'TRANSAKSI POS',
      ID_Ref: t.id,
      Tanggal_Waktu: t.tanggal,
      Nama_Kasir_Produk: `${t.kasir} (${t.itemCount} item)`,
      Metode_Status: `${t.metode} · ${t.status}`,
      Total_Rp: t.total,
    })),
  ];
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(posSheetRows, {
      emptyRow: { Tipe: 'INFO', Nama_Kasir_Produk: 'Belum ada transaksi POS pada periode ini' },
      currencyCols: ['Total_Rp'],
    }),
    'Penjualan_POS'
  );

  // Sheet 4: Absensi_SDM
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      data.attendance.perEmployee.map((e) => ({
        Nama_Karyawan: e.nama,
        Posisi: e.posisi,
        Masuk: e.masuk,
        Pulang: e.pulang,
        Hadir: e.hadir,
        Izin_Sakit: e.izin,
        Login_Portal: e.loginPortal,
        Total_Aktivitas: e.totalLog,
      })),
      { emptyRow: { Nama_Karyawan: 'Belum ada data absensi periode ini' } }
    ),
    'Absensi_SDM'
  );

  // Sheet 5: Sarpras_Aset
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      data.sarpras.items.map((s) => ({
        Kode: s.kode,
        Nama_Aset: s.nama,
        Kategori: s.kategori,
        Jumlah: s.jumlah,
        Lokasi: s.lokasi,
        Kondisi: s.kondisi,
        Tgl_Cek_Terakhir: s.tglCek,
        Catatan: s.catatan,
      })),
      { emptyRow: { Kode: '-', Nama_Aset: 'Belum ada data sarpras' } }
    ),
    'Sarpras_Aset'
  );

  // Sheet 6: Kendaraan_Armada
  const fleetRows: Array<Record<string, unknown>> = [
    ...data.vehicles.fleet.map((v) => ({
      Tipe: 'ARMADA',
      ID_Kode: v.kode,
      Tanggal: v.servisBerikutnyaTgl,
      Kendaraan: `${v.nama} (${v.nopol})`,
      Driver_Jenis: `${v.driver} · ${v.jenis}`,
      Odometer_KM: v.odometerKm,
      Liter_BBM: 0,
      Biaya_Rp: 0,
      Status_Keterangan: `${v.status} · Cek: ${v.hasilCek} · STNK: ${v.masaStnk}`,
    })),
    ...data.vehicles.logs.map((vl) => ({
      Tipe: `LOG ${vl.jenis.toUpperCase()}`,
      ID_Kode: vl.id,
      Tanggal: vl.tanggal,
      Kendaraan: `${vl.kendaraan} (${vl.nopol})`,
      Driver_Jenis: `${vl.driver} · ${vl.jenis}`,
      Odometer_KM: vl.odometerKm,
      Liter_BBM: vl.liter,
      Biaya_Rp: vl.biaya,
      Status_Keterangan: `${vl.hasilCek !== '-' ? vl.hasilCek + ' · ' : ''}${vl.catatan}`,
    })),
  ];
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(fleetRows, {
      emptyRow: { Tipe: 'INFO', Kendaraan: 'Belum ada data armada/log kendaraan' },
      currencyCols: ['Biaya_Rp'],
      decimalCols: ['Liter_BBM'],
    }),
    'Kendaraan_Armada'
  );

  // Sheet 7: Subsidi_Simpin
  const subSimpinRows: Array<Record<string, unknown>> = [
    {
      Kategori: 'SIMPAN PINJAM',
      ID_Ref: '-',
      Tanggal: data.displayRange,
      Nama_Subjek: `${data.finance.memberCount} Anggota Terdaftar`,
      NIK_KK_Masked: '-',
      Rincian: `Total Simpanan: ${formatRp(data.finance.totalSimpananAnggota)} | Pinjaman Aktif: ${data.finance.activeLoanCount} rek`,
      Qty: data.finance.activeLoanCount,
      Nilai_Rp: data.finance.outstandingLoan,
    },
    ...data.subsidy.records.map((r) => ({
      Kategori: 'SUBSIDI',
      ID_Ref: r.id,
      Tanggal: r.tanggal,
      Nama_Subjek: r.nama,
      NIK_KK_Masked: `${r.nikMasked} / ${r.kkMasked}`,
      Rincian: `${r.barang} (Petugas: ${r.petugas})`,
      Qty: r.qty,
      Nilai_Rp: r.total,
    })),
  ];
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(subSimpinRows, { currencyCols: ['Nilai_Rp'] }),
    'Subsidi_Simpin'
  );

  // Sheet 8: Stok_Gudang
  const stockRows: Array<Record<string, unknown>> = [
    ...data.inventory.lowStockItems.map((ls) => ({
      Tipe: 'STOK MENIPIS',
      Kode_SKU: ls.sku,
      Tanggal: data.displayRange,
      Nama_Barang_Supplier: ls.nama,
      Info_Stok_Kualitas: `Stok ${ls.stok} ${ls.satuan} (Min ${ls.minStok})`,
      Nilai_Rp: 0,
    })),
    ...data.inventory.receipts.map((g) => ({
      Tipe: 'TERIMA BARANG (STB)',
      Kode_SKU: g.docNumber || g.id,
      Tanggal: g.tanggal,
      Nama_Barang_Supplier: `${g.supplier} (Penerima: ${g.penerima})`,
      Info_Stok_Kualitas: g.kualitas,
      Nilai_Rp: g.total,
    })),
  ];
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(stockRows, {
      emptyRow: { Tipe: 'INFO', Nama_Barang_Supplier: 'Tidak ada peringatan stok atau STB periode ini' },
      currencyCols: ['Nilai_Rp'],
    }),
    'Stok_Gudang'
  );

  // Sheet 9: Tutup_Shift_Audit
  XLSX.utils.book_append_sheet(
    wb,
    buildStyledSheet(
      data.shifts.records.map((sh) => ({
        ID_Shift: sh.id,
        Tanggal_Selesai: sh.tanggal,
        Petugas: sh.petugas,
        Peran: sh.peran,
        Jumlah_Trx: sh.txCount,
        Tunai_Sistem_Rp: sh.tunai,
        NonTunai_Rp: sh.nonTunai,
        Kas_Fisik_Rp: sh.fisik,
        Selisih_Rp: sh.selisih,
        Catatan: sh.catatan,
      })),
      {
        emptyRow: { ID_Shift: '-', Petugas: 'Belum ada laporan tutup shift pada periode ini' },
        currencyCols: ['Tunai_Sistem_Rp', 'NonTunai_Rp', 'Kas_Fisik_Rp', 'Selisih_Rp'],
      }
    ),
    'Tutup_Shift_Audit'
  );

  const fileName = `Laporan_KDKMP_${cleanFileName(data.period)}_${cleanFileName(data.label)}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}

export async function downloadImagesZIP(state: AppState): Promise<number> {
  const zip = new JSZip();
  let count = 0;

  for (const emp of state.employees) {
    const safeName = cleanFileName(emp.name);
    const nikSeg = emp.nik ? `NIK-${cleanFileName(emp.nik)}` : cleanFileName(emp.id);
    const subFolder = `karyawan/${safeName}_${nikSeg}`;
    if (emp.ktpPhoto && emp.ktpPhoto.startsWith('data:image')) {
      zip.folder(subFolder)?.file(`KTP_${safeName}_${nikSeg}.jpg`, emp.ktpPhoto.split(',')[1], { base64: true });
      count += 1;
    }
    if (emp.kkPhoto && emp.kkPhoto.startsWith('data:image')) {
      zip.folder(subFolder)?.file(`KK_${safeName}_${nikSeg}.jpg`, emp.kkPhoto.split(',')[1], { base64: true });
      count += 1;
    }
    if (emp.photo && emp.photo.startsWith('data:image')) {
      zip.folder(subFolder)?.file(`Foto_Wajah_${safeName}_${nikSeg}.jpg`, emp.photo.split(',')[1], { base64: true });
      count += 1;
    }
  }

  for (const a of state.attendance) {
    if (a.photo && a.photo.startsWith('data:image')) {
      const dp = getWibDateParts(a.timestampISO);
      const subFolder = `absensi/${dp.month}/${dp.date}_${cleanFileName(a.status)}`;
      zip
        .folder(subFolder)
        ?.file(
          `${dp.date}_${dp.time}_${cleanFileName(a.employeeName)}_${cleanFileName(a.status)}_${cleanFileName(a.id)}.jpg`,
          a.photo.split(',')[1],
          { base64: true }
        );
      count += 1;
    }
  }

  for (const r of state.subsidyRecords) {
    const safeName = cleanFileName(r.name || 'Penerima');
    const cleanNik = String(r.nik || '').replace(/\D/g, '') || cleanFileName(r.nik);
    const cleanKk = String(r.kk || '').replace(/\D/g, '') || cleanFileName(r.kk);
    const subFolder = `subsidi/${safeName}_NIK-${cleanNik}_KK-${cleanKk}`;
    if (r.ktpPhoto && r.ktpPhoto.startsWith('data:image')) {
      zip.folder(subFolder)?.file(`KTP_${safeName}_NIK-${cleanNik}_KK-${cleanKk}.jpg`, r.ktpPhoto.split(',')[1], {
        base64: true,
      });
      count += 1;
    }
    if (r.kkPhoto && r.kkPhoto.startsWith('data:image')) {
      zip.folder(subFolder)?.file(`KK_${safeName}_KK-${cleanKk}_NIK-${cleanNik}.jpg`, r.kkPhoto.split(',')[1], {
        base64: true,
      });
      count += 1;
    }
    if (r.selfiePhoto && r.selfiePhoto.startsWith('data:image')) {
      zip.folder(subFolder)?.file(`SELFIE_${safeName}_NIK-${cleanNik}.jpg`, r.selfiePhoto.split(',')[1], {
        base64: true,
      });
      count += 1;
    }
  }

  for (const s of state.sarpras) {
    if (s.foto && s.foto.startsWith('data:image')) {
      const subFolder = `sarpras/${cleanFileName(s.kategori)}_${cleanFileName(s.lokasi)}`;
      zip
        .folder(subFolder)
        ?.file(`${cleanFileName(s.tglCekTerakhir)}_${cleanFileName(s.kode)}_${cleanFileName(s.nama)}.jpg`, s.foto.split(',')[1], {
          base64: true,
        });
      count += 1;
    }
  }

  for (const v of state.vehicles) {
    if (v.foto && v.foto.startsWith('data:image')) {
      const unitFolder = `kendaraan/${cleanFileName(v.nopol)}_${cleanFileName(v.nama)}/Unit`;
      zip.folder(unitFolder)?.file(`Foto_Unit_${cleanFileName(v.kode)}_${cleanFileName(v.nopol)}.jpg`, v.foto.split(',')[1], {
        base64: true,
      });
      count += 1;
    }
  }

  for (const vl of state.vehicleLogs) {
    if (vl.photo && vl.photo.startsWith('data:image')) {
      const dp = getWibDateParts(vl.date);
      const subType =
        vl.type === 'BBM'
          ? 'BBM'
          : vl.type === 'Perawatan'
            ? 'Servis'
            : vl.type === 'Cek Kendaraan'
              ? 'Cek_Unit'
              : 'Operasional';
      const folderPath = `kendaraan/${cleanFileName(vl.nopol)}_${cleanFileName(vl.vehicleName)}/${dp.month}_${subType}`;
      zip
        .folder(folderPath)
        ?.file(
          `${dp.date}_${subType}_${cleanFileName(vl.driverName)}_${cleanFileName(vl.id)}.jpg`,
          vl.photo.split(',')[1],
          { base64: true }
        );
      count += 1;
    }
  }

  for (const sh of state.shifts) {
    const dp = getWibDateParts(sh.date);
    const shiftFolder = `shift/${dp.month}/${dp.date}_${cleanFileName(sh.cashier)}_Close`;
    if (sh.closeSelfiePhoto && sh.closeSelfiePhoto.startsWith('data:image')) {
      zip.folder(shiftFolder)?.file(`${dp.date}_SELFIE_${cleanFileName(sh.cashier)}_${cleanFileName(sh.id)}.jpg`, sh.closeSelfiePhoto.split(',')[1], { base64: true });
      count += 1;
    }
    if (sh.strukPhoto && sh.strukPhoto.startsWith('data:image')) {
      zip.folder(shiftFolder)?.file(`${dp.date}_STRUK_${cleanFileName(sh.cashier)}_${cleanFileName(sh.id)}.jpg`, sh.strukPhoto.split(',')[1], { base64: true });
      count += 1;
    }
    if (sh.tokenListrikPhoto && sh.tokenListrikPhoto.startsWith('data:image')) {
      zip.folder(shiftFolder)?.file(`${dp.date}_TOKEN_${cleanFileName(sh.cashier)}_${cleanFileName(sh.id)}.jpg`, sh.tokenListrikPhoto.split(',')[1], { base64: true });
      count += 1;
    }
    if (sh.cctvPhoto && sh.cctvPhoto.startsWith('data:image')) {
      zip.folder(shiftFolder)?.file(`${dp.date}_CCTV_${cleanFileName(sh.cashier)}_${cleanFileName(sh.id)}.jpg`, sh.cctvPhoto.split(',')[1], { base64: true });
      count += 1;
    }
    if (sh.buktiTransferPhoto && sh.buktiTransferPhoto.startsWith('data:image')) {
      zip.folder(shiftFolder)?.file(`${dp.date}_TRANSFER_${cleanFileName(sh.cashier)}_${cleanFileName(sh.id)}.jpg`, sh.buktiTransferPhoto.split(',')[1], { base64: true });
      count += 1;
    }
  }

  for (const lg of state.loginLogs) {
    if (lg.photo && lg.photo.startsWith('data:image')) {
      const dp = getWibDateParts(lg.timestampISO);
      zip
        .folder(`login/${dp.month}/${dp.date}`)
        ?.file(`${dp.date}_${dp.time}_${cleanFileName(lg.name)}_${cleanFileName(lg.position)}_${cleanFileName(lg.id)}.jpg`, lg.photo.split(',')[1], {
          base64: true,
        });
      count += 1;
    }
  }

  for (const trx of state.transactions) {
    if (trx.transferPhoto && trx.transferPhoto.startsWith('data:image')) {
      const dp = getWibDateParts(trx.date);
      zip
        .folder(`pos/${dp.month}/${dp.date}`)
        ?.file(`${dp.date}_${cleanFileName(trx.method)}_${cleanFileName(trx.cashier)}_Rp${Math.round(trx.total)}_${cleanFileName(trx.id)}.jpg`, trx.transferPhoto.split(',')[1], {
          base64: true,
        });
      count += 1;
    }
  }

  if (count === 0) return 0;
  const blob = await zip.generateAsync({ type: 'blob' });
  triggerDownloadBlob(blob, `Arsip_Foto_Terstruktur_KDKMP_${getWibDateKey()}.zip`);
  return count;
}
