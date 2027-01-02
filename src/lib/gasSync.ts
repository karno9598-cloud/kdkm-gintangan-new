import type {
  AdminRequest,
  AppState,
  AttendanceRecord,
  AuditLog,
  CashLog,
  Employee,
  GoodsReceipt,
  Loan,
  LoginLog,
  Member,
  Product,
  RdkkRecipient,
  ReportArchive,
  SarprasItem,
  ShiftRecord,
  StockLog,
  SubsidyRecord,
  Transaction,
  VehicleItem,
  VehicleLog,
} from '../types';
import { cleanFileName, formatDateTimeID, formatRp, safeNum } from './format';
import { getOutboxItems, markOutboxAttempt, removeOutboxItem } from './idb';
import { computeEmployeeDailySyncStatus, formatWorkDaysSummary, getWibDateKey } from './schedule';

function getWibParts(isoOrDate?: string | null): { date: string; month: string; time: string } {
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

export function getGasCodeV7(): string {
  return [
    '// KDKMP Digital — Google Apps Script Backend v9.0 (Domain-Themed Sheets, Panduan & Drive Metadata)',
    '// Pasang Script Property: SYNC_TOKEN (string rahasia panjang acak)',
    'const ROOT_FOLDER_NAME = "KDKMP_Digital_Data";',
    'const ROOT_FOLDER_DESC = "Arsip pusat operasional KDKMP Digital. Setiap foto diberi keterangan petugas, tanggal WIB, shift, dan ID transaksi agar mudah dicari.";',
    'const ALLOWED_FOLDERS = ["login", "absensi", "jadwal", "karyawan", "subsidi", "sarpras", "kendaraan", "pos", "shift", "terima_barang", "arsip"];',
    'const FOLDER_DESCRIPTIONS_ = {',
    '  login: "Foto selfie GPS Portal Login (Masuk / Pulang / Izin). Struktur: login/YYYY-MM/YYYY-MM-DD/",',
    '  absensi: "Foto bukti absensi GPS seluruh karyawan termasuk Driver. Struktur: absensi/YYYY-MM/YYYY-MM-DD_Jenis/",',
    '  jadwal: "Arsip CSV jadwal kerja mingguan & rotasi shift karyawan. Struktur: jadwal/YYYY-MM/",',
    '  karyawan: "Dokumen identitas karyawan (KTP, KK, Foto Wajah) & rekap Request Admin. Struktur: karyawan/Nama_ID/",',
    '  subsidi: "Bukti KTP/KK penerima manfaat subsidi & indeks penerima. Struktur: subsidi/Nama_NIK_KK/",',
    '  sarpras: "Foto pengecekan & kondisi sarana prasarana (GPS). Struktur: sarpras/Kategori_Lokasi/",',
    '  kendaraan: "Foto unit armada, BBM, servis berkala & inspeksi mesin. Struktur: kendaraan/Nopol_Nama/YYYY-MM_Jenis/",',
    '  pos: "Foto bukti bayar QRIS / Transfer transaksi kasir POS. Struktur: pos/YYYY-MM/YYYY-MM-DD/",',
    '  shift: "Foto Open Shift & Close Shift 17:00 WIB (Shift Pagi manual tanpa foto). Struktur: shift/YYYY-MM/YYYY-MM-DD_OPEN|CLOSE_Shift_Petugas/",',
    '  terima_barang: "Foto serah terima barang & dokumen STB/Faktur gudang. Struktur: terima_barang/YYYY-MM/YYYY-MM-DD_NoDok/",',
    '  arsip: "Dokumen & laporan berkala tambahan (mingguan, bulanan, tahunan)."',
    '};',
    'const ALL_SHEETS = ["Ringkasan_Eksekutif", "Panduan_Sheet_dan_Drive", "POS", "Buku_Kas", "Open_Shift", "Tutup_Shift", "Subsidi", "Master_Penerima_Subsidi", "Simpan_Pinjam", "Pinjaman_Anggota", "Stok_Barang_Gudang", "Gudang", "Terima_Barang_STB", "Armada_Kendaraan", "Kendaraan", "Sarpras", "Daftar_Karyawan", "Jadwal_Karyawan", "Absensi", "Request_Admin", "Login_Log", "Arsip_Laporan", "Log_Aktivitas_Shift", "Audit_Logs", "Log_Terpadu"];',
    'const SHEET_THEMES_ = {',
    '  Ringkasan_Eksekutif:     { group: "Ringkasan & Panduan", tab: "#0F172A", header: "#1E293B", stripe: "#F1F5F9" },',
    '  Panduan_Sheet_dan_Drive: { group: "Ringkasan & Panduan", tab: "#0F172A", header: "#334155", stripe: "#F8FAFC" },',
    '  POS:                     { group: "Penjualan & Kas",     tab: "#059669", header: "#065F46", stripe: "#ECFDF5" },',
    '  Buku_Kas:                { group: "Penjualan & Kas",     tab: "#059669", header: "#047857", stripe: "#ECFDF5" },',
    '  Open_Shift:              { group: "Penjualan & Kas",     tab: "#10B981", header: "#065F46", stripe: "#ECFDF5" },',
    '  Tutup_Shift:             { group: "Penjualan & Kas",     tab: "#10B981", header: "#065F46", stripe: "#ECFDF5" },',
    '  Subsidi:                 { group: "Program Subsidi",     tab: "#0D9488", header: "#115E59", stripe: "#F0FDFA" },',
    '  Master_Penerima_Subsidi: { group: "Program Subsidi",     tab: "#0D9488", header: "#0F766E", stripe: "#F0FDFA" },',
    '  Simpan_Pinjam:           { group: "Simpan Pinjam",       tab: "#4F46E5", header: "#3730A3", stripe: "#EEF2FF" },',
    '  Pinjaman_Anggota:        { group: "Simpan Pinjam",       tab: "#4F46E5", header: "#4338CA", stripe: "#EEF2FF" },',
    '  Stok_Barang_Gudang:      { group: "Gudang & Stok",       tab: "#D97706", header: "#92400E", stripe: "#FFFBEB" },',
    '  Gudang:                  { group: "Gudang & Stok",       tab: "#D97706", header: "#B45309", stripe: "#FFFBEB" },',
    '  Terima_Barang_STB:       { group: "Gudang & Stok",       tab: "#F59E0B", header: "#92400E", stripe: "#FFFBEB" },',
    '  Armada_Kendaraan:        { group: "Armada & Sarpras",    tab: "#2563EB", header: "#1E40AF", stripe: "#EFF6FF" },',
    '  Kendaraan:               { group: "Armada & Sarpras",    tab: "#2563EB", header: "#1D4ED8", stripe: "#EFF6FF" },',
    '  Sarpras:                 { group: "Armada & Sarpras",    tab: "#3B82F6", header: "#1E40AF", stripe: "#EFF6FF" },',
    '  Daftar_Karyawan:         { group: "SDM, Absensi & Akses",tab: "#B91C1C", header: "#991B1B", stripe: "#FEF2F2" },',
    '  Jadwal_Karyawan:         { group: "SDM, Absensi & Akses",tab: "#B91C1C", header: "#991B1B", stripe: "#FEF2F2" },',
    '  Absensi:                 { group: "SDM, Absensi & Akses",tab: "#DC2626", header: "#991B1B", stripe: "#FEF2F2" },',
    '  Request_Admin:           { group: "SDM, Absensi & Akses",tab: "#DC2626", header: "#7F1D1D", stripe: "#FEF2F2" },',
    '  Login_Log:               { group: "SDM, Absensi & Akses",tab: "#EF4444", header: "#991B1B", stripe: "#FEF2F2" },',
    '  Arsip_Laporan:           { group: "Arsip & Audit",       tab: "#64748B", header: "#334155", stripe: "#F8FAFC" },',
    '  Log_Aktivitas_Shift:     { group: "Arsip & Audit",       tab: "#64748B", header: "#334155", stripe: "#F8FAFC" },',
    '  Audit_Logs:              { group: "Arsip & Audit",       tab: "#475569", header: "#1E293B", stripe: "#F8FAFC" },',
    '  Log_Terpadu:             { group: "Arsip & Audit",       tab: "#475569", header: "#334155", stripe: "#F8FAFC" }',
    '};',
    'const HEADER_NOTES_ = {',
    '  Jenis_Penutupan: "Membedakan Serah Terima Pagi (Manual, tanpa upload foto) dan Close Shift 17:00 (Lengkap, wajib foto & berbagi 4 foto WA).",',
    '  Nama_Shift: "Jadwal shift saat bertugas (Shift Pagi, Shift Pagi 8J, Shift Siang, Shift Siang 8J, atau Shift Full).",',
    '  Status_Selisih: "Sesuai (Rp0) jika kas cocok, Lebih/Kurang jika ada selisih, atau Serah Terima Manual untuk Shift Pagi.",',
    '  Jumlah_Foto_Terlampir: "Jumlah foto bukti yang tersimpan di Google Drive (0 untuk Serah Terima Shift Pagi).",',
    '  Keterangan_Foto: "Informasi status foto bukti agar mudah dibedakan antara Shift Pagi (manual) dan Shift Siang/17:00.",',
    '  Margin_Rp: "Selisih Harga Jual dikurangi Harga Beli per satuan barang (otomatis dihitung saat Admin mengubah harga).",',
    '  Margin_Persen: "Persentase keuntungan terhadap Harga Beli barang (%).",',
    '  Status_Stok: "Aman (di atas batas min), Stok Menipis (<= batas min), atau Habis (0).",',
    '  Label_Aksi: "Arti tindakan permintaan admin dalam bahasa mudah dibaca (termasuk Keluarkan Akun / Sesi Perangkat).",',
    '  Folder_Drive: "Klik link untuk membuka langsung folder foto terkait di Google Drive.",',
    '  Link_Media: "Link langsung file foto/dokumen di Google Drive (privat akun pusat).",',
    '  Link_Drive: "Link langsung file foto/dokumen di Google Drive (privat akun pusat).",',
    '  Detail_JSON: "Cadangan data teknis lengkap untuk sinkronisasi otomatis aplikasi — tidak perlu diedit manual."',
    '};',
    'function getSheetTheme_(name) {',
    '  return SHEET_THEMES_[name] || { group: "Umum", tab: "#64748B", header: "#334155", stripe: "#F8FAFC" };',
    '}',
    'function mapActionKindLabel_(kind) {',
    '  var k = String(kind || "").toLowerCase();',
    '  if (k === "keluarkan_akun") return "Keluarkan Akun (Sesi Perangkat)";',
    '  if (k === "revisi_absen") return "Revisi Data Absensi";',
    '  if (k === "ubah_jadwal") return "Perubahan Jadwal Kerja";',
    '  if (k === "hapus_absen") return "Hapus Catatan Absensi";',
    '  if (k === "tambah_karyawan") return "Tambah Karyawan Baru";',
    '  if (k === "edit_karyawan") return "Ubah Data Karyawan";',
    '  if (k === "izin_khusus") return "Izin / Sakit Khusus";',
    '  return kind || "-";',
    '}',
    '',
    'function jsonOut_(obj) {',
    '  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);',
    '}',
    '',
    'function verifyToken_(provided) {',
    '  var expected = PropertiesService.getScriptProperties().getProperty("SYNC_TOKEN") || "";',
    '  if (!expected) return true;',
    '  return String(provided || "") === expected;',
    '}',
    '',
    'function doGet(e) {',
    '  try {',
    '    var token = (e && e.parameter && e.parameter.token) ? e.parameter.token : "";',
    '    if (!verifyToken_(token)) {',
    '      return jsonOut_({ ok: false, error: "Token sinkronisasi tidak valid." });',
    '    }',
    '    var action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action) : "status";',
    '    if (action !== "pull") {',
    '      return jsonOut_({ ok: true, service: "KDKMP_Digital_v9.0", time: new Date().toISOString() });',
    '    }',
    '    var ss = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.create("DB_KDKMP_Digital");',
    '    var data = {};',
    '    ALL_SHEETS.forEach(function (name) {',
    '      var sh = ss.getSheetByName(name);',
    '      if (!sh || sh.getLastRow() < 2) { data[name] = []; return; }',
    '      var vals = sh.getDataRange().getValues();',
    '      var hdr = vals[0];',
    '      data[name] = vals.slice(1).map(function (row) {',
    '        var obj = {};',
    '        for (var i = 0; i < hdr.length; i++) {',
    '          var v = row[i];',
    '          if (v instanceof Date) v = v.toISOString();',
    '          obj[String(hdr[i] || ("col_" + i))] = v;',
    '        }',
    '        return obj;',
    '      });',
    '    });',
    '    return jsonOut_({ ok: true, pulledAt: new Date().toISOString(), data: data });',
    '  } catch (err) {',
    '    return jsonOut_({ ok: false, error: String(err) });',
    '  }',
    '}',
    '',
    'function getFolderCached_(cacheKey, createFn, persistInProps) {',
    '  var cache = CacheService.getScriptCache();',
    '  var props = persistInProps ? PropertiesService.getScriptProperties() : null;',
    '  var id = cache.get(cacheKey) || (props ? props.getProperty(cacheKey) : null);',
    '  if (id) {',
    '    try {',
    '      var f = DriveApp.getFolderById(id);',
    '      if (f && !f.isTrashed()) { cache.put(cacheKey, f.getId(), 21600); return f; }',
    '    } catch (_) {}',
    '  }',
    '  var created = createFn();',
    '  cache.put(cacheKey, created.getId(), 21600);',
    '  if (props) props.setProperty(cacheKey, created.getId());',
    '  return created;',
    '}',
    '',
    'function sanitizeFolderSeg_(name) {',
    '  return String(name || "").replace(/[\\\\:*?"<>|]/g, "_").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 120);',
    '}',
    '',
    'function getSubfolder_(subName, childPath) {',
    '  var clean = String(subName || "arsip").replace(/\\/+$/, "").trim().toLowerCase();',
    '  var safe = ALLOWED_FOLDERS.indexOf(clean) !== -1 ? clean : "arsip";',
    '  var root = getFolderCached_("KDKMP_ROOT_ID", function () {',
    '    var it = DriveApp.getFoldersByName(ROOT_FOLDER_NAME);',
    '    var f = it.hasNext() ? it.next() : DriveApp.createFolder(ROOT_FOLDER_NAME);',
    '    try { f.setDescription(ROOT_FOLDER_DESC); } catch (_) {}',
    '    return f;',
    '  }, true);',
    '  var current = getFolderCached_("KDKMP_SUB_" + safe, function () {',
    '    var it = root.getFoldersByName(safe);',
    '    var f = it.hasNext() ? it.next() : root.createFolder(safe);',
    '    try { if (FOLDER_DESCRIPTIONS_[safe]) f.setDescription(FOLDER_DESCRIPTIONS_[safe]); } catch (_) {}',
    '    return f;',
    '  }, true);',
    '  if (!childPath) return current;',
    '  var parts = String(childPath).split("/").map(sanitizeFolderSeg_).filter(function (s) { return s.length > 0; });',
    '  var accKey = "KDKMP_SUB_" + safe;',
    '  parts.forEach(function (seg) {',
    '    accKey += "_" + seg;',
    '    var parentRef = current;',
    '    current = getFolderCached_(accKey.slice(0, 180), function () {',
    '      var it = parentRef.getFoldersByName(seg);',
    '      return it.hasNext() ? it.next() : parentRef.createFolder(seg);',
    '    }, false);',
    '  });',
    '  return current;',
    '}',
    '',
    'function buildDriveDescription_(meta) {',
    '  if (!meta) return "";',
    '  var lines = [];',
    '  if (meta.kategori) lines.push("Kategori: " + String(meta.kategori).toUpperCase());',
    '  if (meta.sumber) lines.push("Petugas / Sumber: " + String(meta.sumber));',
    '  if (meta.id) lines.push("ID Referensi: " + String(meta.id));',
    '  if (meta.waktu) lines.push("Waktu WIB: " + String(meta.waktu));',
    '  if (meta.shift) lines.push("Shift: " + String(meta.shift));',
    '  if (meta.ringkasan) lines.push("Keterangan: " + String(meta.ringkasan));',
    '  if (meta.lokasi) lines.push("Lokasi / Alamat: " + String(meta.lokasi));',
    '  lines.push("Arsip: KDKMP Digital");',
    '  return lines.join("\\n");',
    '}',
    '',
    'function savePhotoPrivate_(media, meta) {',
    '  if (!media || (!media.base64 && !media.textContent)) return { url: "", name: "", folderUrl: "" };',
    '  var folderName = String(media.folder || "arsip").toLowerCase();',
    '  var folder = getSubfolder_(folderName, media.subfolder || "");',
    '  var name = String(media.fileName || ("file_" + Date.now() + ".dat")).replace(/[\\\\/:*?"<>|]/g, "_");',
    '  var exist = folder.getFilesByName(name);',
    '  var file;',
    '  if (media.textContent) {',
    '    var mimeText = media.mimeType || "text/csv";',
    '    if (exist.hasNext()) {',
    '      file = exist.next();',
    '      if (media.overwrite) {',
    '        try { file.setContent(String(media.textContent)); } catch (_) {}',
    '      }',
    '    } else {',
    '      file = folder.createFile(Utilities.newBlob(String(media.textContent), mimeText, name));',
    '    }',
    '  } else {',
    '    var raw = String(media.base64);',
    '    var b64 = raw.indexOf(",") !== -1 ? raw.split(",").pop() : raw;',
    '    var mime = media.mimeType || "image/jpeg";',
    '    var blob = Utilities.newBlob(Utilities.base64Decode(b64), mime, name);',
    '    if (exist.hasNext()) {',
    '      if (media.overwrite) {',
    '        try { exist.next().setTrashed(true); } catch (_) {}',
    '        file = folder.createFile(blob);',
    '      } else {',
    '        file = exist.next();',
    '      }',
    '    } else {',
    '      file = folder.createFile(blob);',
    '    }',
    '  }',
    '  try {',
    '    var desc = media.description || buildDriveDescription_(meta);',
    '    if (desc) file.setDescription(desc);',
    '  } catch (_) {}',
    '  try { file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); } catch (_) {}',
    '  return { url: file.getUrl(), name: file.getName(), folderUrl: folder.getUrl() };',
    '}',
    '',
    'function getStatusCellStyle_(headerName, rawVal) {',
    '  var s = String(rawVal === null || rawVal === undefined ? "" : rawVal).trim();',
    '  if (!s || s === "-") return null;',
    '  var sl = s.toLowerCase();',
    '  if (headerName === "Selisih_Kas_Rp" || headerName === "Margin_Rp") {',
    '    var num = Number(rawVal);',
    '    if (isFinite(num)) {',
    '      if (headerName === "Selisih_Kas_Rp") {',
    '        return num === 0 ? { bg: "#DCFCE7", fg: "#166534", bold: true } : { bg: "#FEE2E2", fg: "#991B1B", bold: true };',
    '      }',
    '      if (num < 0) return { bg: "#FEE2E2", fg: "#991B1B", bold: true };',
    '      if (num > 0) return { bg: "#DCFCE7", fg: "#166534", bold: false };',
    '    }',
    '    return null;',
    '  }',
    '  if (headerName === "Jenis_Penutupan") {',
    '    if (sl.indexOf("pagi") !== -1 || sl.indexOf("manual") !== -1) return { bg: "#E0F2FE", fg: "#075985", bold: true };',
    '    return { bg: "#DCFCE7", fg: "#166534", bold: true };',
    '  }',
    '  if (headerName === "Status_Selisih") {',
    '    if (sl.indexOf("sesuai") !== -1) return { bg: "#DCFCE7", fg: "#166534", bold: true };',
    '    if (sl.indexOf("manual") !== -1) return { bg: "#E0F2FE", fg: "#075985", bold: true };',
    '    return { bg: "#FEE2E2", fg: "#991B1B", bold: true };',
    '  }',
    '  if (headerName === "Status_Stok") {',
    '    if (sl === "aman") return { bg: "#DCFCE7", fg: "#166534", bold: true };',
    '    if (sl.indexOf("menipis") !== -1) return { bg: "#FEF3C7", fg: "#92400E", bold: true };',
    '    if (sl.indexOf("habis") !== -1) return { bg: "#FEE2E2", fg: "#991B1B", bold: true };',
    '  }',
    '  if (/^(Status_Aktif|Status|Status_Approval|Kondisi|Hasil_Cek_Unit|Jenis_Absensi|Mode|Jenis_Mutasi|Buku_Kas|Kategori)$/i.test(headerName)) {',
    '    if (/^(aktif|baik|siap operasional|disetujui|lunas|synced|masuk|hadir|aman|ok|selesai)$/i.test(sl)) return { bg: "#DCFCE7", fg: "#166534", bold: true };',
    '    if (/^(menunggu admin|menunggu|revisi|perlu perhatian|cek kendaraan|izin|sakit|pending|perawatan|kredit)$/i.test(sl)) return { bg: "#FEF3C7", fg: "#92400E", bold: true };',
    '    if (/^(non-aktif|ditolak|rusak|buruk|terlambat|pulang|keluar|batal)$/i.test(sl)) return { bg: "#FEE2E2", fg: "#991B1B", bold: true };',
    '    if (/^(subsidi|serah terima)$/i.test(sl)) return { bg: "#E0F2FE", fg: "#075985", bold: true };',
    '  }',
    '  return null;',
    '}',
    '',
    'function styleSheetNeat_(sh, headers) {',
    '  try {',
    '    var theme = getSheetTheme_(sh.getName());',
    '    try { sh.setTabColor(theme.tab); } catch (_) {}',
    '    sh.setFrozenRows(1);',
    '    var lastCol = headers.length;',
    '    var lastRow = sh.getLastRow();',
    '    var hdrRange = sh.getRange(1, 1, 1, lastCol);',
    '    hdrRange.setBackground(theme.header).setFontColor("#FFFFFF").setFontWeight("bold").setFontSize(10).setVerticalAlignment("middle").setHorizontalAlignment("left").setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP);',
    '    sh.setRowHeight(1, 34);',
    '    for (var hc = 0; hc < lastCol; hc++) {',
    '      var noteTxt = HEADER_NOTES_[String(headers[hc] || "")];',
    '      if (noteTxt) { try { sh.getRange(1, hc + 1).setNote(noteTxt); } catch (_) {} }',
    '    }',
    '    if (lastRow >= 2) {',
    '      var dataRange = sh.getRange(2, 1, lastRow - 1, lastCol);',
    '      var dataVals = dataRange.getValues();',
    '      dataRange.setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP).setVerticalAlignment("middle").setFontSize(9.5).setFontColor("#1E293B").setFontWeight("normal");',
    '      var bgs = [];',
    '      var fgs = [];',
    '      var fws = [];',
    '      for (var r = 0; r < lastRow - 1; r++) {',
    '        var rowBg = r % 2 === 1 ? theme.stripe : "#FFFFFF";',
    '        var bgRow = [];',
    '        var fgRow = [];',
    '        var fwRow = [];',
    '        for (var c0 = 0; c0 < lastCol; c0++) {',
    '          var st = getStatusCellStyle_(String(headers[c0] || ""), dataVals[r][c0]);',
    '          if (st) {',
    '            bgRow.push(st.bg);',
    '            fgRow.push(st.fg);',
    '            fwRow.push(st.bold ? "bold" : "normal");',
    '          } else {',
    '            bgRow.push(rowBg);',
    '            fgRow.push("#1E293B");',
    '            fwRow.push("normal");',
    '          }',
    '        }',
    '        bgs.push(bgRow);',
    '        fgs.push(fgRow);',
    '        fws.push(fwRow);',
    '      }',
    '      dataRange.setBackgrounds(bgs);',
    '      dataRange.setFontColors(fgs);',
    '      dataRange.setFontWeights(fws);',
    '      dataRange.setBorder(true, true, true, true, true, true, "#CBD5E1", SpreadsheetApp.BorderStyle.SOLID);',
    '      try {',
    '        var existingFilter = sh.getFilter();',
    '        if (existingFilter) existingFilter.remove();',
    '        sh.getRange(1, 1, lastRow, lastCol).createFilter();',
    '      } catch (_) {}',
    '    }',
    '    for (var c = 1; c <= lastCol; c++) {',
    '      var hName = String(headers[c - 1] || "");',
    '      if (lastRow >= 2) {',
    '        if (/(_Rp|Modal_Awal|Tunai|NonTunai|Fisik|Selisih|Nominal|Pokok|Wajib|Sukarela|Nilai_Stok|Biaya|Odometer_KM|Jarak_Tempuh_KM|Jumlah_Transaksi|Jumlah_Item|Qty|Jumlah|Stok_Tersedia|In_Transit|Min_Stok|Durasi_Uji_Mesin_Detik|Jumlah_Foto_Terlampir|Margin_Rp)$/i.test(hName)) {',
    '          sh.getRange(2, c, lastRow - 1, 1).setNumberFormat("#,##0").setHorizontalAlignment("right");',
    '        } else if (/(Efisiensi_Km_L|Liter_BBM|Margin_Persen)/i.test(hName)) {',
    '          sh.getRange(2, c, lastRow - 1, 1).setNumberFormat("#,##0.00").setHorizontalAlignment("right");',
    '        }',
    '      }',
    '      if (hName === "Detail_JSON" || hName === "KPI_JSON") {',
    '        sh.setColumnWidth(c, 130);',
    '      } else if (/^(Catatan|Catatan_Penting|Alasan_Selisih|Alamat|Alamat_Lengkap|Ringkasan|Detail|Keterangan|Isi_Pesan_Ringkas|Daftar_Item)$/i.test(hName)) {',
    '        if (lastRow <= 120) {',
    '          sh.autoResizeColumn(c);',
    '          var cw = sh.getColumnWidth(c);',
    '          if (cw < 180) sh.setColumnWidth(c, 180);',
    '          if (cw > 340) sh.setColumnWidth(c, 340);',
    '        } else if (sh.getColumnWidth(c) < 180) {',
    '          sh.setColumnWidth(c, 260);',
    '        }',
    '      } else {',
    '        if (lastRow <= 120) {',
    '          sh.autoResizeColumn(c);',
    '          var w = sh.getColumnWidth(c);',
    '          if (w < 110) sh.setColumnWidth(c, 110);',
    '          if (w > 280) sh.setColumnWidth(c, 280);',
    '        } else if (sh.getColumnWidth(c) < 110) {',
    '          sh.setColumnWidth(c, 145);',
    '        }',
    '      }',
    '    }',
    '  } catch (_) {}',
    '}',
    '',
    'function colIndexToLetter_(idx1) {',
    '  var n = idx1;',
    '  var s = "";',
    '  while (n > 0) {',
    '    var m = (n - 1) % 26;',
    '    s = String.fromCharCode(65 + m) + s;',
    '    n = Math.floor((n - 1) / 26);',
    '  }',
    '  return s;',
    '}',
    '',
    'function colLetterByHeader_(ss, sheetName, headerName, fallbackLetter) {',
    '  var target = ss.getSheetByName(sheetName);',
    '  if (!target || target.getLastColumn() < 1) return fallbackLetter || "";',
    '  var hdr = target.getRange(1, 1, 1, target.getLastColumn()).getValues()[0];',
    '  for (var i = 0; i < hdr.length; i++) {',
    '    if (String(hdr[i] || "").trim() === headerName) return colIndexToLetter_(i + 1);',
    '  }',
    '  return fallbackLetter || "";',
    '}',
    '',
    'function refreshGuideSheet_(ss) {',
    '  try {',
    '    var sh = ss.getSheetByName("Panduan_Sheet_dan_Drive");',
    '    var isNew = false;',
    '    if (!sh) {',
    '      sh = ss.insertSheet("Panduan_Sheet_dan_Drive", Math.min(1, ss.getSheets().length));',
    '      isNew = true;',
    '    }',
    '    sh.clearContents();',
    '    var rows = [',
    '      ["KELOMPOK WARNA", "NAMA SHEET / FOLDER DRIVE", "FUNGSI & PENJELASAN", "POLA NAMA FILE / ATURAN TERBARU"],',
    '      ["RINGKASAN (Hitam-Abu)", "Ringkasan_Eksekutif", "Dashboard angka otomatis (omzet, subsidi, simpanan, stok, armada, shift, absensi)", "Rumus dinamis otomatis — tidak perlu diedit manual"],',
    '      ["PENJUALAN & KAS (Hijau)", "POS", "Semua transaksi kasir (Tunai, QRIS, Transfer) & kode referensi bukti", "Foto: pos/YYYY-MM/YYYY-MM-DD/Tgl_Jam_Metode_Kasir_Nominal_ID.jpg"],',
    '      ["PENJUALAN & KAS (Hijau)", "Open_Shift", "Catatan buka shift modal awal kasir & Driver termasuk Nama_Shift", "Foto: shift/YYYY-MM/YYYY-MM-DD_OPEN_Shift_Petugas/"],',
    '      ["PENJUALAN & KAS (Hijau)", "Tutup_Shift", "Memisahkan Serah Terima Shift Pagi (Manual) vs Close Shift 17:00 WIB (Lengkap)", "Shift Pagi: tanpa foto. Shift Siang/17:00: shift/YYYY-MM/YYYY-MM-DD_CLOSE_Shift_Petugas/"],',
    '      ["PENJUALAN & KAS (Hijau)", "Buku_Kas", "Arus kas masuk/keluar Retail, Simpin, dan Subsidi", "Otomatis tersinkron dari transaksi & pencatatan kas"],',
    '      ["SUBSIDI (Hijau Tosca)", "Subsidi & Master_Penerima_Subsidi", "Penyaluran LPG/Beras SPHP & indeks NIK/No KK unik penerima", "Foto KTP/KK: subsidi/Nama_NIK_KK/"],',
    '      ["SIMPAN PINJAM (Ungu)", "Simpan_Pinjam & Pinjaman_Anggota", "Saldo simpanan anggota (Pokok, Wajib, Sukarela) & sisa tagihan pinjaman", "Otomatis hitung Total Simpanan & Sisa Tagihan"],',
    '      ["GUDANG & STOK (Oranye)", "Stok_Barang_Gudang & Gudang", "Harga Beli, Harga Jual, Margin_Rp, Margin_Persen, Status_Stok & mutasi barang", "Ubah harga khusus Admin/Manager — otomatis sinkron ke POS"],',
    '      ["ARMADA & SARPRAS (Biru)", "Armada_Kendaraan, Kendaraan & Sarpras", "Data unit, konsumsi BBM, servis berkala, uji mesin & foto aset GPS", "Foto: kendaraan/Nopol_Nama/YYYY-MM_Jenis/ & sarpras/Kategori_Lokasi/"],',
    '      ["SDM & AKSES (Merah)", "Daftar_Karyawan & Jadwal_Karyawan", "Biodata lengkap, pola kerja, dokumen KTP/KK/Wajah & rotasi shift", "Foto: karyawan/Nama_ID/ & CSV: jadwal/YYYY-MM/"],',
    '      ["SDM & AKSES (Merah)", "Absensi & Login_Log", "Absensi Masuk/Pulang/Izin GPS (semua posisi termasuk Driver) & log portal", "Foto: absensi/YYYY-MM/YYYY-MM-DD_Jenis/ & login/YYYY-MM/YYYY-MM-DD/"],',
    '      ["SDM & AKSES (Merah)", "Request_Admin", "Antrean persetujuan Admin (revisi absen, ubah jadwal, Keluarkan Akun)", "Tombol Minta Admin Keluarkan Akun otomatis masuk sini"],',
    '      ["ARSIP & AUDIT (Abu-abu)", "Arsip_Laporan, Log_Aktivitas_Shift, Audit_Logs, Log_Terpadu", "Arsip ekspor mingguan/bulanan/tahunan & jejak seluruh aktivitas pengguna", "Mencatat Ubah Harga, Serah Terima Pagi, Close Shift, dll."],',
    '      ["LEGENDA WARNA STATUS", "HIJAU (#DCFCE7)", "Aman / Aktif / Baik / Sesuai (Rp0) / Disetujui / Close Shift 17:00 Lengkap", "Tidak ada kendala"],',
    '      ["LEGENDA WARNA STATUS", "BIRU (#E0F2FE)", "Serah Terima Shift Pagi (Manual · Tanpa Upload Foto)", "Data siap dicek Shift Siang di hari yang sama"],',
    '      ["LEGENDA WARNA STATUS", "KUNING (#FEF3C7)", "Menunggu Admin / Stok Menipis / Revisi / Izin / Sakit / Perlu Perhatian", "Segera ditinjau"],',
    '      ["LEGENDA WARNA STATUS", "MERAH (#FEE2E2)", "Selisih Kas != 0 / Margin Minus / Stok Habis / Non-Aktif / Rusak / Ditolak", "Prioritas pengecekan Admin/Manager"]',
    '    ];',
    '    sh.getRange(1, 1, rows.length, 4).setValues(rows);',
    '    styleSheetNeat_(sh, rows[0]);',
    '    var rowBgs = [',
    '      "#F1F5F9", "#ECFDF5", "#ECFDF5", "#ECFDF5", "#ECFDF5", "#F0FDFA", "#EEF2FF",',
    '      "#FFFBEB", "#EFF6FF", "#FEF2F2", "#FEF2F2", "#FEF2F2", "#F8FAFC",',
    '      "#DCFCE7", "#E0F2FE", "#FEF3C7", "#FEE2E2"',
    '    ];',
    '    for (var i = 0; i < rowBgs.length; i++) {',
    '      sh.getRange(i + 2, 1, 1, 4).setBackground(rowBgs[i]);',
    '    }',
    '    sh.setColumnWidth(1, 210);',
    '    sh.setColumnWidth(2, 265);',
    '    sh.setColumnWidth(3, 390);',
    '    sh.setColumnWidth(4, 380);',
    '    if (isNew) { ss.setActiveSheet(sh); ss.moveActiveSheet(2); }',
    '  } catch (_) {}',
    '}',
    '',
    'function refreshExecutiveSummary_(ss) {',
    '  try {',
    '    var sh = ss.getSheetByName("Ringkasan_Eksekutif");',
    '    var isNew = false;',
    '    if (!sh) {',
    '      sh = ss.insertSheet("Ringkasan_Eksekutif", 0);',
    '      isNew = true;',
    '    }',
    '    sh.clearContents();',
    '    var hasSheet = function (n) { return Boolean(ss.getSheetByName(n)); };',
    '    var fSumH = function (sheetName, headerName, fallbackCol) {',
    '      var col = colLetterByHeader_(ss, sheetName, headerName, fallbackCol);',
    '      return hasSheet(sheetName) && col ? "=IFERROR(SUM(" + sheetName + "!" + col + "2:" + col + "), 0)" : 0;',
    '    };',
    '    var fCount = function (sheetName) {',
    '      return hasSheet(sheetName) ? "=IFERROR(COUNTA(" + sheetName + "!A2:A), 0)" : 0;',
    '    };',
    '    var fSumIfH = function (sheetName, critHeader, critFallback, critVal, sumHeader, sumFallback) {',
    '      var cCol = colLetterByHeader_(ss, sheetName, critHeader, critFallback);',
    '      var sCol = colLetterByHeader_(ss, sheetName, sumHeader, sumFallback);',
    '      return hasSheet(sheetName) && cCol && sCol ? "=IFERROR(SUMIF(" + sheetName + "!" + cCol + "2:" + cCol + ", \\"" + critVal + "\\", " + sheetName + "!" + sCol + "2:" + sCol + "), 0)" : 0;',
    '    };',
    '    var fCountIfH = function (sheetName, critHeader, critFallback, critVal) {',
    '      var cCol = colLetterByHeader_(ss, sheetName, critHeader, critFallback);',
    '      return hasSheet(sheetName) && cCol ? "=IFERROR(COUNTIF(" + sheetName + "!" + cCol + "2:" + cCol + ", \\"" + critVal + "\\"), 0)" : 0;',
    '    };',
    '    var rows = [',
    '      ["KATEGORI MODUL", "INDIKATOR KINERJA PUSAT (KPI)", "NILAI TERHITUNG", "SATUAN", "SUMBER SHEET / KETERANGAN"],',
    '      ["IDENTITAS CABANG", "KDKMP Digital — Sinkronisasi Terakhir", new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" }), "WIB", "Skrip v9.0 · Drive & Spreadsheet Terstruktur"],',
    '      ["PENJUALAN POS", "Jumlah Transaksi POS Tercatat", fCount("POS"), "Transaksi", "Sheet POS (Kolom ID)"],',
    '      ["PENJUALAN POS", "Total Omzet Penjualan POS", fSumH("POS", "Total_Belanja_Rp", "I"), "Rp", "Sheet POS (Total_Belanja_Rp)"],',
    '      ["PENJUALAN POS", "Omzet POS Tunai", fSumIfH("POS", "Metode_Bayar", "F", "Tunai", "Total_Belanja_Rp", "I"), "Rp", "Sheet POS (Metode_Bayar = Tunai)"],',
    '      ["PENJUALAN POS", "Omzet POS Non-Tunai (QRIS & Transfer)", "=IFERROR(C4-C5, 0)", "Rp", "Selisih Total Omzet - Tunai"],',
    '      ["TUTUP SHIFT", "Serah Terima Shift Pagi (Manual · Tanpa Foto)", fCountIfH("Tutup_Shift", "Jenis_Penutupan", "", "Serah Terima Pagi (Manual)"), "Shift", "Sheet Tutup_Shift (Jenis_Penutupan)"],',
    '      ["TUTUP SHIFT", "Close Shift Lengkap (Pulang 17:00 WIB)", fCountIfH("Tutup_Shift", "Jenis_Penutupan", "", "Close Shift 17:00 (Lengkap)"), "Shift", "Sheet Tutup_Shift (Jenis_Penutupan)"],',
    '      ["TUTUP SHIFT", "Akumulasi Omset Kasir Versi Struk", fSumH("Tutup_Shift", "Omset_Struk_Rp", "R"), "Rp", "Sheet Tutup_Shift (Omset_Struk_Rp)"],',
    '      ["PROGRAM SUBSIDI", "Jumlah Penyaluran Subsidi", fCount("Subsidi"), "Transaksi", "Sheet Subsidi (LPG / Beras SPHP)"],',
    '      ["PROGRAM SUBSIDI", "Total Unit Barang Subsidi Disalurkan", fSumH("Subsidi", "Qty", "K"), "Unit", "Sheet Subsidi (Qty)"],',
    '      ["PROGRAM SUBSIDI", "Total Nilai Penyaluran Subsidi", fSumH("Subsidi", "Total_Rp", "L"), "Rp", "Sheet Subsidi (Total_Rp)"],',
    '      ["PROGRAM SUBSIDI", "Jumlah Penerima Manfaat Subsidi Unik (KK/NIK)", fCount("Master_Penerima_Subsidi"), "KK/Orang", "Sheet Master_Penerima_Subsidi"],',
    '      ["SIMPAN PINJAM", "Jumlah Anggota Koperasi Terdaftar", fCount("Simpan_Pinjam"), "Anggota", "Sheet Simpan_Pinjam"],',
    '      ["SIMPAN PINJAM", "Total Saldo Simpanan Anggota (Pokok+Wajib+Sukarela)", fSumH("Simpan_Pinjam", "Total_Simpanan_Rp", "J"), "Rp", "Sheet Simpan_Pinjam (Total_Simpanan_Rp)"],',
    '      ["SIMPAN PINJAM", "Jumlah Rekening Pinjaman Aktif", fCountIfH("Pinjaman_Anggota", "Status", "H", "Aktif"), "Rekening", "Sheet Pinjaman_Anggota (Status = Aktif)"],',
    '      ["SIMPAN PINJAM", "Sisa Tagihan Pinjaman Berjalan", fSumH("Pinjaman_Anggota", "Sisa_Tagihan_Rp", "F"), "Rp", "Sheet Pinjaman_Anggota (Sisa_Tagihan_Rp)"],',
    '      ["GUDANG STOK", "Jumlah SKU Produk Gudang", fCount("Stok_Barang_Gudang"), "SKU", "Sheet Stok_Barang_Gudang"],',
    '      ["GUDANG STOK", "SKU Stok Menipis", fCountIfH("Stok_Barang_Gudang", "Status_Stok", "", "Stok Menipis"), "SKU", "Stok <= Batas Minimum"],',
    '      ["GUDANG STOK", "SKU Stok Habis", fCountIfH("Stok_Barang_Gudang", "Status_Stok", "", "Habis"), "SKU", "Stok = 0"],',
    '      ["GUDANG STOK", "Total Nilai Valuasi Stok Gudang (Harga Beli)", fSumH("Stok_Barang_Gudang", "Nilai_Stok_Rp", "M"), "Rp", "Sheet Stok_Barang_Gudang (Nilai_Stok_Rp)"],',
    '      ["GUDANG STOK", "Jumlah Dokumen Terima Barang (STB/Faktur)", fCount("Terima_Barang_STB"), "Dokumen", "Sheet Terima_Barang_STB"],',
    '      ["ARMADA & BBM", "Jumlah Unit Kendaraan Operasional", fCount("Armada_Kendaraan"), "Unit", "Sheet Armada_Kendaraan"],',
    '      ["ARMADA & BBM", "Total Konsumsi Bahan Bakar (BBM)", fSumH("Kendaraan", "Liter_BBM", "M"), "Liter", "Sheet Kendaraan (Liter_BBM)"],',
    '      ["ARMADA & SERVIS", "Total Biaya BBM, Servis & Operasional Armada", fSumH("Kendaraan", "Biaya_Rp", "Y"), "Rp", "Sheet Kendaraan (Biaya_Rp)"],',
    '      ["ARMADA & SERVIS", "Jumlah Catatan Riwayat Servis Berkala", fCountIfH("Kendaraan", "Jenis_Log", "G", "Perawatan"), "Kali Servis", "Sheet Kendaraan (Jenis_Log = Perawatan)"],',
    '      ["ARMADA & CEK", "Jumlah Inspeksi Cek Unit & Uji Mesin", fCountIfH("Kendaraan", "Jenis_Log", "G", "Cek Kendaraan"), "Inspeksi", "Sheet Kendaraan (Jenis_Log = Cek Kendaraan)"],',
    '      ["SDM & ABSENSI", "Jumlah Karyawan Aktif", fCountIfH("Daftar_Karyawan", "Status_Aktif", "F", "Aktif"), "Karyawan", "Sheet Daftar_Karyawan (Status_Aktif = Aktif)"],',
    '      ["SDM & ABSENSI", "Total Catatan Absensi GPS (termasuk Driver)", fCount("Absensi"), "Log", "Sheet Absensi"],',
    '      ["SDM & AKSES", "Permintaan Admin Menunggu (termasuk Keluarkan Akun)", fCountIfH("Request_Admin", "Status_Approval", "L", "Menunggu Admin"), "Request", "Sheet Request_Admin (Status_Approval)"],',
    '      ["SARPRAS", "Jumlah Aset Sarana & Prasarana", fCount("Sarpras"), "Aset", "Sheet Sarpras"]',
    '    ];',
    '    sh.getRange(1, 1, rows.length, 5).setValues(rows);',
    '    styleSheetNeat_(sh, rows[0]);',
    '    sh.getRange(2, 3, rows.length - 1, 1).setNumberFormat("#,##0").setFontWeight("bold").setHorizontalAlignment("right");',
    '    sh.getRange(2, 3, 1, 1).setNumberFormat("@").setHorizontalAlignment("left");',
    '    var kpiTint = {',
    '      "IDENTITAS CABANG": "#E2E8F0",',
    '      "PENJUALAN POS": "#ECFDF5",',
    '      "TUTUP SHIFT": "#E0F2FE",',
    '      "PROGRAM SUBSIDI": "#F0FDFA",',
    '      "SIMPAN PINJAM": "#EEF2FF",',
    '      "GUDANG STOK": "#FFFBEB",',
    '      "ARMADA & BBM": "#EFF6FF",',
    '      "ARMADA & SERVIS": "#EFF6FF",',
    '      "ARMADA & CEK": "#EFF6FF",',
    '      "SDM & ABSENSI": "#FEF2F2",',
    '      "SDM & AKSES": "#FEE2E2",',
    '      "SARPRAS": "#EFF6FF"',
    '    };',
    '    for (var kr = 1; kr < rows.length; kr++) {',
    '      var cat = String(rows[kr][0] || "");',
    '      if (kpiTint[cat]) {',
    '        sh.getRange(kr + 1, 1, 1, 5).setBackground(kpiTint[cat]);',
    '      }',
    '    }',
    '    sh.setColumnWidth(1, 175);',
    '    sh.setColumnWidth(2, 360);',
    '    sh.setColumnWidth(3, 155);',
    '    sh.setColumnWidth(4, 100);',
    '    sh.setColumnWidth(5, 340);',
    '    if (isNew) { ss.setActiveSheet(sh); ss.moveActiveSheet(1); }',
    '    refreshGuideSheet_(ss);',
    '  } catch (_) {}',
    '}',
    '',
    'var activeDirtySheets_ = null;',
    'function upsertRows_(ss, sheetName, headers, rows, keyCol) {',
    '  if (!rows || !rows.length) return;',
    '  var sh = ss.getSheetByName(sheetName) || ss.insertSheet(sheetName);',
    '  var activeHeaders = headers;',
    '  if (sh.getLastRow() === 0) {',
    '    sh.appendRow(headers);',
    '  } else {',
    '    var curHdr = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (v) { return String(v || ""); });',
    '    if (curHdr.length === headers.length && curHdr.join("|") === headers.join("|")) {',
    '      activeHeaders = headers;',
    '    } else if (curHdr.length > 0 && curHdr[0]) {',
    '      activeHeaders = curHdr.slice();',
    '      var added = [];',
    '      headers.forEach(function (h) { if (activeHeaders.indexOf(h) === -1) { activeHeaders.push(h); added.push(h); } });',
    '      if (added.length) {',
    '        sh.getRange(1, curHdr.length + 1, 1, added.length).setValues([added]);',
    '      }',
    '    }',
    '  }',
    '  var keyIdx = activeHeaders.indexOf(keyCol);',
    '  var rowMap = {};',
    '  if (keyIdx >= 0 && sh.getLastRow() >= 2) {',
    '    var colVals = sh.getRange(2, keyIdx + 1, sh.getLastRow() - 1, 1).getValues();',
    '    for (var i = 0; i < colVals.length; i++) {',
    '      if (colVals[i][0]) rowMap[String(colVals[i][0])] = i + 2;',
    '    }',
    '  }',
    '  rows.forEach(function (obj) {',
    '    var k = keyCol ? String(obj[keyCol] || "") : "";',
    '    if (k && rowMap[k]) {',
    '      var existingRow = sh.getRange(rowMap[k], 1, 1, activeHeaders.length).getValues()[0];',
    '      var merged = activeHeaders.map(function (h, idx) { return obj[h] !== undefined ? obj[h] : existingRow[idx]; });',
    '      sh.getRange(rowMap[k], 1, 1, activeHeaders.length).setValues([merged]);',
    '    } else {',
    '      var arr = activeHeaders.map(function (h) { return obj[h] !== undefined ? obj[h] : ""; });',
    '      sh.appendRow(arr);',
    '      if (k) rowMap[k] = sh.getLastRow();',
    '    }',
    '  });',
    '  if (activeDirtySheets_) {',
    '    activeDirtySheets_[sheetName] = activeHeaders;',
    '  } else {',
    '    styleSheetNeat_(sh, activeHeaders);',
    '  }',
    '}',
    '',
    'function updateEmployeeDocLink_(ss, empId, colName, url) {',
    '  if (!empId || !colName || !url) return;',
    '  var sh = ss.getSheetByName("Daftar_Karyawan");',
    '  if (!sh || sh.getLastRow() < 2) return;',
    '  var hdr = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (v) { return String(v || ""); });',
    '  var keyIdx = hdr.indexOf("ID");',
    '  var targetIdx = hdr.indexOf(colName);',
    '  if (keyIdx < 0) return;',
    '  if (targetIdx < 0) {',
    '    targetIdx = hdr.length;',
    '    sh.getRange(1, targetIdx + 1).setValue(colName);',
    '    hdr.push(colName);',
    '  }',
    '  var ids = sh.getRange(2, keyIdx + 1, sh.getLastRow() - 1, 1).getValues();',
    '  for (var i = 0; i < ids.length; i++) {',
    '    if (String(ids[i][0]) === String(empId)) {',
    '      sh.getRange(i + 2, targetIdx + 1).setValue(url);',
    '      return;',
    '    }',
    '  }',
    '}',
    '',
    'function updateSheetCellByKey_(ss, sheetName, keyCol, keyVal, colName, val) {',
    '  if (!keyVal || !colName || !val) return;',
    '  var sh = ss.getSheetByName(sheetName);',
    '  if (!sh || sh.getLastRow() < 2) return;',
    '  var hdr = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (v) { return String(v || ""); });',
    '  var keyIdx = hdr.indexOf(keyCol);',
    '  var targetIdx = hdr.indexOf(colName);',
    '  if (keyIdx < 0) return;',
    '  if (targetIdx < 0) {',
    '    targetIdx = hdr.length;',
    '    sh.getRange(1, targetIdx + 1).setValue(colName);',
    '    hdr.push(colName);',
    '  }',
    '  var cleanKey = String(keyVal).replace(/^\\x27/, "");',
    '  var vals = sh.getRange(2, keyIdx + 1, sh.getLastRow() - 1, 1).getValues();',
    '  for (var i = 0; i < vals.length; i++) {',
    '    if (String(vals[i][0]).replace(/^\\x27/, "") === cleanKey) {',
    '      sh.getRange(i + 2, targetIdx + 1).setValue(val);',
    '    }',
    '  }',
    '}',
    '',
    'function mapDetailSheet_(kat) {',
    '  var k = String(kat || "").toLowerCase();',
    '  if (k === "login") return "Login_Log";',
    '  if (k === "karyawan") return "Daftar_Karyawan";',
    '  if (k === "jadwal") return "Jadwal_Karyawan";',
    '  if (k === "absensi") return "Absensi";',
    '  if (k === "request_admin") return "Request_Admin";',
    '  if (k === "pos") return "POS";',
    '  if (k === "simpin") return "Simpan_Pinjam";',
    '  if (k === "pinjaman") return "Pinjaman_Anggota";',
    '  if (k === "subsidi") return "Subsidi";',
    '  if (k === "produk") return "Stok_Barang_Gudang";',
    '  if (k === "gudang") return "Gudang";',
    '  if (k === "terima_barang") return "Terima_Barang_STB";',
    '  if (k === "sarpras") return "Sarpras";',
    '  if (k === "armada") return "Armada_Kendaraan";',
    '  if (k === "kendaraan") return "Kendaraan";',
    '  if (k === "kas") return "Buku_Kas";',
    '  if (k === "open_shift") return "Open_Shift";',
    '  if (k === "shift") return "Tutup_Shift";',
    '  if (k === "audit") return "Audit_Logs";',
    '  return "";',
    '}',
    '',
    'function doPost(e) {',
    '  var lock = LockService.getScriptLock();',
    '  lock.waitLock(25000);',
    '  try {',
    '    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";',
    '    var d = JSON.parse(raw);',
    '    if (!verifyToken_(d.syncToken)) {',
    '      return jsonOut_({ ok: false, error: "Token sinkronisasi tidak valid." });',
    '    }',
    '    var ss = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.create("DB_KDKMP_Digital");',
    '    var items = Array.isArray(d.items) ? d.items : [];',
    '    var logRows = [];',
    '    var shiftActivityRows = [];',
    '    activeDirtySheets_ = {};',
    '    items.forEach(function (it) {',
    '      var mUrl = it.linkMedia || "";',
    '      var mName = it.namaFile || "-";',
    '      var mFolderUrl = "";',
    '      if (it.media && (it.media.base64 || it.media.textContent)) {',
    '        var metaDet = it.detail || {};',
    '        var saved = savePhotoPrivate_(it.media, {',
    '          kategori: it.kategori || "umum",',
    '          sumber: it.sumber || "",',
    '          id: it.id || "",',
    '          waktu: metaDet.timestampText || metaDet.photoTimestamp || metaDet.dateText || it.tanggal || "",',
    '          shift: metaDet.shiftName || metaDet.shift || "",',
    '          ringkasan: it.ringkasan || "",',
    '          lokasi: metaDet.alamat || metaDet.location || ""',
    '        });',
    '        if (saved.url) mUrl = saved.url;',
    '        if (saved.name) mName = saved.name;',
    '        if (saved.folderUrl) mFolderUrl = saved.folderUrl;',
    '      }',
    '      var id = String(it.id || ("TRX-" + Date.now()));',
    '      var tgl = String(it.tanggal || new Date().toISOString());',
    '      var dateOnly = String(it.tanggalPendek || tgl.slice(0, 10));',
    '      var monthOnly = dateOnly.slice(0, 7);',
    '      var kat = String(it.kategori || "umum").toLowerCase();',
    '      var det = it.detail || {};',
    '      var sheet = mapDetailSheet_(kat);',
    '      if (kat === "karyawan_doc" && det.employeeId && mUrl) {',
    '        var docCol = det.docKind === "KTP" ? "Link_Foto_KTP" : det.docKind === "KK" ? "Link_Foto_KK" : det.docKind === "FOTO_WAJAH" ? "Link_Foto_Wajah" : "";',
    '        if (docCol) updateEmployeeDocLink_(ss, det.employeeId, docCol, mUrl);',
    '        if (det.folderSub) {',
    '          try { var empDocF = getSubfolder_("karyawan", det.folderSub); updateEmployeeDocLink_(ss, det.employeeId, "Folder_Drive", empDocF.getUrl()); } catch (_) {}',
    '        }',
    '      } else if (kat === "subsidi_doc" && mUrl) {',
    '        var sDocCol = det.docKind === "KTP" ? "Link_Foto_KTP" : det.docKind === "KK" ? "Link_Foto_KK" : "";',
    '        var sFolderUrl = mFolderUrl || "";',
    '        if (!sFolderUrl && det.folderSub) {',
    '          try { sFolderUrl = getSubfolder_("subsidi", det.folderSub).getUrl(); } catch (_) {}',
    '        }',
    '        if (det.txId && sDocCol) updateSheetCellByKey_(ss, "Subsidi", "ID", det.txId, sDocCol, mUrl);',
    '        if (det.txId && sFolderUrl) updateSheetCellByKey_(ss, "Subsidi", "ID", det.txId, "Folder_Drive", sFolderUrl);',
    '        if (det.nik) {',
    '          var nikStr = "\\x27" + String(det.nik).replace(/^\\x27/, "");',
    '          var masterHeaders = ["NIK", "No_KK", "Nama_Penerima", "Alamat", "Link_Foto_KTP", "Link_Foto_KK", "Folder_Drive", "Terakhir_Transaksi"];',
    '          var masterPatch = { NIK: nikStr };',
    '          if (det.kk) masterPatch.No_KK = "\\x27" + String(det.kk).replace(/^\\x27/, "");',
    '          if (det.name) masterPatch.Nama_Penerima = det.name;',
    '          if (det.address) masterPatch.Alamat = det.address;',
    '          if (sDocCol) masterPatch[sDocCol] = mUrl;',
    '          if (sFolderUrl) masterPatch.Folder_Drive = sFolderUrl;',
    '          masterPatch.Terakhir_Transaksi = tgl;',
    '          upsertRows_(ss, "Master_Penerima_Subsidi", masterHeaders, [masterPatch], "NIK");',
    '        }',
    '      } else if (sheet === "POS") {',
    '        var posHeaders = ["ID", "Tanggal", "Bulan", "Waktu_WIB", "Kasir", "Metode_Bayar", "Daftar_Item", "Jumlah_Item", "Total_Belanja_Rp", "Nominal_Bayar_Rp", "Kembalian_Rp", "Nominal_Transfer_Rp", "Kode_Transaksi_Bukti", "Bank_Aplikasi", "Waktu_Bukti", "Pengirim_Bukti", "Catatan_Bukti", "Nama_File", "Folder_Drive", "Link_Media", "Detail_JSON"];',
    '        var posItemsText = Array.isArray(det.items) ? det.items.map(function (x) { return (x.name || "-") + " x" + (x.qty || 0); }).join("; ") : "-";',
    '        var posQtySum = Array.isArray(det.items) ? det.items.reduce(function (s, x) { return s + Number(x.qty || 0); }, 0) : 0;',
    '        upsertRows_(ss, sheet, posHeaders, [{',
    '          ID: id,',
    '          Tanggal: dateOnly,',
    '          Bulan: monthOnly,',
    '          Waktu_WIB: det.dateText || tgl,',
    '          Kasir: det.cashier || it.sumber || "Kasir",',
    '          Metode_Bayar: det.method || "Tunai",',
    '          Daftar_Item: posItemsText || "-",',
    '          Jumlah_Item: posQtySum,',
    '          Total_Belanja_Rp: Number(det.total || 0),',
    '          Nominal_Bayar_Rp: Number(det.paid || det.total || 0),',
    '          Kembalian_Rp: Number(det.change || 0),',
    '          Nominal_Transfer_Rp: Number(det.transferNominal || 0),',
    '          Kode_Transaksi_Bukti: det.paymentRefCode || "-",',
    '          Bank_Aplikasi: det.paymentChannel || "-",',
    '          Waktu_Bukti: det.paymentTimeText || "-",',
    '          Pengirim_Bukti: det.paymentSender || "-",',
    '          Catatan_Bukti: det.paymentNote || "-",',
    '          Nama_File: mName,',
    '          Folder_Drive: mFolderUrl || "-",',
    '          Link_Media: mUrl || "-",',
    '          Detail_JSON: JSON.stringify(det)',
    '        }], "ID");',
    '      } else if (sheet === "Simpan_Pinjam") {',
    '        var spHeaders = ["ID", "Nama_Anggota", "NIK", "No_KK", "No_HP", "Alamat", "Simpanan_Pokok_Rp", "Simpanan_Wajib_Rp", "Simpanan_Sukarela_Rp", "Total_Simpanan_Rp", "Detail_JSON"];',
    '        var sav = det.savings || {};',
    '        var pok = Number(sav.pokok || 0);',
    '        var waj = Number(sav.wajib || 0);',
    '        var suk = Number(sav.sukarela || 0);',
    '        upsertRows_(ss, sheet, spHeaders, [{',
    '          ID: id,',
    '          Nama_Anggota: det.name || it.sumber || "-",',
    '          NIK: det.nik ? ("\\x27" + String(det.nik).replace(/^\\x27/, "")) : "-",',
    '          No_KK: det.kk ? ("\\x27" + String(det.kk).replace(/^\\x27/, "")) : "-",',
    '          No_HP: det.phone ? ("\\x27" + String(det.phone).replace(/^\\x27/, "")) : "-",',
    '          Alamat: det.address || "-",',
    '          Simpanan_Pokok_Rp: pok,',
    '          Simpanan_Wajib_Rp: waj,',
    '          Simpanan_Sukarela_Rp: suk,',
    '          Total_Simpanan_Rp: pok + waj + suk,',
    '          Detail_JSON: JSON.stringify(det)',
    '        }], "ID");',
    '      } else if (sheet === "Pinjaman_Anggota") {',
    '        var loanHeaders = ["ID", "ID_Anggota", "Nama_Anggota", "Plafon_Pinjaman_Rp", "Sudah_Dibayar_Rp", "Sisa_Tagihan_Rp", "Tenor_Bulan", "Status", "Keperluan", "Tanggal", "Detail_JSON"];',
    '        var plafon = Number(det.amount || 0);',
    '        var dibayar = Number(det.paidAmount || 0);',
    '        upsertRows_(ss, sheet, loanHeaders, [{',
    '          ID: id,',
    '          ID_Anggota: det.memberId || "-",',
    '          Nama_Anggota: det.memberName || it.sumber || "-",',
    '          Plafon_Pinjaman_Rp: plafon,',
    '          Sudah_Dibayar_Rp: dibayar,',
    '          Sisa_Tagihan_Rp: Math.max(0, plafon - dibayar),',
    '          Tenor_Bulan: Number(det.tenor || 0),',
    '          Status: det.status || "Aktif",',
    '          Keperluan: det.purpose || "-",',
    '          Tanggal: dateOnly,',
    '          Detail_JSON: JSON.stringify(det)',
    '        }], "ID");',
    '      } else if (sheet === "Stok_Barang_Gudang") {',
    '        var prodHeaders = ["SKU", "ID", "Nama_Barang", "Kategori", "Satuan", "Harga_Beli_Rp", "Harga_Jual_Rp", "Margin_Rp", "Margin_Persen", "Stok_Tersedia", "In_Transit", "Min_Stok", "Status_Stok", "Batch_Lot", "Exp_Date", "Nilai_Stok_Rp", "Detail_JSON"];',
    '        var stkQty = Number(det.stock || 0);',
    '        var minQty = Number(det.minStock || 0);',
    '        var hBeli = Number(det.buyPrice || 0);',
    '        var hJual = Number(det.sellPrice || 0);',
    '        var marginRp = hJual - hBeli;',
    '        var marginPct = hBeli > 0 ? Number(((marginRp / hBeli) * 100).toFixed(2)) : 0;',
    '        var statusStok = stkQty <= 0 ? "Habis" : stkQty <= minQty ? "Stok Menipis" : "Aman";',
    '        upsertRows_(ss, sheet, prodHeaders, [{',
    '          SKU: det.sku || id,',
    '          ID: det.id || id,',
    '          Nama_Barang: det.name || it.sumber || "-",',
    '          Kategori: det.category || "Reguler",',
    '          Satuan: det.unit || "Pcs",',
    '          Harga_Beli_Rp: hBeli,',
    '          Harga_Jual_Rp: hJual,',
    '          Margin_Rp: marginRp,',
    '          Margin_Persen: marginPct,',
    '          Stok_Tersedia: stkQty,',
    '          In_Transit: Number(det.inTransit || 0),',
    '          Min_Stok: minQty,',
    '          Status_Stok: statusStok,',
    '          Batch_Lot: det.batch || "-",',
    '          Exp_Date: det.expDate || "-",',
    '          Nilai_Stok_Rp: stkQty * hBeli,',
    '          Detail_JSON: JSON.stringify(det)',
    '        }], "ID");',
    '      } else if (sheet === "Gudang") {',
    '        var gHeaders = ["ID", "Tanggal", "Bulan", "Waktu_WIB", "Produk", "Jenis_Mutasi", "Qty", "Batch_Lot", "Catatan", "Detail_JSON"];',
    '        upsertRows_(ss, sheet, gHeaders, [{',
    '          ID: id,',
    '          Tanggal: dateOnly,',
    '          Bulan: monthOnly,',
    '          Waktu_WIB: tgl,',
    '          Produk: det.productName || it.sumber || "-",',
    '          Jenis_Mutasi: det.type || "Masuk",',
    '          Qty: Number(det.qty || 0),',
    '          Batch_Lot: det.batch || "-",',
    '          Catatan: det.note || "-",',
    '          Detail_JSON: JSON.stringify(det)',
    '        }], "ID");',
    '      } else if (sheet === "Sarpras") {',
    '        var srpHeaders = ["Kode", "ID", "Nama_Aset", "Kategori", "Jumlah", "Lokasi", "Kondisi", "Tgl_Cek_Terakhir", "Koordinat", "Alamat", "Catatan", "Nama_File", "Folder_Drive", "Link_Media", "Detail_JSON"];',
    '        var srpCoord = (det.lat !== undefined && det.lat !== null && det.lng !== undefined && det.lng !== null) ? (det.lat + ", " + det.lng) : "-";',
    '        upsertRows_(ss, sheet, srpHeaders, [{',
    '          Kode: det.kode || id,',
    '          ID: det.id || id,',
    '          Nama_Aset: det.nama || it.sumber || "-",',
    '          Kategori: det.kategori || "Umum",',
    '          Jumlah: Number(det.jumlah || 1),',
    '          Lokasi: det.lokasi || "-",',
    '          Kondisi: det.kondisi || "Baik",',
    '          Tgl_Cek_Terakhir: det.tglCekTerakhir || dateOnly,',
    '          Koordinat: srpCoord,',
    '          Alamat: det.alamat || "-",',
    '          Catatan: det.catatan || "-",',
    '          Nama_File: mName,',
    '          Folder_Drive: mFolderUrl || "-",',
    '          Link_Media: mUrl || "-",',
    '          Detail_JSON: JSON.stringify(det)',
    '        }], "Kode");',
    '      } else if (sheet === "Armada_Kendaraan") {',
    '        var armHeaders = ["Kode", "ID", "Nama_Kendaraan", "No_Polisi", "Jenis", "Driver_Utama", "Odometer_KM", "Tangki_Liter", "Status", "Servis_Terakhir", "Servis_Berikutnya_KM", "Servis_Berikutnya_Tgl", "Cek_Terakhir", "Hasil_Cek_Terakhir", "Masa_STNK", "Catatan", "Folder_Drive", "Link_Foto_Unit", "Detail_JSON"];',
    '        upsertRows_(ss, sheet, armHeaders, [{',
    '          Kode: det.kode || id,',
    '          ID: det.id || id,',
    '          Nama_Kendaraan: det.nama || "-",',
    '          No_Polisi: det.nopol || "-",',
    '          Jenis: det.jenis || "-",',
    '          Driver_Utama: det.driverUtama || "-",',
    '          Odometer_KM: Number(det.odometerKm || 0),',
    '          Tangki_Liter: Number(det.kapasitasTangkiLiter || 0),',
    '          Status: det.status || "Siap Operasional",',
    '          Servis_Terakhir: det.lastServiceDate || "-",',
    '          Servis_Berikutnya_KM: Number(det.servisBerikutnyaKm || 0),',
    '          Servis_Berikutnya_Tgl: det.servisBerikutnyaTgl || "-",',
    '          Cek_Terakhir: det.lastCheckDate || "-",',
    '          Hasil_Cek_Terakhir: det.lastCheckResult || "-",',
    '          Masa_STNK: det.masaStnk || "-",',
    '          Catatan: det.catatan || "-",',
    '          Folder_Drive: mFolderUrl || "-",',
    '          Link_Foto_Unit: mUrl || det.driveUrl || "-",',
    '          Detail_JSON: JSON.stringify(det)',
    '        }], "Kode");',
    '      } else if (sheet === "Kendaraan") {',
    '        var kndHeaders = ["ID", "Tanggal", "Bulan", "Waktu_WIB", "Nama_Kendaraan", "No_Polisi", "Jenis_Log", "Driver_Petugas", "Odometer_KM", "Odo_Sebelumnya_KM", "Jarak_Tempuh_KM", "Jenis_BBM", "Liter_BBM", "Efisiensi_Km_L", "Kategori_Servis", "Bengkel_SPBU", "Target_Servis_KM", "Target_Servis_Tgl", "Hasil_Cek_Unit", "Mesin_Dihidupkan", "Durasi_Uji_Mesin_Detik", "Ringkasan_Uji_Mesin", "Skor_Checklist", "Rute", "Biaya_Rp", "Catatan", "Koordinat", "Nama_File", "Folder_Drive", "Link_Media", "Detail_JSON"];',
    '        var odoNow = Number(det.odometerKm || 0);',
    '        var odoPrev = Number(det.prevOdometerKm || odoNow);',
    '        var dist = odoNow > odoPrev ? (odoNow - odoPrev) : 0;',
    '        var eng = det.engineCheck || null;',
    '        var chkList = Array.isArray(det.checklistItems) ? det.checklistItems : [];',
    '        var chkPass = chkList.filter(function (c) { return c.status === "Baik"; }).length;',
    '        var kndCoord = (det.lat !== undefined && det.lat !== null && det.lng !== undefined && det.lng !== null) ? (det.lat + ", " + det.lng) : "-";',
    '        upsertRows_(ss, sheet, kndHeaders, [{',
    '          ID: id,',
    '          Tanggal: dateOnly,',
    '          Bulan: monthOnly,',
    '          Waktu_WIB: tgl,',
    '          Nama_Kendaraan: det.vehicleName || "-",',
    '          No_Polisi: det.nopol || "-",',
    '          Jenis_Log: det.type || "BBM",',
    '          Driver_Petugas: det.driverName || it.sumber || "-",',
    '          Odometer_KM: odoNow,',
    '          Odo_Sebelumnya_KM: odoPrev,',
    '          Jarak_Tempuh_KM: dist,',
    '          Jenis_BBM: det.fuelType || "-",',
    '          Liter_BBM: Number(det.liters || 0),',
    '          Efisiensi_Km_L: Number(det.efficiencyKmPerLiter || 0),',
    '          Kategori_Servis: det.serviceCategory || "-",',
    '          Bengkel_SPBU: det.workshop || "-",',
    '          Target_Servis_KM: Number(det.nextServiceKm || 0),',
    '          Target_Servis_Tgl: det.nextServiceDate || "-",',
    '          Hasil_Cek_Unit: det.checkResult || "-",',
    '          Mesin_Dihidupkan: eng && eng.engineStarted ? "Ya" : "-",',
    '          Durasi_Uji_Mesin_Detik: eng ? Number(eng.warmUpSeconds || 0) : 0,',
    '          Ringkasan_Uji_Mesin: eng ? (eng.starterCondition + " / " + eng.idleSound + " / " + eng.dashboardWarning) : "-",',
    '          Skor_Checklist: chkList.length > 0 ? (chkPass + "/" + chkList.length + " Baik") : "-",',
    '          Rute: det.rute || "-",',
    '          Biaya_Rp: Number(det.cost || 0),',
    '          Catatan: det.note || "-",',
    '          Koordinat: kndCoord,',
    '          Nama_File: mName,',
    '          Folder_Drive: mFolderUrl || "-",',
    '          Link_Media: mUrl || "-",',
    '          Detail_JSON: JSON.stringify(det)',
    '        }], "ID");',
    '      } else if (sheet === "Buku_Kas") {',
    '        upsertRows_(ss, sheet, ["ID", "Tanggal", "Bulan", "Waktu_WIB", "Buku_Kas", "Arus", "Nominal_Rp", "Ref_ID", "Keterangan", "Detail_JSON"], [{',
    '          ID: id, Tanggal: dateOnly, Bulan: monthOnly, Waktu_WIB: tgl,',
    '          Buku_Kas: det.book || "retail", Arus: det.type || "Masuk",',
    '          Nominal_Rp: Number(det.amount || 0), Ref_ID: det.refId || "-",',
    '          Keterangan: det.note || "-", Detail_JSON: JSON.stringify(det)',
    '        }], "ID");',
    '      } else if (sheet === "Open_Shift") {',
    '        var osCoord = (det.lat !== undefined && det.lat !== null && det.lng !== undefined && det.lng !== null) ? (det.lat + ", " + det.lng) : "-";',
    '        upsertRows_(ss, sheet, ["ID", "Tanggal", "Bulan", "Waktu_Buka", "Petugas", "Peran", "Nama_Shift", "Modal_Awal_Rp", "Alamat_Lokasi", "Koordinat", "Catatan_Penting", "Nama_File", "Folder_Drive", "Link_Media", "Detail_JSON"], [{',
    '          ID: id, Tanggal: dateOnly, Bulan: monthOnly, Waktu_Buka: det.openedAt || tgl,',
    '          Petugas: det.openedBy || it.sumber || "-", Peran: det.role || "kasir", Nama_Shift: det.shiftName || "-",',
    '          Modal_Awal_Rp: Number(det.modalAwal || 0), Alamat_Lokasi: det.alamat || "-",',
    '          Koordinat: osCoord, Catatan_Penting: det.catatanPenting || det.catatan || "-",',
    '          Nama_File: mName, Folder_Drive: mFolderUrl || "-", Link_Media: mUrl || "-", Detail_JSON: JSON.stringify(det)',
    '        }], "ID");',
    '      } else if (sheet === "Tutup_Shift") {',
    '        var shId = String(det.id || id).replace(/_(SELFIE|STRUK|TOKEN|CCTV|TRANSFER)$/, "");',
    '        var isHandoverSh = String(det.closeType || "full") === "handover";',
    '        var jenisPenutupan = isHandoverSh ? "Serah Terima Pagi (Manual)" : "Close Shift 17:00 (Lengkap)";',
    '        var diffVal = Number(det.diff || 0);',
    '        var statusSelisih = isHandoverSh ? "Serah Terima Manual" : (diffVal === 0 ? "Sesuai (Rp0)" : (diffVal > 0 ? "Lebih" : "Kurang"));',
    '        var tsHeaders = ["ID", "Tanggal", "Bulan", "Jenis_Penutupan", "Nama_Shift", "Petugas", "Peran", "Open_Shift_ID", "Waktu_Mulai", "Waktu_Selesai", "Modal_Awal_Rp", "Jumlah_Transaksi", "Tunai_Sistem_Rp", "Non_Tunai_Rp", "Kas_Fisik_Rp", "Selisih_Kas_Rp", "Status_Selisih", "Nilai_Struk_Rp", "Kas_Struk_Rp", "QRIS_Struk_Rp", "Omset_Struk_Rp", "Nominal_Transfer_Rp", "Sisa_Token_kWh", "Alasan_Selisih", "Catatan_Penting", "Jumlah_Foto_Terlampir", "Keterangan_Foto", "Link_Selfie", "Link_Struk", "Link_Token", "Link_CCTV", "Link_Transfer", "Folder_Drive", "Detail_JSON"];',
    '        var tsRow = {',
    '          ID: shId,',
    '          Tanggal: dateOnly,',
    '          Bulan: monthOnly,',
    '          Jenis_Penutupan: jenisPenutupan,',
    '          Nama_Shift: det.shiftName || (isHandoverSh ? "Shift Pagi" : "Shift Siang"),',
    '          Petugas: det.cashier || it.sumber || "-",',
    '          Peran: det.role || "kasir",',
    '          Open_Shift_ID: det.openShiftId || "-",',
    '          Waktu_Mulai: det.periodStart || "-",',
    '          Waktu_Selesai: det.periodEnd || tgl,',
    '          Modal_Awal_Rp: Number(det.modalAwal || 0),',
    '          Jumlah_Transaksi: Number(det.txCount || 0),',
    '          Tunai_Sistem_Rp: Number(det.tunai || 0),',
    '          Non_Tunai_Rp: Number(det.nonTunai || 0),',
    '          Kas_Fisik_Rp: Number(det.fisik || 0),',
    '          Selisih_Kas_Rp: diffVal,',
    '          Status_Selisih: statusSelisih,',
    '          Nilai_Struk_Rp: Number(det.nilaiStrukCloseShift || 0),',
    '          Kas_Struk_Rp: Number(det.totalKasStruk || 0),',
    '          QRIS_Struk_Rp: Number(det.totalQrisStruk || 0),',
    '          Omset_Struk_Rp: Number(det.totalOmsetStruk || 0),',
    '          Nominal_Transfer_Rp: Number(det.nominalTransfer || 0),',
    '          Sisa_Token_kWh: det.sisaTokenListrik || "-",',
    '          Alasan_Selisih: det.alasan || "-",',
    '          Catatan_Penting: det.catatanPenting || "-",',
    '          Jumlah_Foto_Terlampir: isHandoverSh ? 0 : Number(det.photoCount || 0),',
    '          Keterangan_Foto: isHandoverSh ? "Tanpa upload foto (Serah Terima Shift Pagi)" : "Foto lengkap Close Shift 17:00 WIB",',
    '          Detail_JSON: JSON.stringify(det)',
    '        };',
    '        if (mFolderUrl) tsRow.Folder_Drive = mFolderUrl;',
    '        if (det.doc === "SELFIE" && mUrl) tsRow.Link_Selfie = mUrl;',
    '        if (det.doc === "STRUK" && mUrl) tsRow.Link_Struk = mUrl;',
    '        if (det.doc === "TOKEN" && mUrl) tsRow.Link_Token = mUrl;',
    '        if (det.doc === "CCTV" && mUrl) tsRow.Link_CCTV = mUrl;',
    '        if (det.doc === "TRANSFER" && mUrl) tsRow.Link_Transfer = mUrl;',
    '        upsertRows_(ss, sheet, tsHeaders, [tsRow], "ID");',
    '      } else if (sheet === "Login_Log") {',
    '        var lgCoord = (det.lat !== undefined && det.lat !== null && det.lng !== undefined && det.lng !== null) ? (det.lat + ", " + det.lng) : "-";',
    '        upsertRows_(ss, sheet, ["ID", "Tanggal", "Bulan", "Waktu_WIB", "Nama", "Posisi", "Shift", "Lokasi", "Alamat_Lengkap", "Koordinat", "Nama_File", "Folder_Drive", "Link_Media", "Detail_JSON"], [{',
    '          ID: id, Tanggal: dateOnly, Bulan: monthOnly, Waktu_WIB: det.timestampText || tgl,',
    '          Nama: det.name || it.sumber || "-", Posisi: det.position || "-", Shift: det.shift || "-",',
    '          Lokasi: det.location || "-", Alamat_Lengkap: det.alamat || "-", Koordinat: lgCoord,',
    '          Nama_File: mName, Folder_Drive: mFolderUrl || "-", Link_Media: mUrl || "-", Detail_JSON: JSON.stringify(det)',
    '        }], "ID");',
    '      } else if (sheet === "Subsidi") {',
    '        var subHeaders = ["ID", "Tanggal", "Bulan", "Waktu_WIB", "NIK", "No_KK", "Nama_Penerima", "Alamat", "Kode_Barang", "Nama_Barang", "Qty", "Total_Rp", "Link_Foto_KTP", "Link_Foto_KK", "Folder_Drive", "Petugas_Verifikasi", "Detail_JSON"];',
    '        var subFolderUrl = mFolderUrl || "";',
    '        if (!subFolderUrl && det.folderSub) {',
    '          try { subFolderUrl = getSubfolder_("subsidi", det.folderSub).getUrl(); } catch (_) {}',
    '        }',
    '        var subNikVal = det.nik ? ("\\x27" + String(det.nik).replace(/^\\x27/, "")) : "-";',
    '        var subKkVal = det.kk ? ("\\x27" + String(det.kk).replace(/^\\x27/, "")) : "-";',
    '        var subRow = {',
    '          ID: id,',
    '          Tanggal: dateOnly,',
    '          Bulan: det.monthKey || monthOnly,',
    '          Waktu_WIB: det.date || tgl,',
    '          NIK: subNikVal,',
    '          No_KK: subKkVal,',
    '          Nama_Penerima: det.name || it.sumber || "-",',
    '          Alamat: det.address || "-",',
    '          Kode_Barang: det.itemId || "-",',
    '          Nama_Barang: det.itemName || "-",',
    '          Qty: Number(det.qty || 1),',
    '          Total_Rp: Number(det.total || 0),',
    '          Petugas_Verifikasi: det.verifiedBy || "-",',
    '          Detail_JSON: JSON.stringify(det)',
    '        };',
    '        if (det.ktpDriveUrl) subRow.Link_Foto_KTP = det.ktpDriveUrl;',
    '        if (det.kkDriveUrl) subRow.Link_Foto_KK = det.kkDriveUrl;',
    '        if (subFolderUrl) subRow.Folder_Drive = subFolderUrl;',
    '        upsertRows_(ss, "Subsidi", subHeaders, [subRow], "ID");',
    '        if (det.nik) {',
    '          var mHeaders = ["NIK", "No_KK", "Nama_Penerima", "Alamat", "Link_Foto_KTP", "Link_Foto_KK", "Folder_Drive", "Terakhir_Transaksi"];',
    '          var mRow = {',
    '            NIK: subNikVal,',
    '            No_KK: subKkVal,',
    '            Nama_Penerima: det.name || it.sumber || "-",',
    '            Alamat: det.address || "-",',
    '            Terakhir_Transaksi: det.date || tgl',
    '          };',
    '          if (det.ktpDriveUrl) mRow.Link_Foto_KTP = det.ktpDriveUrl;',
    '          if (det.kkDriveUrl) mRow.Link_Foto_KK = det.kkDriveUrl;',
    '          if (subFolderUrl) mRow.Folder_Drive = subFolderUrl;',
    '          upsertRows_(ss, "Master_Penerima_Subsidi", mHeaders, [mRow], "NIK");',
    '        }',
    '      } else if (sheet === "Daftar_Karyawan") {',
    '        var empHeaders = ["ID", "Nama_Karyawan", "Posisi_Jabatan", "Shift_Utama", "Pola_Hari_Masuk", "Status_Aktif", "NIK", "No_KK", "Nama_Kepala_Keluarga", "Tempat_Lahir", "Tanggal_Lahir", "Jenis_Kelamin", "Agama", "Status_Perkawinan", "Gol_Darah", "Pendidikan", "Jurusan", "Alamat_KTP", "RT_RW", "Kelurahan", "Kecamatan", "Kota_Kabupaten", "Kode_Pos", "No_HP_Pribadi", "Email", "Kontak_Darurat_Nama", "Hubungan_Darurat", "No_HP_Darurat", "Alamat_Domisili", "Koordinat_Rumah", "Link_Shareloc_Rumah", "Tanggal_Mulai_Kerja", "Bank", "No_Rekening", "NPWP", "BPJS_Kesehatan", "BPJS_Ketenagakerjaan", "Catatan_HR", "Link_Foto_KTP", "Link_Foto_KK", "Link_Foto_Wajah", "Folder_Drive", "Terakhir_Diperbarui", "Detail_JSON"];',
    '        var empRow = {',
    '          ID: id,',
    '          Nama_Karyawan: det.name || it.sumber || "-",',
    '          Posisi_Jabatan: det.role || "-",',
    '          Shift_Utama: det.defaultShift || "Shift Pagi",',
    '          Pola_Hari_Masuk: det.polaSummary || "-",',
    '          Status_Aktif: det.active === false ? "Non-Aktif" : "Aktif",',
    '          NIK: det.nik ? ("\\x27" + String(det.nik)) : "-",',
    '          No_KK: det.noKk ? ("\\x27" + String(det.noKk)) : "-",',
    '          Nama_Kepala_Keluarga: det.namaKepalaKeluarga || "-",',
    '          Tempat_Lahir: det.tempatLahir || "-",',
    '          Tanggal_Lahir: det.tanggalLahir || "-",',
    '          Jenis_Kelamin: det.jenisKelamin || "-",',
    '          Agama: det.agama || "-",',
    '          Status_Perkawinan: det.statusPerkawinan || "-",',
    '          Gol_Darah: det.golonganDarah || "-",',
    '          Pendidikan: det.pendidikan || "-",',
    '          Jurusan: det.jurusan || "-",',
    '          Alamat_KTP: det.alamatKtp || "-",',
    '          RT_RW: det.rtRw || "-",',
    '          Kelurahan: det.kelurahan || "-",',
    '          Kecamatan: det.kecamatan || "-",',
    '          Kota_Kabupaten: det.kotaKabupaten || "-",',
    '          Kode_Pos: det.kodePos ? ("\\x27" + String(det.kodePos)) : "-",',
    '          No_HP_Pribadi: det.phone ? ("\\x27" + String(det.phone)) : "-",',
    '          Email: det.email || "-",',
    '          Kontak_Darurat_Nama: det.emergencyName || "-",',
    '          Hubungan_Darurat: det.emergencyRelation || "-",',
    '          No_HP_Darurat: det.emergencyPhone ? ("\\x27" + String(det.emergencyPhone)) : "-",',
    '          Alamat_Domisili: det.homeAddress || "-",',
    '          Koordinat_Rumah: (det.homeLat !== undefined && det.homeLat !== null && det.homeLng !== undefined && det.homeLng !== null) ? (det.homeLat + ", " + det.homeLng) : "-",',
    '          Link_Shareloc_Rumah: det.homeSharelocUrl || "-",',
    '          Tanggal_Mulai_Kerja: det.tanggalMulaiKerja || "-",',
    '          Bank: det.bankName || "-",',
    '          No_Rekening: det.noRekening ? ("\\x27" + String(det.noRekening)) : "-",',
    '          NPWP: det.npwp ? ("\\x27" + String(det.npwp)) : "-",',
    '          BPJS_Kesehatan: det.bpjsKesehatan ? ("\\x27" + String(det.bpjsKesehatan)) : (det.bpjs ? ("\\x27" + String(det.bpjs)) : "-"),',
    '          BPJS_Ketenagakerjaan: det.bpjsKetenagakerjaan ? ("\\x27" + String(det.bpjsKetenagakerjaan)) : "-",',
    '          Catatan_HR: det.catatanHr || "-",',
    '          Terakhir_Diperbarui: tgl,',
    '          Detail_JSON: JSON.stringify(det)',
    '        };',
    '        if (det.ktpDriveUrl) empRow.Link_Foto_KTP = det.ktpDriveUrl;',
    '        if (det.kkDriveUrl) empRow.Link_Foto_KK = det.kkDriveUrl;',
    '        if (det.faceDriveUrl) empRow.Link_Foto_Wajah = det.faceDriveUrl;',
    '        upsertRows_(ss, sheet, empHeaders, [empRow], "ID");',
    '        if (det.folderSub) {',
    '          try { var empF = getSubfolder_("karyawan", det.folderSub); updateEmployeeDocLink_(ss, id, "Folder_Drive", empF.getUrl()); } catch (_) {}',
    '        }',
    '      } else if (sheet === "Jadwal_Karyawan") {',
    '        upsertRows_(ss, sheet, ["ID", "Tanggal_Update", "Nama_Karyawan", "Posisi", "Shift_Utama", "Pola_Mingguan", "Status_Hari_Ini", "Override_Khusus", "Nama_File", "Link_Drive", "Detail_JSON"], [{',
    '          ID: id,',
    '          Tanggal_Update: tgl,',
    '          Nama_Karyawan: det.name || it.sumber || "-",',
    '          Posisi: det.role || "-",',
    '          Shift_Utama: det.defaultShift || "Shift Pagi",',
    '          Pola_Mingguan: det.polaSummary || "-",',
    '          Status_Hari_Ini: det.todayStatusLabel || "-",',
    '          Override_Khusus: det.overridesSummary || "-",',
    '          Nama_File: mName,',
    '          Link_Drive: mUrl || "-",',
    '          Detail_JSON: JSON.stringify(det)',
    '        }], "ID");',
    '      } else if (sheet === "Absensi") {',
    '        var coord = (det.lat !== undefined && det.lat !== null && det.lng !== undefined && det.lng !== null) ? (det.lat + ", " + det.lng) : "-";',
    '        upsertRows_(ss, sheet, ["ID", "Tanggal", "Bulan", "Waktu_WIB", "Nama_Karyawan", "Jenis_Absensi", "Lokasi", "Koordinat", "Alamat_Lengkap", "Catatan", "Mode", "Nama_File", "Folder_Drive", "Link_Drive", "Detail_JSON"], [{',
    '          ID: id,',
    '          Tanggal: dateOnly,',
    '          Bulan: monthOnly,',
    '          Waktu_WIB: det.timestampText || tgl,',
    '          Nama_Karyawan: det.employeeName || it.sumber || "-",',
    '          Jenis_Absensi: det.status || "-",',
    '          Lokasi: det.location || "-",',
    '          Koordinat: coord,',
    '          Alamat_Lengkap: det.alamat || "-",',
    '          Catatan: det.note || "-",',
    '          Mode: det.isRevised ? "Revisi" : "Otomatis",',
    '          Nama_File: mName,',
    '          Folder_Drive: mFolderUrl || "-",',
    '          Link_Drive: mUrl || "-",',
    '          Detail_JSON: JSON.stringify(det)',
    '        }], "ID");',
    '      } else if (sheet === "Request_Admin") {',
    '        upsertRows_(ss, sheet, ["ID", "Waktu_Request", "Pemohon", "Posisi_Pemohon", "Kategori", "Jenis_Aksi", "Label_Aksi", "Karyawan_Target", "Tanggal_Target", "Rincian_Permintaan", "Alasan", "Status_Approval", "Diproses_Oleh", "Catatan_Admin", "Waktu_Proses", "Detail_JSON"], [{',
    '          ID: id,',
    '          Waktu_Request: det.createdAt || tgl,',
    '          Pemohon: det.requesterName || it.sumber || "-",',
    '          Posisi_Pemohon: det.requesterPosition || "-",',
    '          Kategori: det.requestType || "-",',
    '          Jenis_Aksi: det.actionKind || "-",',
    '          Label_Aksi: mapActionKindLabel_(det.actionKind),',
    '          Karyawan_Target: det.targetEmployeeName || "-",',
    '          Tanggal_Target: det.targetDate || "-",',
    '          Rincian_Permintaan: it.ringkasan || "-",',
    '          Alasan: det.reason || "-",',
    '          Status_Approval: det.status || "Menunggu Admin",',
    '          Diproses_Oleh: det.reviewedBy || "-",',
    '          Catatan_Admin: det.adminNote || "-",',
    '          Waktu_Proses: det.reviewedAt || "-",',
    '          Detail_JSON: JSON.stringify(det)',
    '        }], "ID");',
    '      } else if (sheet === "Audit_Logs") {',
    '        upsertRows_(ss, sheet, ["ID", "Tanggal", "Bulan", "Waktu_WIB", "Petugas", "Peran", "Aksi", "Ref_ID", "Ringkasan", "Detail_JSON"], [{',
    '          ID: id, Tanggal: dateOnly, Bulan: monthOnly, Waktu_WIB: tgl,',
    '          Petugas: det.userName || it.sumber || "web", Peran: det.role || "-",',
    '          Aksi: det.action || "-", Ref_ID: det.refId || "-",',
    '          Ringkasan: it.ringkasan || det.detail || "-", Detail_JSON: JSON.stringify(det)',
    '        }], "ID");',
    '      } else if (sheet) {',
    '        upsertRows_(ss, sheet, ["ID", "Tanggal", "Bulan", "Waktu_WIB", "Sumber", "Kategori", "Ringkasan", "Nama_File", "Folder_Drive", "Link_Media", "Detail_JSON"], [{',
    '          ID: id, Tanggal: dateOnly, Bulan: monthOnly, Waktu_WIB: tgl, Sumber: it.sumber || "web", Kategori: kat,',
    '          Ringkasan: it.ringkasan || "", Nama_File: mName, Folder_Drive: mFolderUrl || "-", Link_Media: mUrl || "-",',
    '          Detail_JSON: JSON.stringify(det)',
    '        }], "ID");',
    '      }',
    '      if (kat === "audit") {',
    '        shiftActivityRows.push({',
    '          ID: id, Tanggal: dateOnly, Bulan: monthOnly, Tanggal_Waktu: tgl, Shift_ID: det.shiftId || "-",',
    '          Shift_Label: det.shiftLabel || "-", Login_ID: det.loginId || "-",',
    '          Petugas: det.userName || it.sumber || "-", Posisi: det.userPosition || "-",',
    '          Peran: det.role || it.sumber || "-", Aksi: det.action || "-",',
    '          Ref_ID: det.refId || "-", Detail: det.detail || it.ringkasan || "",',
    '          Status: "synced"',
    '        });',
    '      }',
    '      logRows.push({',
    '        ID_Transaksi: id + (kat === "karyawan" ? "_KARYAWAN" : kat === "jadwal" ? "_JADWAL" : ""),',
    '        Tanggal: dateOnly, Bulan: monthOnly, Tanggal_Waktu: tgl, Sumber_Pengirim: it.sumber || "web",',
    '        Kategori: kat, Isi_Pesan_Ringkas: it.ringkasan || "", Nama_File_Media: mName,',
    '        Link_Media: mUrl || "-", Status: "synced"',
    '      });',
    '    });',
    '    if (shiftActivityRows.length) {',
    '      upsertRows_(ss, "Log_Aktivitas_Shift", ["ID", "Tanggal", "Bulan", "Tanggal_Waktu", "Shift_ID", "Shift_Label", "Login_ID", "Petugas", "Posisi", "Peran", "Aksi", "Ref_ID", "Detail", "Status"], shiftActivityRows, "ID");',
    '    }',
    '    if (logRows.length) {',
    '      upsertRows_(ss, "Log_Terpadu", ["ID_Transaksi", "Tanggal", "Bulan", "Tanggal_Waktu", "Sumber_Pengirim", "Kategori", "Isi_Pesan_Ringkas", "Nama_File_Media", "Link_Media", "Status"], logRows, "ID_Transaksi");',
    '    }',
    '    if (Array.isArray(d.reportArchives) && d.reportArchives.length) {',
    '      upsertRows_(ss, "Arsip_Laporan", ["id", "periode", "label", "rentangTanggal", "KPI_JSON", "dibuatOleh", "waktuDibuat", "syncStatus"], d.reportArchives.map(function (ar) {',
    '        return {',
    '          id: ar.id, periode: ar.periode, label: ar.label, rentangTanggal: ar.rentangTanggal,',
    '          KPI_JSON: JSON.stringify(ar.kpi || {}), dibuatOleh: ar.dibuatOleh, waktuDibuat: ar.waktuDibuat, syncStatus: "synced"',
    '        };',
    '      }), "id");',
    '    }',
    '    Object.keys(activeDirtySheets_ || {}).forEach(function (sName) {',
    '      var targetSh = ss.getSheetByName(sName);',
    '      if (targetSh) styleSheetNeat_(targetSh, activeDirtySheets_[sName]);',
    '    });',
    '    activeDirtySheets_ = null;',
    '    if (!d.skipSummaryRefresh) {',
    '      refreshExecutiveSummary_(ss);',
    '    }',
    '    return jsonOut_({ ok: true, syncedItems: logRows.length, syncedArchives: (d.reportArchives || []).length });',
    '  } catch (err) {',
    '    activeDirtySheets_ = null;',
    '    return jsonOut_({ ok: false, error: String(err) });',
    '  } finally {',
    '    activeDirtySheets_ = null;',
    '    lock.releaseLock();',
    '  }',
    '}',
  ].join('\n');
}

export function countPendingSync(state: AppState): number {
  return (
    state.loginLogs.filter((x) => x.syncStatus === 'pending').length +
    state.employees.filter((x) => x.syncStatus === 'pending').length +
    (state.adminRequests || []).filter((x) => x.syncStatus === 'pending').length +
    (state.products || []).filter((x) => x.syncStatus === 'pending').length +
    (state.members || []).filter((x) => x.syncStatus === 'pending').length +
    (state.loans || []).filter((x) => x.syncStatus === 'pending').length +
    (state.cashLogs || []).filter((x) => x.syncStatus === 'pending').length +
    state.transactions.filter((x) => x.syncStatus === 'pending').length +
    state.subsidyRecords.filter((x) => x.syncStatus === 'pending').length +
    (state.rdkkRecipients || []).filter((x) => x.syncStatus === 'pending').length +
    state.attendance.filter((x) => x.syncStatus === 'pending').length +
    state.sarpras.filter((x) => x.syncStatus === 'pending').length +
    state.vehicles.filter((x) => x.syncStatus === 'pending').length +
    state.vehicleLogs.filter((x) => x.syncStatus === 'pending').length +
    state.stockLogs.filter((x) => x.syncStatus === 'pending').length +
    (state.goodsReceipts || []).filter((x) => x.syncStatus === 'pending').length +
    (state.activeShift?.syncStatus === 'pending' ? 1 : 0) +
    state.shifts.filter((x) => x.syncStatus === 'pending').length +
    Math.min(state.auditLogs.filter((x) => x.syncStatus === 'pending').length, 500) +
    state.reportArchives.filter((x) => x.syncStatus === 'pending').length
  );
}

interface OutboundItem {
  id: string;
  tanggal: string;
  tanggalPendek?: string;
  sumber: string;
  kategori: string;
  ringkasan: string;
  namaFile: string;
  detail: Record<string, unknown>;
  media?: {
    folder: string;
    subfolder?: string;
    fileName: string;
    mimeType: string;
    base64?: string;
    textContent?: string;
    overwrite?: boolean;
  } | null;
}

export function collectPendingItems(state: AppState): OutboundItem[] {
  const items: OutboundItem[] = [];
  const todayKey = getWibDateKey();
  const csvEsc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;

  // 1. Produk Gudang (Stok_Barang_Gudang)
  for (const p of (state.products || []).filter((x) => x.syncStatus === 'pending')) {
    items.push({
      id: p.id,
      tanggal: new Date().toISOString(),
      tanggalPendek: todayKey,
      sumber: p.name,
      kategori: 'produk',
      ringkasan: `[Stok Gudang] ${p.sku} · ${p.name} (${p.stock} ${p.unit})`,
      namaFile: '-',
      detail: { ...p },
    });
  }

  // 2. Anggota Simpan Pinjam (Simpan_Pinjam)
  for (const m of (state.members || []).filter((x) => x.syncStatus === 'pending')) {
    const totalSav = safeNum(m.savings.pokok) + safeNum(m.savings.wajib) + safeNum(m.savings.sukarela);
    items.push({
      id: m.id,
      tanggal: new Date().toISOString(),
      tanggalPendek: todayKey,
      sumber: m.name,
      kategori: 'simpin',
      ringkasan: `[Anggota] ${m.name} · Total Simpanan ${formatRp(totalSav)}`,
      namaFile: '-',
      detail: { ...m },
    });
  }

  // 3. Pinjaman Anggota (Pinjaman_Anggota)
  const memberNameMap = new Map(state.members.map((m) => [m.id, m.name]));
  for (const ln of (state.loans || []).filter((x) => x.syncStatus === 'pending')) {
    const dp = getWibParts(ln.createdAt);
    const mName = memberNameMap.get(ln.memberId) || ln.memberId;
    items.push({
      id: ln.id,
      tanggal: ln.createdAt || new Date().toISOString(),
      tanggalPendek: dp.date,
      sumber: mName,
      kategori: 'pinjaman',
      ringkasan: `[Pinjaman] ${mName} · ${formatRp(ln.amount)} (${ln.status})`,
      namaFile: '-',
      detail: { ...ln, memberName: mName },
    });
  }

  // 4. Buku Kas (Buku_Kas)
  for (const csh of (state.cashLogs || []).filter((x) => x.syncStatus === 'pending')) {
    const dp = getWibParts(csh.date);
    items.push({
      id: csh.id,
      tanggal: csh.date,
      tanggalPendek: dp.date,
      sumber: csh.book,
      kategori: 'kas',
      ringkasan: `[Kas ${csh.book}] ${csh.type} ${formatRp(csh.amount)} · ${csh.note}`,
      namaFile: '-',
      detail: { ...csh },
    });
  }

  // 5. Karyawan & Jadwal
  const pendingEmployees = state.employees.filter((x) => x.syncStatus === 'pending');
  if (pendingEmployees.length > 0) {
    const rosterCsv = [
      [
        'ID',
        'Nama_Karyawan',
        'Posisi_Jabatan',
        'Shift_Utama',
        'Pola_Hari_Masuk',
        'Status_Aktif',
        'NIK',
        'No_KK',
        'Nama_Kepala_Keluarga',
        'Tempat_Lahir',
        'Tanggal_Lahir',
        'Jenis_Kelamin',
        'Agama',
        'Status_Perkawinan',
        'Gol_Darah',
        'Pendidikan',
        'Jurusan',
        'Alamat_KTP',
        'RT_RW',
        'Kelurahan',
        'Kecamatan',
        'Kota_Kabupaten',
        'Kode_Pos',
        'No_HP_Pribadi',
        'Email',
        'Kontak_Darurat_Nama',
        'Hubungan_Darurat',
        'No_HP_Darurat',
        'Alamat_Domisili',
        'Koordinat_Rumah',
        'Link_Shareloc_Rumah',
        'Tanggal_Mulai_Kerja',
        'Bank',
        'No_Rekening',
        'NPWP',
        'BPJS_Kesehatan',
        'BPJS_Ketenagakerjaan',
        'Catatan_HR',
        'Link_Foto_KTP',
        'Link_Foto_KK',
        'Link_Foto_Wajah',
      ].join(','),
      ...state.employees.map((e) =>
        [
          csvEsc(e.id),
          csvEsc(e.name),
          csvEsc(e.role),
          csvEsc(e.defaultShift || 'Shift Pagi'),
          csvEsc(formatWorkDaysSummary(e.workDays)),
          csvEsc(e.active === false ? 'Non-Aktif' : 'Aktif'),
          csvEsc(e.nik ? `'${e.nik}` : ''),
          csvEsc(e.noKk ? `'${e.noKk}` : ''),
          csvEsc(e.namaKepalaKeluarga || ''),
          csvEsc(e.tempatLahir || ''),
          csvEsc(e.tanggalLahir || ''),
          csvEsc(e.jenisKelamin || ''),
          csvEsc(e.agama || ''),
          csvEsc(e.statusPerkawinan || ''),
          csvEsc(e.golonganDarah || ''),
          csvEsc(e.pendidikan || ''),
          csvEsc(e.jurusan || ''),
          csvEsc(e.alamatKtp || ''),
          csvEsc(e.rtRw || ''),
          csvEsc(e.kelurahan || ''),
          csvEsc(e.kecamatan || ''),
          csvEsc(e.kotaKabupaten || ''),
          csvEsc(e.kodePos ? `'${e.kodePos}` : ''),
          csvEsc(e.phone ? `'${e.phone}` : ''),
          csvEsc(e.email || ''),
          csvEsc(e.emergencyName || ''),
          csvEsc(e.emergencyRelation || ''),
          csvEsc(e.emergencyPhone ? `'${e.emergencyPhone}` : ''),
          csvEsc(e.homeAddress || ''),
          csvEsc(
            e.homeLat != null && e.homeLng != null ? `${e.homeLat}, ${e.homeLng}` : ''
          ),
          csvEsc(e.homeSharelocUrl || ''),
          csvEsc(e.tanggalMulaiKerja || ''),
          csvEsc(e.bankName || ''),
          csvEsc(e.noRekening ? `'${e.noRekening}` : ''),
          csvEsc(e.npwp ? `'${e.npwp}` : ''),
          csvEsc(e.bpjsKesehatan ? `'${e.bpjsKesehatan}` : e.bpjs ? `'${e.bpjs}` : ''),
          csvEsc(e.bpjsKetenagakerjaan ? `'${e.bpjsKetenagakerjaan}` : ''),
          csvEsc(e.catatanHr || ''),
          csvEsc(e.ktpDriveUrl || ''),
          csvEsc(e.kkDriveUrl || ''),
          csvEsc(e.faceDriveUrl || ''),
        ].join(',')
      ),
    ].join('\n');

    const scheduleCsv = [
      ['ID', 'Nama_Karyawan', 'Posisi', 'Shift_Utama', 'Pola_Mingguan', 'Status_Hari_Ini', 'Realisasi_Hari_Ini', 'Override_Khusus'].join(','),
      ...state.employees.map((e) => {
        const daily = computeEmployeeDailySyncStatus(e, todayKey, state.attendance, state.loginLogs);
        const ovSummary = Object.entries(e.dateOverrides || {})
          .map(([dt, ov]) => `${dt}:${ov.status}(${ov.shift || '-'})`)
          .join(' | ');
        return [
          csvEsc(e.id),
          csvEsc(e.name),
          csvEsc(e.role),
          csvEsc(e.defaultShift || 'Shift Pagi'),
          csvEsc(formatWorkDaysSummary(e.workDays)),
          csvEsc(daily.schedule.status),
          csvEsc(daily.presenceLabel),
          csvEsc(ovSummary || '-'),
        ].join(',');
      }),
    ].join('\n');

    pendingEmployees.forEach((emp, idx) => {
      const polaSummary = formatWorkDaysSummary(emp.workDays);
      const daily = computeEmployeeDailySyncStatus(emp, todayKey, state.attendance, state.loginLogs);
      const overridesSummary =
        Object.entries(emp.dateOverrides || {})
          .map(([dt, ov]) => `${dt}: ${ov.status}${ov.note ? ` (${ov.note})` : ''}`)
          .join(' | ') || '-';
      const updated = emp.updatedAt || new Date().toISOString();
      const dp = getWibParts(updated);
      const safeName = cleanFileName(emp.name);
      const empIdSeg = emp.nik ? `NIK-${cleanFileName(emp.nik)}` : cleanFileName(emp.id);
      const folderSub = `${safeName}_${empIdSeg}`.slice(0, 90);

      const empMeta: Record<string, unknown> = { ...emp, polaSummary, folderSub };
      delete empMeta.photo;
      delete empMeta.ktpPhoto;
      delete empMeta.kkPhoto;

      items.push({
        id: emp.id,
        tanggal: updated,
        tanggalPendek: dp.date,
        sumber: emp.name,
        kategori: 'karyawan',
        ringkasan: `${emp.name} (${emp.role}) · ${emp.active === false ? 'Non-Aktif' : 'Aktif'} · ${polaSummary}`,
        namaFile: idx === 0 ? 'Daftar_Karyawan_KDKMP.csv' : '-',
        detail: empMeta,
        media:
          idx === 0
            ? {
                folder: 'karyawan',
                fileName: 'Daftar_Karyawan_KDKMP.csv',
                mimeType: 'text/csv',
                textContent: rosterCsv,
                overwrite: true,
              }
            : null,
      });

      const empNikSuffix = emp.nik ? `NIK-${cleanFileName(emp.nik)}` : cleanFileName(emp.id);
      const empKkSuffix = emp.noKk ? `KK-${cleanFileName(emp.noKk)}` : cleanFileName(emp.id);
      const docUploads: Array<{
        docKind: 'KTP' | 'KK' | 'FOTO_WAJAH';
        dataUrl?: string;
        fileName: string;
        label: string;
      }> = [
        { docKind: 'KTP', dataUrl: emp.ktpPhoto, fileName: `KTP_${safeName}_${empNikSuffix}.jpg`, label: 'Foto e-KTP' },
        { docKind: 'KK', dataUrl: emp.kkPhoto, fileName: `KK_${safeName}_${empKkSuffix}.jpg`, label: 'Foto KK' },
        { docKind: 'FOTO_WAJAH', dataUrl: emp.photo, fileName: `Foto_Wajah_${safeName}_${empNikSuffix}.jpg`, label: 'Foto Wajah' },
      ];
      docUploads.forEach((doc) => {
        if (!doc.dataUrl || !doc.dataUrl.startsWith('data:image/')) return;
        items.push({
          id: `${emp.id}_${doc.docKind}`,
          tanggal: updated,
          tanggalPendek: dp.date,
          sumber: emp.name,
          kategori: 'karyawan_doc',
          ringkasan: `${doc.label} · ${emp.name} (karyawan/${folderSub}/)`,
          namaFile: doc.fileName,
          detail: {
            employeeId: emp.id,
            employeeName: emp.name,
            docKind: doc.docKind,
            folderSub,
          },
          media: {
            folder: 'karyawan',
            subfolder: folderSub,
            fileName: doc.fileName,
            mimeType: 'image/jpeg',
            base64: doc.dataUrl,
            overwrite: true,
          },
        });
      });

      items.push({
        id: emp.id,
        tanggal: updated,
        tanggalPendek: dp.date,
        sumber: emp.name,
        kategori: 'jadwal',
        ringkasan: `${emp.name} (${emp.role}) · ${emp.defaultShift || 'Shift Pagi'} · ${polaSummary}`,
        namaFile: idx === 0 ? `Jadwal_${dp.date}.csv` : '-',
        detail: {
          ...empMeta,
          todayStatusLabel: `${daily.schedule.status} (${daily.presenceLabel})`,
          overridesSummary,
        },
        media:
          idx === 0
            ? {
                folder: 'jadwal',
                subfolder: dp.month,
                fileName: `Jadwal_${dp.date}.csv`,
                mimeType: 'text/csv',
                textContent: scheduleCsv,
                overwrite: true,
              }
            : null,
      });
    });
  }

  // 6. Request Admin
  const pendingRequests = (state.adminRequests || []).filter((x) => x.syncStatus === 'pending');
  if (pendingRequests.length > 0) {
    const reqCsv = [
      ['ID', 'Waktu_Request', 'Pemohon', 'Posisi', 'Kategori', 'Aksi', 'Target_Karyawan', 'Tanggal_Target', 'Alasan', 'Status_Approval', 'Diproses_Oleh', 'Catatan_Admin'].join(','),
      ...(state.adminRequests || []).map((rq) =>
        [
          csvEsc(rq.id),
          csvEsc(rq.createdAt),
          csvEsc(rq.requesterName),
          csvEsc(rq.requesterPosition),
          csvEsc(rq.requestType),
          csvEsc(rq.actionKind),
          csvEsc(rq.targetEmployeeName),
          csvEsc(rq.targetDate || '-'),
          csvEsc(rq.reason),
          csvEsc(rq.status),
          csvEsc(rq.reviewedBy || '-'),
          csvEsc(rq.adminNote || '-'),
        ].join(',')
      ),
    ].join('\n');

    pendingRequests.forEach((rq, idx) => {
      const dp = getWibParts(rq.createdAt);
      const detailSummary = [
        rq.targetRole ? `Posisi: ${rq.targetRole}` : '',
        rq.requestedScheduleStatus ? `Jadwal: ${rq.requestedScheduleStatus}` : '',
        rq.requestedShift ? `Shift: ${rq.requestedShift}` : '',
        rq.requestedAttendanceStatus ? `Absensi: ${rq.requestedAttendanceStatus}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      items.push({
        id: rq.id,
        tanggal: rq.createdAt,
        tanggalPendek: dp.date,
        sumber: rq.requesterName,
        kategori: 'request_admin',
        ringkasan: `[${rq.status}] ${rq.actionKind} - ${rq.targetEmployeeName}${detailSummary ? ` (${detailSummary})` : ''}`,
        namaFile: idx === 0 ? 'Rekap_Request_Admin_KDKMP.csv' : '-',
        detail: { ...rq },
        media:
          idx === 0
            ? {
                folder: 'karyawan',
                subfolder: `Request_Admin/${dp.month}`,
                fileName: 'Rekap_Request_Admin_KDKMP.csv',
                mimeType: 'text/csv',
                textContent: reqCsv,
                overwrite: true,
              }
            : null,
      });
    });
  }

  // 7. Absensi (Organized by Bulan/Tanggal_Jenis)
  for (const a of state.attendance.filter((x) => x.syncStatus === 'pending')) {
    const dp = getWibParts(a.timestampISO);
    const attSub = `${dp.month}/${dp.date}_${cleanFileName(a.status)}`;
    const attFname = a.photo
      ? `${dp.date}_${dp.time}_${cleanFileName(a.employeeName)}_${cleanFileName(a.status)}_${cleanFileName(a.id)}.jpg`
      : '-';
    items.push({
      id: a.id,
      tanggal: a.timestampISO || a.timestampText,
      tanggalPendek: dp.date,
      sumber: a.employeeName,
      kategori: 'absensi',
      ringkasan: `${a.status} - ${a.location}`,
      namaFile: attFname,
      detail: {
        id: a.id,
        employeeId: a.employeeId,
        employeeName: a.employeeName,
        status: a.status,
        timestampISO: a.timestampISO,
        timestampText: a.timestampText,
        location: a.location,
        lat: a.lat,
        lng: a.lng,
        alamat: a.alamat || '',
        note: a.note || '',
        isRevised: Boolean(a.isRevised),
      },
      media:
        a.photo && a.photo.startsWith('data:image')
          ? {
              folder: 'absensi',
              subfolder: attSub,
              fileName: attFname,
              mimeType: 'image/jpeg',
              base64: a.photo,
            }
          : null,
    });
  }

  // 8. Subsidi (Master Index + Cross-Referenced Drive Folder Nama_NIK_KK + KTP/KK + Monthly CSV)
  const pendingSubsidy = state.subsidyRecords.filter((x) => x.syncStatus === 'pending');
  if (pendingSubsidy.length > 0) {
    const citizenMaster = new Map<
      string,
      {
        nik: string;
        kk: string;
        name: string;
        address: string;
        ktpDriveUrl: string;
        kkDriveUrl: string;
        lastDate: string;
        count: number;
      }
    >();
    for (const rec of state.subsidyRecords) {
      const cNik = String(rec.nik || '').replace(/\D/g, '') || rec.nik;
      const cKk = String(rec.kk || '').replace(/\D/g, '') || rec.kk;
      const ex = citizenMaster.get(cNik);
      if (!ex) {
        citizenMaster.set(cNik, {
          nik: cNik,
          kk: cKk,
          name: rec.name,
          address: rec.address,
          ktpDriveUrl: rec.ktpDriveUrl || '',
          kkDriveUrl: rec.kkDriveUrl || '',
          lastDate: rec.date,
          count: 1,
        });
      } else {
        ex.count += 1;
        if (!ex.ktpDriveUrl && rec.ktpDriveUrl) ex.ktpDriveUrl = rec.ktpDriveUrl;
        if (!ex.kkDriveUrl && rec.kkDriveUrl) ex.kkDriveUrl = rec.kkDriveUrl;
      }
    }

    const masterCsv = [
      [
        'NIK',
        'No_KK',
        'Nama_Penerima',
        'Alamat',
        'Folder_Drive',
        'Link_Foto_KTP',
        'Link_Foto_KK',
        'Jumlah_Transaksi',
        'Terakhir_Transaksi',
      ].join(','),
      ...Array.from(citizenMaster.values()).map((c) => {
        const folderLabel = `${cleanFileName(c.name)}_NIK-${cleanFileName(c.nik)}_KK-${cleanFileName(c.kk)}`.slice(
          0,
          110
        );
        return [
          csvEsc(c.nik ? `'${c.nik}` : ''),
          csvEsc(c.kk ? `'${c.kk}` : ''),
          csvEsc(c.name),
          csvEsc(c.address),
          csvEsc(folderLabel),
          csvEsc(c.ktpDriveUrl),
          csvEsc(c.kkDriveUrl),
          csvEsc(c.count),
          csvEsc(c.lastDate),
        ].join(',');
      }),
    ].join('\n');

    pendingSubsidy.forEach((r, idx) => {
      const dp = getWibParts(r.date);
      const cleanNik = String(r.nik || '').replace(/\D/g, '') || cleanFileName(r.nik);
      const cleanKk = String(r.kk || '').replace(/\D/g, '') || cleanFileName(r.kk);
      const safeName = cleanFileName(r.name || 'Penerima');
      const folderSub = `${safeName}_NIK-${cleanNik}_KK-${cleanKk}`.slice(0, 110);
      const masterInfo = citizenMaster.get(cleanNik);
      const knownKtpUrl = r.ktpDriveUrl || masterInfo?.ktpDriveUrl || '';
      const knownKkUrl = r.kkDriveUrl || masterInfo?.kkDriveUrl || '';
      const knownSelfieUrl = r.selfieDriveUrl || '';

      const baseDetail: Record<string, unknown> = {
        id: r.id,
        date: r.date,
        monthKey: r.monthKey || dp.month,
        nik: cleanNik,
        kk: cleanKk,
        name: r.name,
        address: r.address,
        itemId: r.itemId,
        itemName: r.itemName,
        qty: r.qty,
        total: r.total,
        verifiedBy: r.verifiedBy,
        folderSub,
        ...(r.programType ? { programType: r.programType } : {}),
        ...(r.rdkkId ? { rdkkId: r.rdkkId } : {}),
        ...(r.kelompokTani ? { kelompokTani: r.kelompokTani } : {}),
        ...(r.fertilizerType ? { fertilizerType: r.fertilizerType } : {}),
        ...(r.unitKg !== undefined ? { unitKg: r.unitKg } : {}),
        ...(r.musimTanam ? { musimTanam: r.musimTanam } : {}),
        ...(typeof r.lat === 'number' ? { lat: r.lat } : {}),
        ...(typeof r.lng === 'number' ? { lng: r.lng } : {}),
        ...(knownKtpUrl ? { ktpDriveUrl: knownKtpUrl } : {}),
        ...(knownKkUrl ? { kkDriveUrl: knownKkUrl } : {}),
        ...(knownSelfieUrl ? { selfieDriveUrl: knownSelfieUrl } : {}),
      };

      items.push({
        id: r.id,
        tanggal: r.date,
        tanggalPendek: dp.date,
        sumber: r.name,
        kategori: 'subsidi',
        ringkasan: `${r.name} · ${r.itemName} x${r.qty} (NIK ${cleanNik} · KK ${cleanKk})`,
        namaFile: idx === 0 ? 'Master_Penerima_Subsidi_KDKMP.csv' : `subsidi/${folderSub}/`,
        detail: baseDetail,
        media:
          idx === 0
            ? {
                folder: 'subsidi',
                fileName: 'Master_Penerima_Subsidi_KDKMP.csv',
                mimeType: 'text/csv',
                textContent: masterCsv,
                overwrite: true,
              }
            : null,
      });

      const hasKtp = r.ktpPhoto && r.ktpPhoto.startsWith('data:image');
      const hasKk = r.kkPhoto && r.kkPhoto.startsWith('data:image');
      const ktpFile = `KTP_${safeName}_NIK-${cleanNik}_KK-${cleanKk}.jpg`;
      const kkFile = `KK_${safeName}_KK-${cleanKk}_NIK-${cleanNik}.jpg`;

      if (hasKtp && !knownKtpUrl) {
        items.push({
          id: `${r.id}_KTP`,
          tanggal: r.date,
          tanggalPendek: dp.date,
          sumber: r.name,
          kategori: 'subsidi_doc',
          ringkasan: `KTP ${r.name} (NIK ${cleanNik} · KK ${cleanKk})`,
          namaFile: ktpFile,
          detail: {
            txId: r.id,
            nik: cleanNik,
            kk: cleanKk,
            name: r.name,
            address: r.address,
            docKind: 'KTP',
            folderSub,
          },
          media: {
            folder: 'subsidi',
            subfolder: folderSub,
            fileName: ktpFile,
            mimeType: 'image/jpeg',
            base64: r.ktpPhoto,
            overwrite: true,
          },
        });
      }

      if (hasKk && !knownKkUrl) {
        items.push({
          id: `${r.id}_KK`,
          tanggal: r.date,
          tanggalPendek: dp.date,
          sumber: r.name,
          kategori: 'subsidi_doc',
          ringkasan: `KK ${r.name} (KK ${cleanKk} · NIK ${cleanNik})`,
          namaFile: kkFile,
          detail: {
            txId: r.id,
            nik: cleanNik,
            kk: cleanKk,
            name: r.name,
            address: r.address,
            docKind: 'KK',
            folderSub,
          },
          media: {
            folder: 'subsidi',
            subfolder: folderSub,
            fileName: kkFile,
            mimeType: 'image/jpeg',
            base64: r.kkPhoto,
            overwrite: true,
          },
        });
      }
      const hasSelfie = r.selfiePhoto && r.selfiePhoto.startsWith('data:image');
      const selfieFile = `SELFIE_${safeName}_NIK-${cleanNik}.jpg`;
      if (hasSelfie && !knownSelfieUrl) {
        items.push({
          id: `${r.id}_SELFIE`,
          tanggal: r.date,
          tanggalPendek: dp.date,
          sumber: r.name,
          kategori: 'subsidi_doc',
          ringkasan: `Selfie Wajah ${r.name} (NIK ${cleanNik})`,
          namaFile: selfieFile,
          detail: {
            txId: r.id,
            nik: cleanNik,
            kk: cleanKk,
            name: r.name,
            address: r.address,
            docKind: 'SELFIE',
            folderSub,
          },
          media: {
            folder: 'subsidi',
            subfolder: folderSub,
            fileName: selfieFile,
            mimeType: 'image/jpeg',
            base64: r.selfiePhoto,
            overwrite: true,
          },
        });
      }
    });
  }

  // 8b. Master e-RDKK Pupuk Bersubsidi & Kelompok Tani (RDKK_Pupuk)
  for (const rdk of (state.rdkkRecipients || []).filter((x) => x.syncStatus === 'pending')) {
    const dp = getWibParts(rdk.uploadedAt);
    items.push({
      id: rdk.id || `RDKK-${rdk.nik}`,
      tanggal: rdk.uploadedAt || new Date().toISOString(),
      tanggalPendek: dp.date,
      sumber: rdk.kelompokTani || rdk.nama,
      kategori: 'rdkk_pupuk',
      ringkasan: `[e-RDKK] ${rdk.nama} (${rdk.kelompokTani}) · Urea ${rdk.kuotaUreaKg}kg · NPK ${rdk.kuotaNpkKg}kg`,
      namaFile: '-',
      detail: { ...rdk },
    });
  }

  // 9. Sarpras (Organized by Kategori_Lokasi)
  for (const s of state.sarpras.filter((x) => x.syncStatus === 'pending')) {
    const dp = getWibParts(s.tglCekTerakhir);
    const srpSub = `${cleanFileName(s.kategori)}_${cleanFileName(s.lokasi)}`;
    const srpFname = s.foto
      ? `${dp.date}_${cleanFileName(s.kode)}_${cleanFileName(s.nama)}_${cleanFileName(s.kondisi)}.jpg`
      : '-';
    items.push({
      id: s.kode || s.id,
      tanggal: s.tglCekTerakhir,
      tanggalPendek: dp.date,
      sumber: s.lokasi,
      kategori: 'sarpras',
      ringkasan: `${s.nama} (${s.kondisi})`,
      namaFile: srpFname,
      detail: {
        id: s.id,
        kode: s.kode,
        nama: s.nama,
        kategori: s.kategori,
        jumlah: s.jumlah,
        lokasi: s.lokasi,
        kondisi: s.kondisi,
        tglCekTerakhir: s.tglCekTerakhir,
        catatan: s.catatan,
        lat: s.lat ?? null,
        lng: s.lng ?? null,
        alamat: s.alamat || '',
        lastPhotoTimestamp: s.lastPhotoTimestamp || '',
      },
      media:
        s.foto && s.foto.startsWith('data:image')
          ? {
              folder: 'sarpras',
              subfolder: srpSub,
              fileName: srpFname,
              mimeType: 'image/jpeg',
              base64: s.foto,
              overwrite: true,
            }
          : null,
    });
  }

  // 10. Armada Kendaraan (Armada_Kendaraan sheet & Drive Nopol_Nama/Unit/)
  for (const v of state.vehicles.filter((x) => x.syncStatus === 'pending')) {
    const unitSub = `${cleanFileName(v.nopol)}_${cleanFileName(v.nama)}/Unit`;
    const unitFname = v.foto
      ? `Foto_Unit_${cleanFileName(v.kode)}_${cleanFileName(v.nopol)}.jpg`
      : '-';
    items.push({
      id: v.kode || v.id,
      tanggal: v.servisBerikutnyaTgl || new Date().toISOString(),
      tanggalPendek: todayKey,
      sumber: v.driverUtama || v.nopol,
      kategori: 'armada',
      ringkasan: `[Armada] ${v.nama} (${v.nopol}) · ${v.odometerKm} km · ${v.status}`,
      namaFile: unitFname,
      detail: { ...v, recordKind: 'vehicle' },
      media:
        v.foto && v.foto.startsWith('data:image')
          ? {
              folder: 'kendaraan',
              subfolder: unitSub,
              fileName: unitFname,
              mimeType: 'image/jpeg',
              base64: v.foto,
              overwrite: true,
            }
          : null,
    });
  }

  // 11. Log BBM, Servis, Cek Kendaraan & Operasional (Drive Nopol_Nama/{YYYY-MM}_{SubType}/)
  for (const vl of state.vehicleLogs.filter((x) => x.syncStatus === 'pending')) {
    const dp = getWibParts(vl.date);
    const typeTag =
      vl.type === 'BBM'
        ? 'BBM'
        : vl.type === 'Perawatan'
          ? 'Servis'
          : vl.type === 'Cek Kendaraan'
            ? 'Cek_Unit'
            : 'Operasional';
    const vehSub = `${cleanFileName(vl.nopol)}_${cleanFileName(vl.vehicleName)}/${dp.month}_${typeTag}`;
    const fname = vl.photo
      ? `${dp.date}_${typeTag}_${cleanFileName(vl.driverName)}_${vl.odometerKm}km_${cleanFileName(vl.id)}.jpg`
      : '-';
    const label =
      vl.type === 'BBM'
        ? `BBM ${vl.liters || 0}L (${formatRp(vl.cost)})`
        : vl.type === 'Perawatan'
          ? `Servis ${vl.serviceCategory || 'Perawatan'} (${formatRp(vl.cost)})`
          : vl.type === 'Cek Kendaraan'
            ? `Cek Unit: ${vl.checkResult || 'Selesai'}${vl.engineCheck?.engineStarted ? ' (Mesin Dicek)' : ''}`
            : `Operasional ${vl.rute || ''}`;
    items.push({
      id: vl.id,
      tanggal: vl.date,
      tanggalPendek: dp.date,
      sumber: vl.driverName || vl.nopol,
      kategori: 'kendaraan',
      ringkasan: `${vl.vehicleName} (${vl.nopol}) · ${label} · ${vl.odometerKm} km`,
      namaFile: fname,
      detail: { ...vl, recordKind: 'vehicleLog' },
      media:
        vl.photo && vl.photo.startsWith('data:image')
          ? {
              folder: 'kendaraan',
              subfolder: vehSub,
              fileName: fname,
              mimeType: 'image/jpeg',
              base64: vl.photo,
            }
          : null,
    });
  }

  // 12. POS (Organized by pos/{YYYY-MM}/{YYYY-MM-DD}/)
  for (const t of state.transactions.filter((x) => x.syncStatus === 'pending')) {
    const dp = getWibParts(t.date);
    const hasTfPhoto = Boolean(t.transferPhoto && t.transferPhoto.startsWith('data:image'));
    const tfFname = hasTfPhoto
      ? `${dp.date}_${dp.time}_${cleanFileName(t.method)}_${cleanFileName(t.cashier)}_Rp${Math.round(t.total)}_${cleanFileName(t.id)}.jpg`
      : '-';
    items.push({
      id: t.id,
      tanggal: t.date,
      tanggalPendek: dp.date,
      sumber: t.cashier,
      kategori: 'pos',
      ringkasan: `${t.method} ${formatRp(t.total)}${typeof t.transferNominal === 'number' ? ` · ${t.method === 'QRIS' ? 'QRIS' : 'TF'} ${formatRp(t.transferNominal)}` : ''}${t.paymentRefCode ? ` · Ref ${t.paymentRefCode}` : ''}`,
      namaFile: tfFname,
      detail: {
        id: t.id,
        date: t.date,
        dateText: formatDateTimeID(t.date),
        items: t.items,
        total: t.total,
        paid: t.paid,
        change: t.change,
        method: t.method,
        cashier: t.cashier,
        ...(typeof t.transferNominal === 'number' ? { transferNominal: t.transferNominal } : {}),
        ...(t.paymentRefCode ? { paymentRefCode: t.paymentRefCode } : {}),
        ...(t.paymentChannel ? { paymentChannel: t.paymentChannel } : {}),
        ...(t.paymentTimeText ? { paymentTimeText: t.paymentTimeText } : {}),
        ...(t.paymentSender ? { paymentSender: t.paymentSender } : {}),
        ...(t.paymentNote ? { paymentNote: t.paymentNote } : {}),
      },
      ...(hasTfPhoto && t.transferPhoto
        ? {
            media: {
              folder: 'pos',
              subfolder: `${dp.month}/${dp.date}`,
              fileName: tfFname,
              mimeType: 'image/jpeg',
              base64: t.transferPhoto,
            },
          }
        : {}),
    });
  }

  // 13. Mutasi Gudang
  for (const l of state.stockLogs.filter((x) => x.syncStatus === 'pending')) {
    const dp = getWibParts(l.date);
    items.push({
      id: l.id,
      tanggal: l.date,
      tanggalPendek: dp.date,
      sumber: l.productName,
      kategori: 'gudang',
      ringkasan: `${l.type} (${l.qty >= 0 ? '+' : ''}${l.qty}) - ${l.note}`,
      namaFile: '-',
      detail: { ...l },
    });
  }

  // 13b. Terima Barang / STB & Faktur (Terima_Barang_STB + terima_barang/{YYYY-MM}/{YYYY-MM-DD}_{DocNo}/)
  for (const gr of (state.goodsReceipts || []).filter((x) => x.syncStatus === 'pending')) {
    const dp = getWibParts(gr.receivedAtISO);
    const totalQty = (gr.items || []).reduce((sum, it) => sum + safeNum(it.qty, 0), 0);
    const firstPhoto = [...(gr.documentPhotos || []), ...(gr.handoverPhotos || [])].find(
      (p) => p.photo && p.photo.startsWith('data:image')
    );
    const docSlug = cleanFileName(`${gr.docType}_${gr.docNumber || gr.id}`);
    const fname = firstPhoto
      ? `${dp.date}_${dp.time}_STB_${docSlug}_${cleanFileName(gr.supplier || 'Supplier')}.jpg`
      : '-';
    items.push({
      id: gr.id,
      tanggal: gr.receivedAtISO,
      tanggalPendek: dp.date,
      sumber: gr.supplier || gr.receiverName || 'Supplier',
      kategori: 'terima_barang',
      ringkasan: `[${gr.docType}] ${gr.docNumber || gr.id} · ${gr.supplier || '-'} · ${(gr.items || []).length} item (${totalQty} unit)${gr.totalAmount ? ` · ${formatRp(gr.totalAmount)}` : ''}`,
      namaFile: fname,
      detail: {
        ...gr,
        handoverPhotos: (gr.handoverPhotos || []).map((p) => ({ ...p, photo: '' })),
        documentPhotos: (gr.documentPhotos || []).map((p) => ({ ...p, photo: '' })),
      },
      ...(firstPhoto
        ? {
            media: {
              folder: 'terima_barang',
              subfolder: `${dp.month}/${dp.date}_${docSlug}`,
              fileName: fname,
              mimeType: 'image/jpeg',
              base64: firstPhoto.photo,
            },
          }
        : {}),
    });
  }

  // 14. Open Shift (shift/{YYYY-MM}/{YYYY-MM-DD}_OPEN_{Shift}_{Petugas}/)
  if (state.activeShift && state.activeShift.syncStatus === 'pending') {
    const os = state.activeShift;
    const dp = getWibParts(os.openedAt);
    const shiftSlug = cleanFileName(os.shiftName || state.activeLogin?.shift || 'Shift');
    const hasPhoto = Boolean(os.selfiePhoto && os.selfiePhoto.startsWith('data:image'));
    const fname = hasPhoto
      ? `${dp.date}_${dp.time}_OPEN_SELFIE_${shiftSlug}_${cleanFileName(os.openedBy)}_${cleanFileName(os.id)}.jpg`
      : '-';
    items.push({
      id: os.id,
      tanggal: os.openedAt,
      tanggalPendek: dp.date,
      sumber: os.openedBy,
      kategori: 'open_shift',
      ringkasan: `Open Shift (${os.shiftName || '-'}) · Modal Awal ${formatRp(os.modalAwal)}${os.catatanPenting || os.catatan ? ` · ${os.catatanPenting || os.catatan}` : ''}`,
      namaFile: fname,
      detail: {
        id: os.id,
        openedAt: os.openedAt,
        openedBy: os.openedBy,
        shiftName: os.shiftName || state.activeLogin?.shift || '',
        modalAwal: os.modalAwal,
        catatan: os.catatan,
        catatanPenting: os.catatanPenting || os.catatan || '',
        lat: os.lat ?? null,
        lng: os.lng ?? null,
        alamat: os.alamat || '',
        photoTimestamp: os.photoTimestamp || os.openedAt,
        role: os.role,
      },
      ...(hasPhoto && os.selfiePhoto
        ? {
            media: {
              folder: 'shift',
              subfolder: `${dp.month}/${dp.date}_OPEN_${shiftSlug}_${cleanFileName(os.openedBy)}`,
              fileName: fname,
              mimeType: 'image/jpeg',
              base64: os.selfiePhoto,
            },
          }
        : {}),
    });
  }

  // 15. Tutup Shift / Serah Terima Shift Pagi (shift/{YYYY-MM}/{YYYY-MM-DD}_CLOSE_{Shift}_{Petugas}/)
  for (const sh of state.shifts.filter((x) => x.syncStatus === 'pending')) {
    const dp = getWibParts(sh.date);
    const isHandover = sh.closeType === 'handover';
    const shiftLabel = sh.shiftName || (isHandover ? 'Shift Pagi' : 'Shift Siang');
    const shiftSlug = cleanFileName(shiftLabel);
    const shiftSub = `${dp.month}/${dp.date}_CLOSE_${shiftSlug}_${cleanFileName(sh.cashier)}`;
    const mediaList: Array<{ doc: 'SELFIE' | 'STRUK' | 'TOKEN' | 'CCTV' | 'TRANSFER'; label: string; data: string }> = [];
    if (!isHandover) {
      if (sh.closeSelfiePhoto && sh.closeSelfiePhoto.startsWith('data:image')) {
        mediaList.push({ doc: 'SELFIE', label: 'Selfie Petugas Close Shift (GPS)', data: sh.closeSelfiePhoto });
      }
      if (sh.strukPhoto && sh.strukPhoto.startsWith('data:image')) {
        mediaList.push({ doc: 'STRUK', label: 'Struk Close Shift', data: sh.strukPhoto });
      }
      if (sh.tokenListrikPhoto && sh.tokenListrikPhoto.startsWith('data:image')) {
        mediaList.push({ doc: 'TOKEN', label: `Token Listrik (${sh.sisaTokenListrik || '-'} kWh)`, data: sh.tokenListrikPhoto });
      }
      if (sh.cctvPhoto && sh.cctvPhoto.startsWith('data:image')) {
        mediaList.push({ doc: 'CCTV', label: 'CCTV Terakhir', data: sh.cctvPhoto });
      }
      if (sh.buktiTransferPhoto && sh.buktiTransferPhoto.startsWith('data:image')) {
        mediaList.push({ doc: 'TRANSFER', label: `Bukti Transfer ${formatRp(sh.nominalTransfer ?? 0)}`, data: sh.buktiTransferPhoto });
      }
    }
    const baseDetail = {
      id: sh.id,
      date: sh.date,
      periodStart: sh.periodStart,
      periodEnd: sh.periodEnd,
      role: sh.role,
      cashier: sh.cashier,
      openShiftId: sh.openShiftId || '',
      closeType: isHandover ? 'handover' : 'full',
      shiftName: shiftLabel,
      photoCount: mediaList.length,
      modalAwal: sh.modalAwal ?? 0,
      txCount: sh.txCount,
      tunai: sh.tunai,
      nonTunai: sh.nonTunai,
      fisik: sh.fisik,
      diff: sh.diff,
      alasan: sh.alasan,
      catatanPenting: sh.catatanPenting || '',
      nilaiStrukCloseShift: sh.nilaiStrukCloseShift ?? 0,
      totalKasStruk: sh.totalKasStruk ?? 0,
      totalQrisStruk: sh.totalQrisStruk ?? 0,
      totalOmsetStruk: sh.totalOmsetStruk ?? 0,
      sisaTokenListrik: sh.sisaTokenListrik || '',
      nominalTransfer: sh.nominalTransfer ?? 0,
      googleFormUrl: sh.googleFormUrl || '',
      activityCount: sh.activityCount ?? 0,
    };

    if (mediaList.length === 0) {
      items.push({
        id: sh.id,
        tanggal: sh.date,
        tanggalPendek: dp.date,
        sumber: sh.cashier,
        kategori: 'shift',
        ringkasan: isHandover
          ? `Serah Terima Shift Pagi (Manual) · Fisik ${formatRp(sh.fisik)} · Tunai ${formatRp(sh.tunai)} · QRIS ${formatRp(sh.totalQrisStruk ?? 0)} · TF ${formatRp(sh.nominalTransfer ?? 0)}`
          : `Close Shift (${shiftLabel}) · Struk ${formatRp(sh.nilaiStrukCloseShift ?? 0)} · Selisih ${formatRp(sh.diff)}`,
        namaFile: '-',
        detail: baseDetail,
      });
    } else {
      for (const m of mediaList) {
        const fname = `${dp.date}_CLOSE_${m.doc}_${shiftSlug}_${cleanFileName(sh.cashier)}_${cleanFileName(sh.id)}.jpg`;
        items.push({
          id: `${sh.id}_${m.doc}`,
          tanggal: sh.date,
          tanggalPendek: dp.date,
          sumber: sh.cashier,
          kategori: 'shift',
          ringkasan: `Close Shift (${shiftLabel} · ${sh.cashier}) · ${m.label}`,
          namaFile: fname,
          detail: { ...baseDetail, doc: m.doc },
          media: {
            folder: 'shift',
            subfolder: shiftSub,
            fileName: fname,
            mimeType: 'image/jpeg',
            base64: m.data,
          },
        });
      }
    }
  }

  // 16. Login Portal (login/{YYYY-MM}/{YYYY-MM-DD}/)
  for (const lg of state.loginLogs.filter((x) => x.syncStatus === 'pending')) {
    const dp = getWibParts(lg.timestampISO);
    const fname = lg.photo
      ? `${dp.date}_${dp.time}_${cleanFileName(lg.name)}_${cleanFileName(lg.position)}_${cleanFileName(lg.shift)}_${cleanFileName(lg.id)}.jpg`
      : '-';
    items.push({
      id: lg.id,
      tanggal: lg.timestampISO || lg.timestampText,
      tanggalPendek: dp.date,
      sumber: lg.name,
      kategori: 'login',
      ringkasan: `Login ${lg.position} · ${lg.shift} · ${lg.location}`,
      namaFile: fname,
      detail: {
        id: lg.id,
        name: lg.name,
        position: lg.position,
        shift: lg.shift,
        timestampISO: lg.timestampISO,
        timestampText: lg.timestampText,
        dateText: lg.dateText,
        timeText: lg.timeText,
        location: lg.location,
        alamat: lg.alamat,
        lat: lg.lat,
        lng: lg.lng,
      },
      media:
        lg.photo && lg.photo.startsWith('data:image')
          ? {
              folder: 'login',
              subfolder: `${dp.month}/${dp.date}`,
              fileName: fname,
              mimeType: 'image/jpeg',
              base64: lg.photo,
            }
          : null,
    });
  }

  // 17. Audit Logs
  for (const au of state.auditLogs.filter((x) => x.syncStatus === 'pending').slice(0, 500)) {
    const dp = getWibParts(au.date);
    items.push({
      id: au.id,
      tanggal: au.date,
      tanggalPendek: dp.date,
      sumber: au.userName || au.role,
      kategori: 'audit',
      ringkasan: `[${au.shiftLabel || 'Shift'}] ${au.action} - ${au.detail}`,
      namaFile: '-',
      detail: { ...au },
    });
  }

  return items;
}

export async function pushCloudViaProxy(
  url: string | undefined,
  state: AppState,
  syncToken?: string,
  adminToken?: string,
  tenantId?: string
): Promise<{ ok: boolean; error?: string; errorCode?: string; syncedCount?: number }> {
  const pendingItems = collectPendingItems(state);
  const pendingArchives = state.reportArchives.filter((x) => x.syncStatus === 'pending');

  if (pendingItems.length === 0 && pendingArchives.length === 0) {
    return { ok: true, syncedCount: 0 };
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
  const trimmedUrl = (url || '').trim();
  const urlField = trimmedUrl ? { url: trimmedUrl } : {};
  const tokenField = syncToken ? { syncToken } : {};
  const tenantField = tenantId ? { tenantId } : {};

  const photoItems = pendingItems.filter((it) => it.media?.base64);
  const textItems = pendingItems.filter((it) => !it.media?.base64);
  const TEXT_BATCH_SIZE = 8;
  const totalRequests =
    Math.ceil(textItems.length / TEXT_BATCH_SIZE) +
    photoItems.length +
    (pendingArchives.length > 0 ? 1 : 0);
  let requestIdx = 0;
  let syncedCount = 0;

  const postBatch = async (payload: Record<string, unknown>, fallbackError: string) => {
    requestIdx += 1;
    const isLast = requestIdx >= totalRequests;
    const body = {
      ...urlField,
      ...tokenField,
      ...tenantField,
      payload: isLast
        ? { ...payload, ...tenantField }
        : { ...payload, ...tenantField, skipSummaryRefresh: true },
    };
    try {
      const res = await fetch('/api/cloud/push', {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        errorCode?: string;
      };
      if (!res.ok || !json.ok) {
        const rawErr = json.error || fallbackError;
        const cleanErr = /aborted|timeout/i.test(rawErr)
          ? 'Koneksi ke Google Apps Script terlalu lama (timeout). Tunggu beberapa detik lalu coba kirim ulang.'
          : rawErr;
        return { ok: false as const, error: cleanErr, errorCode: json.errorCode };
      }
      return { ok: true as const };
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const cleanErr = /aborted|timeout/i.test(msg)
        ? 'Koneksi ke Google Apps Script terputus karena terlalu lama (timeout). Coba kirim ulang.'
        : msg || fallbackError;
      return { ok: false as const, error: cleanErr };
    }
  };

  for (let i = 0; i < textItems.length; i += TEXT_BATCH_SIZE) {
    const batch = textItems.slice(i, i + TEXT_BATCH_SIZE);
    const r = await postBatch({ items: batch }, 'Gagal mengirim batch transaksi ke Cloud.');
    if (!r.ok) {
      return {
        ok: false,
        syncedCount,
        errorCode: r.errorCode,
        error: syncedCount > 0 ? `${syncedCount} item terkirim, lalu terhenti: ${r.error}` : r.error,
      };
    }
    syncedCount += batch.length;
  }

  for (const item of photoItems) {
    const r = await postBatch({ items: [item] }, `Gagal sinkron item ${item.id}.`);
    if (!r.ok) {
      return {
        ok: false,
        syncedCount,
        errorCode: r.errorCode,
        error: syncedCount > 0 ? `${syncedCount} item terkirim, lalu terhenti: ${r.error}` : r.error,
      };
    }
    syncedCount += 1;
  }

  if (pendingArchives.length > 0) {
    const r = await postBatch(
      { items: [], reportArchives: pendingArchives },
      'Gagal mengirim arsip laporan.'
    );
    if (!r.ok) {
      return {
        ok: false,
        syncedCount,
        errorCode: r.errorCode,
        error: syncedCount > 0 ? `${syncedCount} item terkirim, lalu terhenti: ${r.error}` : r.error,
      };
    }
    syncedCount += pendingArchives.length;
  }

  return { ok: true, syncedCount };
}

function parseDetailJson(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object') return raw as Record<string, unknown>;
  if (typeof raw === 'string' && raw.trim().startsWith('{')) {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
}

function mergeByKey<T extends { id?: string; kode?: string; syncStatus?: string }>(
  localArr: T[],
  serverArr: T[],
  keyFn: (item: T) => string
): T[] {
  const map = new Map<string, T>();
  for (const item of localArr) {
    const k = keyFn(item);
    if (k) map.set(k, item);
  }
  for (const row of serverArr) {
    const k = keyFn(row);
    if (!k) continue;
    const existing = map.get(k);
    if (existing && existing.syncStatus === 'pending') continue;
    map.set(k, existing ? { ...existing, ...row } : row);
  }
  return Array.from(map.values());
}

export async function pullCloudViaProxy(
  url: string | undefined,
  currentState: AppState,
  syncToken?: string,
  adminToken?: string,
  tenantId?: string
): Promise<{ ok: boolean; error?: string; errorCode?: string; nextState?: AppState; pulledAt?: string }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
  const trimmedUrl = (url || '').trim();
  try {
    const res = await fetch('/api/cloud/pull', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ...(trimmedUrl ? { url: trimmedUrl } : {}),
        ...(syncToken ? { syncToken } : {}),
        ...(tenantId ? { tenantId } : {}),
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      errorCode?: string;
      pulledAt?: string;
      data?: Record<string, Array<Record<string, unknown>>>;
    };
    if (!res.ok || !json.ok || !json.data) {
      const rawErr = json.error || 'Gagal menarik data live dari Sheets.';
      const cleanErr = /aborted|timeout/i.test(rawErr)
        ? 'Koneksi ke Google Apps Script terlalu lama (timeout). Tunggu beberapa detik lalu coba tarik ulang.'
        : rawErr;
      return { ok: false, error: cleanErr, errorCode: json.errorCode };
    }

    const d = json.data;
    const next: AppState = { ...currentState };

  if (Array.isArray(d.Stok_Barang_Gudang) && d.Stok_Barang_Gudang.length > 0) {
    const serverProds: Product[] = d.Stok_Barang_Gudang.map((r) => {
      const det = parseDetailJson(r.Detail_JSON);
      return {
        id: String(det.id || r.ID || ''),
        sku: String(det.sku || r.SKU || ''),
        name: String(det.name || r.Nama_Barang || '-'),
        category: ((det.category || r.Kategori) === 'Subsidi' ? 'Subsidi' : 'Reguler'),
        buyPrice: safeNum(det.buyPrice ?? r.Harga_Beli_Rp ?? r.Harga_Beli, 0),
        sellPrice: safeNum(det.sellPrice ?? r.Harga_Jual_Rp ?? r.Harga_Jual, 0),
        stock: safeNum(det.stock ?? r.Stok_Tersedia ?? r.Stok, 0),
        inTransit: safeNum(det.inTransit ?? r.In_Transit ?? r.Dalam_Perjalanan, 0),
        minStock: safeNum(det.minStock ?? r.Min_Stok, 0),
        unit: String(det.unit || r.Satuan || 'Pcs'),
        batch: String(det.batch || r.Batch_Lot || r.Batch || '-'),
        expDate: String(det.expDate || r.Exp_Date || r.Expired || '-'),
        ...(det.publishToMart !== undefined ? { publishToMart: Boolean(det.publishToMart) } : {}),
        ...(det.martDescription ? { martDescription: String(det.martDescription) } : {}),
        ...(det.martPhotoUrl ? { martPhotoUrl: String(det.martPhotoUrl) } : {}),
        syncStatus: 'synced',
      };
    });
    next.products = mergeByKey(currentState.products, serverProds, (x) => x.id);
  }

  if (Array.isArray(d.Simpan_Pinjam) && d.Simpan_Pinjam.length > 0) {
    const cleanCell = (v: unknown) => String(v ?? '').replace(/^'/, '').trim();
    const serverMembers: Member[] = d.Simpan_Pinjam.map((r) => {
      const det = parseDetailJson(r.Detail_JSON);
      const sav = (det.savings && typeof det.savings === 'object' ? det.savings : {}) as Record<string, unknown>;
      return {
        id: String(det.id || r.ID || ''),
        name: String(det.name || r.Nama_Anggota || r.Nama || '-'),
        nik: cleanCell(det.nik || r.NIK),
        kk: cleanCell(det.kk || r.No_KK || r.KK),
        phone: cleanCell(det.phone || r.No_HP),
        address: String(det.address || r.Alamat || '-'),
        savings: {
          pokok: safeNum(sav.pokok ?? r.Simpanan_Pokok_Rp ?? r.Pokok, 0),
          wajib: safeNum(sav.wajib ?? r.Simpanan_Wajib_Rp ?? r.Wajib, 0),
          sukarela: safeNum(sav.sukarela ?? r.Simpanan_Sukarela_Rp ?? r.Sukarela, 0),
        },
        syncStatus: 'synced',
      };
    });
    next.members = mergeByKey(currentState.members, serverMembers, (x) => x.id);
  }

  if (Array.isArray(d.Pinjaman_Anggota) && d.Pinjaman_Anggota.length > 0) {
    const serverLoans: Loan[] = d.Pinjaman_Anggota.map((r) => {
      const det = parseDetailJson(r.Detail_JSON);
      return {
        id: String(det.id || r.ID || ''),
        memberId: String(det.memberId || r.ID_Anggota || r.Member_ID || ''),
        amount: safeNum(det.amount ?? r.Plafon_Pinjaman_Rp ?? r.Plafon, 0),
        paidAmount: safeNum(det.paidAmount ?? r.Sudah_Dibayar_Rp ?? r.Terbayar, 0),
        tenor: safeNum(det.tenor ?? r.Tenor_Bulan ?? r.Tenor, 1),
        status: (det.status || r.Status) === 'Lunas' ? 'Lunas' : 'Aktif',
        purpose: String(det.purpose || r.Keperluan || '-'),
        createdAt: det.createdAt ? String(det.createdAt) : r.Tanggal ? String(r.Tanggal) : undefined,
        syncStatus: 'synced',
      };
    });
    next.loans = mergeByKey(currentState.loans, serverLoans, (x) => x.id);
  }

  if (Array.isArray(d.Buku_Kas) && d.Buku_Kas.length > 0) {
    const serverCash: CashLog[] = d.Buku_Kas.map((r) => {
      const det = parseDetailJson(r.Detail_JSON);
      const bookRaw = String(det.book || r.Buku_Kas || r.Buku || 'retail');
      const book: CashLog['book'] =
        bookRaw === 'simpin' ? 'simpin' : bookRaw === 'subsidi' ? 'subsidi' : 'retail';
      return {
        id: String(det.id || r.ID || ''),
        date: String(det.date || r.Waktu_WIB || r.Tanggal_Waktu || r.Tanggal || new Date().toISOString()),
        book,
        type: (det.type || r.Arus || r.Jenis) === 'Keluar' ? 'Keluar' : 'Masuk',
        amount: safeNum(det.amount ?? r.Nominal_Rp ?? r.Nominal, 0),
        refId: String(det.refId || r.Ref_ID || '-'),
        note: String(det.note || r.Keterangan || r.Catatan || '-'),
        syncStatus: 'synced',
      };
    });
    next.cashLogs = mergeByKey(currentState.cashLogs, serverCash, (x) => x.id);
  }

  if (Array.isArray(d.Absensi) && d.Absensi.length > 0) {
    const serverAtt: AttendanceRecord[] = d.Absensi.map((r) => {
      const det = parseDetailJson(r.Detail_JSON);
      const rawLink = r.Link_Drive || r.Link_Foto || r.Link_Media;
      return {
        id: String(r.ID || det.id || ''),
        employeeId: String(det.employeeId || 'KDKMP'),
        employeeName: String(det.employeeName || r.Nama_Karyawan || r.Nama || r.Sumber || '-'),
        status: ((det.status || r.Jenis_Absensi || r.Status) as AttendanceRecord['status']) || 'Hadir',
        timestampISO: String(det.timestampISO || r.Tanggal_Waktu || r.Waktu_WIB || ''),
        timestampText: String(det.timestampText || r.Waktu_WIB || r.Tanggal_Waktu || '-'),
        location: String(det.location || r.Lokasi || r.Ringkasan || '-'),
        lat: det.lat !== undefined && det.lat !== null ? Number(det.lat) : null,
        lng: det.lng !== undefined && det.lng !== null ? Number(det.lng) : null,
        alamat: det.alamat ? String(det.alamat) : r.Alamat_Lengkap && r.Alamat_Lengkap !== '-' ? String(r.Alamat_Lengkap) : undefined,
        note: String(det.note || (r.Catatan && r.Catatan !== '-' ? r.Catatan : '')),
        isRevised: det.isRevised !== undefined ? Boolean(det.isRevised) : r.Mode === 'Revisi',
        photo: '',
        driveUrl: rawLink && rawLink !== '-' ? String(rawLink) : undefined,
        syncStatus: 'synced',
      };
    });
    next.attendance = mergeByKey(currentState.attendance, serverAtt, (x) => x.id);
  }

  const empRows = [
    ...(Array.isArray(d.Daftar_Karyawan) ? d.Daftar_Karyawan : []),
    ...(Array.isArray(d.Jadwal_Karyawan) ? d.Jadwal_Karyawan : []),
  ];
  if (empRows.length > 0) {
    const cleanCell = (v: unknown): string => {
      const s = String(v ?? '').replace(/^'/, '').trim();
      return s === '-' ? '' : s;
    };
    const localMap = new Map(currentState.employees.map((e) => [e.id, e]));
    const serverEmp: Employee[] = empRows.map((r) => {
      const det = parseDetailJson(r.Detail_JSON);
      const id = String(det.id || r.ID || '');
      const local = localMap.get(id);
      const coordParts = cleanCell(r.Koordinat_Rumah).split(',').map((s) => Number(s.trim()));
      const parsedLat =
        det.homeLat !== undefined && det.homeLat !== null
          ? Number(det.homeLat)
          : coordParts.length === 2 && Number.isFinite(coordParts[0])
            ? coordParts[0]
            : local?.homeLat ?? null;
      const parsedLng =
        det.homeLng !== undefined && det.homeLng !== null
          ? Number(det.homeLng)
          : coordParts.length === 2 && Number.isFinite(coordParts[1])
            ? coordParts[1]
            : local?.homeLng ?? null;
      const jkRaw = cleanCell(det.jenisKelamin || r.Jenis_Kelamin);
      const jenisKelamin: Employee['jenisKelamin'] =
        jkRaw === 'Laki-laki' || jkRaw === 'Perempuan' ? jkRaw : '';
      return {
        id,
        name: String(det.name || r.Nama_Karyawan || r.Nama || r.Sumber || '-'),
        role: String(det.role || r.Posisi_Jabatan || r.Jabatan || r.Posisi || 'Kasir'),
        workDays: Array.isArray(det.workDays)
          ? det.workDays.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
          : [1, 2, 3, 4, 5, 6],
        defaultShift: det.defaultShift
          ? String(det.defaultShift)
          : r.Shift_Utama || r.Shift_Default
            ? String(r.Shift_Utama || r.Shift_Default)
            : 'Shift Pagi',
        dateOverrides:
          det.dateOverrides && typeof det.dateOverrides === 'object'
            ? (det.dateOverrides as Employee['dateOverrides'])
            : {},
        photo: local?.photo,
        photoUpdatedAt: local?.photoUpdatedAt,
        ktpPhoto: local?.ktpPhoto,
        kkPhoto: local?.kkPhoto,
        ktpDriveUrl: cleanCell(r.Link_Foto_KTP || det.ktpDriveUrl) || local?.ktpDriveUrl,
        kkDriveUrl: cleanCell(r.Link_Foto_KK || det.kkDriveUrl) || local?.kkDriveUrl,
        faceDriveUrl: cleanCell(r.Link_Foto_Wajah || det.faceDriveUrl) || local?.faceDriveUrl,
        ocrUpdatedAt: cleanCell(det.ocrUpdatedAt) || local?.ocrUpdatedAt,
        nik: cleanCell(det.nik || r.NIK) || local?.nik,
        noKk: cleanCell(det.noKk || r.No_KK) || local?.noKk,
        namaKepalaKeluarga: cleanCell(det.namaKepalaKeluarga || r.Nama_Kepala_Keluarga) || local?.namaKepalaKeluarga,
        tempatLahir: cleanCell(det.tempatLahir || r.Tempat_Lahir) || local?.tempatLahir,
        tanggalLahir: cleanCell(det.tanggalLahir || r.Tanggal_Lahir) || local?.tanggalLahir,
        jenisKelamin: jenisKelamin || local?.jenisKelamin,
        agama: cleanCell(det.agama || r.Agama) || local?.agama,
        statusPerkawinan: cleanCell(det.statusPerkawinan || r.Status_Perkawinan) || local?.statusPerkawinan,
        golonganDarah: cleanCell(det.golonganDarah || r.Gol_Darah) || local?.golonganDarah,
        pendidikan: cleanCell(det.pendidikan || r.Pendidikan) || local?.pendidikan,
        jurusan: cleanCell(det.jurusan || r.Jurusan) || local?.jurusan,
        alamatKtp: cleanCell(det.alamatKtp || r.Alamat_KTP) || local?.alamatKtp,
        rtRw: cleanCell(det.rtRw || r.RT_RW) || local?.rtRw,
        kelurahan: cleanCell(det.kelurahan || r.Kelurahan) || local?.kelurahan,
        kecamatan: cleanCell(det.kecamatan || r.Kecamatan) || local?.kecamatan,
        kotaKabupaten: cleanCell(det.kotaKabupaten || r.Kota_Kabupaten) || local?.kotaKabupaten,
        kodePos: cleanCell(det.kodePos || r.Kode_Pos) || local?.kodePos,
        phone: cleanCell(det.phone || r.No_HP_Pribadi) || local?.phone,
        email: cleanCell(det.email || r.Email) || local?.email,
        emergencyName: cleanCell(det.emergencyName || r.Kontak_Darurat_Nama) || local?.emergencyName,
        emergencyRelation: cleanCell(det.emergencyRelation || r.Hubungan_Darurat) || local?.emergencyRelation,
        emergencyPhone: cleanCell(det.emergencyPhone || r.No_HP_Darurat) || local?.emergencyPhone,
        homeAddress: cleanCell(det.homeAddress || r.Alamat_Domisili) || local?.homeAddress,
        homeLat: parsedLat,
        homeLng: parsedLng,
        homeSharelocUrl: cleanCell(det.homeSharelocUrl || r.Link_Shareloc_Rumah) || local?.homeSharelocUrl,
        tanggalMulaiKerja: cleanCell(det.tanggalMulaiKerja || r.Tanggal_Mulai_Kerja) || local?.tanggalMulaiKerja,
        bankName: cleanCell(det.bankName || r.Bank) || local?.bankName,
        noRekening: cleanCell(det.noRekening || r.No_Rekening) || local?.noRekening,
        npwp: cleanCell(det.npwp || r.NPWP) || local?.npwp,
        bpjsKesehatan:
          cleanCell(det.bpjsKesehatan || r.BPJS_Kesehatan || det.bpjs || r.BPJS) ||
          local?.bpjsKesehatan,
        bpjsKetenagakerjaan:
          cleanCell(det.bpjsKetenagakerjaan || r.BPJS_Ketenagakerjaan) ||
          local?.bpjsKetenagakerjaan,
        bpjs: cleanCell(det.bpjs || r.BPJS) || local?.bpjs,
        catatanHr: cleanCell(det.catatanHr || r.Catatan_HR) || local?.catatanHr,
        active:
          det.active !== undefined
            ? det.active !== false
            : (r.Status_Aktif || r.Status) !== 'Non-Aktif',
        updatedAt: det.updatedAt
          ? String(det.updatedAt)
          : String(r.Terakhir_Diperbarui || r.Updated_At || r.Tanggal_Update || r.Tanggal_Waktu || ''),
        syncStatus: 'synced',
      };
    });
    next.employees = mergeByKey(currentState.employees, serverEmp, (x) => x.id);
  }

  if (Array.isArray(d.Request_Admin) && d.Request_Admin.length > 0) {
    const serverReqs: AdminRequest[] = d.Request_Admin.map((r) => {
      const det = parseDetailJson(r.Detail_JSON);
      const statusRaw = String(det.status || r.Status_Approval || r.Status || 'Menunggu Admin');
      const status: AdminRequest['status'] =
        statusRaw === 'Disetujui'
          ? 'Disetujui'
          : statusRaw === 'Ditolak'
            ? 'Ditolak'
            : 'Menunggu Admin';
      return {
        id: String(det.id || r.ID || ''),
        createdAt: String(det.createdAt || r.Waktu_Request || r.Tanggal_Waktu || new Date().toISOString()),
        requesterName: String(det.requesterName || r.Pemohon || '-'),
        requesterPosition: String(det.requesterPosition || r.Posisi_Pemohon || '-'),
        requestType: (det.requestType || r.Kategori || r.Tipe || 'jadwal') as AdminRequest['requestType'],
        actionKind: (det.actionKind || r.Jenis_Aksi || r.Label_Aksi || 'ubah_jadwal') as AdminRequest['actionKind'],
        targetEmployeeId: det.targetEmployeeId ? String(det.targetEmployeeId) : undefined,
        targetEmployeeName: String(det.targetEmployeeName || r.Karyawan_Target || r.Pemohon || '-'),
        targetRole: det.targetRole ? String(det.targetRole) : undefined,
        targetDate: det.targetDate
          ? String(det.targetDate)
          : r.Tanggal_Target && r.Tanggal_Target !== '-'
            ? String(r.Tanggal_Target)
            : undefined,
        requestedScheduleStatus: det.requestedScheduleStatus as AdminRequest['requestedScheduleStatus'],
        requestedShift: det.requestedShift ? String(det.requestedShift) : undefined,
        requestedWorkDays: Array.isArray(det.requestedWorkDays)
          ? det.requestedWorkDays.map(Number)
          : undefined,
        requestedAttendanceStatus: det.requestedAttendanceStatus as AdminRequest['requestedAttendanceStatus'],
        reason: String(det.reason || r.Alasan || r.Ringkasan || '-'),
        status,
        adminNote: det.adminNote
          ? String(det.adminNote)
          : r.Catatan_Admin && r.Catatan_Admin !== '-'
            ? String(r.Catatan_Admin)
            : undefined,
        reviewedBy: det.reviewedBy
          ? String(det.reviewedBy)
          : r.Diproses_Oleh && r.Diproses_Oleh !== '-'
            ? String(r.Diproses_Oleh)
            : undefined,
        reviewedAt: det.reviewedAt
          ? String(det.reviewedAt)
          : r.Waktu_Proses && r.Waktu_Proses !== '-'
            ? String(r.Waktu_Proses)
            : undefined,
        syncStatus: 'synced',
      };
    });
    next.adminRequests = mergeByKey(currentState.adminRequests || [], serverReqs, (x) => x.id);
  }

  if (Array.isArray(d.POS) && d.POS.length > 0) {
    const serverPos: Transaction[] = d.POS.map((r) => {
      const det = parseDetailJson(r.Detail_JSON);
      const total = safeNum(det.total ?? r.Total_Belanja_Rp ?? r.Total, 0);
      const driveUrl = r.Link_Media && r.Link_Media !== '-' ? String(r.Link_Media) : undefined;
      return {
        id: String(r.ID || det.id || ''),
        date: String(det.date || r.Waktu_WIB || r.Tanggal_Waktu || new Date().toISOString()),
        items: Array.isArray(det.items) ? (det.items as Transaction['items']) : [],
        total,
        paid: safeNum(det.paid ?? r.Nominal_Bayar_Rp ?? r.Dibayar, total),
        change: safeNum(det.change ?? r.Kembalian_Rp ?? r.Kembalian, 0),
        method: ((det.method || r.Metode_Bayar || r.Metode) as Transaction['method']) || 'Tunai',
        cashier: String(det.cashier || r.Kasir || r.Sumber || 'Kasir'),
        transferNominal:
          det.transferNominal !== undefined
            ? safeNum(det.transferNominal, 0)
            : r.Nominal_Transfer_Rp !== undefined
              ? safeNum(r.Nominal_Transfer_Rp, 0)
              : undefined,
        paymentRefCode:
          typeof det.paymentRefCode === 'string' && det.paymentRefCode.trim()
            ? det.paymentRefCode.trim()
            : r.Kode_Transaksi_Bukti && r.Kode_Transaksi_Bukti !== '-'
              ? String(r.Kode_Transaksi_Bukti)
              : undefined,
        paymentChannel:
          typeof det.paymentChannel === 'string' && det.paymentChannel.trim()
            ? det.paymentChannel.trim()
            : r.Bank_Aplikasi && r.Bank_Aplikasi !== '-'
              ? String(r.Bank_Aplikasi)
              : undefined,
        paymentTimeText:
          typeof det.paymentTimeText === 'string' && det.paymentTimeText.trim()
            ? det.paymentTimeText.trim()
            : r.Waktu_Bukti && r.Waktu_Bukti !== '-'
              ? String(r.Waktu_Bukti)
              : undefined,
        paymentSender:
          typeof det.paymentSender === 'string' && det.paymentSender.trim()
            ? det.paymentSender.trim()
            : r.Pengirim_Bukti && r.Pengirim_Bukti !== '-'
              ? String(r.Pengirim_Bukti)
              : undefined,
        paymentNote:
          typeof det.paymentNote === 'string' && det.paymentNote.trim()
            ? det.paymentNote.trim()
            : r.Catatan_Bukti && r.Catatan_Bukti !== '-'
              ? String(r.Catatan_Bukti)
              : undefined,
        transferDriveUrl: driveUrl,
        syncStatus: 'synced',
      };
    });
    next.transactions = mergeByKey(currentState.transactions, serverPos, (x) => x.id);
  }

  if (Array.isArray(d.Gudang) && d.Gudang.length > 0) {
    const serverStockLogs: StockLog[] = [];
    for (const r of d.Gudang) {
      const det = parseDetailJson(r.Detail_JSON);
      const id = String(det.id || r.ID || '').trim();
      if (!id) continue;
      serverStockLogs.push({
        id,
        date: String(det.date || r.Waktu_WIB || r.Tanggal || new Date().toISOString()),
        productId: String(det.productId || ''),
        productName: String(det.productName || r.Sumber || '-'),
        type: (['Masuk', 'Keluar', 'Rusak', 'Opname'].includes(String(det.type))
          ? String(det.type)
          : 'Masuk') as StockLog['type'],
        qty: safeNum(det.qty, 0),
        note: String(det.note || r.Ringkasan || ''),
        batch: String(det.batch || ''),
        syncStatus: 'synced',
      });
    }
    if (serverStockLogs.length > 0) {
      next.stockLogs = mergeByKey(currentState.stockLogs, serverStockLogs, (x) => x.id);
    }
  }

  if (Array.isArray(d.Terima_Barang_STB) && d.Terima_Barang_STB.length > 0) {
    const serverReceipts: GoodsReceipt[] = [];
    for (const r of d.Terima_Barang_STB) {
      const det = parseDetailJson(r.Detail_JSON);
      const id = String(det.id || r.ID || '').trim();
      if (!id) continue;
      serverReceipts.push({
        id,
        docType: (det.docType as GoodsReceipt['docType']) || 'STB',
        docNumber: String(det.docNumber || id),
        receivedAtISO: String(det.receivedAtISO || r.Waktu_WIB || r.Tanggal || new Date().toISOString()),
        receivedAtText: String(det.receivedAtText || r.Waktu_WIB || r.Tanggal || ''),
        supplier: String(det.supplier || r.Sumber || '-'),
        receiverName: String(det.receiverName || '-'),
        receiverRole: String(det.receiverRole || '-'),
        location: String(det.location || '-'),
        lat: typeof det.lat === 'number' ? det.lat : null,
        lng: typeof det.lng === 'number' ? det.lng : null,
        items: Array.isArray(det.items) ? (det.items as GoodsReceipt['items']) : [],
        totalAmount: det.totalAmount !== undefined ? safeNum(det.totalAmount, 0) : undefined,
        overallQuality: (det.overallQuality as GoodsReceipt['overallQuality']) || 'Baik',
        handoverPhotos: Array.isArray(det.handoverPhotos)
          ? (det.handoverPhotos as GoodsReceipt['handoverPhotos'])
          : [],
        documentPhotos: Array.isArray(det.documentPhotos)
          ? (det.documentPhotos as GoodsReceipt['documentPhotos'])
          : [],
        notes: String(det.notes || r.Ringkasan || ''),
        scanMode: det.scanMode as GoodsReceipt['scanMode'],
        stockUpdated: Boolean(det.stockUpdated),
        pdfFileName: String(det.pdfFileName || `${id}.pdf`),
        syncStatus: 'synced',
      });
    }
    if (serverReceipts.length > 0) {
      next.goodsReceipts = mergeByKey(currentState.goodsReceipts || [], serverReceipts, (x) => x.id);
    }
  }

  if (Array.isArray(d.Subsidi) && d.Subsidi.length > 0) {
    const cleanSubCell = (v: unknown): string => {
      const s = String(v ?? '').replace(/^'/, '').trim();
      return s === '-' ? '' : s;
    };
    const masterDocByNik = new Map<string, { ktpDriveUrl?: string; kkDriveUrl?: string; kk?: string }>();
    if (Array.isArray(d.Master_Penerima_Subsidi)) {
      for (const m of d.Master_Penerima_Subsidi) {
        const mNik = cleanSubCell(m.NIK).replace(/\D/g, '');
        if (!mNik) continue;
        masterDocByNik.set(mNik, {
          ktpDriveUrl: cleanSubCell(m.Link_Foto_KTP) || undefined,
          kkDriveUrl: cleanSubCell(m.Link_Foto_KK) || undefined,
          kk: cleanSubCell(m.No_KK).replace(/\D/g, '') || undefined,
        });
      }
    }

    const grouped = new Map<string, SubsidyRecord>();
    for (const r of d.Subsidi) {
      const det = parseDetailJson(r.Detail_JSON);
      const rawId = String(det.id || r.ID || '').replace(/_(KTP|KK|SELFIE)$/, '');
      if (!rawId) continue;
      const existing = grouped.get(rawId);
      const link = r.Link_Media && r.Link_Media !== '-' ? String(r.Link_Media) : '';
      const doc = String(det.doc || '');
      const colKtp = cleanSubCell(r.Link_Foto_KTP || r.Foto_KTP || det.ktpDriveUrl);
      const colKk = cleanSubCell(r.Link_Foto_KK || r.Foto_KK || det.kkDriveUrl);
      const colSelfie = cleanSubCell(r.Foto_Selfie || det.selfieDriveUrl);
      const parsedNik = cleanSubCell(r.NIK || det.nik) || existing?.nik || '-';
      const cleanNikDigits = parsedNik.replace(/\D/g, '');
      const masterDoc = cleanNikDigits ? masterDocByNik.get(cleanNikDigits) : undefined;
      const parsedKk = cleanSubCell(r.No_KK || r.KK || det.kk) || masterDoc?.kk || existing?.kk || '-';
      const poktanVal = cleanSubCell(r.Kelompok_Tani || det.kelompokTani) || existing?.kelompokTani;
      const progRaw = String(det.programType || (poktanVal ? 'ipubers' : existing?.programType || 'umum'));
      const programType: SubsidyRecord['programType'] = progRaw === 'ipubers' ? 'ipubers' : 'umum';

      grouped.set(rawId, {
        id: rawId,
        date: String(det.date || r.Waktu_WIB || r.Tanggal_Waktu || existing?.date || new Date().toISOString()),
        monthKey: String(
          det.monthKey || r.Bulan || String(r.Tanggal_Waktu || r.Tanggal || '').slice(0, 7)
        ),
        nik: parsedNik,
        kk: parsedKk,
        name: cleanSubCell(r.Nama_Penerima || r.Nama || det.name || r.Sumber) || existing?.name || '-',
        address: cleanSubCell(r.Alamat || det.address) || existing?.address || '-',
        itemId: cleanSubCell(r.Kode_Barang || det.itemId) || existing?.itemId || 'P002',
        itemName:
          cleanSubCell(r.Nama_Barang || r.Barang || det.itemName) || existing?.itemName || cleanSubCell(r.Ringkasan) || 'Subsidi',
        qty: safeNum(r.Qty ?? det.qty, existing?.qty || 1),
        total: safeNum(r.Total_Rp ?? r.Total ?? det.total, existing?.total || 0),
        ktpPhoto: existing?.ktpPhoto || '',
        kkPhoto: existing?.kkPhoto || '',
        selfiePhoto: existing?.selfiePhoto || '',
        ktpDriveUrl:
          colKtp ||
          (doc === 'KTP' && link ? link : undefined) ||
          masterDoc?.ktpDriveUrl ||
          existing?.ktpDriveUrl,
        kkDriveUrl:
          colKk ||
          (doc === 'KK' && link ? link : undefined) ||
          masterDoc?.kkDriveUrl ||
          existing?.kkDriveUrl,
        selfieDriveUrl:
          colSelfie ||
          (doc === 'SELFIE' && link ? link : undefined) ||
          existing?.selfieDriveUrl,
        programType,
        ...(det.rdkkId || existing?.rdkkId ? { rdkkId: String(det.rdkkId || existing?.rdkkId) } : {}),
        ...(poktanVal ? { kelompokTani: poktanVal } : {}),
        ...(det.fertilizerType || existing?.fertilizerType
          ? { fertilizerType: (det.fertilizerType || existing?.fertilizerType) as SubsidyRecord['fertilizerType'] }
          : {}),
        ...(det.unitKg !== undefined || existing?.unitKg !== undefined
          ? { unitKg: safeNum(det.unitKg ?? existing?.unitKg, 0) }
          : {}),
        ...(det.musimTanam || existing?.musimTanam
          ? { musimTanam: String(det.musimTanam || existing?.musimTanam) }
          : {}),
        ...(typeof det.lat === 'number' ? { lat: det.lat } : existing?.lat !== undefined ? { lat: existing.lat } : {}),
        ...(typeof det.lng === 'number' ? { lng: det.lng } : existing?.lng !== undefined ? { lng: existing.lng } : {}),
        verifiedBy: cleanSubCell(r.Petugas_Verifikasi || r.Petugas || det.verifiedBy) || existing?.verifiedBy || 'cloud',
        syncStatus: 'synced',
      });
    }
    next.subsidyRecords = mergeByKey(
      currentState.subsidyRecords,
      Array.from(grouped.values()),
      (x) => x.id
    );
  }

  if (Array.isArray(d.RDKK_Pupuk) && d.RDKK_Pupuk.length > 0) {
    const cleanCell = (v: unknown): string => {
      const s = String(v ?? '').replace(/^'/, '').trim();
      return s === '-' ? '' : s;
    };
    const serverRdkk: RdkkRecipient[] = [];
    for (const r of d.RDKK_Pupuk) {
      const det = parseDetailJson(r.Detail_JSON);
      const nik = cleanCell(det.nik || r.NIK).replace(/\D/g, '');
      const id = String(det.id || r.ID || (nik ? `RDKK-${nik}` : '')).trim();
      if (!id && !nik) continue;
      serverRdkk.push({
        id: id || `RDKK-${nik}`,
        nik,
        nama: cleanCell(det.nama || r.Nama_Petani) || '-',
        kelompokTani: cleanCell(det.kelompokTani || r.Kelompok_Tani) || 'Poktan Umum',
        gapoktan: cleanCell(det.gapoktan || r.Gapoktan) || undefined,
        desa: cleanCell(det.desa || r.Desa) || undefined,
        kecamatan: cleanCell(det.kecamatan || r.Kecamatan) || undefined,
        komoditas: cleanCell(det.komoditas || r.Komoditas) || undefined,
        luasLahanHa:
          det.luasLahanHa !== undefined || r.Luas_Ha !== undefined || r.Luas_Lahan_Ha !== undefined
            ? safeNum(det.luasLahanHa ?? r.Luas_Ha ?? r.Luas_Lahan_Ha, 0)
            : undefined,
        musimTanam: cleanCell(det.musimTanam || r.Musim_Tanam) || undefined,
        kuotaUreaKg: Math.max(0, safeNum(det.kuotaUreaKg ?? r.Kuota_Urea_Kg, 0)),
        kuotaNpkKg: Math.max(0, safeNum(det.kuotaNpkKg ?? r.Kuota_NPK_Kg, 0)),
        kuotaNpkKhususKg: Math.max(0, safeNum(det.kuotaNpkKhususKg ?? r.Kuota_NPK_Khusus_Kg, 0)),
        kuotaOrganikKg: Math.max(0, safeNum(det.kuotaOrganikKg ?? r.Kuota_Organik_Kg, 0)),
        aktif:
          det.aktif !== undefined
            ? det.aktif !== false
            : cleanCell(r.Status_Aktif) !== 'Non-Aktif' && cleanCell(r.Aktif).toUpperCase() !== 'TIDAK',
        catatan: cleanCell(det.catatan || r.Catatan || det.sumberFile || r.Sumber_File) || undefined,
        uploadedAt: String(
          det.uploadedAt || det.updatedAt || r.Terakhir_Update || r.Updated_At || new Date().toISOString()
        ),
        uploadedBy: cleanCell(det.uploadedBy) || undefined,
        syncStatus: 'synced',
      });
    }
    if (serverRdkk.length > 0) {
      next.rdkkRecipients = mergeByKey(
        currentState.rdkkRecipients || [],
        serverRdkk,
        (x) => x.id || x.nik
      );
    }
  }

  if (Array.isArray(d.Sarpras) && d.Sarpras.length > 0) {
    const serverSrp: SarprasItem[] = d.Sarpras.map((r) => {
      const det = parseDetailJson(r.Detail_JSON);
      const kondisiRaw = String(det.kondisi || r.Kondisi || 'Baik');
      const kondisi: SarprasItem['kondisi'] =
        kondisiRaw === 'Rusak'
          ? 'Rusak'
          : kondisiRaw === 'Perlu Perbaikan'
            ? 'Perlu Perbaikan'
            : 'Baik';
      return {
        id: String(det.id || r.ID || ''),
        kode: String(det.kode || r.Kode || r.ID || ''),
        nama: String(det.nama || r.Nama_Aset || r.Ringkasan || '-'),
        kategori: String(det.kategori || r.Kategori || 'Umum'),
        jumlah: Math.max(1, safeNum(det.jumlah ?? r.Jumlah, 1)),
        lokasi: String(det.lokasi || r.Lokasi || r.Sumber || '-'),
        kondisi,
        tglCekTerakhir: String(det.tglCekTerakhir || r.Tgl_Cek_Terakhir || r.Tgl_Cek || r.Tanggal_Waktu || '-'),
        catatan: String(det.catatan || r.Catatan || ''),
        foto: '',
        lat: typeof det.lat === 'number' ? det.lat : null,
        lng: typeof det.lng === 'number' ? det.lng : null,
        alamat: det.alamat ? String(det.alamat) : r.Alamat && r.Alamat !== '-' ? String(r.Alamat) : undefined,
        lastPhotoTimestamp: det.lastPhotoTimestamp ? String(det.lastPhotoTimestamp) : undefined,
        driveUrl:
          r.Link_Foto && r.Link_Foto !== '-'
            ? String(r.Link_Foto)
            : r.Link_Media && r.Link_Media !== '-'
              ? String(r.Link_Media)
              : undefined,
        syncStatus: 'synced',
      };
    });
    next.sarpras = mergeByKey(currentState.sarpras, serverSrp, (x) => x.kode || x.id);
  }

  const rawVehicleRows = [
    ...(Array.isArray(d.Armada_Kendaraan) ? d.Armada_Kendaraan : []),
    ...(Array.isArray(d.Kendaraan) ? d.Kendaraan : []),
  ];
  if (rawVehicleRows.length > 0) {
    const serverVehicles: VehicleItem[] = [];
    const serverVehicleLogs: VehicleLog[] = [];
    for (const r of rawVehicleRows) {
      const det = parseDetailJson(r.Detail_JSON);
      const driveUrl =
        r.Link_Foto_Unit && r.Link_Foto_Unit !== '-'
          ? String(r.Link_Foto_Unit)
          : r.Link_Foto && r.Link_Foto !== '-'
            ? String(r.Link_Foto)
            : r.Link_Media && r.Link_Media !== '-'
              ? String(r.Link_Media)
              : undefined;
      if (det.recordKind === 'vehicle' || (det.nopol && det.jenis) || (r.No_Polisi && r.Jenis)) {
        serverVehicles.push({
          id: String(det.id || r.ID || ''),
          kode: String(det.kode || r.Kode || r.ID || ''),
          nama: String(det.nama || r.Nama_Kendaraan || r.Nama_Unit || r.Ringkasan || '-'),
          nopol: String(det.nopol || r.No_Polisi || r.Nopol || '-'),
          jenis: ((det.jenis || r.Jenis) as VehicleItem['jenis']) || 'Mobil Box / Pick Up',
          driverUtama: String(det.driverUtama || r.Driver_Utama || r.Driver || r.Sumber || '-'),
          odometerKm: Math.max(0, safeNum(det.odometerKm ?? r.Odometer_KM, 0)),
          kapasitasTangkiLiter:
            det.kapasitasTangkiLiter !== undefined
              ? safeNum(det.kapasitasTangkiLiter, 0)
              : r.Tangki_Liter !== undefined
                ? safeNum(r.Tangki_Liter, 0)
                : undefined,
          status: ((det.status || r.Status) as VehicleItem['status']) || 'Siap Operasional',
          servisBerikutnyaKm:
            det.servisBerikutnyaKm !== undefined ? safeNum(det.servisBerikutnyaKm, 0) : undefined,
          servisBerikutnyaTgl: det.servisBerikutnyaTgl ? String(det.servisBerikutnyaTgl) : undefined,
          lastServiceDate: det.lastServiceDate ? String(det.lastServiceDate) : undefined,
          lastServiceKm:
            det.lastServiceKm !== undefined ? safeNum(det.lastServiceKm, 0) : undefined,
          lastCheckDate: det.lastCheckDate ? String(det.lastCheckDate) : undefined,
          lastCheckResult: det.lastCheckResult as VehicleItem['lastCheckResult'],
          masaStnk: det.masaStnk ? String(det.masaStnk) : r.Masa_STNK ? String(r.Masa_STNK) : undefined,
          catatan: String(det.catatan || r.Catatan || ''),
          foto: '',
          driveUrl,
          syncStatus: 'synced',
        });
      } else {
        serverVehicleLogs.push({
          id: String(det.id || r.ID || ''),
          vehicleId: String(det.vehicleId || ''),
          vehicleName: String(det.vehicleName || r.Nama_Kendaraan || r.Unit || '-'),
          nopol: String(det.nopol || r.No_Polisi || r.Nopol || '-'),
          date: String(det.date || r.Waktu_WIB || r.Tanggal_Waktu || new Date().toISOString()),
          type: ((det.type || r.Jenis_Log || r.Jenis) as VehicleLog['type']) || 'BBM',
          driverName: String(det.driverName || r.Driver_Petugas || r.Driver || r.Sumber || '-'),
          odometerKm: Math.max(0, safeNum(det.odometerKm ?? r.Odometer_KM, 0)),
          prevOdometerKm:
            det.prevOdometerKm !== undefined ? safeNum(det.prevOdometerKm, 0) : undefined,
          fuelType: (det.fuelType || (r.Jenis_BBM && r.Jenis_BBM !== '-' ? r.Jenis_BBM : undefined)) as VehicleLog['fuelType'],
          liters: det.liters !== undefined ? safeNum(det.liters, 0) : r.Liter !== undefined ? safeNum(r.Liter, 0) : undefined,
          cost: Math.max(0, safeNum(det.cost ?? r.Biaya_Rp ?? r.Biaya, 0)),
          efficiencyKmPerLiter:
            det.efficiencyKmPerLiter !== undefined
              ? safeNum(det.efficiencyKmPerLiter, 0)
              : undefined,
          serviceCategory: det.serviceCategory ? String(det.serviceCategory) : undefined,
          workshop: det.workshop ? String(det.workshop) : undefined,
          nextServiceKm:
            det.nextServiceKm !== undefined ? safeNum(det.nextServiceKm, 0) : undefined,
          nextServiceDate: det.nextServiceDate ? String(det.nextServiceDate) : undefined,
          checkResult: det.checkResult as VehicleLog['checkResult'],
          checklistItems: Array.isArray(det.checklistItems)
            ? (det.checklistItems as VehicleLog['checklistItems'])
            : undefined,
          engineCheck:
            det.engineCheck && typeof det.engineCheck === 'object'
              ? (det.engineCheck as VehicleLog['engineCheck'])
              : undefined,
          rute: det.rute ? String(det.rute) : undefined,
          note: String(det.note || r.Catatan || ''),
          photo: '',
          lat: typeof det.lat === 'number' ? det.lat : null,
          lng: typeof det.lng === 'number' ? det.lng : null,
          alamat: det.alamat ? String(det.alamat) : undefined,
          driveUrl,
          syncStatus: 'synced',
        });
      }
    }
    if (serverVehicles.length > 0) {
      next.vehicles = mergeByKey(currentState.vehicles, serverVehicles, (x) => x.id || x.kode);
    }
    if (serverVehicleLogs.length > 0) {
      next.vehicleLogs = mergeByKey(currentState.vehicleLogs, serverVehicleLogs, (x) => x.id);
    }
  }

  if (Array.isArray(d.Tutup_Shift) && d.Tutup_Shift.length > 0) {
    const groupedShifts = new Map<string, ShiftRecord>();
    for (const r of d.Tutup_Shift) {
      const det = parseDetailJson(r.Detail_JSON);
      const rawId = String(det.id || r.ID || '').replace(/_(SELFIE|STRUK|TOKEN|CCTV|TRANSFER)$/, '');
      if (!rawId) continue;
      const existing = groupedShifts.get(rawId);
      const link = r.Link_Media && r.Link_Media !== '-' ? String(r.Link_Media) : '';
      const doc = String(det.doc || '');
      const cleanUrl = (u: unknown) => {
        const s = String(u ?? '').trim();
        return s && s !== '-' ? s : undefined;
      };
      const roleRaw = String(det.role || r.Peran || existing?.role || 'kasir');
      const roleVal: ShiftRecord['role'] =
        roleRaw === 'admin' ? 'admin' : roleRaw === 'pengawas' ? 'pengawas' : 'kasir';
      groupedShifts.set(rawId, {
        id: rawId,
        date: String(det.date || r.Waktu_Selesai || r.Tanggal_Waktu || existing?.date || new Date().toISOString()),
        periodStart: String(det.periodStart || r.Waktu_Mulai || existing?.periodStart || ''),
        periodEnd: String(det.periodEnd || r.Waktu_Selesai || existing?.periodEnd || ''),
        role: roleVal,
        cashier: String(det.cashier || r.Petugas || r.Sumber || existing?.cashier || '-'),
        openShiftId: det.openShiftId ? String(det.openShiftId) : existing?.openShiftId,
        closeType:
          String(det.closeType || '').toLowerCase() === 'handover' ||
          String(r.Jenis_Penutupan || '').toLowerCase().includes('pagi')
            ? 'handover'
            : existing?.closeType || 'full',
        shiftName:
          det.shiftName
            ? String(det.shiftName)
            : r.Nama_Shift && r.Nama_Shift !== '-'
              ? String(r.Nama_Shift)
              : existing?.shiftName,
        modalAwal:
          det.modalAwal !== undefined
            ? safeNum(det.modalAwal, 0)
            : r.Modal_Awal_Rp !== undefined || r.Modal_Awal !== undefined
              ? safeNum(r.Modal_Awal_Rp ?? r.Modal_Awal, 0)
              : existing?.modalAwal,
        txCount: safeNum(det.txCount ?? r.Jumlah_Transaksi, existing?.txCount || 0),
        tunai: safeNum(det.tunai ?? r.Tunai_Sistem_Rp ?? r.Tunai, existing?.tunai || 0),
        nonTunai: safeNum(det.nonTunai ?? r.Non_Tunai_Rp ?? r.Non_Tunai, existing?.nonTunai || 0),
        fisik: safeNum(det.fisik ?? r.Kas_Fisik_Rp ?? r.Fisik_Laci, existing?.fisik || 0),
        diff: safeNum(det.diff ?? r.Selisih_Kas_Rp ?? r.Selisih, existing?.diff || 0),
        alasan: String(det.alasan || r.Alasan_Selisih || r.Alasan || existing?.alasan || '-'),
        catatanPenting:
          det.catatanPenting !== undefined
            ? String(det.catatanPenting)
            : r.Catatan_Penting && r.Catatan_Penting !== '-'
              ? String(r.Catatan_Penting)
              : existing?.catatanPenting,
        nilaiStrukCloseShift:
          det.nilaiStrukCloseShift !== undefined
            ? safeNum(det.nilaiStrukCloseShift, 0)
            : r.Nilai_Struk_Rp !== undefined
              ? safeNum(r.Nilai_Struk_Rp, 0)
              : existing?.nilaiStrukCloseShift,
        totalKasStruk:
          det.totalKasStruk !== undefined
            ? safeNum(det.totalKasStruk, 0)
            : r.Kas_Struk_Rp !== undefined
              ? safeNum(r.Kas_Struk_Rp, 0)
              : existing?.totalKasStruk,
        totalQrisStruk:
          det.totalQrisStruk !== undefined
            ? safeNum(det.totalQrisStruk, 0)
            : r.QRIS_Struk_Rp !== undefined
              ? safeNum(r.QRIS_Struk_Rp, 0)
              : existing?.totalQrisStruk,
        totalOmsetStruk:
          det.totalOmsetStruk !== undefined
            ? safeNum(det.totalOmsetStruk, 0)
            : r.Omset_Struk_Rp !== undefined
              ? safeNum(r.Omset_Struk_Rp, 0)
              : existing?.totalOmsetStruk,
        sisaTokenListrik: det.sisaTokenListrik
          ? String(det.sisaTokenListrik)
          : r.Sisa_Token_kWh && r.Sisa_Token_kWh !== '-'
            ? String(r.Sisa_Token_kWh)
            : existing?.sisaTokenListrik,
        nominalTransfer:
          det.nominalTransfer !== undefined
            ? safeNum(det.nominalTransfer, 0)
            : r.Nominal_Transfer_Rp !== undefined
              ? safeNum(r.Nominal_Transfer_Rp, 0)
              : existing?.nominalTransfer,
        googleFormUrl: det.googleFormUrl ? String(det.googleFormUrl) : existing?.googleFormUrl,
        activityCount:
          det.activityCount !== undefined ? safeNum(det.activityCount, 0) : existing?.activityCount,
        closeSelfieDriveUrl: cleanUrl(r.Link_Selfie) || (doc === 'SELFIE' && link ? link : undefined) || existing?.closeSelfieDriveUrl,
        strukDriveUrl: cleanUrl(r.Link_Struk) || (doc === 'STRUK' && link ? link : undefined) || existing?.strukDriveUrl,
        tokenDriveUrl: cleanUrl(r.Link_Token) || (doc === 'TOKEN' && link ? link : undefined) || existing?.tokenDriveUrl,
        cctvDriveUrl: cleanUrl(r.Link_CCTV) || (doc === 'CCTV' && link ? link : undefined) || existing?.cctvDriveUrl,
        transferDriveUrl: cleanUrl(r.Link_Transfer) || (doc === 'TRANSFER' && link ? link : undefined) || existing?.transferDriveUrl,
        syncStatus: 'synced',
      });
    }
    next.shifts = mergeByKey(
      currentState.shifts,
      Array.from(groupedShifts.values()),
      (x) => x.id
    );
  }

  if (Array.isArray(d.Open_Shift) && d.Open_Shift.length > 0 && currentState.activeShift) {
    const match = d.Open_Shift.find((r) => {
      const det = parseDetailJson(r.Detail_JSON);
      return String(det.id || r.ID || '') === currentState.activeShift?.id;
    });
    if (match) {
      const det = parseDetailJson(match.Detail_JSON);
      const link = match.Link_Media && match.Link_Media !== '-' ? String(match.Link_Media) : '';
      next.activeShift = {
        ...currentState.activeShift,
        shiftName:
          det.shiftName
            ? String(det.shiftName)
            : match.Nama_Shift && match.Nama_Shift !== '-'
              ? String(match.Nama_Shift)
              : currentState.activeShift.shiftName,
        catatanPenting:
          det.catatanPenting !== undefined
            ? String(det.catatanPenting)
            : currentState.activeShift.catatanPenting,
        lat: typeof det.lat === 'number' ? det.lat : currentState.activeShift.lat,
        lng: typeof det.lng === 'number' ? det.lng : currentState.activeShift.lng,
        alamat: det.alamat ? String(det.alamat) : currentState.activeShift.alamat,
        photoTimestamp: det.photoTimestamp
          ? String(det.photoTimestamp)
          : currentState.activeShift.photoTimestamp,
        selfieDriveUrl: link || currentState.activeShift.selfieDriveUrl,
        syncStatus: 'synced',
      };
    }
  }

  if (Array.isArray(d.Login_Log) && d.Login_Log.length > 0) {
    const serverLogins: LoginLog[] = d.Login_Log.map((r) => {
      const det = parseDetailJson(r.Detail_JSON);
      return {
        id: String(det.id || r.ID || ''),
        name: String(det.name || r.Nama || r.Sumber || '-'),
        position: String(det.position || r.Posisi || '-'),
        shift: String(det.shift || r.Shift || '-'),
        timestampISO: String(det.timestampISO || r.Waktu_WIB || r.Tanggal_Waktu || ''),
        timestampText: String(det.timestampText || r.Waktu_WIB || r.Tanggal_Waktu || '-'),
        dateText: String(det.dateText || ''),
        timeText: String(det.timeText || ''),
        location: String(det.location || r.Lokasi || '-'),
        alamat: String(det.alamat || (r.Alamat_Lengkap && r.Alamat_Lengkap !== '-' ? r.Alamat_Lengkap : '')),
        lat: typeof det.lat === 'number' ? det.lat : null,
        lng: typeof det.lng === 'number' ? det.lng : null,
        photo: '',
        driveUrl: r.Link_Media && r.Link_Media !== '-' ? String(r.Link_Media) : undefined,
        syncStatus: 'synced',
      };
    });
    next.loginLogs = mergeByKey(currentState.loginLogs, serverLogins, (x) => x.id);
  }

  if (Array.isArray(d.Log_Aktivitas_Shift) && d.Log_Aktivitas_Shift.length > 0) {
    const serverAudits: AuditLog[] = d.Log_Aktivitas_Shift.map((r) => ({
      id: String(r.ID || ''),
      date: String(r.Tanggal_Waktu || ''),
      shiftId: r.Shift_ID && r.Shift_ID !== '-' ? String(r.Shift_ID) : undefined,
      shiftLabel: r.Shift_Label && r.Shift_Label !== '-' ? String(r.Shift_Label) : undefined,
      loginId: r.Login_ID && r.Login_ID !== '-' ? String(r.Login_ID) : undefined,
      userName: r.Petugas && r.Petugas !== '-' ? String(r.Petugas) : undefined,
      userPosition: r.Posisi && r.Posisi !== '-' ? String(r.Posisi) : undefined,
      role: String(r.Peran || 'kasir'),
      action: String(r.Aksi || '-'),
      refId: String(r.Ref_ID || '-'),
      detail: String(r.Detail || ''),
      syncStatus: 'synced',
    }));
    next.auditLogs = mergeByKey(currentState.auditLogs, serverAudits, (x) => x.id);
  } else if (Array.isArray(d.Audit_Log) && d.Audit_Log.length > 0) {
    const serverAudits: AuditLog[] = d.Audit_Log.map((r) => {
      const det = parseDetailJson(r.Detail_JSON);
      return {
        id: String(det.id || r.ID || ''),
        date: String(det.date || r.Tanggal_Waktu || r.Waktu_WIB || ''),
        shiftId: det.shiftId ? String(det.shiftId) : undefined,
        shiftLabel: det.shiftLabel ? String(det.shiftLabel) : undefined,
        loginId: det.loginId ? String(det.loginId) : undefined,
        userName: det.userName ? String(det.userName) : r.Pengguna && r.Pengguna !== '-' ? String(r.Pengguna) : undefined,
        userPosition: det.userPosition ? String(det.userPosition) : undefined,
        role: String(det.role || r.Peran || 'kasir'),
        action: String(det.action || r.Aksi || '-'),
        refId: String(det.refId || r.Ref_ID || '-'),
        detail: String(det.detail || r.Detail || ''),
        syncStatus: 'synced',
      };
    });
    next.auditLogs = mergeByKey(currentState.auditLogs, serverAudits, (x) => x.id);
  } else if (Array.isArray(d.Audit_Logs) && d.Audit_Logs.length > 0) {
    const serverAudits: AuditLog[] = d.Audit_Logs.map((r) => {
      const det = parseDetailJson(r.Detail_JSON);
      return {
        id: String(det.id || r.ID || ''),
        date: String(det.date || r.Waktu_WIB || r.Tanggal_Waktu || ''),
        shiftId: det.shiftId ? String(det.shiftId) : undefined,
        shiftLabel: det.shiftLabel ? String(det.shiftLabel) : undefined,
        loginId: det.loginId ? String(det.loginId) : undefined,
        userName: det.userName ? String(det.userName) : undefined,
        userPosition: det.userPosition ? String(det.userPosition) : undefined,
        role: String(det.role || r.Peran || r.Sumber || 'kasir'),
        action: String(det.action || r.Aksi || r.Ringkasan || '-'),
        refId: String(det.refId || r.Ref_ID || '-'),
        detail: String(det.detail || ''),
        syncStatus: 'synced',
      };
    });
    next.auditLogs = mergeByKey(currentState.auditLogs, serverAudits, (x) => x.id);
  }

  if (Array.isArray(d.Arsip_Laporan) && d.Arsip_Laporan.length > 0) {
    const serverArs: ReportArchive[] = d.Arsip_Laporan.map((r) => {
      const k = parseDetailJson(r.KPI_JSON);
      return {
        id: String(r.id || r.ID || ''),
        periode: ((r.periode || r.Periode) as ReportArchive['periode']) || 'bulanan',
        label: String(r.label || r.Label || r.id || r.ID || ''),
        rentangTanggal: String(r.rentangTanggal || r.Rentang_Tanggal || '-'),
        kpi: {
          posCount: safeNum(k.posCount),
          posTotal: safeNum(k.posTotal),
          simpinCount: safeNum(k.simpinCount),
          simpinTotal: safeNum(k.simpinTotal),
          subsidyCount: safeNum(k.subsidyCount),
          subsidyUnits: safeNum(k.subsidyUnits),
          attendanceCount: safeNum(k.attendanceCount),
          sarprasCount: safeNum(k.sarprasCount),
          auditCount: safeNum(k.auditCount),
        },
        details: [],
        waktuDibuat: String(r.waktuDibuat || r.Waktu_Dibuat || new Date().toISOString()),
        dibuatOleh: String(r.dibuatOleh || r.Dibuat_Oleh || 'cloud'),
        syncStatus: 'synced',
      };
    });
    next.reportArchives = mergeByKey(currentState.reportArchives, serverArs, (x) => x.id);
  }

    return {
      ok: true,
      nextState: next,
      pulledAt: json.pulledAt || formatDateTimeID(new Date().toISOString()),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    const cleanErr = /aborted|timeout/i.test(msg)
      ? 'Koneksi ke Google Apps Script terputus karena terlalu lama (timeout). Coba tarik ulang.'
      : msg || 'Gagal menarik data live dari Google Sheets.';
    return { ok: false, error: cleanErr };
  }
}

export async function archiveLegacyFilesToCloud(params: {
  url?: string;
  adminToken: string;
  actorName: string;
  categoryLabel: string;
  files: Array<{
    fileName: string;
    mimeType: string;
    base64: string;
    description: string;
  }>;
}): Promise<{ ok: boolean; uploaded: number; error?: string }> {
  if (!params.files.length) return { ok: true, uploaded: 0 };
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${params.adminToken}`,
  };
  const trimmedUrl = (params.url || '').trim();
  const dp = getWibParts(new Date().toISOString());
  let uploaded = 0;

  for (let i = 0; i < params.files.length; i++) {
    const f = params.files[i];
    const isLast = i === params.files.length - 1;
    const item = {
      id: `IMP-FILE-${Date.now().toString(36)}-${i}`.toUpperCase(),
      tanggal: new Date().toISOString(),
      tanggalPendek: dp.date,
      sumber: params.actorName || 'Admin',
      kategori: 'arsip_import',
      ringkasan: `[Arsip Import Data Lama] ${params.categoryLabel} · ${f.fileName}`,
      namaFile: f.fileName,
      detail: {
        fileName: f.fileName,
        categoryLabel: params.categoryLabel,
        uploadedBy: params.actorName,
      },
      media: {
        folder: 'arsip',
        subfolder: `import-lama/${dp.month}`,
        fileName: f.fileName,
        mimeType: f.mimeType,
        base64: f.base64,
        description: f.description,
      },
    };
    try {
      const res = await fetch('/api/cloud/push', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...(trimmedUrl ? { url: trimmedUrl } : {}),
          payload: isLast ? { items: [item] } : { items: [item], skipSummaryRefresh: true },
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        return {
          ok: false,
          uploaded,
          error: json.error || `Gagal mengarsipkan file ${f.fileName} ke Google Drive.`,
        };
      }
      uploaded += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const cleanErr = /aborted|timeout/i.test(msg)
        ? 'Pengarsipan file ke Google Drive terlalu lama (timeout).'
        : msg || `Gagal mengarsipkan file ${f.fileName} ke Google Drive.`;
      return { ok: false, uploaded, error: cleanErr };
    }
  }
  return { ok: true, uploaded };
}

export interface KatalogPublikRow {
  id: string;
  sku: string;
  nama: string;
  kategori: string;
  harga_jual: number;
  stok: number;
  satuan: string;
  deskripsi: string;
  foto_url: string;
  status_tampil: 'TAMPIL' | 'ARSIP';
  updated_at: string;
}

export function buildCatalogRowsFromProducts(products: Product[]): KatalogPublikRow[] {
  const nowIso = new Date().toISOString();
  return products.map((p) => ({
    id: p.id,
    sku: p.sku || '',
    nama: p.name || '-',
    kategori: p.category || 'Reguler',
    harga_jual: Math.max(0, Math.round(safeNum(p.sellPrice, 0))),
    stok: Math.max(0, safeNum(p.stock, 0)),
    satuan: p.unit || 'Pcs',
    deskripsi: p.martDescription || '',
    foto_url: p.martPhotoUrl || '',
    status_tampil: p.publishToMart === false ? 'ARSIP' : 'TAMPIL',
    updated_at: nowIso,
  }));
}

export async function publishCatalogToCloud(params: {
  url?: string;
  syncToken?: string;
  tenantId?: string;
  adminToken: string;
  products: Product[];
}): Promise<{ ok: boolean; count: number; error?: string; errorCode?: string }> {
  const rows = buildCatalogRowsFromProducts(params.products);
  if (rows.length === 0) {
    return { ok: false, count: 0, error: 'Belum ada produk di Gudang untuk dipublikasikan ke KDKMP Mart.' };
  }
  try {
    const res = await fetch('/api/cloud/publish-catalog', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.adminToken}`,
      },
      body: JSON.stringify({
        ...(params.url?.trim() ? { url: params.url.trim() } : {}),
        ...(params.syncToken?.trim() ? { syncToken: params.syncToken.trim() } : {}),
        ...(params.tenantId?.trim() ? { tenantId: params.tenantId.trim() } : {}),
        rows,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      errorCode?: string;
    };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        count: 0,
        errorCode: json.errorCode,
        error: json.error || 'Gagal menerbitkan katalog produk ke KDKMP Mart.',
      };
    }
    return { ok: true, count: rows.length };
  } catch (err) {
    return {
      ok: false,
      count: 0,
      error: err instanceof Error ? err.message : 'Gagal menghubungi server.',
    };
  }
}

export async function testPublicCatalogEndpoint(params: {
  url?: string;
  tenantId?: string;
}): Promise<{ ok: boolean; itemCount: number; cached?: boolean; tenantId?: string; error?: string }> {
  try {
    const res = await fetch('/api/cloud/test-catalog', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(params.url?.trim() ? { url: params.url.trim() } : {}),
        ...(params.tenantId?.trim() ? { tenantId: params.tenantId.trim() } : {}),
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      catalog?: { items?: unknown[]; cached?: boolean; tenantId?: string };
    };
    if (!res.ok || !json.ok || !json.catalog) {
      return { ok: false, itemCount: 0, error: json.error || 'Endpoint getCatalog gagal diuji.' };
    }
    const items = Array.isArray(json.catalog.items) ? json.catalog.items : [];
    return {
      ok: true,
      itemCount: items.length,
      cached: Boolean(json.catalog.cached),
      tenantId: typeof json.catalog.tenantId === 'string' ? json.catalog.tenantId : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      itemCount: 0,
      error: err instanceof Error ? err.message : 'Gagal menghubungi endpoint getCatalog.',
    };
  }
}

export async function flushOutboxQueue(params: {
  tenantId: string;
  endpointUrl?: string;
  syncToken?: string;
  adminToken?: string;
}): Promise<{ flushed: number; remaining: number; errorCode?: string; error?: string }> {
  const safeTenantId = (params.tenantId || '').trim();
  const targetUrl = (params.endpointUrl || '').trim();
  if (!safeTenantId || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return { flushed: 0, remaining: 0 };
  }
  const items = await getOutboxItems(safeTenantId, targetUrl || undefined);
  if (items.length === 0) return { flushed: 0, remaining: 0 };

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (params.adminToken) headers.Authorization = `Bearer ${params.adminToken}`;
  let flushed = 0;

  for (const item of items) {
    if ((item.attempts || 0) >= 8) continue;
    try {
      let res: Response;
      if (
        item.action === 'upsertBatch' &&
        item.payload?.sheet === 'Order_Marketplace' &&
        Array.isArray(item.payload?.rows) &&
        item.payload.rows.length > 0
      ) {
        const firstRow = item.payload.rows[0] as Record<string, unknown>;
        res = await fetch('/api/cloud/marketplace-complete', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            ...(targetUrl ? { url: targetUrl } : {}),
            ...(params.syncToken ? { syncToken: params.syncToken } : {}),
            tenantId: safeTenantId,
            orderId: String(firstRow.order_id || ''),
            posRefId: String(firstRow.pos_ref_id || ''),
            processedBy: String(firstRow.processed_by || 'Kasir'),
            statusOrder:
              String(firstRow.status_order || 'SELESAI').toUpperCase() === 'DIPROSES'
                ? 'DIPROSES'
                : String(firstRow.status_order || 'SELESAI').toUpperCase() === 'BATAL'
                  ? 'BATAL'
                  : 'SELESAI',
          }),
        });
      } else {
        res = await fetch('/api/cloud/push', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            ...(targetUrl ? { url: targetUrl } : {}),
            ...(params.syncToken ? { syncToken: params.syncToken } : {}),
            tenantId: safeTenantId,
            payload: {
              action: item.action,
              tenantId: safeTenantId,
              ...item.payload,
            },
          }),
        });
      }
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        errorCode?: string;
      };
      if (json.errorCode === 'TENANT_MISMATCH') {
        await markOutboxAttempt(item.id, json.error || 'TENANT_MISMATCH', safeTenantId);
        return {
          flushed,
          remaining: items.length - flushed,
          errorCode: 'TENANT_MISMATCH',
          error: json.error || 'TENANT_MISMATCH',
        };
      }
      if (!res.ok || !json.ok) {
        await markOutboxAttempt(item.id, json.error || `HTTP ${res.status}`, safeTenantId);
        continue;
      }
      await removeOutboxItem(item.id, safeTenantId);
      flushed += 1;
    } catch (err) {
      await markOutboxAttempt(
        item.id,
        err instanceof Error ? err.message : 'Koneksi gagal',
        safeTenantId
      );
    }
  }

  const remainingList = await getOutboxItems(safeTenantId, targetUrl || undefined);
  return { flushed, remaining: remainingList.length };
}
