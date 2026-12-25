import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import type {
  AppState,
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
    const base = new Date(`${ref.weekDate || new Date().toISOString().slice(0, 10)}T00:00:00`);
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
    const parts = (ref.month || new Date().toISOString().slice(0, 7)).split('-');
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
  const d = new Date(dateStr);
  if (!Number.isNaN(d.getTime())) return d >= start && d <= end;
  const m = String(dateStr).match(/(\d{2})\/(\d{2})\/(\d{4})/);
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
  const logTerpadu = [
    ...state.transactions.map((t) => ({
      ID: t.id,
      Waktu: formatDateTimeID(t.date),
      Sumber: t.cashier,
      Kategori: 'POS',
      Ringkasan: `${t.method} ${formatRp(t.total)}`,
      Status: t.syncStatus,
    })),
    ...state.subsidyRecords.map((r) => ({
      ID: r.id,
      Waktu: formatDateTimeID(r.date),
      Sumber: r.name,
      Kategori: 'Subsidi',
      Ringkasan: `${r.itemName} x${r.qty} (${maskId(r.kk)})`,
      Status: r.syncStatus,
    })),
    ...state.attendance.map((a) => ({
      ID: a.id,
      Waktu: a.timestampText,
      Sumber: a.employeeName,
      Kategori: 'Absensi',
      Ringkasan: `${a.status} - ${a.location}`,
      Status: a.syncStatus,
    })),
    ...state.sarpras.map((s) => ({
      ID: s.kode,
      Waktu: s.tglCekTerakhir,
      Sumber: s.lokasi,
      Kategori: 'Sarpras',
      Ringkasan: `${s.nama} (${s.kondisi})`,
      Status: s.syncStatus,
    })),
    ...state.vehicleLogs.map((vl) => ({
      ID: vl.id,
      Waktu: formatDateTimeID(vl.date),
      Sumber: `${vl.driverName} (${vl.nopol})`,
      Kategori: `Kendaraan (${vl.type})`,
      Ringkasan: `${vl.vehicleName} · ${vl.odometerKm} km · ${formatRp(vl.cost)}`,
      Status: vl.syncStatus,
    })),
  ];

  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(logTerpadu), 'Log_Terpadu');
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      state.transactions.map((t) => ({
        ID: t.id,
        Tanggal: formatDateTimeID(t.date),
        Metode: t.method,
        Total: t.total,
        Kasir: t.cashier,
        Status: t.syncStatus,
      }))
    ),
    'POS'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      state.members.map((m) => ({
        ID: m.id,
        Nama: m.name,
        NIK: maskId(m.nik),
        Pokok: m.savings.pokok,
        Wajib: m.savings.wajib,
        Sukarela: m.savings.sukarela,
      }))
    ),
    'Simpan_Pinjam'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      state.products.map((p) => ({
        SKU: p.sku,
        Nama: p.name,
        Batch: p.batch,
        Exp: p.expDate,
        Stok: p.stock,
        InTransit: p.inTransit,
      }))
    ),
    'Gudang'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      state.sarpras.map((s) => ({
        Kode: s.kode,
        Nama: s.nama,
        Kategori: s.kategori,
        Jumlah: s.jumlah,
        Lokasi: s.lokasi,
        Kondisi: s.kondisi,
        CekTerakhir: s.tglCekTerakhir,
        Catatan: s.catatan,
      }))
    ),
    'Sarpras'
  );
  const todayKey = getWibDateKey();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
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
        Alamat_KTP: [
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
    XLSX.utils.json_to_sheet(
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
    XLSX.utils.json_to_sheet(
      state.attendance.map((att) => ({
        ID: att.id,
        Waktu_WIB: att.timestampText || formatDateTimeID(att.timestampISO),
        Nama_Karyawan: att.employeeName,
        Jenis_Absensi: att.status,
        Lokasi: att.location,
        Koordinat: att.lat !== null && att.lng !== null ? `${att.lat}, ${att.lng}` : '-',
        Alamat: att.alamat || '-',
        Catatan: att.note || '-',
        Mode: att.isRevised ? 'Revisi' : 'Otomatis',
        Link_Drive: att.driveUrl || '-',
      }))
    ),
    'Absensi'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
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
      }))
    ),
    'Request_Admin'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      state.vehicles.map((v) => ({
        Kode: v.kode,
        Nama: v.nama,
        Nopol: v.nopol,
        Jenis: v.jenis,
        Driver_Utama: v.driverUtama,
        Odometer_KM: v.odometerKm,
        Status: v.status,
        Servis_Berikutnya_KM: v.servisBerikutnyaKm ?? '-',
        Servis_Berikutnya_Tgl: v.servisBerikutnyaTgl || '-',
        Catatan: v.catatan,
      }))
    ),
    'Kendaraan_Armada'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      state.vehicleLogs.map((vl) => ({
        ID: vl.id,
        Tanggal: formatDateTimeID(vl.date),
        Armada: `${vl.vehicleName} (${vl.nopol})`,
        Tipe: vl.type,
        Driver: vl.driverName,
        Odometer_KM: vl.odometerKm,
        BBM_Jenis: vl.fuelType || '-',
        BBM_Liter: vl.liters ?? 0,
        Efisiensi_Km_L: vl.efficiencyKmPerLiter ?? '-',
        Kategori_Servis: vl.serviceCategory || '-',
        Bengkel_SPBU: vl.workshop || '-',
        Biaya_Rp: vl.cost,
        Keterangan: vl.note,
      }))
    ),
    'Log_BBM_Perawatan'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      state.shifts.map((sh) => ({
        ID: sh.id,
        Petugas_Close: sh.cashier,
        Mulai: formatDateTimeID(sh.periodStart),
        Selesai: formatDateTimeID(sh.periodEnd),
        Modal_Awal: sh.modalAwal ?? 0,
        Transaksi: sh.txCount,
        Tunai: sh.tunai,
        NonTunai: sh.nonTunai,
        Fisik: sh.fisik,
        Selisih: sh.diff,
        Nilai_Struk: sh.nilaiStrukCloseShift ?? 0,
        Total_Kas_Struk: sh.totalKasStruk ?? 0,
        Total_QRIS_Struk: sh.totalQrisStruk ?? 0,
        Total_Omset_Struk: sh.totalOmsetStruk ?? 0,
        Sisa_Token_kWh: sh.sisaTokenListrik || '-',
        Nominal_Transfer: sh.nominalTransfer ?? 0,
        Link_Google_Form: sh.googleFormUrl || '-',
        Alasan: sh.alasan,
        Catatan_Penting: sh.catatanPenting || '-',
      }))
    ),
    'Tutup_Shift'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      state.loginLogs.map((lg) => ({
        ID: lg.id,
        Nama: lg.name,
        Posisi: lg.position,
        Shift: lg.shift,
        Waktu: lg.timestampText,
        Lokasi: lg.location,
        Alamat: lg.alamat || '-',
        Lat: lg.lat ?? '-',
        Lng: lg.lng ?? '-',
        Status: lg.syncStatus,
      }))
    ),
    'Login_Portal'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      state.auditLogs.map((au) => ({
        ID: au.id,
        Waktu: formatDateTimeID(au.date),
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
      }))
    ),
    'Log_Aktivitas_Shift'
  );

  XLSX.writeFile(wb, `Laporan_KDKMP_Gintangan_${new Date().toISOString().slice(0, 10)}.xlsx`);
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
    { Indikator: 'Periode', Nilai: periode.toUpperCase() },
    { Indikator: 'Rentang Tanggal', Nilai: rentang },
    { Indikator: 'Omzet POS (Rp)', Nilai: safeNum(kpi.posTotal) },
    { Indikator: 'Jumlah Transaksi POS', Nilai: safeNum(kpi.posCount) },
    { Indikator: 'Mutasi Simpan Pinjam (Rp)', Nilai: safeNum(kpi.simpinTotal) },
    { Indikator: 'Jumlah Mutasi Simpan Pinjam', Nilai: safeNum(kpi.simpinCount) },
    { Indikator: 'Distribusi Subsidi (Unit)', Nilai: safeNum(kpi.subsidyUnits) },
    { Indikator: 'Jumlah Penyaluran Subsidi (KK)', Nilai: safeNum(kpi.subsidyCount) },
    { Indikator: 'Jumlah Absensi Karyawan', Nilai: safeNum(kpi.attendanceCount) },
    { Indikator: 'Jumlah Inspeksi Sarpras', Nilai: safeNum(kpi.sarprasCount) },
    { Indikator: 'Jumlah Log Audit', Nilai: safeNum(kpi.auditCount) },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(kpiRows), 'Ringkasan_KPI');
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      details.length > 0
        ? details
        : [
            {
              id: '-',
              tanggal: '-',
              modul: '-',
              ringkasan: 'Tidak ada data pada periode ini',
              nominal: '-',
              status: '-',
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

export async function downloadImagesZIP(state: AppState): Promise<number> {
  const zip = new JSZip();
  let count = 0;

  for (const a of state.attendance) {
    if (a.photo && a.photo.startsWith('data:image')) {
      zip.folder('absensi')?.file(`${cleanFileName(a.id)}.jpg`, a.photo.split(',')[1], { base64: true });
      count += 1;
    }
  }
  for (const r of state.subsidyRecords) {
    if (r.ktpPhoto && r.ktpPhoto.startsWith('data:image')) {
      zip.folder('subsidi')?.file(`${cleanFileName(r.id)}_KTP.jpg`, r.ktpPhoto.split(',')[1], { base64: true });
      count += 1;
    }
    if (r.kkPhoto && r.kkPhoto.startsWith('data:image')) {
      zip.folder('subsidi')?.file(`${cleanFileName(r.id)}_KK.jpg`, r.kkPhoto.split(',')[1], { base64: true });
      count += 1;
    }
  }
  for (const s of state.sarpras) {
    if (s.foto && s.foto.startsWith('data:image')) {
      zip.folder('sarpras')?.file(`${cleanFileName(s.kode)}.jpg`, s.foto.split(',')[1], { base64: true });
      count += 1;
    }
  }
  for (const v of state.vehicles) {
    if (v.foto && v.foto.startsWith('data:image')) {
      zip.folder('kendaraan')?.file(`${cleanFileName(v.kode)}.jpg`, v.foto.split(',')[1], { base64: true });
      count += 1;
    }
  }
  for (const vl of state.vehicleLogs) {
    if (vl.photo && vl.photo.startsWith('data:image')) {
      zip.folder('kendaraan')?.file(`${cleanFileName(vl.id)}.jpg`, vl.photo.split(',')[1], { base64: true });
      count += 1;
    }
  }
  for (const sh of state.shifts) {
    if (sh.closeSelfiePhoto && sh.closeSelfiePhoto.startsWith('data:image')) {
      zip.folder('shift')?.file(`${cleanFileName(sh.id)}_SELFIE.jpg`, sh.closeSelfiePhoto.split(',')[1], { base64: true });
      count += 1;
    }
    if (sh.strukPhoto && sh.strukPhoto.startsWith('data:image')) {
      zip.folder('shift')?.file(`${cleanFileName(sh.id)}_STRUK.jpg`, sh.strukPhoto.split(',')[1], { base64: true });
      count += 1;
    }
    if (sh.tokenListrikPhoto && sh.tokenListrikPhoto.startsWith('data:image')) {
      zip.folder('shift')?.file(`${cleanFileName(sh.id)}_TOKEN.jpg`, sh.tokenListrikPhoto.split(',')[1], { base64: true });
      count += 1;
    }
    if (sh.cctvPhoto && sh.cctvPhoto.startsWith('data:image')) {
      zip.folder('shift')?.file(`${cleanFileName(sh.id)}_CCTV.jpg`, sh.cctvPhoto.split(',')[1], { base64: true });
      count += 1;
    }
    if (sh.buktiTransferPhoto && sh.buktiTransferPhoto.startsWith('data:image')) {
      zip.folder('shift')?.file(`${cleanFileName(sh.id)}_TRANSFER.jpg`, sh.buktiTransferPhoto.split(',')[1], { base64: true });
      count += 1;
    }
  }
  for (const lg of state.loginLogs) {
    if (lg.photo && lg.photo.startsWith('data:image')) {
      zip.folder('login')?.file(`${cleanFileName(lg.id)}_${cleanFileName(lg.name)}.jpg`, lg.photo.split(',')[1], { base64: true });
      count += 1;
    }
  }
  for (const trx of state.transactions) {
    if (trx.transferPhoto && trx.transferPhoto.startsWith('data:image')) {
      zip.folder('pos')?.file(`${cleanFileName(trx.id)}_TRANSFER.jpg`, trx.transferPhoto.split(',')[1], { base64: true });
      count += 1;
    }
  }

  if (count === 0) return 0;
  const blob = await zip.generateAsync({ type: 'blob' });
  triggerDownloadBlob(blob, `Arsip_Foto_KDKMP_${new Date().toISOString().slice(0, 10)}.zip`);
  return count;
}
