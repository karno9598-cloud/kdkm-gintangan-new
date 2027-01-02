/**
 * KDKMP Digital — Master Template Multi-Koperasi
 * Unified Gatekeeper Backend (Google Apps Script) v10.3 + Live Sync Mart & Delivery Fee
 *
 * Satu Google Spreadsheet + Satu Deployment Web App untuk 2 Aplikasi Terpisah:
 *   1. Aplikasi Internal KDKMP (Private: wajib API_TOKEN jika disetel + cocok tenantId)
 *   2. Aplikasi Marketplace Publik (Public: ping, getCatalog, createOrder, getSettings, getImages)
 *      (Mutasi Mart: updateSettings, updateImages wajib lolos authorizePrivate_)
 */

var SERVICE_VERSION = 'KDKMP_Master_Gatekeeper_v10.3';
var CATALOG_CACHE_TTL_SEC = 600; // 10 menit
var TAB_CONFIG = '_config';
var TAB_CATALOG = 'Katalog_Publik';
var TAB_ORDERS = 'Order_Marketplace';
var TAB_MART_CONFIG = 'Config_Mart';
var TAB_MART_IMAGES = 'Product_Images';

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
  Config_Mart: ['key', 'value', 'updated_at'],
  Product_Images: ['product_id', 'photo_url', 'updated_at'],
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
    'metode_bayar',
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
    'Detail_JSON',
  ],
  POS: ['ID', 'Tanggal_Waktu', 'Kasir', 'Metode', 'Total', 'Dibayar', 'Kembalian', 'Ringkasan', 'Link_Media', 'Detail_JSON'],
  Subsidi: ['ID', 'Tanggal_Waktu', 'Bulan', 'Nama', 'NIK', 'KK', 'Alamat', 'Barang', 'Qty', 'Total', 'Petugas', 'Foto_KTP', 'Foto_KK', 'Foto_Selfie', 'Kelompok_Tani', 'Detail_JSON'],
  RDKK_Pupuk: ['ID', 'NIK', 'Nama_Petani', 'No_KK', 'Kelompok_Tani', 'Gapoktan', 'Desa', 'Kecamatan', 'Komoditas', 'Luas_Lahan_Ha', 'Musim_Tanam', 'Kuota_Urea_Kg', 'Kuota_NPK_Kg', 'Kuota_NPK_Khusus_Kg', 'Kuota_Organik_Kg', 'Aktif', 'Updated_At', 'Detail_JSON'],
  Gudang: ['ID', 'Tanggal_Waktu', 'Produk', 'Jenis', 'Qty', 'Batch', 'Catatan', 'Detail_JSON'],
  Terima_Barang_STB: ['ID', 'Tanggal_Waktu', 'No_Dokumen', 'Supplier', 'Jenis', 'Kualitas', 'Total_Item', 'Petugas', 'Link_Foto', 'Detail_JSON'],
  Simpan_Pinjam: ['ID', 'Nama', 'NIK', 'KK', 'No_HP', 'Alamat', 'Pokok', 'Wajib', 'Sukarela', 'Total_Simpanan', 'Updated_At', 'Detail_JSON'],
  Pinjaman_Anggota: ['ID', 'Member_ID', 'Plafon', 'Terbayar', 'Tenor', 'Status', 'Keperluan', 'Tanggal', 'Updated_At', 'Detail_JSON'],
  Buku_Kas: ['ID', 'Tanggal_Waktu', 'Buku', 'Jenis', 'Nominal', 'Ref_ID', 'Catatan', 'Detail_JSON'],
  Daftar_Karyawan: ['ID', 'Nama', 'Jabatan', 'No_HP', 'NIK', 'KK', 'Shift_Default', 'Status', 'Link_Foto_KTP', 'Link_Foto_KK', 'Link_Foto_Wajah', 'Updated_At', 'Detail_JSON'],
  Absensi: ['ID', 'Tanggal_Waktu', 'Nama', 'Status', 'Lokasi', 'Koordinat', 'Catatan', 'Link_Foto', 'Detail_JSON'],
  Open_Shift: ['ID', 'Tanggal_Waktu', 'Nama_Shift', 'Petugas', 'Posisi', 'Lokasi', 'Koordinat', 'Link_Foto', 'Detail_JSON'],
  Tutup_Shift: ['ID', 'Tanggal_Waktu', 'Jenis_Penutupan', 'Nama_Shift', 'Petugas', 'Modal_Awal', 'Tunai', 'Non_Tunai', 'Fisik_Laci', 'Selisih', 'Status_Selisih', 'Alasan', 'Keterangan_Foto', 'Link_Selfie', 'Link_Struk', 'Link_Token', 'Link_CCTV', 'Link_Transfer', 'Detail_JSON'],
  Sarpras: ['ID', 'Kode', 'Nama_Aset', 'Kategori', 'Jumlah', 'Lokasi', 'Kondisi', 'Tgl_Cek', 'Catatan', 'Link_Foto', 'Detail_JSON'],
  Armada_Kendaraan: ['ID', 'Kode', 'Nama_Unit', 'Nopol', 'Jenis', 'Driver', 'Odometer_KM', 'Status', 'Masa_STNK', 'Catatan', 'Link_Foto', 'Detail_JSON'],
  Kendaraan: ['ID', 'Tanggal_Waktu', 'Unit', 'Nopol', 'Jenis', 'Driver', 'Odometer_KM', 'Liter', 'Biaya', 'Catatan', 'Link_Foto', 'Detail_JSON'],
  Request_Admin: ['ID', 'Tanggal_Waktu', 'Tipe', 'Label_Aksi', 'Pemohon', 'Status', 'Ringkasan', 'Diproses_Oleh', 'Waktu_Proses', 'Catatan_Admin', 'Detail_JSON'],
  Arsip_Laporan: ['ID', 'Periode', 'Label', 'Rentang_Tanggal', 'Dibuat_Oleh', 'Waktu_Dibuat', 'KPI_JSON', 'Detail_JSON'],
  Login_Log: ['ID', 'Tanggal_Waktu', 'Nama', 'Posisi', 'Shift', 'Lokasi', 'Link_Media', 'Detail_JSON'],
  Audit_Log: ['ID', 'Tanggal_Waktu', 'Peran', 'Aksi', 'Ref_ID', 'Pengguna', 'Detail', 'Detail_JSON'],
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
  if (headers && headers.length > 0) {
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
      sh.getRange(1, 1, 1, headers.length)
        .setFontWeight('bold')
        .setBackground('#1B5E20')
        .setFontColor('#FFFFFF');
      sh.setFrozenRows(1);
    } else {
      var lastCol = Math.max(1, sh.getLastColumn());
      var existingHeaders = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
        return String(h || '').trim();
      });
      var missing = [];
      for (var i = 0; i < headers.length; i++) {
        if (existingHeaders.indexOf(headers[i]) < 0) missing.push(headers[i]);
      }
      if (missing.length > 0) {
        sh.getRange(1, lastCol + 1, 1, missing.length).setValues([missing]);
        sh.getRange(1, lastCol + 1, 1, missing.length)
          .setFontWeight('bold')
          .setBackground('#1B5E20')
          .setFontColor('#FFFFFF');
      }
    }
  }
  return sh;
}

function ensureCoreTabs_(ss) {
  ensureSheet_(ss, TAB_CONFIG, SHEET_SCHEMAS[TAB_CONFIG]);
  ensureSheet_(ss, TAB_CATALOG, SHEET_SCHEMAS[TAB_CATALOG]);
  ensureSheet_(ss, TAB_ORDERS, SHEET_SCHEMAS[TAB_ORDERS]);
  ensureSheet_(ss, TAB_MART_CONFIG, SHEET_SCHEMAS[TAB_MART_CONFIG]);
  ensureSheet_(ss, TAB_MART_IMAGES, SHEET_SCHEMAS[TAB_MART_IMAGES]);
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
  if (body && body.config && body.config.tenantId) return String(body.config.tenantId).trim();
  if (e && e.parameter && e.parameter.tenantId) return String(e.parameter.tenantId).trim();
  return '';
}

function isTokenRequired_() {
  var props = PropertiesService.getScriptProperties();
  return Boolean((props.getProperty('API_TOKEN') || props.getProperty('SYNC_TOKEN') || '').trim());
}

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
          'TENANT_MISMATCH: Tenant ID aplikasi (' +
          (providedTenant || 'kosong') +
          ') tidak cocok dengan Google Sheets ini (' +
          expectedTenant +
          '). Auto-merge dan antrean outbox diblokir.',
      };
    }
  } else if (!allowInitialBind && providedTenant) {
    return { ok: true, tenantId: providedTenant, unbound: true };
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
    // ignore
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
      // ignore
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
    // continue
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
    // ignore
  }
  return result;
}

function handleCreateOrder_(ss, body) {
  var namaPembeli = String(
    body.nama_pembeli || body.namaPembeli || body.customer_name || body.customerName || ''
  ).trim().slice(0, 120);
  var noHp = String(
    body.no_hp || body.noHp || body.customer_phone || body.customerPhone || ''
  ).replace(/[^\d+\-\s]/g, '').trim().slice(0, 32);
  var alamat = String(
    body.alamat || body.customer_address || body.customerAddress || ''
  ).trim().slice(0, 300);
  var metodeBayar = String(
    body.metode_bayar || body.payment_method || body.paymentMethod || ''
  ).trim().slice(0, 40);

  // Support delivery fee calculation from KDKMP Mart
  var rawMode = String(body.delivery_mode || body.deliveryMode || '').trim().toUpperCase();
  var deliveryMode = rawMode === 'DELIVERY' || rawMode === 'DELIVERY_ORDER' ? 'DELIVERY' : rawMode === 'PICKUP' ? 'PICKUP' : '';
  var distanceKm = Number(body.distance_km || body.distanceKm) || 0;
  var deliveryFee = Number(body.delivery_fee || body.deliveryFee || body.ongkir) || 0;
  if (deliveryMode === 'PICKUP') deliveryFee = 0;

  var rawCatatan = String(body.catatan || body.notes || '').trim().slice(0, 240);
  var deliveryTag = '';
  if (deliveryMode === 'DELIVERY') {
    var parts = ['DELIVERY'];
    if (distanceKm > 0) parts.push(distanceKm + ' km');
    if (deliveryFee > 0) parts.push('Transport Rp' + deliveryFee.toLocaleString('id-ID'));
    deliveryTag = '[' + parts.join(' · ') + ']';
  } else if (deliveryMode === 'PICKUP') {
    deliveryTag = '[PICKUP]';
  }

  var combinedNotes = [deliveryTag, rawCatatan].filter(Boolean).join(' ').slice(0, 400);
  var catatan = metodeBayar
    ? ('[Bayar: ' + metodeBayar + ']' + (combinedNotes ? ' ' + combinedNotes : '')).slice(0, 400)
    : combinedNotes;

  var items = Array.isArray(body.items) ? body.items : [];
  if (!namaPembeli || !noHp || items.length === 0) {
    return {
      ok: false,
      errorCode: 'BAD_REQUEST',
      error: 'Nama pembeli, nomor HP, dan minimal 1 barang wajib diisi.',
    };
  }

  var cleanItems = [];
  var itemsSubtotal = 0;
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
    itemsSubtotal += qty * price;
  }

  if (cleanItems.length === 0) {
    return {
      ok: false,
      errorCode: 'BAD_REQUEST',
      error: 'Rincian barang pesanan tidak valid.',
    };
  }

  var total = itemsSubtotal + deliveryFee;
  var rawOrderId = String(body.order_id || body.orderId || '').trim().toUpperCase();
  var orderId = /^[A-Z0-9_-]{4,64}$/.test(rawOrderId)
    ? rawOrderId
    : 'MKT-' +
      Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyyMMdd-HHmmss') +
      '-' +
      Math.floor(100 + Math.random() * 900);
  var nowIso = new Date().toISOString();
  var tenantId = getExpectedTenantId_(ss);

  var sh = ensureSheet_(ss, TAB_ORDERS, SHEET_SCHEMAS[TAB_ORDERS]);
  var headers = sh.getRange(1, 1, 1, Math.max(SHEET_SCHEMAS[TAB_ORDERS].length, sh.getLastColumn())).getValues()[0].map(function (h) {
    return String(h || '').trim();
  });
  var idCol = headers.indexOf('order_id');
  if (idCol >= 0 && sh.getLastRow() > 1) {
    var existingIds = sh.getRange(2, idCol + 1, sh.getLastRow() - 1, 1).getValues();
    for (var ex = 0; ex < existingIds.length; ex++) {
      if (String(existingIds[ex][0] || '').trim() === orderId) {
        return {
          ok: true,
          deduplicated: true,
          order_id: orderId,
          status_order: 'BARU',
          items_subtotal: itemsSubtotal,
          delivery_fee: deliveryFee,
          total: total,
          tenantId: tenantId,
          time: nowIso,
        };
      }
    }
  }

  var rowObj = {
    order_id: orderId,
    tanggal: nowIso,
    nama_pembeli: namaPembeli,
    no_hp: noHp,
    alamat: alamat,
    metode_bayar: metodeBayar || 'COD',
    items_json: JSON.stringify(cleanItems),
    total: total,
    catatan: catatan,
    status_order: 'BARU',
    pos_ref_id: '',
    processed_by: '',
    processed_at: '',
    tenant_id: tenantId,
  };
  var rowVals = headers.map(function (h) {
    var v = rowObj[h];
    return v === undefined ? '' : typeof v === 'number' ? v : safeCell_(v);
  });
  sh.appendRow(rowVals);

  return {
    ok: true,
    order_id: orderId,
    status_order: 'BARU',
    items_subtotal: itemsSubtotal,
    delivery_fee: deliveryFee,
    total: total,
    tenantId: tenantId,
    time: nowIso,
  };
}

function upsertRows_(ss, sheetName, keyField, rows, skipCacheInvalidation) {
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

  var toAppend = [];
  var pendingAppendByKey = {};
  var upserted = 0;
  for (var j = 0; j < list.length; j++) {
    var obj = list[j] || {};
    var rowKey = String(obj[keyField] || '').trim();
    var targetRowNum = rowKey ? existingRowByKey[rowKey] : 0;
    var pendingIdx = rowKey && pendingAppendByKey[rowKey] !== undefined ? pendingAppendByKey[rowKey] : -1;
    var prevRow = targetRowNum
      ? existingValuesByRow[targetRowNum]
      : pendingIdx >= 0
        ? toAppend[pendingIdx]
        : null;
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
    } else if (pendingIdx >= 0) {
      toAppend[pendingIdx] = values;
    } else {
      if (rowKey) pendingAppendByKey[rowKey] = toAppend.length;
      toAppend.push(values);
    }
    upserted++;
  }

  if (toAppend.length > 0) {
    var startRow = Math.max(2, sh.getLastRow() + 1);
    sh.getRange(startRow, 1, toAppend.length, headerRow.length).setValues(toAppend);
  }

  if (!skipCacheInvalidation && (sheetName === TAB_CATALOG || sheetName === 'Stok_Barang_Gudang')) {
    invalidateCatalogCache_(ss);
  }
  return { upserted: upserted };
}

function appendItemsLegacy_(ss, items, reportArchives) {
  var list = Array.isArray(items) ? items : [];
  var archives = Array.isArray(reportArchives) ? reportArchives : [];
  var count = 0;
  var touchedCatalog = false;
  var batches = {};
  var logRows = [];
  var rootFolderId = String(readConfigMap_(ss).driveFolderId || '').trim();
  var rootFolder = null;
  if (rootFolderId) {
    try {
      rootFolder = DriveApp.getFolderById(rootFolderId);
    } catch (e) {
      rootFolder = null;
    }
  }

  function queueRow(sheetName, keyField, rowObj) {
    if (!batches[sheetName]) batches[sheetName] = { keyField: keyField, rows: [] };
    batches[sheetName].rows.push(rowObj);
  }

  for (var i = 0; i < list.length; i++) {
    var it = list[i] || {};
    var cat = String(it.kategori || '').toLowerCase();
    var det = it.detail || {};
    var ts = it.tanggal || new Date().toISOString();
    var linkFile = '';

    if (it.media && it.media.base64) {
      try {
        if (!rootFolder) {
          var initRes = initWorkspaceFolders_(ss);
          rootFolder = DriveApp.getFolderById(initRes.rootFolderId);
        }
        var targetSubName = 'Bukti_GPS';
        if (cat.indexOf('ocr') >= 0 || cat.indexOf('stb') >= 0 || cat.indexOf('nota') >= 0 || cat.indexOf('subsidi') >= 0 || cat.indexOf('terima_barang') >= 0) {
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

    logRows.push([
      safeCell_(it.id || ''),
      safeCell_(ts),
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
      var prodId = det.id || it.id;
      queueRow('Stok_Barang_Gudang', 'ID', {
        ID: prodId,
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
        Detail_JSON: JSON.stringify(det),
      });
      var catalogRow = {
        id: prodId,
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
      queueRow(TAB_CATALOG, 'id', catalogRow);
    } else if (cat === 'pos') {
      queueRow('POS', 'ID', {
        ID: det.id || it.id,
        Tanggal_Waktu: det.date || ts,
        Kasir: det.cashier || it.sumber || 'Kasir',
        Metode: det.method || 'Tunai',
        Total: Number(det.total) || 0,
        Dibayar: Number(det.paid) || Number(det.total) || 0,
        Kembalian: Number(det.change) || 0,
        Ringkasan: it.ringkasan || '',
        Link_Media: linkFile && linkFile !== 'ERR_UPLOAD' ? linkFile : undefined,
        Detail_JSON: JSON.stringify(det),
      });
    } else if (cat === 'gudang') {
      queueRow('Gudang', 'ID', {
        ID: det.id || it.id,
        Tanggal_Waktu: det.date || ts,
        Produk: det.productName || it.sumber || '-',
        Jenis: det.type || 'Masuk',
        Qty: Number(det.qty) || 0,
        Batch: det.batch || '-',
        Catatan: det.note || it.ringkasan || '',
        Detail_JSON: JSON.stringify(det),
      });
    } else if (cat === 'terima_barang') {
      var grItems = Array.isArray(det.items) ? det.items : [];
      queueRow('Terima_Barang_STB', 'ID', {
        ID: det.id || it.id,
        Tanggal_Waktu: det.receivedAtISO || ts,
        No_Dokumen: det.docNumber || det.id || it.id,
        Supplier: det.supplier || it.sumber || '-',
        Jenis: det.docType || 'STB',
        Kualitas: det.overallQuality || 'Baik',
        Total_Item: grItems.length,
        Petugas: det.receiverName || '-',
        Link_Foto: linkFile && linkFile !== 'ERR_UPLOAD' ? linkFile : undefined,
        Detail_JSON: JSON.stringify(det),
      });
    } else if (cat === 'simpin') {
      var sav = det.savings && typeof det.savings === 'object' ? det.savings : {};
      var pokok = Number(sav.pokok) || 0;
      var wajib = Number(sav.wajib) || 0;
      var sukarela = Number(sav.sukarela) || 0;
      queueRow('Simpan_Pinjam', 'ID', {
        ID: det.id || it.id,
        Nama: det.name || it.sumber || '-',
        NIK: det.nik || '',
        KK: det.kk || '',
        No_HP: det.phone || '',
        Alamat: det.address || '-',
        Pokok: pokok,
        Wajib: wajib,
        Sukarela: sukarela,
        Total_Simpanan: pokok + wajib + sukarela,
        Updated_At: new Date().toISOString(),
        Detail_JSON: JSON.stringify(det),
      });
    } else if (cat === 'pinjaman') {
      queueRow('Pinjaman_Anggota', 'ID', {
        ID: det.id || it.id,
        Member_ID: det.memberId || '',
        Plafon: Number(det.amount) || 0,
        Terbayar: Number(det.paidAmount) || 0,
        Tenor: Number(det.tenor) || 1,
        Status: det.status || 'Aktif',
        Keperluan: det.purpose || '-',
        Tanggal: det.createdAt || ts,
        Updated_At: new Date().toISOString(),
        Detail_JSON: JSON.stringify(det),
      });
    } else if (cat === 'kas') {
      queueRow('Buku_Kas', 'ID', {
        ID: det.id || it.id,
        Tanggal_Waktu: det.date || ts,
        Buku: det.book || it.sumber || 'retail',
        Jenis: det.type || 'Masuk',
        Nominal: Number(det.amount) || 0,
        Ref_ID: det.refId || '-',
        Catatan: det.note || it.ringkasan || '-',
        Detail_JSON: JSON.stringify(det),
      });
    } else if (cat === 'subsidi') {
      var subRow = {
        ID: det.id || it.id,
        Tanggal_Waktu: det.date || ts,
        Bulan: det.monthKey || String(det.date || ts).slice(0, 7),
        Nama: det.name || it.sumber || '-',
        NIK: det.nik || '',
        KK: det.kk || '',
        Alamat: det.address || '-',
        Barang: det.itemName || '',
        Qty: Number(det.qty) || 1,
        Total: Number(det.total) || 0,
        Petugas: det.verifiedBy || '-',
        Kelompok_Tani: det.kelompokTani || '',
        Detail_JSON: JSON.stringify(det),
      };
      if (det.ktpDriveUrl) subRow.Foto_KTP = det.ktpDriveUrl;
      if (det.kkDriveUrl) subRow.Foto_KK = det.kkDriveUrl;
      if (det.selfieDriveUrl) subRow.Foto_Selfie = det.selfieDriveUrl;
      queueRow('Subsidi', 'ID', subRow);
    } else if (cat === 'subsidi_doc') {
      var txId = String(det.txId || String(it.id || '').replace(/_(KTP|KK|SELFIE)$/, ''));
      if (txId && linkFile && linkFile !== 'ERR_UPLOAD') {
        var docKind = String(det.docKind || '').toUpperCase();
        var docPatch = { ID: txId };
        if (docKind === 'KTP') docPatch.Foto_KTP = linkFile;
        else if (docKind === 'KK') docPatch.Foto_KK = linkFile;
        else if (docKind === 'SELFIE') docPatch.Foto_Selfie = linkFile;
        queueRow('Subsidi', 'ID', docPatch);
      }
    } else if (cat === 'rdkk_pupuk') {
      queueRow('RDKK_Pupuk', 'ID', {
        ID: det.id || it.id,
        NIK: det.nik || '',
        Nama_Petani: det.nama || '',
        No_KK: det.noKk || '',
        Kelompok_Tani: det.kelompokTani || 'Umum',
        Gapoktan: det.gapoktan || '',
        Desa: det.desa || '',
        Kecamatan: det.kecamatan || '',
        Komoditas: det.komoditas || '',
        Luas_Lahan_Ha: Number(det.luasLahanHa) || 0,
        Musim_Tanam: det.musimTanam || '',
        Kuota_Urea_Kg: Number(det.kuotaUreaKg) || 0,
        Kuota_NPK_Kg: Number(det.kuotaNpkKg) || 0,
        Kuota_NPK_Khusus_Kg: Number(det.kuotaNpkKhususKg) || 0,
        Kuota_Organik_Kg: Number(det.kuotaOrganikKg) || 0,
        Aktif: det.aktif !== false ? 'YA' : 'TIDAK',
        Updated_At: det.uploadedAt || new Date().toISOString(),
        Detail_JSON: JSON.stringify(det),
      });
    } else if (cat === 'karyawan') {
      var empRow = {
        ID: det.id || it.id,
        Nama: det.name || it.sumber || '-',
        Jabatan: det.role || 'Kasir',
        No_HP: det.phone || '',
        NIK: det.nik || '',
        KK: det.noKk || '',
        Shift_Default: det.defaultShift || 'Shift Pagi',
        Status: det.active === false ? 'Non-Aktif' : 'Aktif',
        Updated_At: det.updatedAt || new Date().toISOString(),
        Detail_JSON: JSON.stringify(det),
      };
      if (det.ktpDriveUrl) empRow.Link_Foto_KTP = det.ktpDriveUrl;
      if (det.kkDriveUrl) empRow.Link_Foto_KK = det.kkDriveUrl;
      if (det.faceDriveUrl) empRow.Link_Foto_Wajah = det.faceDriveUrl;
      queueRow('Daftar_Karyawan', 'ID', empRow);
    } else if (cat === 'karyawan_doc') {
      var empId = String(det.employeeId || det.id || '');
      if (empId && linkFile && linkFile !== 'ERR_UPLOAD') {
        var eKind = String(det.docKind || '').toUpperCase();
        var ePatch = { ID: empId };
        if (eKind === 'KTP') ePatch.Link_Foto_KTP = linkFile;
        else if (eKind === 'KK') ePatch.Link_Foto_KK = linkFile;
        else if (eKind === 'FOTO_WAJAH') ePatch.Link_Foto_Wajah = linkFile;
        queueRow('Daftar_Karyawan', 'ID', ePatch);
      }
    } else if (cat === 'absensi') {
      var coords = det.lat !== null && det.lat !== undefined && det.lng !== null && det.lng !== undefined ? det.lat + ', ' + det.lng : '';
      queueRow('Absensi', 'ID', {
        ID: det.id || it.id,
        Tanggal_Waktu: det.timestampISO || ts,
        Nama: det.employeeName || it.sumber || '-',
        Status: det.status || 'Hadir',
        Lokasi: det.location || '-',
        Koordinat: coords,
        Catatan: det.note || '',
        Link_Foto: linkFile && linkFile !== 'ERR_UPLOAD' ? linkFile : undefined,
        Detail_JSON: JSON.stringify(det),
      });
    } else if (cat === 'open_shift') {
      var oCoords = det.lat !== null && det.lat !== undefined && det.lng !== null && det.lng !== undefined ? det.lat + ', ' + det.lng : '';
      queueRow('Open_Shift', 'ID', {
        ID: det.id || it.id,
        Tanggal_Waktu: det.openedAtISO || det.date || ts,
        Nama_Shift: det.shiftName || '-',
        Petugas: det.cashier || det.name || it.sumber || '-',
        Posisi: det.position || '-',
        Lokasi: det.location || det.alamat || '-',
        Koordinat: oCoords,
        Link_Foto: linkFile && linkFile !== 'ERR_UPLOAD' ? linkFile : undefined,
        Detail_JSON: JSON.stringify(det),
      });
    } else if (cat === 'shift') {
      var baseShiftId = String(det.id || String(it.id || '').replace(/_(SELFIE|STRUK|TOKEN|CCTV|TRANSFER)$/, ''));
      var shRow = {
        ID: baseShiftId,
        Tanggal_Waktu: det.date || det.periodEnd || ts,
        Jenis_Penutupan: det.closeType === 'handover' ? 'Handover Pagi' : 'Tutup Shift',
        Nama_Shift: det.shiftName || '-',
        Petugas: det.cashier || it.sumber || '-',
        Modal_Awal: Number(det.modalAwal) || 0,
        Tunai: Number(det.tunai) || 0,
        Non_Tunai: Number(det.nonTunai) || 0,
        Fisik_Laci: Number(det.fisik) || 0,
        Selisih: Number(det.diff) || 0,
        Status_Selisih: Number(det.diff) === 0 ? 'Balance' : 'Selisih',
        Alasan: det.alasan || '-',
        Keterangan_Foto: det.doc || '',
        Detail_JSON: JSON.stringify(det),
      };
      if (linkFile && linkFile !== 'ERR_UPLOAD') {
        var sDoc = String(det.doc || '').toUpperCase();
        if (sDoc === 'SELFIE') shRow.Link_Selfie = linkFile;
        else if (sDoc === 'STRUK') shRow.Link_Struk = linkFile;
        else if (sDoc === 'TOKEN') shRow.Link_Token = linkFile;
        else if (sDoc === 'CCTV') shRow.Link_CCTV = linkFile;
        else if (sDoc === 'TRANSFER') shRow.Link_Transfer = linkFile;
      }
      queueRow('Tutup_Shift', 'ID', shRow);
    } else if (cat === 'sarpras') {
      queueRow('Sarpras', 'ID', {
        ID: det.id || it.id,
        Kode: det.kode || det.id || it.id,
        Nama_Aset: det.nama || '-',
        Kategori: det.kategori || 'Umum',
        Jumlah: Number(det.jumlah) || 1,
        Lokasi: det.lokasi || it.sumber || '-',
        Kondisi: det.kondisi || 'Baik',
        Tgl_Cek: det.tglCekTerakhir || ts,
        Catatan: det.catatan || '',
        Link_Foto: linkFile && linkFile !== 'ERR_UPLOAD' ? linkFile : undefined,
        Detail_JSON: JSON.stringify(det),
      });
    } else if (cat === 'armada') {
      queueRow('Armada_Kendaraan', 'ID', {
        ID: det.id || it.id,
        Kode: det.kode || det.id || it.id,
        Nama_Unit: det.nama || '-',
        Nopol: det.nopol || '-',
        Jenis: det.jenis || 'Mobil Box / Pick Up',
        Driver: det.driverUtama || '-',
        Odometer_KM: Number(det.odometerKm) || 0,
        Status: det.status || 'Siap Operasional',
        Masa_STNK: det.masaStnk || '',
        Catatan: det.catatan || '',
        Link_Foto: linkFile && linkFile !== 'ERR_UPLOAD' ? linkFile : undefined,
        Detail_JSON: JSON.stringify(det),
      });
    } else if (cat === 'kendaraan') {
      queueRow('Kendaraan', 'ID', {
        ID: det.id || it.id,
        Tanggal_Waktu: det.date || ts,
        Unit: det.vehicleName || '-',
        Nopol: det.nopol || '-',
        Jenis: det.type || 'BBM',
        Driver: det.driverName || it.sumber || '-',
        Odometer_KM: Number(det.odometerKm) || 0,
        Liter: Number(det.liters) || 0,
        Biaya: Number(det.cost) || 0,
        Catatan: det.note || it.ringkasan || '',
        Link_Foto: linkFile && linkFile !== 'ERR_UPLOAD' ? linkFile : undefined,
        Detail_JSON: JSON.stringify(det),
      });
    } else if (cat === 'request_admin') {
      queueRow('Request_Admin', 'ID', {
        ID: det.id || it.id,
        Tanggal_Waktu: det.createdAt || ts,
        Tipe: det.requestType || 'jadwal',
        Label_Aksi: det.actionKind || 'ubah_jadwal',
        Pemohon: det.requesterName || it.sumber || '-',
        Status: det.status || 'Menunggu Admin',
        Ringkasan: det.reason || it.ringkasan || '-',
        Diproses_Oleh: det.reviewedBy || '',
        Waktu_Proses: det.reviewedAt || '',
        Catatan_Admin: det.adminNote || '',
        Detail_JSON: JSON.stringify(det),
      });
    } else if (cat === 'login') {
      queueRow('Login_Log', 'ID', {
        ID: det.id || it.id,
        Tanggal_Waktu: det.timestampISO || ts,
        Nama: det.name || it.sumber || '-',
        Posisi: det.position || '-',
        Shift: det.shift || '-',
        Lokasi: det.location || '-',
        Link_Media: linkFile && linkFile !== 'ERR_UPLOAD' ? linkFile : undefined,
        Detail_JSON: JSON.stringify(det),
      });
    } else if (cat === 'audit') {
      queueRow('Audit_Log', 'ID', {
        ID: det.id || it.id,
        Tanggal_Waktu: det.date || ts,
        Peran: det.role || 'kasir',
        Aksi: det.action || it.ringkasan || '-',
        Ref_ID: det.refId || '-',
        Pengguna: det.userName || it.sumber || '-',
        Detail: det.detail || '',
        Detail_JSON: JSON.stringify(det),
      });
    }
    count++;
  }

  for (var a = 0; a < archives.length; a++) {
    var ar = archives[a] || {};
    var arId = ar.id || 'ARS-' + new Date().getTime() + '-' + a;
    queueRow('Arsip_Laporan', 'ID', {
      ID: arId,
      Periode: ar.periode || 'bulanan',
      Label: ar.label || arId,
      Rentang_Tanggal: ar.rentangTanggal || '-',
      Dibuat_Oleh: ar.dibuatOleh || 'admin',
      Waktu_Dibuat: ar.waktuDibuat || new Date().toISOString(),
      KPI_JSON: JSON.stringify(ar.kpi || {}),
      Detail_JSON: JSON.stringify(ar),
    });
    count++;
  }

  if (logRows.length > 0) {
    var logSh = ensureSheet_(ss, 'Log_Sinkron', SHEET_SCHEMAS.Log_Sinkron);
    var logStart = Math.max(2, logSh.getLastRow() + 1);
    logSh.getRange(logStart, 1, logRows.length, 7).setValues(logRows);
  }

  var sheetNames = Object.keys(batches);
  for (var s = 0; s < sheetNames.length; s++) {
    var sName = sheetNames[s];
    upsertRows_(ss, sName, batches[sName].keyField, batches[sName].rows, true);
  }

  if (touchedCatalog) invalidateCatalogCache_(ss);
  return { synced: count };
}

function doGet(e) {
  var ss = getSpreadsheet_();
  ensureCoreTabs_(ss);

  var martGetRes = kdkmpMartDoGet_(e, ss);
  if (martGetRes) return martGetRes;

  var lock = LockService.getScriptLock();
  try {
    var action = String((e && e.parameter && e.parameter.action) || 'ping').trim();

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
            RDKK_Pupuk: readSheetObjects_(ss, 'RDKK_Pupuk', limit),
            Gudang: readSheetObjects_(ss, 'Gudang', limit),
            Terima_Barang_STB: readSheetObjects_(ss, 'Terima_Barang_STB', limit),
            Simpan_Pinjam: readSheetObjects_(ss, 'Simpan_Pinjam', limit),
            Pinjaman_Anggota: readSheetObjects_(ss, 'Pinjaman_Anggota', limit),
            Buku_Kas: readSheetObjects_(ss, 'Buku_Kas', limit),
            Daftar_Karyawan: readSheetObjects_(ss, 'Daftar_Karyawan', limit),
            Absensi: readSheetObjects_(ss, 'Absensi', limit),
            Open_Shift: readSheetObjects_(ss, 'Open_Shift', limit),
            Tutup_Shift: readSheetObjects_(ss, 'Tutup_Shift', limit),
            Sarpras: readSheetObjects_(ss, 'Sarpras', limit),
            Armada_Kendaraan: readSheetObjects_(ss, 'Armada_Kendaraan', limit),
            Kendaraan: readSheetObjects_(ss, 'Kendaraan', limit),
            Request_Admin: readSheetObjects_(ss, 'Request_Admin', limit),
            Arsip_Laporan: readSheetObjects_(ss, 'Arsip_Laporan', limit),
            Login_Log: readSheetObjects_(ss, 'Login_Log', limit),
            Audit_Log: readSheetObjects_(ss, 'Audit_Log', limit),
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
      try {
        body = JSON.parse(e.postData.contents);
      } catch (parseErr) {
        return jsonOut_({ ok: false, errorCode: 'BAD_JSON', error: 'Payload JSON tidak valid.' });
      }
    }

    var ss = getSpreadsheet_();
    ensureCoreTabs_(ss);

    var martPostRes = kdkmpMartDoPost_(e, body, ss);
    if (martPostRes) return martPostRes;

    var action = String(body.action || (e && e.parameter && e.parameter.action) || (Array.isArray(body.items) ? 'sync' : '')).trim();

    if (PUBLIC_POST_ACTIONS[action]) {
      if (action === 'createOrder') {
        return jsonOut_(handleCreateOrder_(ss, body));
      }
    }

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
          RDKK_Pupuk: readSheetObjects_(ss, 'RDKK_Pupuk', pLimit),
          Gudang: readSheetObjects_(ss, 'Gudang', pLimit),
          Terima_Barang_STB: readSheetObjects_(ss, 'Terima_Barang_STB', pLimit),
          Simpan_Pinjam: readSheetObjects_(ss, 'Simpan_Pinjam', pLimit),
          Pinjaman_Anggota: readSheetObjects_(ss, 'Pinjaman_Anggota', pLimit),
          Buku_Kas: readSheetObjects_(ss, 'Buku_Kas', pLimit),
          Daftar_Karyawan: readSheetObjects_(ss, 'Daftar_Karyawan', pLimit),
          Absensi: readSheetObjects_(ss, 'Absensi', pLimit),
          Open_Shift: readSheetObjects_(ss, 'Open_Shift', pLimit),
          Tutup_Shift: readSheetObjects_(ss, 'Tutup_Shift', pLimit),
          Sarpras: readSheetObjects_(ss, 'Sarpras', pLimit),
          Armada_Kendaraan: readSheetObjects_(ss, 'Armada_Kendaraan', pLimit),
          Kendaraan: readSheetObjects_(ss, 'Kendaraan', pLimit),
          Request_Admin: readSheetObjects_(ss, 'Request_Admin', pLimit),
          Arsip_Laporan: readSheetObjects_(ss, 'Arsip_Laporan', pLimit),
          Login_Log: readSheetObjects_(ss, 'Login_Log', pLimit),
          Audit_Log: readSheetObjects_(ss, 'Audit_Log', pLimit),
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

    var legacyRes = appendItemsLegacy_(ss, body.items || [], body.reportArchives || []);
    return jsonOut_({ ok: true, synced: legacyRes.synced, tenantId: getExpectedTenantId_(ss), time: new Date().toISOString() });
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

// =========================================================================
// HELPER KHUSUS SINKRONISASI LIVE KDKMP MART (Pengaturan & Gambar Produk)
// =========================================================================

function kdkmpMartDoGet_(e, ss) {
  var p = (e && e.parameter) || {};
  var action = String(p.action || '');
  if (action !== 'getSettings' && action !== 'getImages') return null;

  var targetSs = ss || getSpreadsheet_();

  if (action === 'getSettings') {
    var sh = targetSs.getSheetByName(TAB_MART_CONFIG);
    var cfg = {};
    if (sh) {
      var rows = sh.getDataRange().getValues();
      for (var i = 1; i < rows.length; i++) {
        cfg[String(rows[i][0])] = rows[i][1];
      }
    }
    var deliveryObj = null;
    var paymentArr = null;
    try { if (cfg.delivery_json) deliveryObj = JSON.parse(cfg.delivery_json); } catch (err) {}
    try { if (cfg.payment_json) paymentArr = JSON.parse(cfg.payment_json); } catch (err) {}
    var expectedTenant = getExpectedTenantId_(targetSs);
    return jsonOut_({
      ok: true,
      tenantId: cfg.tenant_id || expectedTenant || '',
      expectedTenantId: expectedTenant,
      adminWaNumber: cfg.admin_wa || '',
      coopLat: cfg.coop_lat !== '' && cfg.coop_lat !== undefined ? Number(cfg.coop_lat) : null,
      coopLng: cfg.coop_lng !== '' && cfg.coop_lng !== undefined ? Number(cfg.coop_lng) : null,
      delivery: deliveryObj,
      paymentInfo: paymentArr,
      updatedAt: cfg.updated_at || '',
    });
  }

  var imgSh = targetSs.getSheetByName(TAB_MART_IMAGES);
  var overrides = {};
  if (imgSh) {
    var imgRows = imgSh.getDataRange().getValues();
    for (var j = 1; j < imgRows.length; j++) {
      var pid = String(imgRows[j][0] || '').trim();
      var url = String(imgRows[j][1] || '').trim();
      if (pid && url) overrides[pid] = url;
    }
  }
  return jsonOut_({
    ok: true,
    overrides: overrides,
  });
}

function kdkmpMartDoPost_(e, body, ss) {
  if (!body || (body.action !== 'updateSettings' && body.action !== 'updateImages')) {
    return null;
  }

  var targetSs = ss || getSpreadsheet_();
  var auth = authorizePrivate_(targetSs, e, body, false);
  if (!auth.ok) return jsonOut_(auth);

  var nowIso = new Date().toISOString();

  if (body.action === 'updateSettings') {
    var sh = ensureSheet_(targetSs, TAB_MART_CONFIG, SHEET_SCHEMAS[TAB_MART_CONFIG]);
    var expectedTenant = getExpectedTenantId_(targetSs);
    var tenantToSave = String(body.tenantId || expectedTenant || '').trim();
    var latVal = body.delivery && body.delivery.coopLat !== null && body.delivery.coopLat !== undefined ? body.delivery.coopLat : '';
    var lngVal = body.delivery && body.delivery.coopLng !== null && body.delivery.coopLng !== undefined ? body.delivery.coopLng : '';
    var entries = [
      ['tenant_id', safeCell_(tenantToSave), nowIso],
      ['admin_wa', safeCell_(body.adminWaNumber || ''), nowIso],
      ['coop_lat', safeCell_(latVal), nowIso],
      ['coop_lng', safeCell_(lngVal), nowIso],
      ['delivery_json', safeCell_(JSON.stringify(body.delivery || {})), nowIso],
      ['payment_json', safeCell_(JSON.stringify(body.paymentInfo || [])), nowIso],
      ['updated_at', safeCell_(body.updatedAt || nowIso), nowIso],
    ];
    sh.clearContents();
    sh.getRange(1, 1, 1, 3).setValues([SHEET_SCHEMAS[TAB_MART_CONFIG]]);
    sh.getRange(2, 1, entries.length, 3).setValues(entries);
    return jsonOut_({ ok: true, tenantId: tenantToSave });
  }

  var imgSh = ensureSheet_(targetSs, TAB_MART_IMAGES, SHEET_SCHEMAS[TAB_MART_IMAGES]);
  var map = body.overrides || {};
  var rows = [];
  for (var id in map) {
    if (Object.prototype.hasOwnProperty.call(map, id)) {
      rows.push([safeCell_(id), safeCell_(map[id]), safeCell_(body.updatedAt || nowIso)]);
    }
  }
  imgSh.clearContents();
  imgSh.getRange(1, 1, 1, 3).setValues([SHEET_SCHEMAS[TAB_MART_IMAGES]]);
  if (rows.length > 0) {
    imgSh.getRange(2, 1, rows.length, 3).setValues(rows);
  }
  invalidateCatalogCache_(targetSs);
  return jsonOut_({ ok: true, count: rows.length });
}
