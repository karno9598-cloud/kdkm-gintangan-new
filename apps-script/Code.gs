/**
 * KDKMP Digital — Master Template Multi-Koperasi
 * Unified Gatekeeper Backend (Google Apps Script) v10.0
 *
 * Satu Google Spreadsheet + Satu Deployment Web App untuk 2 Aplikasi Terpisah:
 *   1. Aplikasi Internal KDKMP (Private: wajib API_TOKEN jika disetel + cocok tenantId)
 *   2. Aplikasi Marketplace Publik (Public: ping, getCatalog, createOrder)
 *
 * Tab otomatis yang diinisialisasi:
 *   - _config           : Identitas tenant, nama koperasi, tema, folder Drive, dll.
 *   - Katalog_Publik    : Katalog produk untuk Marketplace (status_tampil !== 'ARSIP')
 *   - Order_Marketplace : Pesanan masuk publik (createOrder hanya appendRow, tanpa ubah stok)
 *
 * Script Properties opsional (Project Settings -> Script Properties):
 *   - API_TOKEN         : Token rahasia Admin/Internal (disarankan diisi di produksi)
 *   - TENANT_ID         : Kunci ID Koperasi (auto-disimpan saat initWorkspace / saveConfig)
 *   - DRIVE_ROOT_ID     : ID folder utama Google Drive (auto-disimpan saat initWorkspace)
 */

var SERVICE_VERSION = 'KDKMP_Master_Gatekeeper_v10.0';
var CATALOG_CACHE_TTL_SEC = 600; // 10 menit
var TAB_CONFIG = '_config';
var TAB_CATALOG = 'Katalog_Publik';
var TAB_ORDERS = 'Order_Marketplace';

var PUBLIC_GET_ACTIONS = {
  ping: true,
  getCatalog: true,
};

var PUBLIC_POST_ACTIONS = {
  createOrder: true,
};

var PRIVATE_GET_ACTIONS = {
  getConfig: true,
  pull: true,
};

var PRIVATE_POST_ACTIONS = {
  saveConfig: true,
  initWorkspace: true,
  pull: true,
  append: true,
  upsertBatch: true,
  sync: true,
};

var CORE_DRIVE_SUBFOLDERS = ['Bukti_GPS', 'Nota_OCR', 'Laporan_PDF'];

var SHEET_SCHEMAS = {
  _config: ['key', 'value', 'updated_at'],
  Katalog_Publik: [
    'id',
    'sku',
    'nama',
    'kategori',
    'harga_jual',
    'stok',
    'satuan',
    'deskripsi',
    'foto_url',
    'status_tampil',
    'updated_at',
  ],
  Order_Marketplace: [
    'order_id',
    'tanggal',
    'nama_pembeli',
    'no_hp',
    'alamat',
    'items_json',
    'total',
    'catatan',
    'status_order',
    'pos_ref_id',
    'processed_by',
    'processed_at',
    'tenant_id',
  ],
  Stok_Barang_Gudang: [
    'ID',
    'SKU',
    'Nama_Barang',
    'Kategori',
    'Harga_Beli',
    'Harga_Jual',
    'Margin_Rp',
    'Margin_Persen',
    'Stok',
    'Dalam_Perjalanan',
    'Min_Stok',
    'Status_Stok',
    'Satuan',
    'Batch',
    'Expired',
    'Updated_At',
  ],
  POS: ['ID', 'Tanggal_Waktu', 'Kasir', 'Metode', 'Total', 'Dibayar', 'Kembalian', 'Ringkasan', 'Detail_JSON'],
  Subsidi: ['ID', 'Tanggal_Waktu', 'Bulan', 'Nama', 'NIK', 'KK', 'Alamat', 'Barang', 'Qty', 'Total', 'Petugas', 'Foto_KTP', 'Foto_KK', 'Detail_JSON'],
  Gudang: ['ID', 'Tanggal_Waktu', 'Produk', 'Jenis', 'Qty', 'Batch', 'Catatan', 'Detail_JSON'],
  Terima_Barang_STB: ['ID', 'Tanggal_Waktu', 'No_Dokumen', 'Supplier', 'Jenis', 'Kualitas', 'Total_Item', 'Petugas', 'Link_Foto', 'Detail_JSON'],
  Simpan_Pinjam: ['ID', 'Nama', 'NIK', 'KK', 'No_HP', 'Alamat', 'Pokok', 'Wajib', 'Sukarela', 'Total_Simpanan', 'Updated_At'],
  Pinjaman_Anggota: ['ID', 'Member_ID', 'Plafon', 'Terbayar', 'Tenor', 'Status', 'Keperluan', 'Tanggal', 'Updated_At'],
  Buku_Kas: ['ID', 'Tanggal_Waktu', 'Buku', 'Jenis', 'Nominal', 'Ref_ID', 'Catatan', 'Detail_JSON'],
  Daftar_Karyawan: ['ID', 'Nama', 'Jabatan', 'No_HP', 'NIK', 'KK', 'Shift_Default', 'Status', 'Updated_At', 'Detail_JSON'],
  Absensi: ['ID', 'Tanggal_Waktu', 'Nama', 'Status', 'Lokasi', 'Koordinat', 'Catatan', 'Link_Foto', 'Detail_JSON'],
  Open_Shift: ['ID', 'Tanggal_Waktu', 'Nama_Shift', 'Petugas', 'Posisi', 'Lokasi', 'Koordinat', 'Link_Foto', 'Detail_JSON'],
  Tutup_Shift: ['ID', 'Tanggal_Waktu', 'Jenis_Penutupan', 'Nama_Shift', 'Petugas', 'Modal_Awal', 'Tunai', 'Non_Tunai', 'Fisik_Laci', 'Selisih', 'Status_Selisih', 'Alasan', 'Keterangan_Foto', 'Detail_JSON'],
  Sarpras: ['ID', 'Kode', 'Nama_Aset', 'Kategori', 'Jumlah', 'Lokasi', 'Kondisi', 'Tgl_Cek', 'Catatan', 'Link_Foto', 'Detail_JSON'],
  Armada_Kendaraan: ['ID', 'Kode', 'Nama_Unit', 'Nopol', 'Jenis', 'Driver', 'Odometer_KM', 'Status', 'Masa_STNK', 'Catatan', 'Link_Foto', 'Detail_JSON'],
  Kendaraan: ['ID', 'Tanggal_Waktu', 'Unit', 'Nopol', 'Jenis', 'Driver', 'Odometer_KM', 'Liter', 'Biaya', 'Catatan', 'Link_Foto', 'Detail_JSON'],
  Request_Admin: ['ID', 'Tanggal_Waktu', 'Tipe', 'Label_Aksi', 'Pemohon', 'Status', 'Ringkasan', 'Diproses_Oleh', 'Waktu_Proses', 'Catatan_Admin', 'Detail_JSON'],
  Arsip_Laporan: ['ID', 'Periode', 'Label', 'Rentang_Tanggal', 'Dibuat_Oleh', 'Waktu_Dibuat', 'KPI_JSON', 'Detail_JSON'],
  Audit_Log: ['ID', 'Tanggal_Waktu', 'Peran', 'Aksi', 'Ref_ID', 'Pengguna', 'Detail'],
  Log_Sinkron: ['ID', 'Tanggal_Waktu', 'Kategori', 'Sumber', 'Ringkasan', 'Link_File', 'Detail_JSON'],
};

function getSpreadsheet_() {
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  var props = PropertiesService.getScriptProperties();
  var savedId = props.getProperty('SPREADSHEET_ID') || '';
  if (savedId) {
    try {
      return SpreadsheetApp.openById(savedId);
    } catch (e) {
      // fall through and create new
    }
  }
  var ss = SpreadsheetApp.create('DB_KDKMP_Digital');
  props.setProperty('SPREADSHEET_ID', ss.getId());
  return ss;
}

function safeCell_(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number' || typeof val === 'boolean') return val;
  var str = String(val);
  // Cegah formula injection pada Google Sheets
  if (/^[=+\-@\t\r]/.test(str)) {
    return "'" + str;
  }
  return str.slice(0, 48000);
}

function safeEqual_(a, b) {
  var s1 = String(a || '');
  var s2 = String(b || '');
  if (!s1 || s1.length !== s2.length) return false;
  var diff = 0;
  for (var i = 0; i < s1.length; i++) {
    diff |= s1.charCodeAt(i) ^ s2.charCodeAt(i);
  }
  return diff === 0;
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function ensureSheet_(ss, name, headers) {
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
  }
  if (headers && headers.length > 0 && sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground('#1B5E20')
      .setFontColor('#FFFFFF');
    sh.setFrozenRows(1);
  }
  return sh;
}

function ensureCoreTabs_(ss) {
  ensureSheet_(ss, TAB_CONFIG, SHEET_SCHEMAS[TAB_CONFIG]);
  ensureSheet_(ss, TAB_CATALOG, SHEET_SCHEMAS[TAB_CATALOG]);
  ensureSheet_(ss, TAB_ORDERS, SHEET_SCHEMAS[TAB_ORDERS]);
}

function readConfigMap_(ss) {
  var sh = ensureSheet_(ss, TAB_CONFIG, SHEET_SCHEMAS[TAB_CONFIG]);
  var lastRow = sh.getLastRow();
  var map = {};
  if (lastRow <= 1) return map;
  var values = sh.getRange(2, 1, lastRow - 1, 2).getValues();
  for (var i = 0; i < values.length; i++) {
    var k = String(values[i][0] || '').trim();
    if (k) map[k] = String(values[i][1] || '');
  }
  return map;
}

function writeConfigMap_(ss, entries) {
  var sh = ensureSheet_(ss, TAB_CONFIG, SHEET_SCHEMAS[TAB_CONFIG]);
  var nowIso = new Date().toISOString();
  var lastRow = sh.getLastRow();
  var rowIndexByKey = {};
  if (lastRow > 1) {
    var existing = sh.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < existing.length; i++) {
      var k = String(existing[i][0] || '').trim();
      if (k) rowIndexByKey[k] = i + 2;
    }
  }
  var keys = Object.keys(entries);
  for (var j = 0; j < keys.length; j++) {
    var key = keys[j];
    var val = entries[key];
    if (val === undefined) continue;
    var rowNum = rowIndexByKey[key];
    if (rowNum) {
      sh.getRange(rowNum, 2, 1, 2).setValues([[safeCell_(val), nowIso]]);
    } else {
      sh.appendRow([safeCell_(key), safeCell_(val), nowIso]);
    }
  }
}

function readSheetObjects_(ss, sheetName, limit) {
  var sh = ss.getSheetByName(sheetName);
  if (!sh || sh.getLastRow() <= 1) return [];
  var lastRow = sh.getLastRow();
  var lastCol = sh.getLastColumn();
  if (lastCol <= 0) return [];
  var maxRows = limit && limit > 0 ? Math.min(limit, lastRow - 1) : lastRow - 1;
  var startRow = Math.max(2, lastRow - maxRows + 1);
  var headers = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h || '').trim();
  });
  var values = sh.getRange(startRow, 1, lastRow - startRow + 1, lastCol).getValues();
  var out = [];
  for (var r = 0; r < values.length; r++) {
    var row = values[r];
    var hasData = false;
    var obj = {};
    for (var c = 0; c < headers.length; c++) {
      var h = headers[c] || 'col_' + (c + 1);
      var v = row[c];
      if (v !== '' && v !== null && v !== undefined) hasData = true;
      obj[h] = v instanceof Date ? v.toISOString() : v;
    }
    if (hasData) out.push(obj);
  }
  return out;
}

function getExpectedTenantId_(ss) {
  var props = PropertiesService.getScriptProperties();
  var cfg = readConfigMap_(ss);
  return String(cfg.tenantId || props.getProperty('TENANT_ID') || '').trim();
}

function extractToken_(e, body) {
  if (body && (body.apiToken || body.token || body.syncToken)) {
    return String(body.apiToken || body.token || body.syncToken).trim();
  }
  if (e && e.parameter && (e.parameter.apiToken || e.parameter.token || e.parameter.syncToken)) {
    return String(e.parameter.apiToken || e.parameter.token || e.parameter.syncToken).trim();
  }
  return '';
}

function extractTenantId_(e, body) {
  if (body && body.tenantId) return String(body.tenantId).trim();
  if (e && e.parameter && e.parameter.tenantId) return String(e.parameter.tenantId).trim();
  return '';
}

function isTokenRequired_() {
  var props = PropertiesService.getScriptProperties();
  return Boolean((props.getProperty('API_TOKEN') || props.getProperty('SYNC_TOKEN') || '').trim());
}

/**
 * Validasi akses PRIVATE:
 *   1. Wajib cocok API_TOKEN (jika disetel di Script Properties)
 *   2. Wajib cocok tenantId dengan _config / Script Properties (jika sudah dikunci)
 */
function authorizePrivate_(ss, e, body, allowInitialBind) {
  var props = PropertiesService.getScriptProperties();
  var expectedToken = (props.getProperty('API_TOKEN') || props.getProperty('SYNC_TOKEN') || '').trim();
  if (expectedToken) {
    var providedToken = extractToken_(e, body);
    if (!safeEqual_(providedToken, expectedToken)) {
      return {
        ok: false,
        errorCode: 'UNAUTHORIZED',
        error: 'Token API tidak valid atau belum diisi.',
      };
    }
  }

  var expectedTenant = getExpectedTenantId_(ss);
  var providedTenant = extractTenantId_(e, body);
  if (expectedTenant) {
    if (!providedTenant || !safeEqual_(providedTenant.toLowerCase(), expectedTenant.toLowerCase())) {
      return {
        ok: false,
        errorCode: 'TENANT_MISMATCH',
        expectedTenantId: expectedTenant,
        providedTenantId: providedTenant || '(kosong)',
        error:
          'TENANT_MISMATCH: Tenant ID aplikasi tidak cocok dengan Google Sheets ini. Auto-merge dan antrean outbox diblokir.',
      };
    }
  } else if (!allowInitialBind && providedTenant) {
    // Izinkan operasi awal sebelum tenant dikunci
  }

  return { ok: true, tenantId: expectedTenant || providedTenant || '' };
}

function getCatalogCacheKey_(tenantId) {
  return 'catalog_' + String(tenantId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
}

function invalidateCatalogCache_(ss) {
  try {
    var cache = CacheService.getScriptCache();
    var tid = getExpectedTenantId_(ss);
    cache.remove(getCatalogCacheKey_(tid));
    cache.remove(getCatalogCacheKey_('default'));
  } catch (e) {
    // abaikan jika cache gagal dihapus
  }
}

function getOrCreateChildFolder_(parentFolder, name) {
  var iter = parentFolder.getFoldersByName(name);
  if (iter.hasNext()) return iter.next();
  return parentFolder.createFolder(name);
}

function initWorkspaceFolders_(ss, coopName) {
  var props = PropertiesService.getScriptProperties();
  var cfg = readConfigMap_(ss);
  var safeName = String(coopName || cfg.coopName || 'KDKMP_Digital')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .trim()
    .slice(0, 80);
  var rootFolder = null;
  var savedRootId = String(cfg.driveFolderId || props.getProperty('DRIVE_ROOT_ID') || '').trim();
  if (savedRootId) {
    try {
      rootFolder = DriveApp.getFolderById(savedRootId);
    } catch (e) {
      rootFolder = null;
    }
  }
  if (!rootFolder) {
    var rootName = safeName + '_Workspace';
    var rootIter = DriveApp.getFoldersByName(rootName);
    rootFolder = rootIter.hasNext() ? rootIter.next() : DriveApp.createFolder(rootName);
    try {
      rootFolder.setDescription('Workspace arsip terpusat ' + safeName + ' (KDKMP Digital)');
    } catch (e) {
      // ignore description error
    }
  }

  var folders = {};
  for (var i = 0; i < CORE_DRIVE_SUBFOLDERS.length; i++) {
    var subName = CORE_DRIVE_SUBFOLDERS[i];
    var sub = getOrCreateChildFolder_(rootFolder, subName);
    folders[subName] = { id: sub.getId(), url: sub.getUrl() };
  }

  props.setProperty('DRIVE_ROOT_ID', rootFolder.getId());
  props.setProperty('SPREADSHEET_ID', ss.getId());
  writeConfigMap_(ss, {
    driveFolderId: rootFolder.getId(),
    spreadsheetId: ss.getId(),
    folder_Bukti_GPS: folders.Bukti_GPS.id,
    folder_Nota_OCR: folders.Nota_OCR.id,
    folder_Laporan_PDF: folders.Laporan_PDF.id,
  });

  return {
    rootFolderId: rootFolder.getId(),
    rootFolderUrl: rootFolder.getUrl(),
    folders: folders,
  };
}

function getPublicCatalog_(ss) {
  var tenantId = getExpectedTenantId_(ss) || 'default';
  var cacheKey = getCatalogCacheKey_(tenantId);
  var cache = CacheService.getScriptCache();
  try {
    var cached = cache.get(cacheKey);
    if (cached) {
      var parsed = JSON.parse(cached);
      parsed.cached = true;
      return parsed;
    }
  } catch (e) {
    // lanjut baca live sheet
  }

  var rows = readSheetObjects_(ss, TAB_CATALOG, 2000);
  var active = [];
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    var statusTampil = String(row.status_tampil || 'TAMPIL').trim().toUpperCase();
    if (statusTampil === 'ARSIP') continue;
    active.push({
      id: String(row.id || ''),
      sku: String(row.sku || ''),
      nama: String(row.nama || ''),
      kategori: String(row.kategori || 'Reguler'),
      harga_jual: Number(row.harga_jual) || 0,
      stok: Number(row.stok) || 0,
      satuan: String(row.satuan || 'Pcs'),
      deskripsi: String(row.deskripsi || ''),
      foto_url: String(row.foto_url || ''),
      status_tampil: statusTampil,
      updated_at: String(row.updated_at || ''),
    });
  }

  var cfg = readConfigMap_(ss);
  var result = {
    ok: true,
    tenantId: tenantId === 'default' ? '' : tenantId,
    coopName: cfg.coopName || 'KDKMP Digital',
    count: active.length,
    items: active,
    cached: false,
    cacheTtlSeconds: CATALOG_CACHE_TTL_SEC,
    time: new Date().toISOString(),
  };

  try {
    var serialized = JSON.stringify(result);
    if (serialized.length < 95000) {
      cache.put(cacheKey, serialized, CATALOG_CACHE_TTL_SEC);
    }
  } catch (e) {
    // CacheService batas ~100KB per entri
  }
  return result;
}

function handleCreateOrder_(ss, body) {
  var namaPembeli = String(
    body.nama_pembeli || body.namaPembeli || body.customer_name || body.customerName || ''
  )
    .trim()
    .slice(0, 120);
  var noHp = String(
    body.no_hp || body.noHp || body.customer_phone || body.customerPhone || ''
  )
    .replace(/[^\d+\-\s]/g, '')
    .trim()
    .slice(0, 32);
  var alamat = String(
    body.alamat || body.customer_address || body.customerAddress || ''
  )
    .trim()
    .slice(0, 300);
  var metodeBayar = String(
    body.metode_bayar || body.payment_method || body.paymentMethod || ''
  )
    .trim()
    .slice(0, 40);
  var rawCatatan = String(body.catatan || body.notes || '')
    .trim()
    .slice(0, 240);
  var catatan = metodeBayar
    ? ('[Bayar: ' + metodeBayar + ']' + (rawCatatan ? ' ' + rawCatatan : '')).slice(0, 300)
    : rawCatatan;
  var items = Array.isArray(body.items) ? body.items : [];

  if (!namaPembeli || !noHp || items.length === 0) {
    return {
      ok: false,
      errorCode: 'BAD_REQUEST',
      error: 'Nama pembeli, nomor HP, dan minimal 1 barang wajib diisi.',
    };
  }

  var cleanItems = [];
  var computedTotal = 0;
  for (var i = 0; i < Math.min(items.length, 50); i++) {
    var it = items[i] || {};
    var qty = Math.max(1, Math.min(9999, Math.round(Number(it.qty || it.quantity) || 1)));
    var price = Math.max(0, Math.round(Number(it.price || it.harga_jual || it.harga) || 0));
    var name = String(it.name || it.nama || it.productName || '').trim().slice(0, 140);
    if (!name) continue;
    cleanItems.push({
      productId: String(it.productId || it.product_id || it.id || '').slice(0, 64),
      sku: String(it.sku || '').slice(0, 64),
      name: name,
      qty: qty,
      price: price,
      unit: String(it.unit || it.satuan || 'Pcs').slice(0, 32),
    });
    computedTotal += qty * price;
  }

  if (cleanItems.length === 0) {
    return {
      ok: false,
      errorCode: 'BAD_REQUEST',
      error: 'Rincian barang pesanan tidak valid.',
    };
  }

  var total = Math.max(computedTotal, Math.round(Number(body.total) || 0));
  var orderId =
    'ORD-' +
    Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyyMMdd-HHmmss') +
    '-' +
    Math.floor(100 + Math.random() * 900);
  var nowIso = new Date().toISOString();
  var tenantId = getExpectedTenantId_(ss);

  // PUBLIC POST hanya appendRow ke Order_Marketplace — tidak pernah mengubah stok Gudang
  var sh = ensureSheet_(ss, TAB_ORDERS, SHEET_SCHEMAS[TAB_ORDERS]);
  sh.appendRow([
    safeCell_(orderId),
    safeCell_(nowIso),
    safeCell_(namaPembeli),
    safeCell_(noHp),
    safeCell_(alamat),
    safeCell_(JSON.stringify(cleanItems)),
    total,
    safeCell_(catatan),
    'BARU',
    '',
    '',
    '',
    safeCell_(tenantId),
  ]);

  return {
    ok: true,
    order_id: orderId,
    status_order: 'BARU',
    total: total,
    tenantId: tenantId,
    time: nowIso,
  };
}

function upsertRows_(ss, sheetName, keyField, rows) {
  var headers = SHEET_SCHEMAS[sheetName] || [];
  var list = Array.isArray(rows) ? rows : [];
  if (list.length === 0) return { upserted: 0 };
  if (headers.length === 0) {
    headers = Object.keys(list[0] || {});
  }
  var sh = ensureSheet_(ss, sheetName, headers);
  var headerRow = sh.getRange(1, 1, 1, Math.max(headers.length, sh.getLastColumn())).getValues()[0].map(function (h) {
    return String(h || '').trim();
  });
  var keyCol = headerRow.indexOf(keyField);
  if (keyCol < 0) keyCol = 0;

  var lastRow = sh.getLastRow();
  var existingRowByKey = {};
  var existingValuesByRow = {};
  if (lastRow > 1) {
    var allVals = sh.getRange(2, 1, lastRow - 1, headerRow.length).getValues();
    for (var i = 0; i < allVals.length; i++) {
      var k = String(allVals[i][keyCol] || '').trim();
      if (k) {
        var rNum = i + 2;
        existingRowByKey[k] = rNum;
        existingValuesByRow[rNum] = allVals[i];
      }
    }
  }

  var upserted = 0;
  for (var j = 0; j < list.length; j++) {
    var obj = list[j] || {};
    var rowKey = String(obj[keyField] || '').trim();
    var targetRowNum = rowKey ? existingRowByKey[rowKey] : 0;
    var prevRow = targetRowNum ? existingValuesByRow[targetRowNum] : null;
    var values = headerRow.map(function (h, idx) {
      var v = obj[h];
      if (v === undefined && prevRow) {
        return prevRow[idx];
      }
      if (v && typeof v === 'object') return safeCell_(JSON.stringify(v));
      return safeCell_(v !== undefined ? v : '');
    });
    if (targetRowNum) {
      sh.getRange(targetRowNum, 1, 1, values.length).setValues([values]);
      existingValuesByRow[targetRowNum] = values;
    } else {
      sh.appendRow(values);
      if (rowKey) {
        var insertedRow = sh.getLastRow();
        existingRowByKey[rowKey] = insertedRow;
        existingValuesByRow[insertedRow] = values;
      }
    }
    upserted++;
  }

  if (sheetName === TAB_CATALOG || sheetName === 'Stok_Barang_Gudang') {
    invalidateCatalogCache_(ss);
  }
  return { upserted: upserted };
}

function appendItemsLegacy_(ss, items) {
  var list = Array.isArray(items) ? items : [];
  var count = 0;
  var touchedCatalog = false;
  var rootFolderId = String(readConfigMap_(ss).driveFolderId || '').trim();
  var rootFolder = null;
  if (rootFolderId) {
    try {
      rootFolder = DriveApp.getFolderById(rootFolderId);
    } catch (e) {
      rootFolder = null;
    }
  }

  for (var i = 0; i < list.length; i++) {
    var it = list[i] || {};
    var cat = String(it.kategori || '').toLowerCase();
    var det = it.detail || {};
    var linkFile = '';

    if (it.media && it.media.base64) {
      try {
        if (!rootFolder) {
          var initRes = initWorkspaceFolders_(ss);
          rootFolder = DriveApp.getFolderById(initRes.rootFolderId);
        }
        var targetSubName = 'Bukti_GPS';
        if (cat.indexOf('ocr') >= 0 || cat.indexOf('stb') >= 0 || cat.indexOf('nota') >= 0 || cat.indexOf('subsidi') >= 0) {
          targetSubName = 'Nota_OCR';
        } else if (cat.indexOf('laporan') >= 0 || cat.indexOf('pdf') >= 0 || cat.indexOf('arsip') >= 0) {
          targetSubName = 'Laporan_PDF';
        }
        var subFolder = getOrCreateChildFolder_(rootFolder, targetSubName);
        if (it.media.subfolder) {
          var parts = String(it.media.subfolder).split('/').filter(Boolean);
          for (var p = 0; p < parts.length; p++) {
            subFolder = getOrCreateChildFolder_(subFolder, parts[p].slice(0, 60));
          }
        }
        var rawB64 = String(it.media.base64).replace(/^data:[^;]+;base64,/, '');
        var decoded = Utilities.base64Decode(rawB64);
        var blob = Utilities.newBlob(
          decoded,
          String(it.media.mimeType || 'image/jpeg'),
          String(it.media.fileName || (it.id || 'file') + '.jpg').slice(0, 120)
        );
        var f = subFolder.createFile(blob);
        if (it.media.description) f.setDescription(String(it.media.description).slice(0, 500));
        linkFile = f.getUrl();
      } catch (e) {
        linkFile = 'ERR_UPLOAD';
      }
    }

    var logSh = ensureSheet_(ss, 'Log_Sinkron', SHEET_SCHEMAS.Log_Sinkron);
    logSh.appendRow([
      safeCell_(it.id || ''),
      safeCell_(it.tanggal || new Date().toISOString()),
      safeCell_(it.kategori || ''),
      safeCell_(it.sumber || ''),
      safeCell_(it.ringkasan || ''),
      safeCell_(linkFile),
      safeCell_(JSON.stringify(det)),
    ]);

    if (cat === 'produk') {
      touchedCatalog = true;
      var buyP = Number(det.buyPrice) || 0;
      var sellP = Number(det.sellPrice) || 0;
      var margin = sellP - buyP;
      var marginPct = buyP > 0 ? Math.round((margin / buyP) * 1000) / 10 : 0;
      var stokVal = Number(det.stock) || 0;
      var minStok = Number(det.minStock) || 0;
      upsertRows_(ss, 'Stok_Barang_Gudang', 'ID', [
        {
          ID: det.id || it.id,
          SKU: det.sku || '',
          Nama_Barang: det.name || '',
          Kategori: det.category || 'Reguler',
          Harga_Beli: buyP,
          Harga_Jual: sellP,
          Margin_Rp: margin,
          Margin_Persen: marginPct,
          Stok: stokVal,
          Dalam_Perjalanan: Number(det.inTransit) || 0,
          Min_Stok: minStok,
          Status_Stok: stokVal <= 0 ? 'HABIS' : stokVal <= minStok ? 'MENIPIS' : 'AMAN',
          Satuan: det.unit || 'Pcs',
          Batch: det.batch || '',
          Expired: det.expDate || '',
          Updated_At: new Date().toISOString(),
        },
      ]);
      // Otomatis sinkronkan produk ke Katalog_Publik agar KDKMP Mart selalu mendapat stok & harga terkini
      var catalogRow = {
        id: det.id || it.id,
        sku: det.sku || '',
        nama: det.name || '',
        kategori: det.category || 'Reguler',
        harga_jual: sellP,
        stok: stokVal,
        satuan: det.unit || 'Pcs',
        updated_at: new Date().toISOString(),
      };
      if (det.martDescription !== undefined) catalogRow.deskripsi = String(det.martDescription || '');
      if (det.martPhotoUrl !== undefined) catalogRow.foto_url = String(det.martPhotoUrl || '');
      if (det.publishToMart === false) catalogRow.status_tampil = 'ARSIP';
      else if (det.publishToMart === true) catalogRow.status_tampil = 'TAMPIL';
      upsertRows_(ss, TAB_CATALOG, 'id', [catalogRow]);
    }
    count++;
  }

  if (touchedCatalog) invalidateCatalogCache_(ss);
  return { synced: count };
}

function doGet(e) {
  var lock = LockService.getScriptLock();
  try {
    var action = String((e && e.parameter && e.parameter.action) || 'ping').trim();
    var ss = getSpreadsheet_();
    ensureCoreTabs_(ss);

    // PUBLIC GET ALLOWLIST
    if (PUBLIC_GET_ACTIONS[action]) {
      if (action === 'ping') {
        var cfg = readConfigMap_(ss);
        return jsonOut_({
          ok: true,
          service: SERVICE_VERSION,
          tenantId: getExpectedTenantId_(ss),
          coopName: cfg.coopName || 'KDKMP Digital',
          coopTagline: cfg.coopTagline || '',
          coopAddress: cfg.coopAddress || '',
          themeColor: cfg.themeColor || '#1B5E20',
          accentColor: cfg.accentColor || '#D4A017',
          martAppUrl: cfg.martAppUrl || '',
          spreadsheetId: ss.getId(),
          driveFolderId: cfg.driveFolderId || '',
          tokenRequired: isTokenRequired_(),
          time: new Date().toISOString(),
        });
      }
      if (action === 'getCatalog') {
        return jsonOut_(getPublicCatalog_(ss));
      }
    }

    // PRIVATE GET ALLOWLIST
    if (PRIVATE_GET_ACTIONS[action]) {
      var auth = authorizePrivate_(ss, e, null, false);
      if (!auth.ok) return jsonOut_(auth);

      if (action === 'getConfig') {
        return jsonOut_({
          ok: true,
          tenantId: getExpectedTenantId_(ss),
          spreadsheetId: ss.getId(),
          config: readConfigMap_(ss),
        });
      }
      if (action === 'pull') {
        var limit = Math.max(50, Math.min(2000, Number((e && e.parameter && e.parameter.limit) || 500)));
        var sheetParam = String((e && e.parameter && e.parameter.sheet) || '').trim();
        if (sheetParam) {
          return jsonOut_({
            ok: true,
            tenantId: getExpectedTenantId_(ss),
            sheet: sheetParam,
            rows: readSheetObjects_(ss, sheetParam, limit),
            time: new Date().toISOString(),
          });
        }
        return jsonOut_({
          ok: true,
          tenantId: getExpectedTenantId_(ss),
          data: {
            _config: readConfigMap_(ss),
            Katalog_Publik: readSheetObjects_(ss, TAB_CATALOG, limit),
            Order_Marketplace: readSheetObjects_(ss, TAB_ORDERS, limit),
            Stok_Barang_Gudang: readSheetObjects_(ss, 'Stok_Barang_Gudang', limit),
            POS: readSheetObjects_(ss, 'POS', limit),
            Subsidi: readSheetObjects_(ss, 'Subsidi', limit),
            Gudang: readSheetObjects_(ss, 'Gudang', limit),
            Terima_Barang_STB: readSheetObjects_(ss, 'Terima_Barang_STB', limit),
            Simpan_Pinjam: readSheetObjects_(ss, 'Simpan_Pinjam', limit),
            Pinjaman_Anggota: readSheetObjects_(ss, 'Pinjaman_Anggota', limit),
            Buku_Kas: readSheetObjects_(ss, 'Buku_Kas', limit),
            Daftar_Karyawan: readSheetObjects_(ss, 'Daftar_Karyawan', limit),
            Absensi: readSheetObjects_(ss, 'Absensi', limit),
            Tutup_Shift: readSheetObjects_(ss, 'Tutup_Shift', limit),
            Sarpras: readSheetObjects_(ss, 'Sarpras', limit),
            Armada_Kendaraan: readSheetObjects_(ss, 'Armada_Kendaraan', limit),
            Kendaraan: readSheetObjects_(ss, 'Kendaraan', limit),
            Request_Admin: readSheetObjects_(ss, 'Request_Admin', limit),
            Arsip_Laporan: readSheetObjects_(ss, 'Arsip_Laporan', limit),
          },
          time: new Date().toISOString(),
        });
      }
    }

    return jsonOut_({
      ok: false,
      errorCode: 'FORBIDDEN_ACTION',
      error: 'Aksi GET tidak diizinkan oleh Gatekeeper.',
    });
  } catch (err) {
    return jsonOut_({
      ok: false,
      error: String((err && err.message) || err),
    });
  } finally {
    try {
      lock.releaseLock();
    } catch (e) {
      // ignore
    }
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var body = {};
    if (e && e.postData && e.postData.contents) {
      body = JSON.parse(e.postData.contents);
    }
    var action = String(body.action || (e && e.parameter && e.parameter.action) || (Array.isArray(body.items) ? 'sync' : '')).trim();
    var ss = getSpreadsheet_();
    ensureCoreTabs_(ss);

    // PUBLIC POST ALLOWLIST
    if (PUBLIC_POST_ACTIONS[action]) {
      if (action === 'createOrder') {
        return jsonOut_(handleCreateOrder_(ss, body));
      }
    }

    // PRIVATE POST ALLOWLIST
    if (!PRIVATE_POST_ACTIONS[action]) {
      return jsonOut_({
        ok: false,
        errorCode: 'FORBIDDEN_ACTION',
        error: 'Aksi POST tidak diizinkan oleh Gatekeeper.',
      });
    }

    var allowInitialBind = action === 'saveConfig' || action === 'initWorkspace';
    var auth = authorizePrivate_(ss, e, body, allowInitialBind);
    if (!auth.ok) return jsonOut_(auth);

    if (action === 'saveConfig') {
      var incoming = body.config && typeof body.config === 'object' ? body.config : {};
      var currentTenant = getExpectedTenantId_(ss);
      var reqTenant = String(incoming.tenantId || body.tenantId || currentTenant || '').trim();
      var toSave = {
        tenantId: reqTenant,
        coopName: incoming.coopName !== undefined ? String(incoming.coopName).slice(0, 100) : undefined,
        coopTagline: incoming.coopTagline !== undefined ? String(incoming.coopTagline).slice(0, 140) : undefined,
        coopAddress: incoming.coopAddress !== undefined ? String(incoming.coopAddress).slice(0, 240) : undefined,
        ownerEmail: incoming.ownerEmail !== undefined ? String(incoming.ownerEmail).slice(0, 120) : undefined,
        themeColor: incoming.themeColor !== undefined ? String(incoming.themeColor).slice(0, 16) : undefined,
        accentColor: incoming.accentColor !== undefined ? String(incoming.accentColor).slice(0, 16) : undefined,
        martAppUrl: incoming.martAppUrl !== undefined ? String(incoming.martAppUrl).slice(0, 300) : undefined,
        spreadsheetId: ss.getId(),
      };
      if (reqTenant) {
        PropertiesService.getScriptProperties().setProperty('TENANT_ID', reqTenant);
      }
      writeConfigMap_(ss, toSave);
      invalidateCatalogCache_(ss);
      return jsonOut_({
        ok: true,
        tenantId: reqTenant,
        spreadsheetId: ss.getId(),
        config: readConfigMap_(ss),
      });
    }

    if (action === 'initWorkspace') {
      var reqTid = String(body.tenantId || getExpectedTenantId_(ss) || '').trim();
      if (reqTid && !getExpectedTenantId_(ss)) {
        PropertiesService.getScriptProperties().setProperty('TENANT_ID', reqTid);
        writeConfigMap_(ss, { tenantId: reqTid });
      }
      if (body.coopName) {
        writeConfigMap_(ss, { coopName: String(body.coopName).slice(0, 100) });
      }
      var wsInfo = initWorkspaceFolders_(ss, body.coopName || '');
      return jsonOut_({
        ok: true,
        tenantId: getExpectedTenantId_(ss),
        spreadsheetId: ss.getId(),
        driveFolderId: wsInfo.rootFolderId,
        rootFolderUrl: wsInfo.rootFolderUrl,
        folders: wsInfo.folders,
        time: new Date().toISOString(),
      });
    }

    if (action === 'pull') {
      var pLimit = Math.max(50, Math.min(2000, Number(body.limit || 500)));
      var pSheet = String(body.sheet || '').trim();
      if (pSheet) {
        return jsonOut_({
          ok: true,
          tenantId: getExpectedTenantId_(ss),
          sheet: pSheet,
          rows: readSheetObjects_(ss, pSheet, pLimit),
          time: new Date().toISOString(),
        });
      }
      return jsonOut_({
        ok: true,
        tenantId: getExpectedTenantId_(ss),
        data: {
          _config: readConfigMap_(ss),
          Katalog_Publik: readSheetObjects_(ss, TAB_CATALOG, pLimit),
          Order_Marketplace: readSheetObjects_(ss, TAB_ORDERS, pLimit),
          Stok_Barang_Gudang: readSheetObjects_(ss, 'Stok_Barang_Gudang', pLimit),
          POS: readSheetObjects_(ss, 'POS', pLimit),
          Subsidi: readSheetObjects_(ss, 'Subsidi', pLimit),
          Gudang: readSheetObjects_(ss, 'Gudang', pLimit),
          Terima_Barang_STB: readSheetObjects_(ss, 'Terima_Barang_STB', pLimit),
          Simpan_Pinjam: readSheetObjects_(ss, 'Simpan_Pinjam', pLimit),
          Pinjaman_Anggota: readSheetObjects_(ss, 'Pinjaman_Anggota', pLimit),
          Buku_Kas: readSheetObjects_(ss, 'Buku_Kas', pLimit),
          Daftar_Karyawan: readSheetObjects_(ss, 'Daftar_Karyawan', pLimit),
          Absensi: readSheetObjects_(ss, 'Absensi', pLimit),
          Tutup_Shift: readSheetObjects_(ss, 'Tutup_Shift', pLimit),
          Sarpras: readSheetObjects_(ss, 'Sarpras', pLimit),
          Armada_Kendaraan: readSheetObjects_(ss, 'Armada_Kendaraan', pLimit),
          Kendaraan: readSheetObjects_(ss, 'Kendaraan', pLimit),
          Request_Admin: readSheetObjects_(ss, 'Request_Admin', pLimit),
          Arsip_Laporan: readSheetObjects_(ss, 'Arsip_Laporan', pLimit),
        },
        time: new Date().toISOString(),
      });
    }

    if (action === 'append') {
      var targetSheet = String(body.sheet || '').trim();
      var rowObj = body.row && typeof body.row === 'object' ? body.row : null;
      if (!targetSheet || !rowObj) {
        return jsonOut_({ ok: false, errorCode: 'BAD_REQUEST', error: 'Parameter sheet dan row wajib diisi.' });
      }
      var headers = SHEET_SCHEMAS[targetSheet] || Object.keys(rowObj);
      var sh = ensureSheet_(ss, targetSheet, headers);
      var hdrRow = sh.getRange(1, 1, 1, Math.max(headers.length, sh.getLastColumn())).getValues()[0].map(function (h) {
        return String(h || '').trim();
      });
      var vals = hdrRow.map(function (h) {
        var v = rowObj[h];
        if (v && typeof v === 'object') return safeCell_(JSON.stringify(v));
        return safeCell_(v !== undefined ? v : '');
      });
      sh.appendRow(vals);
      if (targetSheet === TAB_CATALOG || targetSheet === 'Stok_Barang_Gudang') invalidateCatalogCache_(ss);
      return jsonOut_({ ok: true, sheet: targetSheet, appended: 1, time: new Date().toISOString() });
    }

    if (action === 'upsertBatch') {
      var uSheet = String(body.sheet || '').trim();
      var keyField = String(body.keyField || 'ID').trim();
      var rows = Array.isArray(body.rows) ? body.rows : [];
      if (!uSheet) {
        return jsonOut_({ ok: false, errorCode: 'BAD_REQUEST', error: 'Parameter sheet wajib diisi.' });
      }
      var upRes = upsertRows_(ss, uSheet, keyField, rows);
      return jsonOut_({ ok: true, sheet: uSheet, upserted: upRes.upserted, time: new Date().toISOString() });
    }

    // Legacy batch sync compatibility
    var legacyRes = appendItemsLegacy_(ss, body.items || []);
    return jsonOut_({ ok: true, synced: legacyRes.synced, tenantId: getExpectedTenantId_(ss), time: new Date().toISOString() });
  } catch (err) {
    return jsonOut_({ ok: false, error: String((err && err.message) || err) });
  } finally {
    try {
      lock.releaseLock();
    } catch (e) {
      // ignore
    }
  }
}
