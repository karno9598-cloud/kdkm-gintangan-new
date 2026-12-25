import type {
  AdminRequest,
  AppState,
  AuditLog,
  Employee,
  LoginLog,
  SarprasItem,
  ShiftRecord,
  SubsidyRecord,
  AttendanceRecord,
  Transaction,
  ReportArchive,
  VehicleItem,
  VehicleLog,
} from '../types';
import { cleanFileName, formatDateTimeID, formatRp, maskId, safeNum } from './format';
import { computeEmployeeDailySyncStatus, formatWorkDaysSummary, getWibDateKey } from './schedule';

export function getGasCodeV7(): string {
  return [
    '// KDKMP Gintangan Blimbingsari — Google Apps Script Backend v7.4 (Rapi & Terstruktur: Sheets + Drive)',
    '// Pasang Script Property: SYNC_TOKEN (string rahasia panjang acak)',
    'const ROOT_FOLDER_NAME = "KDKMP_Gintangan_Data";',
    'const ALLOWED_FOLDERS = ["login", "absensi", "jadwal", "karyawan", "subsidi", "sarpras", "kendaraan", "pos", "shift", "arsip"];',
    'const SENSITIVE_FOLDERS = ["login", "subsidi", "shift", "karyawan"]; // Dokumen pribadi & kepegawaian wajib PRIVATE',
    'const ALL_SHEETS = ["Login_Log", "Log_Aktivitas_Shift", "Daftar_Karyawan", "Jadwal_Karyawan", "Absensi", "Request_Admin", "POS", "Simpan_Pinjam", "Subsidi", "Gudang", "Sarpras", "Kendaraan", "Open_Shift", "Tutup_Shift", "Arsip_Laporan", "Audit_Logs", "Log_Terpadu"];',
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
    '      return jsonOut_({ ok: true, service: "KDKMP_Gintangan_v7.4", time: new Date().toISOString() });',
    '    }',
    '    var ss = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.create("DB_KDKMP_Gintangan");',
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
    'function getFolderCached_(cacheKey, createFn) {',
    '  var cache = CacheService.getScriptCache();',
    '  var props = PropertiesService.getScriptProperties();',
    '  var id = cache.get(cacheKey) || props.getProperty(cacheKey);',
    '  if (id) {',
    '    try {',
    '      var f = DriveApp.getFolderById(id);',
    '      if (f && !f.isTrashed()) { cache.put(cacheKey, f.getId(), 21600); return f; }',
    '    } catch (_) {}',
    '  }',
    '  var created = createFn();',
    '  cache.put(cacheKey, created.getId(), 21600);',
    '  props.setProperty(cacheKey, created.getId());',
    '  return created;',
    '}',
    '',
    'function sanitizeFolderSeg_(name) {',
    '  return String(name || "").replace(/[\\\\/:*?"<>|]/g, "_").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 64);',
    '}',
    '',
    'function getSubfolder_(subName, childName) {',
    '  var clean = String(subName || "arsip").replace(/\\/+$/, "").trim().toLowerCase();',
    '  var safe = ALLOWED_FOLDERS.indexOf(clean) !== -1 ? clean : "arsip";',
    '  var root = getFolderCached_("KDKMP_ROOT_ID", function () {',
    '    var it = DriveApp.getFoldersByName(ROOT_FOLDER_NAME);',
    '    return it.hasNext() ? it.next() : DriveApp.createFolder(ROOT_FOLDER_NAME);',
    '  });',
    '  var parent = getFolderCached_("KDKMP_SUB_" + safe, function () {',
    '    var it = root.getFoldersByName(safe);',
    '    return it.hasNext() ? it.next() : root.createFolder(safe);',
    '  });',
    '  var safeChild = sanitizeFolderSeg_(childName);',
    '  if (!safeChild) return parent;',
    '  return getFolderCached_("KDKMP_SUB_" + safe + "_" + safeChild, function () {',
    '    var it = parent.getFoldersByName(safeChild);',
    '    return it.hasNext() ? it.next() : parent.createFolder(safeChild);',
    '  });',
    '}',
    '',
    'function savePhotoPrivate_(media) {',
    '  if (!media || (!media.base64 && !media.textContent)) return { url: "", name: "" };',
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
    '  try { file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE); } catch (_) {}',
    '  return { url: file.getUrl(), name: file.getName() };',
    '}',
    '',
    'function styleSheetNeat_(sh, headers) {',
    '  try {',
    '    sh.setFrozenRows(1);',
    '    var lastCol = headers.length;',
    '    var hdrRange = sh.getRange(1, 1, 1, lastCol);',
    '    hdrRange.setBackground("#991B1B").setFontColor("#FFFFFF").setFontWeight("bold").setFontSize(10).setVerticalAlignment("middle").setHorizontalAlignment("left");',
    '    sh.setRowHeight(1, 28);',
    '    var maxRows = sh.getMaxRows();',
    '    if (sh.getLastRow() >= 1) {',
    '      sh.getRange(1, 1, Math.min(sh.getLastRow(), maxRows), lastCol).setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP).setVerticalAlignment("middle");',
    '    }',
    '    for (var c = 1; c <= lastCol; c++) {',
    '      var hName = String(headers[c - 1] || "");',
    '      if (hName === "Detail_JSON" || hName === "KPI_JSON") {',
    '        sh.setColumnWidth(c, 160);',
    '      } else {',
    '        sh.autoResizeColumn(c);',
    '        var w = sh.getColumnWidth(c);',
    '        if (w < 110) sh.setColumnWidth(c, 110);',
    '        if (w > 280) sh.setColumnWidth(c, 280);',
    '      }',
    '    }',
    '  } catch (_) {}',
    '}',
    '',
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
    '  styleSheetNeat_(sh, activeHeaders);',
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
    'function mapDetailSheet_(kat) {',
    '  var k = String(kat || "").toLowerCase();',
    '  if (k === "login") return "Login_Log";',
    '  if (k === "karyawan") return "Daftar_Karyawan";',
    '  if (k === "jadwal") return "Jadwal_Karyawan";',
    '  if (k === "absensi") return "Absensi";',
    '  if (k === "request_admin") return "Request_Admin";',
    '  if (k === "pos") return "POS";',
    '  if (k === "simpin") return "Simpan_Pinjam";',
    '  if (k === "subsidi") return "Subsidi";',
    '  if (k === "gudang") return "Gudang";',
    '  if (k === "sarpras") return "Sarpras";',
    '  if (k === "kendaraan") return "Kendaraan";',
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
    '    var ss = SpreadsheetApp.getActiveSpreadsheet() || SpreadsheetApp.create("DB_KDKMP_Gintangan");',
    '    var items = Array.isArray(d.items) ? d.items : [];',
    '    var logRows = [];',
    '    var shiftActivityRows = [];',
    '    items.forEach(function (it) {',
    '      var mUrl = it.linkMedia || "";',
    '      var mName = it.namaFile || "-";',
    '      if (it.media && (it.media.base64 || it.media.textContent)) {',
    '        var saved = savePhotoPrivate_(it.media);',
    '        if (saved.url) mUrl = saved.url;',
    '        if (saved.name) mName = saved.name;',
    '      }',
    '      var id = String(it.id || ("TRX-" + Date.now()));',
    '      var tgl = String(it.tanggal || new Date().toISOString());',
    '      var kat = String(it.kategori || "umum").toLowerCase();',
    '      var det = it.detail || {};',
    '      var sheet = mapDetailSheet_(kat);',
    '      if (kat === "karyawan_doc" && det.employeeId && mUrl) {',
    '        var docCol = det.docKind === "KTP" ? "Link_Foto_KTP" : det.docKind === "KK" ? "Link_Foto_KK" : det.docKind === "FOTO_WAJAH" ? "Link_Foto_Wajah" : "";',
    '        if (docCol) updateEmployeeDocLink_(ss, det.employeeId, docCol, mUrl);',
    '        if (det.folderUrl) updateEmployeeDocLink_(ss, det.employeeId, "Folder_Drive", det.folderUrl);',
    '      } else if (sheet === "Daftar_Karyawan") {',
    '        var empHeaders = ["ID", "Nama_Karyawan", "Posisi_Jabatan", "Shift_Utama", "Pola_Hari_Masuk", "Status_Aktif", "NIK", "No_KK", "Nama_Kepala_Keluarga", "Tempat_Lahir", "Tanggal_Lahir", "Jenis_Kelamin", "Agama", "Status_Perkawinan", "Gol_Darah", "Pendidikan", "Jurusan", "Alamat_KTP", "RT_RW", "Kelurahan", "Kecamatan", "Kota_Kabupaten", "Kode_Pos", "No_HP_Pribadi", "Email", "Kontak_Darurat_Nama", "Hubungan_Darurat", "No_HP_Darurat", "Alamat_Domisili", "Koordinat_Rumah", "Link_Shareloc_Rumah", "Tanggal_Mulai_Kerja", "Bank", "No_Rekening", "NPWP", "BPJS_Kesehatan", "BPJS_Ketenagakerjaan", "Catatan_HR", "Link_Foto_KTP", "Link_Foto_KK", "Link_Foto_Wajah", "Folder_Drive", "Terakhir_Diperbarui", "Nama_File", "Link_Drive", "Detail_JSON"];',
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
    '          Nama_File: mName,',
    '          Link_Drive: mUrl || "-",',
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
    '        upsertRows_(ss, sheet, ["ID", "Waktu_WIB", "Nama_Karyawan", "Jenis_Absensi", "Lokasi", "Koordinat", "Alamat_Lengkap", "Catatan", "Mode", "Nama_File", "Link_Drive", "Detail_JSON"], [{',
    '          ID: id,',
    '          Waktu_WIB: det.timestampText || tgl,',
    '          Nama_Karyawan: det.employeeName || it.sumber || "-",',
    '          Jenis_Absensi: det.status || "-",',
    '          Lokasi: det.location || "-",',
    '          Koordinat: coord,',
    '          Alamat_Lengkap: det.alamat || "-",',
    '          Catatan: det.note || "-",',
    '          Mode: det.isRevised ? "Revisi" : "Otomatis",',
    '          Nama_File: mName,',
    '          Link_Drive: mUrl || "-",',
    '          Detail_JSON: JSON.stringify(det)',
    '        }], "ID");',
    '      } else if (sheet === "Request_Admin") {',
    '        upsertRows_(ss, sheet, ["ID", "Waktu_Request", "Pemohon", "Posisi_Pemohon", "Kategori", "Jenis_Aksi", "Karyawan_Target", "Tanggal_Target", "Rincian_Permintaan", "Alasan", "Status_Approval", "Diproses_Oleh", "Catatan_Admin", "Waktu_Proses", "Detail_JSON"], [{',
    '          ID: id,',
    '          Waktu_Request: det.createdAt || tgl,',
    '          Pemohon: det.requesterName || it.sumber || "-",',
    '          Posisi_Pemohon: det.requesterPosition || "-",',
    '          Kategori: det.requestType || "-",',
    '          Jenis_Aksi: det.actionKind || "-",',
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
    '      } else if (sheet) {',
    '        upsertRows_(ss, sheet, ["ID", "Tanggal_Waktu", "Sumber", "Kategori", "Ringkasan", "Nama_File", "Link_Media", "Detail_JSON"], [{',
    '          ID: id, Tanggal_Waktu: tgl, Sumber: it.sumber || "web", Kategori: kat,',
    '          Ringkasan: it.ringkasan || "", Nama_File: mName, Link_Media: mUrl || "-",',
    '          Detail_JSON: JSON.stringify(det)',
    '        }], "ID");',
    '      }',
    '      if (kat === "audit") {',
    '        shiftActivityRows.push({',
    '          ID: id, Tanggal_Waktu: tgl, Shift_ID: det.shiftId || "-",',
    '          Shift_Label: det.shiftLabel || "-", Login_ID: det.loginId || "-",',
    '          Petugas: det.userName || it.sumber || "-", Posisi: det.userPosition || "-",',
    '          Peran: det.role || it.sumber || "-", Aksi: det.action || "-",',
    '          Ref_ID: det.refId || "-", Detail: det.detail || it.ringkasan || "",',
    '          Status: "synced"',
    '        });',
    '      }',
    '      logRows.push({',
    '        ID_Transaksi: id + (kat === "karyawan" ? "_KARYAWAN" : kat === "jadwal" ? "_JADWAL" : ""),',
    '        Tanggal_Waktu: tgl, Sumber_Pengirim: it.sumber || "web",',
    '        Kategori: kat, Isi_Pesan_Ringkas: it.ringkasan || "", Nama_File_Media: mName,',
    '        Link_Media: mUrl || "-", Status: "synced"',
    '      });',
    '    });',
    '    if (shiftActivityRows.length) {',
    '      upsertRows_(ss, "Log_Aktivitas_Shift", ["ID", "Tanggal_Waktu", "Shift_ID", "Shift_Label", "Login_ID", "Petugas", "Posisi", "Peran", "Aksi", "Ref_ID", "Detail", "Status"], shiftActivityRows, "ID");',
    '    }',
    '    upsertRows_(ss, "Log_Terpadu", ["ID_Transaksi", "Tanggal_Waktu", "Sumber_Pengirim", "Kategori", "Isi_Pesan_Ringkas", "Nama_File_Media", "Link_Media", "Status"], logRows, "ID_Transaksi");',
    '    if (Array.isArray(d.reportArchives) && d.reportArchives.length) {',
    '      upsertRows_(ss, "Arsip_Laporan", ["id", "periode", "label", "rentangTanggal", "KPI_JSON", "dibuatOleh", "waktuDibuat", "syncStatus"], d.reportArchives.map(function (ar) {',
    '        return {',
    '          id: ar.id, periode: ar.periode, label: ar.label, rentangTanggal: ar.rentangTanggal,',
    '          KPI_JSON: JSON.stringify(ar.kpi || {}), dibuatOleh: ar.dibuatOleh, waktuDibuat: ar.waktuDibuat, syncStatus: "synced"',
    '        };',
    '      }), "id");',
    '    }',
    '    return jsonOut_({ ok: true, syncedItems: logRows.length, syncedArchives: (d.reportArchives || []).length });',
    '  } catch (err) {',
    '    return jsonOut_({ ok: false, error: String(err) });',
    '  } finally {',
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
    state.transactions.filter((x) => x.syncStatus === 'pending').length +
    state.subsidyRecords.filter((x) => x.syncStatus === 'pending').length +
    state.attendance.filter((x) => x.syncStatus === 'pending').length +
    state.sarpras.filter((x) => x.syncStatus === 'pending').length +
    state.vehicles.filter((x) => x.syncStatus === 'pending').length +
    state.vehicleLogs.filter((x) => x.syncStatus === 'pending').length +
    state.stockLogs.filter((x) => x.syncStatus === 'pending').length +
    (state.activeShift?.syncStatus === 'pending' ? 1 : 0) +
    state.shifts.filter((x) => x.syncStatus === 'pending').length +
    state.auditLogs.filter((x) => x.syncStatus === 'pending').length +
    state.reportArchives.filter((x) => x.syncStatus === 'pending').length
  );
}

interface OutboundItem {
  id: string;
  tanggal: string;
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
      const safeName = cleanFileName(emp.name);
      const folderSub = `${cleanFileName(emp.id)}_${safeName}`.slice(0, 60);

      // Strip base64 images from Detail_JSON to stay well under Sheets cell limit
      const empMeta: Record<string, unknown> = { ...emp, polaSummary, folderSub };
      delete empMeta.photo;
      delete empMeta.ktpPhoto;
      delete empMeta.kkPhoto;

      items.push({
        id: emp.id,
        tanggal: updated,
        sumber: emp.name,
        kategori: 'karyawan',
        ringkasan: `${emp.name} (${emp.role}) · ${emp.active === false ? 'Non-Aktif' : 'Aktif'} · ${polaSummary}`,
        namaFile: idx === 0 ? 'Daftar_Karyawan_KDKMP_Gintangan.csv' : '-',
        detail: empMeta,
        media:
          idx === 0
            ? {
                folder: 'karyawan',
                fileName: 'Daftar_Karyawan_KDKMP_Gintangan.csv',
                mimeType: 'text/csv',
                textContent: rosterCsv,
                overwrite: true,
              }
            : null,
      });

      // Neat per-employee private Drive subfolder files: KTP, KK, Foto Wajah
      const docUploads: Array<{
        docKind: 'KTP' | 'KK' | 'FOTO_WAJAH';
        dataUrl?: string;
        fileName: string;
        label: string;
      }> = [
        { docKind: 'KTP', dataUrl: emp.ktpPhoto, fileName: `KTP_${safeName}_${cleanFileName(emp.id)}.jpg`, label: 'Foto e-KTP' },
        { docKind: 'KK', dataUrl: emp.kkPhoto, fileName: `KK_${safeName}_${cleanFileName(emp.id)}.jpg`, label: 'Foto KK' },
        { docKind: 'FOTO_WAJAH', dataUrl: emp.photo, fileName: `Foto_Wajah_${safeName}_${cleanFileName(emp.id)}.jpg`, label: 'Foto Wajah' },
      ];
      docUploads.forEach((doc) => {
        if (!doc.dataUrl || !doc.dataUrl.startsWith('data:image/')) return;
        items.push({
          id: `${emp.id}_${doc.docKind}`,
          tanggal: updated,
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
        sumber: emp.name,
        kategori: 'jadwal',
        ringkasan: `${emp.name} (${emp.role}) · ${emp.defaultShift || 'Shift Pagi'} · ${polaSummary}`,
        namaFile: idx === 0 ? 'Rekap_Jadwal_Karyawan_KDKMP.csv' : '-',
        detail: {
          ...empMeta,
          todayStatusLabel: `${daily.schedule.status} (${daily.presenceLabel})`,
          overridesSummary,
        },
        media:
          idx === 0
            ? {
                folder: 'jadwal',
                fileName: 'Rekap_Jadwal_Karyawan_KDKMP.csv',
                mimeType: 'text/csv',
                textContent: scheduleCsv,
                overwrite: true,
              }
            : null,
      });
    });
  }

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
        sumber: rq.requesterName,
        kategori: 'request_admin',
        ringkasan: `[${rq.status}] ${rq.actionKind} - ${rq.targetEmployeeName}${detailSummary ? ` (${detailSummary})` : ''}`,
        namaFile: idx === 0 ? 'Rekap_Request_Admin_KDKMP.csv' : '-',
        detail: { ...rq },
        media:
          idx === 0
            ? {
                folder: 'karyawan',
                fileName: 'Rekap_Request_Admin_KDKMP.csv',
                mimeType: 'text/csv',
                textContent: reqCsv,
                overwrite: true,
              }
            : null,
      });
    });
  }

  for (const a of state.attendance.filter((x) => x.syncStatus === 'pending')) {
    const attDatePart = (a.timestampISO || '').slice(0, 10) || todayKey;
    const attFname = a.photo
      ? `${attDatePart}_${cleanFileName(a.employeeName)}_${cleanFileName(a.status)}_${cleanFileName(a.id)}.jpg`
      : '-';
    items.push({
      id: a.id,
      tanggal: a.timestampISO || a.timestampText,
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
              fileName: attFname,
              mimeType: 'image/jpeg',
              base64: a.photo,
            }
          : null,
    });
  }

  for (const r of state.subsidyRecords.filter((x) => x.syncStatus === 'pending')) {
    const baseDetail = {
      id: r.id,
      date: r.date,
      monthKey: r.monthKey,
      nik: maskId(r.nik),
      kk: maskId(r.kk),
      name: r.name,
      address: r.address,
      itemId: r.itemId,
      itemName: r.itemName,
      qty: r.qty,
      total: r.total,
      verifiedBy: r.verifiedBy,
    };
    const hasKtp = r.ktpPhoto && r.ktpPhoto.startsWith('data:image');
    const hasKk = r.kkPhoto && r.kkPhoto.startsWith('data:image');
    if (hasKtp) {
      items.push({
        id: `${r.id}_KTP`,
        tanggal: r.date,
        sumber: r.name,
        kategori: 'subsidi',
        ringkasan: `${r.itemName} x${r.qty} (${maskId(r.kk)}) - KTP`,
        namaFile: `${cleanFileName(r.id)}_KTP.jpg`,
        detail: { ...baseDetail, doc: 'KTP' },
        media: {
          folder: 'subsidi',
          fileName: `${cleanFileName(r.id)}_KTP.jpg`,
          mimeType: 'image/jpeg',
          base64: r.ktpPhoto,
        },
      });
    }
    if (hasKk) {
      items.push({
        id: `${r.id}_KK`,
        tanggal: r.date,
        sumber: r.name,
        kategori: 'subsidi',
        ringkasan: `${r.itemName} x${r.qty} (${maskId(r.kk)}) - KK`,
        namaFile: `${cleanFileName(r.id)}_KK.jpg`,
        detail: { ...baseDetail, doc: 'KK' },
        media: {
          folder: 'subsidi',
          fileName: `${cleanFileName(r.id)}_KK.jpg`,
          mimeType: 'image/jpeg',
          base64: r.kkPhoto,
        },
      });
    }
    if (!hasKtp && !hasKk) {
      items.push({
        id: r.id,
        tanggal: r.date,
        sumber: r.name,
        kategori: 'subsidi',
        ringkasan: `${r.itemName} x${r.qty} (${maskId(r.kk)})`,
        namaFile: '-',
        detail: baseDetail,
      });
    }
  }

  for (const s of state.sarpras.filter((x) => x.syncStatus === 'pending')) {
    items.push({
      id: s.kode || s.id,
      tanggal: s.tglCekTerakhir,
      sumber: s.lokasi,
      kategori: 'sarpras',
      ringkasan: `${s.nama} (${s.kondisi})`,
      namaFile: s.foto ? `${cleanFileName(s.kode)}.jpg` : '-',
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
              fileName: `${cleanFileName(s.kode)}.jpg`,
              mimeType: 'image/jpeg',
              base64: s.foto,
            }
          : null,
    });
  }

  for (const v of state.vehicles.filter((x) => x.syncStatus === 'pending')) {
    items.push({
      id: v.kode || v.id,
      tanggal: v.servisBerikutnyaTgl || new Date().toISOString(),
      sumber: v.driverUtama || v.nopol,
      kategori: 'kendaraan',
      ringkasan: `[Armada] ${v.nama} (${v.nopol}) · ${v.odometerKm} km · ${v.status}`,
      namaFile: v.foto ? `${cleanFileName(v.kode)}.jpg` : '-',
      detail: { ...v, recordKind: 'vehicle' },
      media:
        v.foto && v.foto.startsWith('data:image')
          ? {
              folder: 'kendaraan',
              fileName: `${cleanFileName(v.kode)}.jpg`,
              mimeType: 'image/jpeg',
              base64: v.foto,
            }
          : null,
    });
  }

  for (const vl of state.vehicleLogs.filter((x) => x.syncStatus === 'pending')) {
    const label =
      vl.type === 'BBM'
        ? `BBM ${vl.liters || 0}L (${formatRp(vl.cost)})`
        : vl.type === 'Perawatan'
          ? `Servis ${vl.serviceCategory || 'Perawatan'} (${formatRp(vl.cost)})`
          : `Operasional ${vl.rute || ''}`;
    items.push({
      id: vl.id,
      tanggal: vl.date,
      sumber: vl.driverName || vl.nopol,
      kategori: 'kendaraan',
      ringkasan: `${vl.vehicleName} (${vl.nopol}) · ${label} · ${vl.odometerKm} km`,
      namaFile: vl.photo ? `${cleanFileName(vl.id)}.jpg` : '-',
      detail: { ...vl, recordKind: 'vehicleLog' },
      media:
        vl.photo && vl.photo.startsWith('data:image')
          ? {
              folder: 'kendaraan',
              fileName: `${cleanFileName(vl.id)}.jpg`,
              mimeType: 'image/jpeg',
              base64: vl.photo,
            }
          : null,
    });
  }

  for (const t of state.transactions.filter((x) => x.syncStatus === 'pending')) {
    const hasTfPhoto = Boolean(t.transferPhoto && t.transferPhoto.startsWith('data:image'));
    const tfFname = hasTfPhoto ? `${cleanFileName(t.id)}_POS_TRANSFER.jpg` : '-';
    items.push({
      id: t.id,
      tanggal: t.date,
      sumber: t.cashier,
      kategori: 'pos',
      ringkasan: `${t.method} ${formatRp(t.total)}${typeof t.transferNominal === 'number' ? ` · TF ${formatRp(t.transferNominal)}` : ''}`,
      namaFile: tfFname,
      detail: {
        id: t.id,
        date: t.date,
        items: t.items,
        total: t.total,
        paid: t.paid,
        change: t.change,
        method: t.method,
        cashier: t.cashier,
        ...(typeof t.transferNominal === 'number' ? { transferNominal: t.transferNominal } : {}),
      },
      ...(hasTfPhoto && t.transferPhoto
        ? {
            media: {
              folder: 'pos',
              fileName: tfFname,
              mimeType: 'image/jpeg',
              base64: t.transferPhoto,
            },
          }
        : {}),
    });
  }

  for (const l of state.stockLogs.filter((x) => x.syncStatus === 'pending')) {
    items.push({
      id: l.id,
      tanggal: l.date,
      sumber: l.productName,
      kategori: 'gudang',
      ringkasan: `${l.type} (${l.qty >= 0 ? '+' : ''}${l.qty}) - ${l.note}`,
      namaFile: '-',
      detail: { ...l },
    });
  }

  if (state.activeShift && state.activeShift.syncStatus === 'pending') {
    const os = state.activeShift;
    const hasPhoto = Boolean(os.selfiePhoto && os.selfiePhoto.startsWith('data:image'));
    const fname = hasPhoto ? `${cleanFileName(os.id)}_OPEN_SELFIE.jpg` : '-';
    items.push({
      id: os.id,
      tanggal: os.openedAt,
      sumber: os.openedBy,
      kategori: 'open_shift',
      ringkasan: `Open Shift · Modal Awal ${formatRp(os.modalAwal)}${os.catatanPenting || os.catatan ? ` · ${os.catatanPenting || os.catatan}` : ''}`,
      namaFile: fname,
      detail: {
        id: os.id,
        openedAt: os.openedAt,
        openedBy: os.openedBy,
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
              fileName: fname,
              mimeType: 'image/jpeg',
              base64: os.selfiePhoto,
            },
          }
        : {}),
    });
  }

  for (const sh of state.shifts.filter((x) => x.syncStatus === 'pending')) {
    const baseDetail = {
      id: sh.id,
      date: sh.date,
      periodStart: sh.periodStart,
      periodEnd: sh.periodEnd,
      role: sh.role,
      cashier: sh.cashier,
      openShiftId: sh.openShiftId || '',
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
    const mediaList: Array<{ doc: 'SELFIE' | 'STRUK' | 'TOKEN' | 'CCTV' | 'TRANSFER'; label: string; data: string }> = [];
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

    if (mediaList.length === 0) {
      items.push({
        id: sh.id,
        tanggal: sh.date,
        sumber: sh.cashier,
        kategori: 'shift',
        ringkasan: `Close Shift · Struk ${formatRp(sh.nilaiStrukCloseShift ?? 0)} · Selisih ${formatRp(sh.diff)}`,
        namaFile: '-',
        detail: baseDetail,
      });
    } else {
      for (const m of mediaList) {
        const fname = `${cleanFileName(sh.id)}_${m.doc}.jpg`;
        items.push({
          id: `${sh.id}_${m.doc}`,
          tanggal: sh.date,
          sumber: sh.cashier,
          kategori: 'shift',
          ringkasan: `Close Shift (${sh.cashier}) · ${m.label}`,
          namaFile: fname,
          detail: { ...baseDetail, doc: m.doc },
          media: {
            folder: 'shift',
            fileName: fname,
            mimeType: 'image/jpeg',
            base64: m.data,
          },
        });
      }
    }
  }

  for (const lg of state.loginLogs.filter((x) => x.syncStatus === 'pending')) {
    const fname = lg.photo ? `${cleanFileName(lg.id)}_${cleanFileName(lg.name)}.jpg` : '-';
    items.push({
      id: lg.id,
      tanggal: lg.timestampISO || lg.timestampText,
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
              fileName: fname,
              mimeType: 'image/jpeg',
              base64: lg.photo,
            }
          : null,
    });
  }

  for (const au of state.auditLogs.filter((x) => x.syncStatus === 'pending').slice(0, 500)) {
    items.push({
      id: au.id,
      tanggal: au.date,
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
  adminToken?: string
): Promise<{ ok: boolean; error?: string; syncedCount?: number }> {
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

  const photoItems = pendingItems.filter((it) => it.media?.base64);
  const textItems = pendingItems.filter((it) => !it.media?.base64);
  let syncedCount = 0;

  // Send photo records one by one to stay safely below payload limits
  for (const item of photoItems) {
    const res = await fetch('/api/cloud/push', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...urlField, ...tokenField, payload: { items: [item] } }),
    });
    const json = (await res.json()) as { ok?: boolean; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: json.error || `Gagal sinkron item ${item.id}.` };
    }
    syncedCount += 1;
  }

  // Send text records in batches of 15
  for (let i = 0; i < textItems.length; i += 15) {
    const batch = textItems.slice(i, i + 15);
    const res = await fetch('/api/cloud/push', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...urlField, ...tokenField, payload: { items: batch } }),
    });
    const json = (await res.json()) as { ok?: boolean; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: json.error || 'Gagal mengirim batch transaksi ke Cloud.' };
    }
    syncedCount += batch.length;
  }

  if (pendingArchives.length > 0) {
    const res = await fetch('/api/cloud/push', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ...urlField,
        ...tokenField,
        payload: { items: [], reportArchives: pendingArchives },
      }),
    });
    const json = (await res.json()) as { ok?: boolean; error?: string };
    if (!res.ok || !json.ok) {
      return { ok: false, error: json.error || 'Gagal mengirim arsip laporan.' };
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
    // Preserve un-synced local pending records so nothing is lost before upload
    if (existing && existing.syncStatus === 'pending') continue;
    map.set(k, existing ? { ...existing, ...row } : row);
  }
  return Array.from(map.values());
}

export async function pullCloudViaProxy(
  url: string | undefined,
  currentState: AppState,
  syncToken?: string,
  adminToken?: string
): Promise<{ ok: boolean; error?: string; nextState?: AppState; pulledAt?: string }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
  const trimmedUrl = (url || '').trim();
  const res = await fetch('/api/cloud/pull', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      ...(trimmedUrl ? { url: trimmedUrl } : {}),
      ...(syncToken ? { syncToken } : {}),
    }),
  });
  const json = (await res.json()) as {
    ok?: boolean;
    error?: string;
    pulledAt?: string;
    data?: Record<string, Array<Record<string, unknown>>>;
  };
  if (!res.ok || !json.ok || !json.data) {
    return { ok: false, error: json.error || 'Gagal menarik data live dari Sheets.' };
  }

  const d = json.data;
  const next: AppState = { ...currentState };

  if (Array.isArray(d.Absensi) && d.Absensi.length > 0) {
    const serverAtt: AttendanceRecord[] = d.Absensi.map((r) => {
      const det = parseDetailJson(r.Detail_JSON);
      const rawLink = r.Link_Drive || r.Link_Media;
      return {
        id: String(r.ID || det.id || ''),
        employeeId: String(det.employeeId || 'KDKMP'),
        employeeName: String(det.employeeName || r.Nama_Karyawan || r.Sumber || '-'),
        status: ((det.status || r.Jenis_Absensi) as AttendanceRecord['status']) || 'Hadir',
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
        name: String(det.name || r.Nama_Karyawan || r.Sumber || '-'),
        role: String(det.role || r.Posisi_Jabatan || r.Posisi || 'Kasir'),
        workDays: Array.isArray(det.workDays)
          ? det.workDays.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
          : [1, 2, 3, 4, 5, 6],
        defaultShift: det.defaultShift
          ? String(det.defaultShift)
          : r.Shift_Utama
            ? String(r.Shift_Utama)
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
        active: det.active !== undefined ? det.active !== false : r.Status_Aktif !== 'Non-Aktif',
        updatedAt: det.updatedAt
          ? String(det.updatedAt)
          : String(r.Terakhir_Diperbarui || r.Tanggal_Update || r.Tanggal_Waktu || ''),
        syncStatus: 'synced',
      };
    });
    next.employees = mergeByKey(currentState.employees, serverEmp, (x) => x.id);
  }

  if (Array.isArray(d.Request_Admin) && d.Request_Admin.length > 0) {
    const serverReqs: AdminRequest[] = d.Request_Admin.map((r) => {
      const det = parseDetailJson(r.Detail_JSON);
      const statusRaw = String(det.status || r.Status_Approval || 'Menunggu Admin');
      const status: AdminRequest['status'] =
        statusRaw === 'Disetujui'
          ? 'Disetujui'
          : statusRaw === 'Ditolak'
            ? 'Ditolak'
            : 'Menunggu Admin';
      return {
        id: String(det.id || r.ID || ''),
        createdAt: String(det.createdAt || r.Waktu_Request || new Date().toISOString()),
        requesterName: String(det.requesterName || r.Pemohon || '-'),
        requesterPosition: String(det.requesterPosition || r.Posisi_Pemohon || '-'),
        requestType: (det.requestType || r.Kategori || 'jadwal') as AdminRequest['requestType'],
        actionKind: (det.actionKind || r.Jenis_Aksi || 'ubah_jadwal') as AdminRequest['actionKind'],
        targetEmployeeId: det.targetEmployeeId ? String(det.targetEmployeeId) : undefined,
        targetEmployeeName: String(det.targetEmployeeName || r.Karyawan_Target || '-'),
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
        reason: String(det.reason || r.Alasan || '-'),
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
      const total = safeNum(det.total, 0);
      const driveUrl = r.Link_Media && r.Link_Media !== '-' ? String(r.Link_Media) : undefined;
      return {
        id: String(r.ID || det.id || ''),
        date: String(det.date || r.Tanggal_Waktu || new Date().toISOString()),
        items: Array.isArray(det.items) ? (det.items as Transaction['items']) : [],
        total,
        paid: safeNum(det.paid, total),
        change: safeNum(det.change, 0),
        method: (det.method as Transaction['method']) || 'Tunai',
        cashier: String(det.cashier || r.Sumber || 'Kasir'),
        transferNominal:
          det.transferNominal !== undefined ? safeNum(det.transferNominal, 0) : undefined,
        transferDriveUrl: driveUrl,
        syncStatus: 'synced',
      };
    });
    next.transactions = mergeByKey(currentState.transactions, serverPos, (x) => x.id);
  }

  if (Array.isArray(d.Subsidi) && d.Subsidi.length > 0) {
    const grouped = new Map<string, SubsidyRecord>();
    for (const r of d.Subsidi) {
      const det = parseDetailJson(r.Detail_JSON);
      const rawId = String(det.id || r.ID || '').replace(/_(KTP|KK)$/, '');
      if (!rawId) continue;
      const existing = grouped.get(rawId);
      const link = r.Link_Media && r.Link_Media !== '-' ? String(r.Link_Media) : '';
      const doc = String(det.doc || '');
      grouped.set(rawId, {
        id: rawId,
        date: String(det.date || r.Tanggal_Waktu || existing?.date || new Date().toISOString()),
        monthKey: String(det.monthKey || String(r.Tanggal_Waktu || '').slice(0, 7)),
        nik: String(det.nik || existing?.nik || '-'),
        kk: String(det.kk || existing?.kk || '-'),
        name: String(det.name || r.Sumber || existing?.name || '-'),
        address: String(det.address || existing?.address || 'Desa Gintangan'),
        itemId: String(det.itemId || existing?.itemId || 'P002'),
        itemName: String(det.itemName || existing?.itemName || r.Ringkasan || 'Subsidi'),
        qty: safeNum(det.qty, existing?.qty || 1),
        total: safeNum(det.total, existing?.total || 0),
        ktpPhoto: existing?.ktpPhoto || '',
        kkPhoto: existing?.kkPhoto || '',
        ktpDriveUrl: doc === 'KTP' && link ? link : existing?.ktpDriveUrl,
        kkDriveUrl: doc === 'KK' && link ? link : existing?.kkDriveUrl,
        verifiedBy: String(det.verifiedBy || existing?.verifiedBy || 'cloud'),
        syncStatus: 'synced',
      });
    }
    next.subsidyRecords = mergeByKey(
      currentState.subsidyRecords,
      Array.from(grouped.values()),
      (x) => x.id
    );
  }

  if (Array.isArray(d.Sarpras) && d.Sarpras.length > 0) {
    const serverSrp: SarprasItem[] = d.Sarpras.map((r) => {
      const det = parseDetailJson(r.Detail_JSON);
      const kondisiRaw = String(det.kondisi || 'Baik');
      const kondisi: SarprasItem['kondisi'] =
        kondisiRaw === 'Rusak'
          ? 'Rusak'
          : kondisiRaw === 'Perlu Perbaikan'
            ? 'Perlu Perbaikan'
            : 'Baik';
      return {
        id: String(det.id || r.ID || ''),
        kode: String(det.kode || r.ID || ''),
        nama: String(det.nama || r.Ringkasan || '-'),
        kategori: String(det.kategori || 'Umum'),
        jumlah: Math.max(1, safeNum(det.jumlah, 1)),
        lokasi: String(det.lokasi || r.Sumber || '-'),
        kondisi,
        tglCekTerakhir: String(det.tglCekTerakhir || r.Tanggal_Waktu || '-'),
        catatan: String(det.catatan || ''),
        foto: '',
        lat: typeof det.lat === 'number' ? det.lat : null,
        lng: typeof det.lng === 'number' ? det.lng : null,
        alamat: det.alamat ? String(det.alamat) : undefined,
        lastPhotoTimestamp: det.lastPhotoTimestamp ? String(det.lastPhotoTimestamp) : undefined,
        driveUrl: r.Link_Media && r.Link_Media !== '-' ? String(r.Link_Media) : undefined,
        syncStatus: 'synced',
      };
    });
    next.sarpras = mergeByKey(currentState.sarpras, serverSrp, (x) => x.kode || x.id);
  }

  if (Array.isArray(d.Kendaraan) && d.Kendaraan.length > 0) {
    const serverVehicles: VehicleItem[] = [];
    const serverVehicleLogs: VehicleLog[] = [];
    for (const r of d.Kendaraan) {
      const det = parseDetailJson(r.Detail_JSON);
      const driveUrl = r.Link_Media && r.Link_Media !== '-' ? String(r.Link_Media) : undefined;
      if (det.recordKind === 'vehicle' || det.nopol && det.jenis) {
        serverVehicles.push({
          id: String(det.id || r.ID || ''),
          kode: String(det.kode || r.ID || ''),
          nama: String(det.nama || r.Ringkasan || '-'),
          nopol: String(det.nopol || '-'),
          jenis: (det.jenis as VehicleItem['jenis']) || 'Mobil Box / Pick Up',
          driverUtama: String(det.driverUtama || r.Sumber || '-'),
          odometerKm: Math.max(0, safeNum(det.odometerKm, 0)),
          kapasitasTangkiLiter:
            det.kapasitasTangkiLiter !== undefined ? safeNum(det.kapasitasTangkiLiter, 0) : undefined,
          status: (det.status as VehicleItem['status']) || 'Siap Operasional',
          servisBerikutnyaKm:
            det.servisBerikutnyaKm !== undefined ? safeNum(det.servisBerikutnyaKm, 0) : undefined,
          servisBerikutnyaTgl: det.servisBerikutnyaTgl ? String(det.servisBerikutnyaTgl) : undefined,
          masaStnk: det.masaStnk ? String(det.masaStnk) : undefined,
          catatan: String(det.catatan || ''),
          foto: '',
          driveUrl,
          syncStatus: 'synced',
        });
      } else {
        serverVehicleLogs.push({
          id: String(det.id || r.ID || ''),
          vehicleId: String(det.vehicleId || ''),
          vehicleName: String(det.vehicleName || '-'),
          nopol: String(det.nopol || '-'),
          date: String(det.date || r.Tanggal_Waktu || new Date().toISOString()),
          type: (det.type as VehicleLog['type']) || 'BBM',
          driverName: String(det.driverName || r.Sumber || '-'),
          odometerKm: Math.max(0, safeNum(det.odometerKm, 0)),
          prevOdometerKm:
            det.prevOdometerKm !== undefined ? safeNum(det.prevOdometerKm, 0) : undefined,
          fuelType: det.fuelType as VehicleLog['fuelType'],
          liters: det.liters !== undefined ? safeNum(det.liters, 0) : undefined,
          cost: Math.max(0, safeNum(det.cost, 0)),
          efficiencyKmPerLiter:
            det.efficiencyKmPerLiter !== undefined
              ? safeNum(det.efficiencyKmPerLiter, 0)
              : undefined,
          serviceCategory: det.serviceCategory ? String(det.serviceCategory) : undefined,
          workshop: det.workshop ? String(det.workshop) : undefined,
          nextServiceKm:
            det.nextServiceKm !== undefined ? safeNum(det.nextServiceKm, 0) : undefined,
          nextServiceDate: det.nextServiceDate ? String(det.nextServiceDate) : undefined,
          rute: det.rute ? String(det.rute) : undefined,
          note: String(det.note || ''),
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
      const roleRaw = String(det.role || existing?.role || 'kasir');
      const roleVal: ShiftRecord['role'] =
        roleRaw === 'admin' ? 'admin' : roleRaw === 'pengawas' ? 'pengawas' : 'kasir';
      groupedShifts.set(rawId, {
        id: rawId,
        date: String(det.date || r.Tanggal_Waktu || existing?.date || new Date().toISOString()),
        periodStart: String(det.periodStart || existing?.periodStart || r.Tanggal_Waktu || ''),
        periodEnd: String(det.periodEnd || existing?.periodEnd || r.Tanggal_Waktu || ''),
        role: roleVal,
        cashier: String(det.cashier || r.Sumber || existing?.cashier || '-'),
        openShiftId: det.openShiftId ? String(det.openShiftId) : existing?.openShiftId,
        modalAwal: det.modalAwal !== undefined ? safeNum(det.modalAwal, 0) : existing?.modalAwal,
        txCount: safeNum(det.txCount, existing?.txCount || 0),
        tunai: safeNum(det.tunai, existing?.tunai || 0),
        nonTunai: safeNum(det.nonTunai, existing?.nonTunai || 0),
        fisik: safeNum(det.fisik, existing?.fisik || 0),
        diff: safeNum(det.diff, existing?.diff || 0),
        alasan: String(det.alasan || existing?.alasan || '-'),
        catatanPenting:
          det.catatanPenting !== undefined ? String(det.catatanPenting) : existing?.catatanPenting,
        nilaiStrukCloseShift:
          det.nilaiStrukCloseShift !== undefined
            ? safeNum(det.nilaiStrukCloseShift, 0)
            : existing?.nilaiStrukCloseShift,
        totalKasStruk:
          det.totalKasStruk !== undefined
            ? safeNum(det.totalKasStruk, 0)
            : existing?.totalKasStruk,
        totalQrisStruk:
          det.totalQrisStruk !== undefined
            ? safeNum(det.totalQrisStruk, 0)
            : existing?.totalQrisStruk,
        totalOmsetStruk:
          det.totalOmsetStruk !== undefined
            ? safeNum(det.totalOmsetStruk, 0)
            : existing?.totalOmsetStruk,
        sisaTokenListrik: det.sisaTokenListrik ? String(det.sisaTokenListrik) : existing?.sisaTokenListrik,
        nominalTransfer:
          det.nominalTransfer !== undefined
            ? safeNum(det.nominalTransfer, 0)
            : existing?.nominalTransfer,
        googleFormUrl: det.googleFormUrl ? String(det.googleFormUrl) : existing?.googleFormUrl,
        activityCount:
          det.activityCount !== undefined ? safeNum(det.activityCount, 0) : existing?.activityCount,
        closeSelfieDriveUrl: doc === 'SELFIE' && link ? link : existing?.closeSelfieDriveUrl,
        strukDriveUrl: doc === 'STRUK' && link ? link : existing?.strukDriveUrl,
        tokenDriveUrl: doc === 'TOKEN' && link ? link : existing?.tokenDriveUrl,
        cctvDriveUrl: doc === 'CCTV' && link ? link : existing?.cctvDriveUrl,
        transferDriveUrl: doc === 'TRANSFER' && link ? link : existing?.transferDriveUrl,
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
        name: String(det.name || r.Sumber || '-'),
        position: String(det.position || '-'),
        shift: String(det.shift || '-'),
        timestampISO: String(det.timestampISO || r.Tanggal_Waktu || ''),
        timestampText: String(det.timestampText || r.Tanggal_Waktu || '-'),
        dateText: String(det.dateText || ''),
        timeText: String(det.timeText || ''),
        location: String(det.location || '-'),
        alamat: String(det.alamat || ''),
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
  } else if (Array.isArray(d.Audit_Logs) && d.Audit_Logs.length > 0) {
    const serverAudits: AuditLog[] = d.Audit_Logs.map((r) => {
      const det = parseDetailJson(r.Detail_JSON);
      return {
        id: String(det.id || r.ID || ''),
        date: String(det.date || r.Tanggal_Waktu || ''),
        shiftId: det.shiftId ? String(det.shiftId) : undefined,
        shiftLabel: det.shiftLabel ? String(det.shiftLabel) : undefined,
        loginId: det.loginId ? String(det.loginId) : undefined,
        userName: det.userName ? String(det.userName) : undefined,
        userPosition: det.userPosition ? String(det.userPosition) : undefined,
        role: String(det.role || r.Sumber || 'kasir'),
        action: String(det.action || r.Ringkasan || '-'),
        refId: String(det.refId || '-'),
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
        id: String(r.id || ''),
        periode: (r.periode as ReportArchive['periode']) || 'bulanan',
        label: String(r.label || r.id || ''),
        rentangTanggal: String(r.rentangTanggal || '-'),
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
        waktuDibuat: String(r.waktuDibuat || new Date().toISOString()),
        dibuatOleh: String(r.dibuatOleh || 'cloud'),
        syncStatus: 'synced',
      };
    });
    next.reportArchives = mergeByKey(currentState.reportArchives, serverArs, (x) => x.id);
  }

  // Note: Never overwrite cashBooks.retail/subsidi opening balance on pull!
  // We keep local cashBooks accurate to opening balances + logged cash flows.
  return {
    ok: true,
    nextState: next,
    pulledAt: json.pulledAt || formatDateTimeID(new Date().toISOString()),
  };
}
