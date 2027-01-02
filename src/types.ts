export type Role = 'kasir' | 'pengawas' | 'admin';

export type TabId =
  | 'dashboard'
  | 'open-shift'
  | 'close-shift'
  | 'pos'
  | 'simpan-pinjam'
  | 'subsidi'
  | 'absensi'
  | 'gudang'
  | 'sarpras'
  | 'kendaraan'
  | 'keuangan'
  | 'laporan';

export type SyncStatus = 'pending' | 'synced';

export interface CashBooks {
  retail: number;
  simpin: number;
  subsidi: number;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category: 'Subsidi' | 'Reguler';
  buyPrice: number;
  sellPrice: number;
  stock: number;
  inTransit: number;
  minStock: number;
  unit: string;
  batch: string;
  expDate: string;
  publishToMart?: boolean;
  martDescription?: string;
  martPhotoUrl?: string;
  syncStatus?: SyncStatus;
}

export interface MemberSavings {
  pokok: number;
  wajib: number;
  sukarela: number;
}

export interface Member {
  id: string;
  name: string;
  nik: string;
  kk: string;
  phone: string;
  address: string;
  savings: MemberSavings;
  syncStatus?: SyncStatus;
}

export interface Loan {
  id: string;
  memberId: string;
  amount: number;
  paidAmount: number;
  tenor: number;
  status: 'Aktif' | 'Lunas';
  purpose: string;
  createdAt?: string;
  syncStatus?: SyncStatus;
}

export interface CartItem {
  id: string;
  name: string;
  qty: number;
  price: number;
}

export interface Transaction {
  id: string;
  date: string;
  items: CartItem[];
  total: number;
  paid: number;
  change: number;
  method: 'Tunai' | 'QRIS' | 'Transfer';
  cashier: string;
  transferNominal?: number;
  transferPhoto?: string;
  transferDriveUrl?: string;
  paymentRefCode?: string;
  paymentChannel?: string;
  paymentTimeText?: string;
  paymentSender?: string;
  paymentNote?: string;
  syncStatus: SyncStatus;
}

export type FertilizerType = 'UREA' | 'NPK' | 'NPK_KHUSUS' | 'ORGANIK';

export interface RdkkRecipient {
  id: string;
  nik: string;
  nama: string;
  noKk?: string;
  kelompokTani: string;
  gapoktan?: string;
  desa?: string;
  kecamatan?: string;
  komoditas?: string;
  luasLahanHa?: number;
  musimTanam?: string;
  kuotaUreaKg: number;
  kuotaNpkKg: number;
  kuotaNpkKhususKg?: number;
  kuotaOrganikKg?: number;
  aktif: boolean;
  catatan?: string;
  uploadedAt: string;
  uploadedBy?: string;
  syncStatus: SyncStatus;
}

export interface SubsidyRecord {
  id: string;
  date: string;
  monthKey: string;
  nik: string;
  kk: string;
  name: string;
  address: string;
  itemId: string;
  itemName: string;
  qty: number;
  total: number;
  ktpPhoto: string;
  kkPhoto: string;
  selfiePhoto?: string;
  ktpDriveUrl?: string;
  kkDriveUrl?: string;
  selfieDriveUrl?: string;
  programType?: 'umum' | 'ipubers';
  rdkkId?: string;
  kelompokTani?: string;
  fertilizerType?: FertilizerType;
  unitKg?: number;
  musimTanam?: string;
  lat?: number | null;
  lng?: number | null;
  verifiedBy: string;
  syncStatus: SyncStatus;
}

export type ScheduleDayStatus = 'Masuk' | 'Off';

export interface EmployeeScheduleOverride {
  status: ScheduleDayStatus;
  shift?: string;
  note?: string;
  updatedAt?: string;
}

export interface Employee {
  id: string;
  name: string;
  role: string;
  /** 0 = Minggu, 1 = Senin, ..., 6 = Sabtu */
  workDays?: number[];
  defaultShift?: string;
  dateOverrides?: Record<string, EmployeeScheduleOverride>;
  photo?: string;
  photoUpdatedAt?: string;
  // Admin/Manager-only complete dossier (OCR KTP/KK, contacts, home shareloc)
  nik?: string;
  noKk?: string;
  namaKepalaKeluarga?: string;
  ktpPhoto?: string;
  kkPhoto?: string;
  ktpDriveUrl?: string;
  kkDriveUrl?: string;
  faceDriveUrl?: string;
  ocrUpdatedAt?: string;
  tempatLahir?: string;
  tanggalLahir?: string;
  jenisKelamin?: 'Laki-laki' | 'Perempuan' | '';
  agama?: string;
  statusPerkawinan?: string;
  golonganDarah?: string;
  pendidikan?: string;
  jurusan?: string;
  alamatKtp?: string;
  rtRw?: string;
  kelurahan?: string;
  kecamatan?: string;
  kotaKabupaten?: string;
  kodePos?: string;
  phone?: string;
  email?: string;
  emergencyName?: string;
  emergencyRelation?: string;
  emergencyPhone?: string;
  homeAddress?: string;
  homeLat?: number | null;
  homeLng?: number | null;
  homeSharelocUrl?: string;
  tanggalMulaiKerja?: string;
  bankName?: string;
  noRekening?: string;
  npwp?: string;
  bpjsKesehatan?: string;
  bpjsKetenagakerjaan?: string;
  /** @deprecated Legacy merged BPJS field; preserved for migration only */
  bpjs?: string;
  catatanHr?: string;
  active?: boolean;
  updatedAt?: string;
  syncStatus?: SyncStatus;
}

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  employeeName: string;
  status: 'Masuk' | 'Pulang' | 'Izin / Sakit' | 'Hadir';
  timestampISO: string;
  timestampText: string;
  location: string;
  lat: number | null;
  lng: number | null;
  alamat?: string;
  note?: string;
  isRevised?: boolean;
  photo: string;
  driveUrl?: string;
  syncStatus: SyncStatus;
}

export type ScheduleSwapScope = 'harian' | 'pola';
export type AdminRequestType = 'karyawan' | 'jadwal' | 'absensi' | 'akun';
export type AdminRequestActionKind =
  | 'tambah_karyawan'
  | 'ubah_karyawan'
  | 'ubah_jadwal'
  | 'tukar_jadwal'
  | 'koreksi_absensi'
  | 'permintaan_data'
  | 'keluarkan_akun';
export type AdminRequestStatus = 'Menunggu Admin' | 'Disetujui' | 'Ditolak';

export interface AdminRequest {
  id: string;
  createdAt: string;
  requesterName: string;
  requesterPosition: string;
  requestType: AdminRequestType;
  actionKind: AdminRequestActionKind;
  targetEmployeeId?: string;
  targetEmployeeName: string;
  targetRole?: string;
  targetDate?: string;
  swapScope?: ScheduleSwapScope;
  partnerEmployeeId?: string;
  partnerEmployeeName?: string;
  partnerDate?: string;
  requestedScheduleStatus?: ScheduleDayStatus;
  requestedShift?: string;
  requestedWorkDays?: number[];
  requestedAttendanceStatus?: AttendanceRecord['status'];
  reason: string;
  status: AdminRequestStatus;
  adminNote?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  syncStatus: SyncStatus;
}

export interface StockLog {
  id: string;
  date: string;
  productId: string;
  productName: string;
  type: 'Masuk' | 'Keluar' | 'Rusak' | 'Opname';
  qty: number;
  note: string;
  batch: string;
  syncStatus: SyncStatus;
}

export interface SarprasItem {
  id: string;
  kode: string;
  nama: string;
  kategori: string;
  jumlah: number;
  lokasi: string;
  kondisi: 'Baik' | 'Perlu Perbaikan' | 'Rusak';
  tglCekTerakhir: string;
  catatan: string;
  foto: string;
  lat?: number | null;
  lng?: number | null;
  alamat?: string;
  lastPhotoTimestamp?: string;
  driveUrl?: string;
  syncStatus: SyncStatus;
}

export type VehicleChecklistStatus = 'Baik' | 'Perhatian' | 'Rusak';

export interface VehicleChecklistItem {
  id: string;
  category: string;
  label: string;
  status: VehicleChecklistStatus;
  note?: string;
}

export interface VehicleEngineCheck {
  engineStarted: boolean;
  warmUpSeconds?: number;
  starterCondition: 'Normal' | 'Agak Berat' | 'Bermasalah';
  idleSound: 'Halus & Stabil' | 'Bergetar / Kasar' | 'Bunyi Tidak Wajar';
  dashboardWarning: 'Normal (Semua Mati)' | 'Ada Indikator Menyala';
  exhaustSmoke: 'Normal / Bening' | 'Putih Tebal' | 'Hitam Pekat';
  underbodyLeak: 'Tidak Ada' | 'Ada Rembesan';
  acCooling?: 'Normal' | 'Kurang Dingin' | 'Tidak Ada AC';
}

export interface VehicleItem {
  id: string;
  kode: string;
  nama: string;
  nopol: string;
  jenis: 'Mobil Box / Pick Up' | 'Motor Operasional' | 'Truk / Angkutan' | 'Lainnya';
  driverUtama: string;
  odometerKm: number;
  kapasitasTangkiLiter?: number;
  status: 'Siap Operasional' | 'Dalam Perjalanan' | 'Servis / Perawatan' | 'Rusak';
  servisBerikutnyaKm?: number;
  servisBerikutnyaTgl?: string;
  lastServiceDate?: string;
  lastServiceKm?: number;
  lastCheckDate?: string;
  lastCheckResult?: 'Layak Jalan' | 'Layak dengan Catatan' | 'Tidak Layak / Perlu Servis';
  masaStnk?: string;
  catatan: string;
  foto: string;
  driveUrl?: string;
  syncStatus: SyncStatus;
}

export interface VehicleLog {
  id: string;
  vehicleId: string;
  vehicleName: string;
  nopol: string;
  date: string;
  type: 'BBM' | 'Perawatan' | 'Cek Kendaraan' | 'Operasional';
  driverName: string;
  odometerKm: number;
  prevOdometerKm?: number;
  fuelType?: 'Pertalite' | 'Pertamax' | 'Solar / Bio Solar' | 'Dexlite' | 'Pertamina Dex' | 'Lainnya';
  liters?: number;
  cost: number;
  efficiencyKmPerLiter?: number;
  serviceCategory?: string;
  workshop?: string;
  nextServiceKm?: number;
  nextServiceDate?: string;
  checkResult?: 'Layak Jalan' | 'Layak dengan Catatan' | 'Tidak Layak / Perlu Servis';
  checklistItems?: VehicleChecklistItem[];
  engineCheck?: VehicleEngineCheck;
  rute?: string;
  note: string;
  photo: string;
  lat?: number | null;
  lng?: number | null;
  alamat?: string;
  driveUrl?: string;
  syncStatus: SyncStatus;
}

export type GoodsReceiptDocType = 'STB' | 'Faktur' | 'STB & Faktur';

export type GoodsReceiptQuality =
  | 'Baik'
  | 'Kurang Baik'
  | 'Rusak / Ditolak'
  | 'Mendekati Kadaluarsa';

export interface GoodsReceiptItem {
  id: string;
  productId?: string;
  productName: string;
  qty: number;
  unit: string;
  unitPrice?: number;
  subtotal?: number;
  quality: GoodsReceiptQuality;
  batch?: string;
  expDate?: string;
  note?: string;
}

export interface GoodsReceiptPhoto {
  id: string;
  photo: string;
  label: 'STB' | 'Faktur' | 'Lampiran' | 'Serah Terima';
  caption?: string;
  capturedAt: string;
  lat?: number | null;
  lng?: number | null;
  alamat?: string;
}

export type GoodsReceiptScanMode = 'scan-color' | 'scan-bw' | 'original';

export interface GoodsReceipt {
  id: string;
  docType: GoodsReceiptDocType;
  docNumber: string;
  receivedAtISO: string;
  receivedAtText: string;
  supplier: string;
  receiverName: string;
  receiverRole: string;
  location: string;
  lat: number | null;
  lng: number | null;
  items: GoodsReceiptItem[];
  totalAmount?: number;
  overallQuality: GoodsReceiptQuality;
  handoverPhotos: GoodsReceiptPhoto[];
  documentPhotos: GoodsReceiptPhoto[];
  notes: string;
  scanMode?: GoodsReceiptScanMode;
  stockUpdated: boolean;
  pdfFileName: string;
  syncStatus: SyncStatus;
}

export interface ActiveShift {
  id: string;
  openedAt: string;
  openedBy: string;
  modalAwal: number;
  catatan: string;
  catatanPenting?: string;
  selfiePhoto?: string;
  selfieDriveUrl?: string;
  lat?: number | null;
  lng?: number | null;
  alamat?: string;
  photoTimestamp?: string;
  shiftName?: string;
  role: Role;
  syncStatus: SyncStatus;
}

export interface ShiftSettings {
  googleFormUrl: string;
  tokenListrikFormUrl?: string;
  transferApnFormUrl?: string;
  gudangSoFormUrl?: string;
  gudangPoFormUrl?: string;
  waManagerName?: string;
  waCcTags?: string;
  waBranchLabel?: string;
  waBranchSlug?: string;
}

export interface LoginLog {
  id: string;
  name: string;
  position: string;
  shift: string;
  timestampISO: string;
  timestampText: string;
  dateText: string;
  timeText: string;
  location: string;
  alamat: string;
  lat: number | null;
  lng: number | null;
  photo: string;
  driveUrl?: string;
  syncStatus: SyncStatus;
}

export interface ShiftRecord {
  id: string;
  date: string;
  periodStart: string;
  periodEnd: string;
  role: Role;
  cashier: string;
  openShiftId?: string;
  closeType?: 'full' | 'handover';
  shiftName?: string;
  modalAwal?: number;
  txCount: number;
  tunai: number;
  nonTunai: number;
  fisik: number;
  diff: number;
  alasan: string;
  catatanPenting?: string;
  closeSelfiePhoto?: string;
  closeSelfieDriveUrl?: string;
  nilaiStrukCloseShift?: number;
  totalKasStruk?: number;
  totalQrisStruk?: number;
  totalOmsetStruk?: number;
  strukPhoto?: string;
  strukDriveUrl?: string;
  sisaTokenListrik?: string;
  tokenListrikPhoto?: string;
  tokenDriveUrl?: string;
  cctvPhoto?: string;
  cctvDriveUrl?: string;
  nominalTransfer?: number;
  buktiTransferPhoto?: string;
  transferDriveUrl?: string;
  googleFormUrl?: string;
  activityCount?: number;
  syncStatus: SyncStatus;
}

export interface CashLog {
  id: string;
  date: string;
  book: 'retail' | 'simpin' | 'subsidi';
  type: 'Masuk' | 'Keluar';
  amount: number;
  refId: string;
  note: string;
  syncStatus?: SyncStatus;
}

export interface AuditLog {
  id: string;
  date: string;
  role: string;
  action: string;
  refId: string;
  detail: string;
  shiftId?: string;
  shiftLabel?: string;
  userName?: string;
  userPosition?: string;
  loginId?: string;
  syncStatus: SyncStatus;
}

export interface ReportKPI {
  posCount: number;
  posTotal: number;
  simpinCount: number;
  simpinTotal: number;
  subsidyCount: number;
  subsidyUnits: number;
  attendanceCount: number;
  sarprasCount: number;
  auditCount: number;
}

export interface ReportDetailRow {
  id: string;
  tanggal: string;
  modul: string;
  ringkasan: string;
  nominal: string;
  status: string;
}

export interface ReportAiFinding {
  judul: string;
  kategori: string;
  tingkat: 'Baik' | 'Perlu Perhatian' | 'Kritis';
  detail: string;
}

export interface ReportAiDomainAnalysis {
  bidang: string;
  status: 'Baik' | 'Waspada' | 'Kritis';
  ringkasan: string;
  poinKunci: string[];
}

export interface ReportAiSolution {
  prioritas: 'Tinggi' | 'Sedang' | 'Rendah';
  masalah: string;
  solusi: string;
  targetWaktu: string;
  dampak: string;
}

export interface ReportAiAnalysis {
  ringkasanEksekutif: string;
  skorKesehatan: number;
  labelKesehatan: string;
  temuanUtama: ReportAiFinding[];
  analisisPerBidang: ReportAiDomainAnalysis[];
  solusiRekomendasi: ReportAiSolution[];
  rencanaTindakLanjut: string[];
  generatedAt: string;
  model: string;
}

export interface ReportExportPeriodRecord {
  period: 'mingguan' | 'bulanan' | 'tahunan';
  label: string;
  mode: 'manual' | 'auto';
  exportedAt: string;
  by: string;
  hasAi: boolean;
  formats: string[];
}

export interface ReportExportStatus {
  autoExportEnabled: {
    mingguan: boolean;
    bulanan: boolean;
    tahunan: boolean;
  };
  exportedPeriods: Record<string, ReportExportPeriodRecord>;
}

export interface ReportArchive {
  id: string;
  periode: 'mingguan' | 'bulanan' | 'tahunan';
  label: string;
  rentangTanggal: string;
  kpi: ReportKPI;
  details: ReportDetailRow[];
  aiAnalysis?: ReportAiAnalysis;
  exportMode?: 'manual' | 'auto';
  autoSummary?: string;
  waktuDibuat: string;
  dibuatOleh: string;
  syncStatus: SyncStatus;
}

export interface AppState {
  cashBooks: CashBooks;
  products: Product[];
  members: Member[];
  loans: Loan[];
  transactions: Transaction[];
  subsidyRecords: SubsidyRecord[];
  rdkkRecipients?: RdkkRecipient[];
  employees: Employee[];
  attendance: AttendanceRecord[];
  stockLogs: StockLog[];
  goodsReceipts: GoodsReceipt[];
  sarpras: SarprasItem[];
  vehicles: VehicleItem[];
  vehicleLogs: VehicleLog[];
  activeShift: ActiveShift | null;
  shiftSettings: ShiftSettings;
  shifts: ShiftRecord[];
  activeLogin: LoginLog | null;
  loginLogs: LoginLog[];
  cashLogs: CashLog[];
  auditLogs: AuditLog[];
  reportArchives: ReportArchive[];
  adminRequests: AdminRequest[];
}

export interface GasConfig {
  url: string;
  autoSync: boolean;
  lastSync: string;
}

export interface MarketplaceOrderItem {
  productId?: string;
  sku?: string;
  name: string;
  qty: number;
  price: number;
  subtotal?: number;
  unit?: string;
}

export type MarketplaceOrderStatus = 'BARU' | 'DIPROSES' | 'SELESAI' | 'BATAL';

export interface MarketplaceOrder {
  orderId: string;
  createdAt: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  paymentMethod?: string;
  items: MarketplaceOrderItem[];
  itemsSubtotal?: number;
  deliveryMode?: 'DELIVERY' | 'PICKUP';
  distanceKm?: number;
  deliveryFee?: number;
  total: number;
  notes?: string;
  statusOrder: MarketplaceOrderStatus;
  posRefId?: string;
  processedBy?: string;
  processedAt?: string;
  tenantId?: string;
}

export interface OutboxItem {
  id: string;
  tenantId: string;
  endpointHash: string;
  action: 'append' | 'upsertBatch' | 'sync';
  payload: Record<string, unknown>;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

export interface ToastMessage {
  id: string;
  message: string;
  type: 'success' | 'error' | 'warning' | 'info';
}
