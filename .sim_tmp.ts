import * as XLSX from 'xlsx';
import {
  parseExcelFile,
  cleanExcelLocally,
  parseMessyNumber,
  parseMessyFloat,
  parseMessyDate,
  cleanDigits,
  detectDuplicate,
  applyLegacyImportToState,
  type LegacyCategory,
  type LegacyPreviewRow,
} from './src/lib/legacyImport';
import { collectPendingItems } from './src/lib/gasSync';
import { createDefaultState } from './src/lib/defaultData';
import type { AppState } from './src/types';

function makeFile(data: Uint8Array | string, name: string, type: string): File {
  const buf = typeof data === 'string' ? Buffer.from(data, 'utf-8') : Buffer.from(data);
  return {
    name, type, size: buf.length,
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
  } as unknown as File;
}

function buildWorkbookFile(
  sheets: Array<{ name: string; aoa: unknown[][] }>,
  fileName: string,
  bookType: 'xlsx' | 'xls' | 'csv' = 'xlsx'
): File {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(s.aoa);
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  }
  const out = XLSX.write(wb, { type: 'array', bookType });
  const mime =
    bookType === 'csv'
      ? 'text/csv'
      : bookType === 'xls'
        ? 'application/vnd.ms-excel'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  return makeFile(new Uint8Array(out), fileName, mime);
}

async function main() {
  const seedState = createDefaultState();
  seedState.products = [{
    id: 'P-EXIST-1', sku: 'BRG-001', name: 'Minyak Goreng Kita 1L', category: 'Reguler',
    buyPrice: 14000, sellPrice: 16500, stock: 20, inTransit: 0, minStock: 5, unit: 'Pouch',
    batch: 'B1', expDate: '2027-01-01', syncStatus: 'synced',
  }];
  seedState.employees = [{
    id: 'E-EXIST-1', name: 'Budi Santoso', role: 'Kasir', phone: '081234567890',
    nik: '3510091234560001', noKk: '3510090000000001', alamatKtp: 'Desa Gintangan',
    defaultShift: 'Shift Pagi', bankName: 'BRI', noRekening: '1234567890',
    workDays: [1, 2, 3, 4, 5], dateOverrides: {}, active: true, syncStatus: 'synced',
  }];
  seedState.members = [{
    id: 'M-EXIST-1', name: 'Siti Aminah', nik: '3510095555550001', kk: '3510090000000002',
    phone: '085611112222', address: 'Dusun Krajan',
    savings: { pokok: 100000, wajib: 50000, sukarela: 200000 }, syncStatus: 'synced',
  }];
  seedState.sarpras = [{
    id: 'SRP-EXIST-1', kode: 'SRP-001', nama: 'Timbangan Digital 30kg', kategori: 'Peralatan Toko',
    jumlah: 1, lokasi: 'Kasir', kondisi: 'Baik', tglCekTerakhir: '2026-01-10',
    catatan: '', foto: '', syncStatus: 'synced',
  }];
  seedState.vehicles = [{
    id: 'ARM-EXIST-1', kode: 'ARM-001', nama: 'Pick Up Grandmax', nopol: 'P 1234 AB',
    jenis: 'Mobil Box / Pick Up', driverUtama: 'Rudi', odometerKm: 25000,
    status: 'Siap Operasional', masaStnk: '2027-08-01', catatan: '', foto: '', syncStatus: 'synced',
  }];
  seedState.transactions = [];
  seedState.subsidyRecords = [];
  seedState.loans = [];
  seedState.cashLogs = [];
  seedState.attendance = [];
  seedState.stockLogs = [];
  seedState.vehicleLogs = [];
  seedState.shifts = [];
  seedState.auditLogs = [];

  console.log('=== 1. UNIT TESTS (AFTER FIX) ===');
  let unitFails = 0;
  const numTests: Array<[unknown, number]> = [
    ['Rp 15.000,-', 15000], ['15rb', 15000], ['1,5jt', 1500000], ['2.5jt', 2500000],
    ['125.000,00', 125000], ['1,250,000', 1250000], ['(50.000)', 50000], ['-25.000', -25000],
    ['Rp 12.500 /pcs', 12500], ['#REF!', 0], ['#N/A', 0], ['N/A', 0], ['-', 0], ['', 0],
    ['15.000 pcs', 15000], ['Rp1.200.000,50', 1200001],
  ];
  for (const [inp, exp] of numTests) {
    const got = parseMessyNumber(inp);
    if (got !== exp) { unitFails++; console.log(`  [FAIL NUM] ${JSON.stringify(inp)} exp=${exp} got=${got}`); }
  }
  const floatTests: Array<[unknown, number]> = [
    ['12,5 L', 12.5], ['1,234.56', 1234.56], ['12.5', 12.5], ['1.234,56', 1234.56],
  ];
  for (const [inp, exp] of floatTests) {
    const got = parseMessyFloat(inp);
    if (got !== exp) { unitFails++; console.log(`  [FAIL FLOAT] ${JSON.stringify(inp)} exp=${exp} got=${got}`); }
  }
  const dateTests: Array<[unknown, string]> = [
    ['12/5/25', '2025-05-12'], ['5 Mei 2026', '2026-05-05'], ['2026-03-14', '2026-03-14'],
    ['45678', '2025-01-21'], ['12-Des-25', '2025-12-12'],
    ['31/02/2026', 'INVALID'], ['99/99/2026', 'INVALID'],
  ];
  for (const [inp, exp] of dateTests) {
    const got = parseMessyDate(inp);
    if (exp === 'INVALID') {
      if (got === '2026-02-31' || got === '2026-99-99') { unitFails++; console.log(`  [FAIL DATE] ${inp} -> ${got}`); }
    } else if (got !== exp) { unitFails++; console.log(`  [FAIL DATE] ${inp} exp=${exp} got=${got}`); }
  }
  console.log(`  Unit failures: ${unitFails}`);

  console.log('\n=== 2. 100 JENIS EXCEL/CSV (AFTER FIX) ===');
  const allCats: LegacyCategory[] = [
    'produk', 'pos', 'subsidi', 'simpin', 'pinjaman', 'kas',
    'karyawan', 'absensi', 'gudang', 'sarpras', 'armada', 'kendaraan', 'shift',
  ];
  const catBuilders: Record<LegacyCategory, (v: number) => { sheetName: string; aoa: unknown[][]; minRows: number }> = {
    produk: (v) => {
      const hs = [
        ['SKU', 'Nama Barang', 'Kategori', 'Harga Beli', 'Harga Jual', 'Stok', 'Satuan'],
        ['Kode', 'Nm Brg', 'Jenis', 'HPP', 'Hrg Jl', 'Sisa', 'Unit'],
        ['Code', 'Produk', 'Ktg', 'Modal', 'Price', 'Qty', 'Satuan'],
        ['', 'Item', '', 'Harga Beli', 'Harga Jual', 'Stock', 'Sat'],
        ['Kode', 'Uraian Barang', 'Kategori', 'Harga Modal', 'Harga', 'Jumlah', 'Unit', 'Exp'],
        ['SKU', 'Nama Produk', 'Jenis', 'Beli', 'Jual', 'Stok', 'Satuan', 'Batch'],
        ['No', 'Nama Barang', 'Harga Beli', 'Harga Jual', 'Stok'],
      ];
      const h = hs[v % hs.length];
      const banner = v % 2 === 0 ? [['KOPERASI DESA MERAH PUTIH GINTANGAN'], ['REKAP STOK LAMA - RAHASIA'], []] : [];
      const data = Array.from({ length: 5 + (v % 10) }, (_, r) => {
        if (v === 0 && r === 0) return ['BRG-001', 'Minyak Goreng Kita 1L', 'Reguler', 'Rp 14.000,-', 'Rp 16.500,-', '20', 'Pouch'];
        if (v === 2 && r === 1) return ['IMP-X', 'Gula Pasir <script>alert(1)</script>', 'Reguler', '1,5jt', '2.5jt', '10 pcs', 'Kg'];
        return h.length === 5
          ? [r + 1, `Barang ${v}-${r}`, `Rp ${(10 + r)}.000`, `1${r + 2}rb`, r + 3]
          : h.length === 8
            ? [`K-${v}${r}`, `Produk ${v}-${r}`, r % 2 === 0 ? 'Reguler' : 'Subsidi', '12.500,00', '15.000,-', r + 1, 'Pcs', v % 2 === 0 ? '12 Mei 2026' : 'B-01']
            : [`K-${v}${r}`, `Produk ${v}-${r}`, 'Reguler', `${10 + r}rb`, `Rp ${(12 + r) * 1000}`, `${r + 5}`, 'Pcs'];
      });
      return { sheetName: v % 2 === 0 ? 'Daftar Barang' : 'Sheet1', aoa: [...banner, h, ...data, ['TOTAL', '', '', '', '', '999', '']], minRows: data.length };
    },
    pos: (v) => {
      const hs = [['Tanggal', 'Kasir', 'Metode', 'Rincian Barang', 'Total'], ['Tgl', 'Petugas', 'Pembayaran', 'Belanja', 'Omzet'], ['Date', 'Cashier', 'Metode Bayar', 'Item', 'Total Belanja'], ['Waktu', 'Operator', 'Bayar', 'Keterangan', 'Nominal', 'Kembalian']];
      const h = hs[v % hs.length];
      const data = Array.from({ length: 6 + (v % 8) }, (_, r) => h.length === 6 ? ['12/5/25', 'Rina', r % 2 === 0 ? 'QRIS' : 'tf', `Belanja ${v}-${r}`, 'Rp 75.000,-', '0'] : ['5 Mei 2026', 'Dina', r % 3 === 0 ? 'Tunai' : r % 3 === 1 ? 'QRIS' : 'Transfer', `Item ${v}-${r}`, `${20 + r}rb`]);
      return { sheetName: v % 2 === 0 ? 'Penjualan Kasir' : 'POS Lama', aoa: [['LAPORAN KASIR'], h, ...data, ['Grand Total', '', '', '', '1.000.000']], minRows: data.length };
    },
    subsidi: (v) => {
      const hs = [['Tanggal', 'Nama Penerima', 'NIK', 'No. KK', 'Barang', 'Qty', 'Total'], ['Tgl', 'Warga', 'KTP', 'Keluarga', 'Jenis', 'Tabung', 'Harga'], ['Date', 'Nama', 'NIK', 'KK', 'Produk', 'Jumlah', 'Rp', 'Alamat']];
      const h = hs[v % hs.length];
      const data = Array.from({ length: 5 + (v % 5) }, (_, r) => {
        const row: unknown[] = ['45678', `Warga ${v}-${r}`, v % 2 === 0 ? '3.51009E+15' : `'351009123456000${r}`, `351009000000100${r}`, r % 2 === 0 ? 'LPG 3 Kg' : 'Beras SPHP', 1, r % 2 === 0 ? 'Rp 18.000' : '62.500'];
        if (h.length === 8) row.push('Dusun Krajan RT 02');
        return row;
      });
      return { sheetName: v % 2 === 0 ? 'Rekap Subsidi' : 'LPG 3Kg', aoa: [['DATA SUBSIDI'], [], h, ...data, ['Jumlah', '', '', '', '', '5', '']], minRows: data.length };
    },
    simpin: (v) => {
      const hs = [['Nama Anggota', 'NIK', 'No. HP', 'Simpanan Pokok', 'Simpanan Wajib', 'Sukarela'], ['Anggota', 'KTP', 'WA', 'Pokok', 'Wajib', 'Tabungan'], ['Nama', 'NIK', 'Telp', 'Pokok', 'Wajib', 'Saldo', 'Alamat']];
      const h = hs[v % hs.length];
      const data = Array.from({ length: 4 + (v % 5) }, (_, r) => {
        const row: unknown[] = [r === 0 && v === 0 ? 'Siti Aminah' : `Anggota ${v}-${r}`, `351009555555000${r}`, `'0812-3456-789${r}`, '100rb', '50.000', '1,5jt'];
        if (h.length === 7) row.push('Gintangan');
        return row;
      });
      return { sheetName: 'Simpanan', aoa: [h, ...data], minRows: data.length };
    },
    pinjaman: (v) => {
      const hs = [['Nama Anggota', 'Plafon', 'Terbayar', 'Tenor', 'Status', 'Keperluan'], ['Peminjam', 'Pinjaman', 'Angsuran', 'Lama (Bln)', 'Ket', 'Tujuan'], ['Anggota', 'Jumlah', 'Dibayar', 'Bulan', 'Status', 'Tgl']];
      const h = hs[v % hs.length];
      const data = Array.from({ length: 4 + (v % 4) }, (_, r) => [`Peminjam ${v}-${r}`, '2jt', `${r * 200}rb`, '12', r % 3 === 0 ? 'Lunas' : 'Aktif', h[5] === 'Tgl' ? '12/5/25' : 'Modal Warung']);
      return { sheetName: 'Pinjaman Anggota', aoa: [h, ...data, ['SUBTOTAL', '8jt', '', '', '', '']], minRows: data.length };
    },
    kas: (v) => {
      const hs = [['Tanggal', 'Buku', 'Jenis', 'Nominal', 'Keterangan'], ['Tgl', 'Unit', 'Masuk', 'Keluar', 'Uraian'], ['Date', 'Akun', 'Debit', 'Kredit', 'Deskripsi'], ['Tgl', 'Buku', 'DK', 'Jumlah', 'Catatan', 'No Bukti']];
      const h = hs[v % hs.length];
      const data = Array.from({ length: 6 + (v % 5) }, (_, r) => {
        if (v % 4 === 1) return ['12 Des 25', 'Retail', r % 2 === 0 ? '500rb' : '-', r % 2 === 1 ? '150.000' : '-', `Transaksi kas ${r}`];
        if (v % 4 === 2) return ['2026-02-01', 'Simpin', r % 2 === 0 ? '1,2jt' : '', r % 2 === 1 ? '300rb' : '', `Arus ${r}`];
        if (v % 4 === 3) return ['03/04/2026', 'Subsidi', r % 2 === 0 ? 'M' : 'K', '250.000,-', `Kas ${r}`, `BK-${r}`];
        return ['03/04/2026', 'Retail', r % 2 === 0 ? 'Masuk' : 'Keluar', 'Rp 250.000', `Catatan ${r}`];
      });
      return { sheetName: 'Buku Kas', aoa: [['BUKU KAS LAMA'], h, ...data, ['TOTAL', '', '', '999999', '']], minRows: data.length };
    },
    karyawan: (v) => {
      const hs = [['Nama Karyawan', 'Jabatan', 'No. HP', 'NIK', 'Shift', 'Bank', 'No Rekening'], ['Pegawai', 'Posisi', 'Telp', 'KTP', 'Shift', 'Rekening'], ['Nama', 'Divisi', 'WA', 'NIK', 'Tgl Mulai', 'Status']];
      const h = hs[v % hs.length];
      const data = Array.from({ length: 4 }, (_, r) => h.length === 7 ? [r === 0 && v === 0 ? 'Budi Santoso' : `Pegawai ${v}-${r}`, 'Kasir', '08123456789' + r, `351009123456000${r}`, 'Shift Pagi', 'BRI', '1234-5678-9012'] : [`Pegawai ${v}-${r}`, 'Gudang', '08521234123' + r, `351009999999000${r}`, h[4] === 'Tgl Mulai' ? '1 Jan 2025' : 'Shift Siang', h[5] === 'Status' ? 'Aktif' : '9988776655']);
      return { sheetName: 'Daftar Karyawan', aoa: [h, ...data], minRows: data.length };
    },
    absensi: (v) => {
      const hs = [['Tanggal', 'Jam', 'Nama Karyawan', 'Status', 'Lokasi', 'Catatan'], ['Tgl', 'Waktu', 'Pegawai', 'Kehadiran', 'Tempat', 'Ket'], ['Date', 'Jam Masuk', 'Nama', 'Status', 'Catatan']];
      const h = hs[v % hs.length];
      const data = Array.from({ length: 6 }, (_, r) => h.length === 5 ? ['10/03/2026', '07:55', `Karyawan ${r}`, r === 3 ? 'Izin / Sakit' : r % 2 === 0 ? 'Masuk' : 'Pulang', 'Tepat waktu'] : ['10/03/2026', '08:00', `Karyawan ${r}`, 'Hadir', 'Toko Gintangan', '']);
      return { sheetName: 'Absensi', aoa: [h, ...data], minRows: data.length };
    },
    gudang: (v) => {
      const hs = [['Tanggal', 'Nama Barang', 'Jenis', 'Qty', 'Batch', 'Catatan'], ['Tgl', 'Produk', 'Status', 'Jumlah', 'Batch', 'Ket'], ['Date', 'Barang', 'Mutasi', 'Stok', 'Catatan']];
      const h = hs[v % hs.length];
      const data = Array.from({ length: 5 }, (_, r) => h.length === 5 ? ['2026-04-01', `Barang ${r}`, r % 2 === 0 ? 'Barang Masuk' : 'Barang Keluar', 10 + r, 'Restock'] : ['2026-04-01', `Barang ${r}`, r === 2 ? 'Rusak' : r === 3 ? 'Opname' : 'Masuk', 10 + r, `B-${r}`, 'Oke']);
      return { sheetName: 'Mutasi Stok', aoa: [h, ...data], minRows: data.length };
    },
    sarpras: (v) => {
      const hs = [['Kode', 'Nama Aset', 'Kategori', 'Jumlah', 'Lokasi', 'Kondisi'], ['ID', 'Sarpras', 'Jenis', 'Qty', 'Ruang', 'Kondisi'], ['Kode', 'Inventaris', 'Lokasi', 'Jumlah', 'Kondisi', 'Tgl Cek']];
      const h = hs[v % hs.length];
      const data = Array.from({ length: 4 }, (_, r) => h[2] === 'Lokasi' ? [`SRP-${v}${r}`, `Rak Besi ${v}-${r}`, 'Gudang', 2, 'Baik', '2026-02-01'] : [`SRP-${v}${r}`, r === 0 && v === 0 ? 'Timbangan Digital 30kg' : `Etalase ${v}-${r}`, 'Peralatan', 1, 'Toko', r === 2 ? 'Rusak' : r === 1 ? 'Perlu Perbaikan' : 'Baik']);
      return { sheetName: 'Aset Sarpras', aoa: [h, ...data], minRows: data.length };
    },
    armada: (v) => {
      const hs = [['Kode', 'Nama Unit', 'No. Polisi', 'Jenis', 'Driver', 'Odometer'], ['Kode', 'Kendaraan', 'Nopol', 'Tipe', 'Supir', 'KM'], ['Kode', 'Unit', 'Plat', 'Driver', 'Odo']];
      const h = hs[v % hs.length];
      const data = Array.from({ length: 3 }, (_, r) => h.length === 5 ? [`A-${v}${r}`, `Motor ${v}-${r}`, r === 0 && v === 0 ? 'P 1234 AB' : `P 55${v}${r} XY`, 'Andi', 12000] : [`A-${v}${r}`, `Pick Up ${v}-${r}`, r === 0 && v === 0 ? 'P 1234 AB' : `P 44${v}${r} CD`, 'Mobil Box', 'Rudi', '25.500']);
      return { sheetName: 'Armada', aoa: [h, ...data], minRows: data.length };
    },
    kendaraan: (v) => {
      const hs = [['Tanggal', 'Unit', 'Nopol', 'Jenis', 'Driver', 'Liter', 'Biaya'], ['Tgl', 'Kendaraan', 'Plat', 'BBM', 'Supir', 'Liter', 'Rp'], ['Date', 'Nopol', 'Kegiatan', 'Bengkel', 'Odometer', 'Biaya']];
      const h = hs[v % hs.length];
      const data = Array.from({ length: 5 }, (_, r) => h.length === 6 ? ['12/04/2026', 'P 1234 AB', 'Servis oli', 'Bengkel Jaya', '26.100', 'Rp 350.000'] : ['12/04/2026', 'Grandmax', 'P 1234 AB', 'BBM Pertalite', 'Rudi', '15,5', 'Rp 155.000']);
      return { sheetName: 'Log Kendaraan', aoa: [h, ...data], minRows: data.length };
    },
    shift: (v) => {
      const hs = [['Tanggal', 'Shift', 'Petugas', 'Modal Awal', 'Tunai', 'QRIS', 'Uang Fisik'], ['Tgl', 'Shift', 'Kasir', 'Modal', 'Cash', 'Non Tunai', 'Fisik Laci', 'Omset Struk']];
      const h = hs[v % hs.length];
      const data = Array.from({ length: 4 }, (_, r) => {
        const row: unknown[] = ['2026-04-0' + (r + 1), r % 2 === 0 ? 'Shift Pagi' : 'Shift Siang', `Kasir ${r}`, '200rb', '500rb', '300rb', '700rb'];
        if (h.length === 8) row.push('800rb');
        return row;
      });
      return { sheetName: 'Tutup Shift', aoa: [h, ...data], minRows: data.length };
    },
  };

  const cases: Array<{ idx: number; name: string; expectedCat: LegacyCategory | 'edge'; file: File; expectedMinRows: number }> = [];
  let fileIdx = 1;
  for (const cat of allCats) {
    for (let v = 0; v < 7; v++) {
      const built = catBuilders[cat](v);
      const fmt: 'xlsx' | 'xls' | 'csv' = v % 5 === 4 ? 'csv' : v % 5 === 3 ? 'xls' : 'xlsx';
      cases.push({ idx: fileIdx++, name: `excel_${String(fileIdx - 1).padStart(3, '0')}_${cat}_v${v}.${fmt}`, expectedCat: cat, file: buildWorkbookFile([{ name: built.sheetName, aoa: built.aoa }], `excel_${cat}_v${v}.${fmt}`, fmt), expectedMinRows: built.minRows });
    }
  }
  cases.push({ idx: 92, name: 'excel_092_multisheet_3cat.xlsx', expectedCat: 'produk', file: buildWorkbookFile([{ name: 'Stok', aoa: catBuilders.produk(0).aoa }, { name: 'Buku_Kas', aoa: catBuilders.kas(0).aoa }, { name: 'Absensi', aoa: catBuilders.absensi(0).aoa }], 'multi_3cat.xlsx', 'xlsx'), expectedMinRows: 5 });
  cases.push({ idx: 93, name: 'excel_093_empty.xlsx', expectedCat: 'edge', file: buildWorkbookFile([{ name: 'Kosong', aoa: [[], [''], []] }], 'empty.xlsx', 'xlsx'), expectedMinRows: 0 });
  cases.push({ idx: 94, name: 'excel_094_header_only.xlsx', expectedCat: 'edge', file: buildWorkbookFile([{ name: 'Produk', aoa: [['SKU', 'Nama Barang', 'Harga Jual', 'Stok']] }], 'header_only.xlsx', 'xlsx'), expectedMinRows: 0 });
  cases.push({ idx: 95, name: 'excel_095_7_banner_rows.xlsx', expectedCat: 'produk', file: buildWorkbookFile([{ name: 'Rekap', aoa: [['KOPERASI'], ['DESA GINTANGAN'], ['BANYUWANGI'], ['TAHUN 2025'], [''], ['Periode Jan-Des'], ['Dokumen Rahasia'], ['SKU', 'Nama Barang', 'Harga Beli', 'Harga Jual', 'Stok'], ['P1', 'Beras 5kg', '60.000', '70.000', 10], ['P2', 'Gula 1kg', '15.000', '17.500', 20]] }], 'banner7.xlsx', 'xlsx'), expectedMinRows: 2 });
  cases.push({ idx: 96, name: 'excel_096_10_banner_rows.xlsx', expectedCat: 'produk', file: buildWorkbookFile([{ name: 'Rekap', aoa: [['L1'], ['L2'], ['L3'], ['L4'], ['L5'], ['L6'], ['L7'], ['L8'], ['L9'], ['L10'], ['SKU', 'Nama Barang', 'Harga Beli', 'Harga Jual', 'Stok'], ['P1', 'Kopi Sachet', '1.000', '2.000', 50]] }], 'banner10.xlsx', 'xlsx'), expectedMinRows: 1 });
  cases.push({ idx: 97, name: 'excel_097_wide_60cols.xlsx', expectedCat: 'produk', file: buildWorkbookFile([{ name: 'Lebar', aoa: [Array.from({ length: 60 }, (_, c) => (c === 55 ? 'Nama Barang' : `Col_${c + 1}`)), Array.from({ length: 60 }, (_, c) => (c === 55 ? 'Barang Tersembunyi' : 'val'))] }], 'wide60.xlsx', 'xlsx'), expectedMinRows: 1 });
  cases.push({ idx: 98, name: 'excel_098_corrupt.xlsx', expectedCat: 'edge', file: makeFile(new Uint8Array([0x00, 0xff, 0x13, 0x37, 0xde, 0xad, 0xbe, 0xef]), 'corrupt.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'), expectedMinRows: 0 });
  cases.push({ idx: 99, name: 'excel_099_semicolon_csv.csv', expectedCat: 'produk', file: makeFile('SKU;Nama Barang;Harga Beli;Harga Jual;Stok\nS1;Teh Celup;5000;7500;12\nS2;Kopi Bubuk;10000;13000;8\n', 'semicolon.csv', 'text/csv'), expectedMinRows: 2 });
  const dupRows: unknown[][] = [['SKU', 'Nama Barang', 'Harga Beli', 'Harga Jual', 'Stok']];
  for (let r = 0; r < 500; r++) dupRows.push([`S-${r % 250}`, `Barang Massal ${r % 250}`, '10.000', '15.000', 5]);
  cases.push({ idx: 100, name: 'excel_100_500rows_intradup.xlsx', expectedCat: 'produk', file: buildWorkbookFile([{ name: 'Massal', aoa: dupRows }], 'massal500.xlsx', 'xlsx'), expectedMinRows: 500 });

  const t0 = Date.now();
  let ok = 0;
  let catBad = 0;
  let rowBad = 0;
  let intraLeak = 0;
  let totalImported = 0;
  let stateAfterExcel: AppState = { ...seedState };
  for (const c of cases) {
    try {
      const parsed = await parseExcelFile(c.file);
      if (parsed.sheets.length === 0) {
        if (c.expectedCat === 'edge') console.log(`  [EDGE OK] ${c.name}: empty`);
        else { rowBad++; console.log(`  [ROW BAD] ${c.name}: 0 sheets`); }
        continue;
      }
      const sh = parsed.sheets[0];
      const cleaned = cleanExcelLocally({ headers: sh.headers, rows: sh.rows, sheetName: sh.name, categoryOption: 'auto', existingState: seedState });
      if (c.expectedCat !== 'edge') {
        ok++;
        if (cleaned.category !== c.expectedCat) { catBad++; console.log(`  [CAT BAD] ${c.name}: exp=${c.expectedCat} got=${cleaned.category}`); }
        if (cleaned.rows.length < c.expectedMinRows) { rowBad++; console.log(`  [ROW BAD] ${c.name}: exp>=${c.expectedMinRows} got=${cleaned.rows.length}`); }
      } else {
        console.log(`  [EDGE OK] ${c.name}: rows=${cleaned.rows.length}, warnings=${cleaned.warnings.length}`);
      }
      if (c.idx === 100) {
        const sel = cleaned.rows.filter((r) => r.selected);
        intraLeak = sel.length - new Set(sel.map((r) => String(r.data.name).toLowerCase())).size;
      }
      const res = applyLegacyImportToState({ state: stateAfterExcel, category: cleaned.category, rows: cleaned.rows, actorName: 'Admin Sim', fileName: c.name });
      stateAfterExcel = res.nextState;
      totalImported += res.importedCount;
    } catch (err) {
      if (c.expectedCat === 'edge') console.log(`  [EDGE OK] ${c.name}: rejected ("${(err as Error).message}")`);
      else { rowBad++; console.log(`  [EXC] ${c.name}: ${(err as Error).message}`); }
    }
  }
  console.log(`  Parsed OK: ${ok}/97 | Category mismatches: ${catBad} | Row mismatches: ${rowBad} | Intra-dup leaks (500r): ${intraLeak}`);
  console.log(`  Total imported rows: ${totalImported} | Pending items: ${collectPendingItems(stateAfterExcel).length} | Elapsed: ${Date.now() - t0} ms`);

  console.log('\n=== 3. 1,000 DATA GAMBAR (AFTER FIX) ===');
  const shiftRows1000: LegacyPreviewRow[] = Array.from({ length: 1000 }, (_, i) => ({
    rowId: `sh-${i}`, selected: true, confidence: 'tinggi', sourceNote: 'Sim',
    data: { date: '2026-01-01', shiftName: 'Shift Siang', closeType: 'full', cashier: `Kasir ${i % 5}`, modalAwal: 200000, tunai: 500000, nonTunai: 200000, fisik: 700000 },
  }));
  const shRes = applyLegacyImportToState({ state: seedState, category: 'shift', rows: shiftRows1000, actorName: 'Admin Sim', fileName: '1000_shifts.jpg' });
  console.log(`  1,000 shifts test: kept=${shRes.nextState.shifts.length}, dropped=${shRes.droppedCount}`);
  console.log(`  "31/02/2026" -> ${parseMessyDate('31/02/2026')} (valid fallback)`);
  console.log(`  "2.5jt" -> ${parseMessyNumber('2.5jt')}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
