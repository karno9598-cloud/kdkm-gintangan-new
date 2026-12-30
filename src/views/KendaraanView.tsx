import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  Fuel,
  Gauge,
  Play,
  Plus,
  Power,
  Route,
  Search,
  Square,
  Truck,
  Wrench,
} from 'lucide-react';
import type {
  AuditLog,
  VehicleChecklistItem,
  VehicleChecklistStatus,
  VehicleEngineCheck,
  VehicleItem,
  VehicleLog,
} from '../types';
import { formatDateTimeID, formatRp, isSafeHttpUrl, safeNum } from '../lib/format';
import { getWibDateKey } from '../lib/schedule';
import { LiveGpsCamera, type WatermarkedCaptureResult } from '../components/LiveGpsCamera';
import { Modal } from '../components/Modal';

export interface VehicleSavePayload {
  id?: string;
  nama: string;
  nopol: string;
  jenis: VehicleItem['jenis'];
  driverUtama: string;
  odometerKm: number;
  kapasitasTangkiLiter?: number;
  status: VehicleItem['status'];
  servisBerikutnyaKm?: number;
  servisBerikutnyaTgl?: string;
  masaStnk?: string;
  catatan: string;
  foto: string;
}

export interface VehicleLogPayload {
  vehicleId: string;
  type: VehicleLog['type'];
  driverName: string;
  odometerKm: number;
  fuelType?: VehicleLog['fuelType'];
  liters?: number;
  cost: number;
  serviceCategory?: string;
  workshop?: string;
  nextServiceKm?: number;
  nextServiceDate?: string;
  nextVehicleStatus?: VehicleItem['status'];
  checkResult?: VehicleLog['checkResult'];
  checklistItems?: VehicleChecklistItem[];
  engineCheck?: VehicleEngineCheck;
  rute?: string;
  note: string;
  photo: string;
  lat?: number | null;
  lng?: number | null;
  alamat?: string;
}

interface KendaraanViewProps {
  vehicles: VehicleItem[];
  vehicleLogs: VehicleLog[];
  activityLogs: AuditLog[];
  defaultDriverName?: string;
  isAdmin?: boolean;
  readOnly: boolean;
  onSaveVehicle: (payload: VehicleSavePayload) => void;
  onDeleteVehicle: (id: string) => void;
  onAddLog: (payload: VehicleLogPayload) => void;
  onOpenPhoto: (src: string, title: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

type KendaraanTab = 'bbm' | 'perawatan' | 'cek' | 'armada';

const SERVICE_CATEGORIES = [
  'Ganti Oli Mesin & Filter',
  'Servis Berkala / Tune Up',
  'Ban / Velg / Balancing',
  'Rem, Kopling & Kaki-Kaki',
  'Radiator & Sistem Pendingin',
  'Aki & Kelistrikan',
  'KIR / Pajak & Surat',
  'Cuci & Kebersihan Unit',
  'Perbaikan Lainnya',
];

interface ChecklistTemplateDef {
  id: string;
  category: string;
  label: string;
}

const CAR_CHECKLIST_TEMPLATE: ChecklistTemplateDef[] = [
  { id: 'oli-mesin', category: 'Cairan & Ruang Mesin', label: 'Level & Kebersihan Oli Mesin (Dipstick)' },
  { id: 'radiator', category: 'Cairan & Ruang Mesin', label: 'Air Radiator / Coolant & Selang Pendingin' },
  { id: 'minyak-rem', category: 'Cairan & Ruang Mesin', label: 'Minyak Rem, Kopling & Power Steering' },
  { id: 'aki-belt', category: 'Cairan & Ruang Mesin', label: 'Aki / Terminal Baterai & Tali Kipas (V-Belt)' },
  { id: 'rem-utama', category: 'Rem, Ban & Kaki-Kaki', label: 'Fungsi Rem Utama & Rem Tangan (Handbrake)' },
  { id: 'ban-serep', category: 'Rem, Ban & Kaki-Kaki', label: 'Tekanan Angin, Alur Ban, Baut Roda & Ban Serep' },
  { id: 'lampu-mobil', category: 'Lampu & Kelistrikan', label: 'Lampu Utama, Rem, Sein, Hazard & Mundur' },
  { id: 'wiper-spion', category: 'Lampu & Kelistrikan', label: 'Wiper, Air Wiper, Klakson & Spion Kiri/Kanan' },
  { id: 'surat-mobil', category: 'Surat & Perlengkapan Darurat', label: 'STNK, Buku KIR & SIM Driver Aktif' },
  { id: 'darurat-bak', category: 'Surat & Perlengkapan Darurat', label: 'Dongkrak, Kunci Roda, Segitiga, APAR & Kunci Bak/Box' },
];

const MOTOR_CHECKLIST_TEMPLATE: ChecklistTemplateDef[] = [
  { id: 'oli-motor', category: 'Mesin & Penggerak', label: 'Oli Mesin & Tidak Ada Rembesan Blok Mesin' },
  { id: 'radiator-motor', category: 'Mesin & Penggerak', label: 'Air Radiator / Pendingin (Jika Berpendingin Cair)' },
  { id: 'rantai-cvt', category: 'Mesin & Penggerak', label: 'Ketegangan Rantai & Gir / Gardan Roda 3 / CVT' },
  { id: 'rem-motor', category: 'Rem & Ban', label: 'Kampas & Fungsi Rem Depan, Belakang & Rem Parkir' },
  { id: 'ban-motor', category: 'Rem & Ban', label: 'Tekanan Angin & Kondisi Alur Ban Depan/Belakang' },
  { id: 'lampu-motor', category: 'Kelistrikan & Bodi', label: 'Lampu Depan, Rem, Sein, Klakson & Spion' },
  { id: 'bak-motor', category: 'Surat & Muatan', label: 'Bak/Box Pengangkut, Terpal Pengikat & Pintu Bak' },
  { id: 'surat-motor', category: 'Surat & Muatan', label: 'STNK & SIM Driver Aktif' },
];

function buildChecklistForVehicle(vehicle?: VehicleItem | null): VehicleChecklistItem[] {
  const isMotor = vehicle?.jenis === 'Motor Operasional';
  const tpl = isMotor ? MOTOR_CHECKLIST_TEMPLATE : CAR_CHECKLIST_TEMPLATE;
  return tpl.map((item) => ({
    id: item.id,
    category: item.category,
    label: item.label,
    status: 'Baik',
    note: '',
  }));
}

function formatTimerMMSS(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const KendaraanView: React.FC<KendaraanViewProps> = ({
  vehicles,
  vehicleLogs,
  activityLogs,
  defaultDriverName = '',
  isAdmin = false,
  readOnly,
  onSaveVehicle,
  onDeleteVehicle,
  onAddLog,
  onOpenPhoto,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<KendaraanTab>('bbm');
  const [vehicleFilter, setVehicleFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  // Detail Log Modal (Servis / Cek Kendaraan)
  const [detailLog, setDetailLog] = useState<VehicleLog | null>(null);

  // BBM form state
  const [bbmVehicleId, setBbmVehicleId] = useState<string>(() => vehicles[0]?.id || '');
  const [bbmDriver, setBbmDriver] = useState(defaultDriverName);
  const [bbmOdometer, setBbmOdometer] = useState<string>('');
  const [bbmFuelType, setBbmFuelType] =
    useState<NonNullable<VehicleLog['fuelType']>>('Solar / Bio Solar');
  const [bbmLiters, setBbmLiters] = useState<string>('');
  const [bbmCost, setBbmCost] = useState<string>('');
  const [bbmSpbu, setBbmSpbu] = useState('');
  const [bbmRute, setBbmRute] = useState('');
  const [bbmNote, setBbmNote] = useState('');
  const [bbmPhoto, setBbmPhoto] = useState('');
  const [bbmMeta, setBbmMeta] = useState<{ lat: number | null; lng: number | null; alamat: string }>({
    lat: null,
    lng: null,
    alamat: '',
  });

  // Perawatan / Riwayat Servis & Operasional form state
  const [srvVehicleId, setSrvVehicleId] = useState<string>(() => vehicles[0]?.id || '');
  const [srvLogType, setSrvLogType] = useState<'Perawatan' | 'Operasional'>('Perawatan');
  const [srvDriver, setSrvDriver] = useState(defaultDriverName);
  const [srvOdometer, setSrvOdometer] = useState<string>('');
  const [srvCategory, setSrvCategory] = useState(SERVICE_CATEGORIES[0]);
  const [srvWorkshop, setSrvWorkshop] = useState('');
  const [srvCost, setSrvCost] = useState<string>('');
  const [srvNextKm, setSrvNextKm] = useState<string>('');
  const [srvNextDate, setSrvNextDate] = useState<string>('');
  const [srvNextStatus, setSrvNextStatus] = useState<VehicleItem['status']>('Siap Operasional');
  const [srvRute, setSrvRute] = useState('');
  const [srvNote, setSrvNote] = useState('');
  const [srvPhoto, setSrvPhoto] = useState('');
  const [srvMeta, setSrvMeta] = useState<{ lat: number | null; lng: number | null; alamat: string }>({
    lat: null,
    lng: null,
    alamat: '',
  });

  // Cek Kendaraan & Uji Menghidupkan Mesin form state
  const [cekVehicleId, setCekVehicleId] = useState<string>(() => vehicles[0]?.id || '');
  const [cekDriver, setCekDriver] = useState(defaultDriverName);
  const [cekOdometer, setCekOdometer] = useState<string>('');
  const [cekChecklist, setCekChecklist] = useState<VehicleChecklistItem[]>(() =>
    buildChecklistForVehicle(vehicles[0])
  );
  const [engineRunning, setEngineRunning] = useState(false);
  const [engineStarted, setEngineStarted] = useState(false);
  const [engineSeconds, setEngineSeconds] = useState(0);
  const [starterCondition, setStarterCondition] =
    useState<VehicleEngineCheck['starterCondition']>('Normal');
  const [idleSound, setIdleSound] =
    useState<VehicleEngineCheck['idleSound']>('Halus & Stabil');
  const [dashboardWarning, setDashboardWarning] =
    useState<VehicleEngineCheck['dashboardWarning']>('Normal (Semua Mati)');
  const [exhaustSmoke, setExhaustSmoke] =
    useState<VehicleEngineCheck['exhaustSmoke']>('Normal / Bening');
  const [underbodyLeak, setUnderbodyLeak] =
    useState<VehicleEngineCheck['underbodyLeak']>('Tidak Ada');
  const [acCooling, setAcCooling] =
    useState<NonNullable<VehicleEngineCheck['acCooling']>>('Normal');
  const [cekNote, setCekNote] = useState('');
  const [cekPhoto, setCekPhoto] = useState('');
  const [cekMeta, setCekMeta] = useState<{ lat: number | null; lng: number | null; alamat: string }>({
    lat: null,
    lng: null,
    alamat: '',
  });

  // Add / Edit Armada Modal
  const [showVehicleForm, setShowVehicleForm] = useState(false);
  const [editVehicle, setEditVehicle] = useState<VehicleItem | null>(null);
  const [vNama, setVNama] = useState('');
  const [vNopol, setVNopol] = useState('');
  const [vJenis, setVJenis] = useState<VehicleItem['jenis']>('Mobil Box / Pick Up');
  const [vDriver, setVDriver] = useState(defaultDriverName);
  const [vOdometer, setVOdometer] = useState('0');
  const [vTangki, setVTangki] = useState('45');
  const [vStatus, setVStatus] = useState<VehicleItem['status']>('Siap Operasional');
  const [vNextKm, setVNextKm] = useState('');
  const [vNextDate, setVNextDate] = useState('');
  const [vStnk, setVStnk] = useState('');
  const [vCatatan, setVCatatan] = useState('');
  const [vFoto, setVFoto] = useState('');

  // Engine warm-up stopwatch timer
  useEffect(() => {
    if (!engineRunning) return;
    const timer = window.setInterval(() => {
      setEngineSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [engineRunning]);

  const selectedBbmVehicle = useMemo(
    () => vehicles.find((v) => v.id === bbmVehicleId) || vehicles[0] || null,
    [vehicles, bbmVehicleId]
  );
  const selectedSrvVehicle = useMemo(
    () => vehicles.find((v) => v.id === srvVehicleId) || vehicles[0] || null,
    [vehicles, srvVehicleId]
  );
  const selectedCekVehicle = useMemo(
    () => vehicles.find((v) => v.id === cekVehicleId) || vehicles[0] || null,
    [vehicles, cekVehicleId]
  );

  // Sync checklist template when vehicle type switches
  const handleSelectCekVehicle = (nextId: string) => {
    setCekVehicleId(nextId);
    const nextVehicle = vehicles.find((v) => v.id === nextId) || null;
    setCekChecklist(buildChecklistForVehicle(nextVehicle));
    if (nextVehicle?.jenis === 'Motor Operasional') {
      setAcCooling('Tidak Ada AC');
    } else {
      setAcCooling('Normal');
    }
  };

  // Real-time efficiency preview for BBM form
  const bbmPreview = useMemo(() => {
    if (!selectedBbmVehicle) return null;
    const prevKm = safeNum(selectedBbmVehicle.odometerKm, 0);
    const nextKm = safeNum(bbmOdometer, 0);
    const liters = safeNum(bbmLiters, 0);
    const cost = safeNum(bbmCost, 0);
    const distance = nextKm > prevKm ? nextKm - prevKm : 0;
    const kmPerL = distance > 0 && liters > 0 ? distance / liters : 0;
    const pricePerL = liters > 0 && cost > 0 ? cost / liters : 0;
    return { prevKm, distance, kmPerL, pricePerL };
  }, [selectedBbmVehicle, bbmOdometer, bbmLiters, bbmCost]);

  // Real-time evaluation of checklist + engine test
  const cekEvaluation = useMemo(() => {
    const baikCount = cekChecklist.filter((i) => i.status === 'Baik').length;
    const perhatianCount = cekChecklist.filter((i) => i.status === 'Perhatian').length;
    const rusakCount = cekChecklist.filter((i) => i.status === 'Rusak').length;

    const engineSevereIssue =
      starterCondition === 'Bermasalah' ||
      idleSound === 'Bunyi Tidak Wajar' ||
      dashboardWarning === 'Ada Indikator Menyala' ||
      exhaustSmoke === 'Putih Tebal' ||
      underbodyLeak === 'Ada Rembesan';
    const engineMinorIssue =
      starterCondition === 'Agak Berat' ||
      idleSound === 'Bergetar / Kasar' ||
      exhaustSmoke === 'Hitam Pekat' ||
      acCooling === 'Kurang Dingin';

    let result: NonNullable<VehicleLog['checkResult']> = 'Layak Jalan';
    let nextStatus: VehicleItem['status'] = 'Siap Operasional';
    if (rusakCount > 0 || engineSevereIssue) {
      result = 'Tidak Layak / Perlu Servis';
      nextStatus = 'Servis / Perawatan';
    } else if (perhatianCount > 0 || engineMinorIssue) {
      result = 'Layak dengan Catatan';
      nextStatus = 'Siap Operasional';
    }

    return {
      total: cekChecklist.length,
      baikCount,
      perhatianCount,
      rusakCount,
      result,
      nextStatus,
    };
  }, [
    cekChecklist,
    starterCondition,
    idleSound,
    dashboardWarning,
    exhaustSmoke,
    underbodyLeak,
    acCooling,
  ]);

  // Grouped checklist categories for UI
  const groupedChecklist = useMemo(() => {
    const groups: { category: string; items: VehicleChecklistItem[] }[] = [];
    for (const item of cekChecklist) {
      const existing = groups.find((g) => g.category === item.category);
      if (existing) {
        existing.items.push(item);
      } else {
        groups.push({ category: item.category, items: [item] });
      }
    }
    return groups;
  }, [cekChecklist]);

  // Per-vehicle service summary map
  const serviceSummaryByVehicle = useMemo(() => {
    const map = new Map<
      string,
      { lastLog: VehicleLog | null; count: number; totalCost: number }
    >();
    for (const v of vehicles) {
      const logs = vehicleLogs.filter((l) => l.vehicleId === v.id && l.type === 'Perawatan');
      const totalCost = logs.reduce((s, l) => s + safeNum(l.cost, 0), 0);
      map.set(v.id, {
        lastLog: logs[0] || null,
        count: logs.length,
        totalCost,
      });
    }
    return map;
  }, [vehicles, vehicleLogs]);

  // Fleet & Logs KPIs
  const stats = useMemo(() => {
    const siapCount = vehicles.filter((v) => v.status === 'Siap Operasional').length;
    const servisCount = vehicles.filter(
      (v) => v.status === 'Servis / Perawatan' || v.status === 'Rusak'
    ).length;
    const dueServiceCount = vehicles.filter((v) => {
      const kmDue =
        typeof v.servisBerikutnyaKm === 'number' &&
        v.servisBerikutnyaKm > 0 &&
        v.odometerKm >= v.servisBerikutnyaKm;
      const todayKey = getWibDateKey();
      const dateDue =
        Boolean(v.servisBerikutnyaTgl) &&
        v.servisBerikutnyaTgl! <= todayKey;
      return kmDue || dateDue;
    }).length;

    const bbmLogs = vehicleLogs.filter((l) => l.type === 'BBM');
    const totalLiters = bbmLogs.reduce((s, l) => s + safeNum(l.liters, 0), 0);
    const totalBbmCost = bbmLogs.reduce((s, l) => s + safeNum(l.cost, 0), 0);
    const effList = bbmLogs
      .map((l) => safeNum(l.efficiencyKmPerLiter, 0))
      .filter((n) => n > 0 && n < 100);
    const avgEff = effList.length > 0 ? effList.reduce((a, b) => a + b, 0) / effList.length : 0;

    const maintLogs = vehicleLogs.filter((l) => l.type === 'Perawatan');
    const totalMaintCost = maintLogs.reduce((s, l) => s + safeNum(l.cost, 0), 0);
    const cekLogs = vehicleLogs.filter((l) => l.type === 'Cek Kendaraan');
    const todayKey = getWibDateKey();
    const checkedTodayCount = new Set(
      cekLogs.filter((l) => (l.date || '').slice(0, 10) === todayKey).map((l) => l.vehicleId)
    ).size;

    return {
      totalUnits: vehicles.length,
      siapCount,
      servisCount,
      dueServiceCount,
      totalLiters,
      totalBbmCost,
      avgEff,
      totalMaintCost,
      maintCount: maintLogs.length,
      cekCount: cekLogs.length,
      checkedTodayCount,
    };
  }, [vehicles, vehicleLogs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vehicleLogs.filter((l) => {
      if (subTab === 'bbm' && l.type !== 'BBM') return false;
      if (subTab === 'perawatan' && l.type !== 'Perawatan' && l.type !== 'Operasional') return false;
      if (subTab === 'cek' && l.type !== 'Cek Kendaraan') return false;
      if (vehicleFilter !== 'ALL' && l.vehicleId !== vehicleFilter) return false;
      if (!q) return true;
      return (
        l.vehicleName.toLowerCase().includes(q) ||
        l.nopol.toLowerCase().includes(q) ||
        l.driverName.toLowerCase().includes(q) ||
        (l.serviceCategory || '').toLowerCase().includes(q) ||
        (l.workshop || '').toLowerCase().includes(q) ||
        (l.checkResult || '').toLowerCase().includes(q) ||
        (l.rute || '').toLowerCase().includes(q) ||
        l.note.toLowerCase().includes(q)
      );
    });
  }, [vehicleLogs, subTab, vehicleFilter, search]);

  const openAddVehicle = () => {
    setEditVehicle(null);
    setVNama('');
    setVNopol('');
    setVJenis('Mobil Box / Pick Up');
    setVDriver(defaultDriverName);
    setVOdometer('0');
    setVTangki('45');
    setVStatus('Siap Operasional');
    setVNextKm('');
    setVNextDate('');
    setVStnk('');
    setVCatatan('');
    setVFoto('');
    setShowVehicleForm(true);
  };

  const openEditVehicle = (v: VehicleItem) => {
    setEditVehicle(v);
    setVNama(v.nama);
    setVNopol(v.nopol);
    setVJenis(v.jenis);
    setVDriver(v.driverUtama);
    setVOdometer(String(v.odometerKm));
    setVTangki(v.kapasitasTangkiLiter ? String(v.kapasitasTangkiLiter) : '');
    setVStatus(v.status);
    setVNextKm(v.servisBerikutnyaKm ? String(v.servisBerikutnyaKm) : '');
    setVNextDate(v.servisBerikutnyaTgl || '');
    setVStnk(v.masaStnk || '');
    setVCatatan(v.catatan);
    setVFoto(v.foto);
    setShowVehicleForm(true);
  };

  const handleSubmitBbm = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    if (!selectedBbmVehicle) {
      onNotify('Tambahkan data kendaraan armada terlebih dahulu.', 'warning');
      return;
    }
    const odo = safeNum(bbmOdometer, 0);
    const liters = safeNum(bbmLiters, 0);
    const cost = safeNum(bbmCost, 0);
    if (odo <= 0 || liters <= 0 || cost <= 0) {
      onNotify('Odometer (KM), jumlah liter, dan biaya BBM wajib lebih dari 0.', 'error');
      return;
    }
    if (odo < selectedBbmVehicle.odometerKm) {
      onNotify(
        `Odometer baru (${odo.toLocaleString('id-ID')} km) tidak boleh lebih kecil dari KM terakhir (${selectedBbmVehicle.odometerKm.toLocaleString('id-ID')} km).`,
        'warning'
      );
      return;
    }

    onAddLog({
      vehicleId: selectedBbmVehicle.id,
      type: 'BBM',
      driverName: bbmDriver.trim() || defaultDriverName || 'Driver',
      odometerKm: odo,
      fuelType: bbmFuelType,
      liters,
      cost,
      workshop: bbmSpbu.trim(),
      rute: bbmRute.trim(),
      note: bbmNote.trim() || `Isi ${bbmFuelType} ${liters} L`,
      photo: bbmPhoto,
      lat: bbmMeta.lat,
      lng: bbmMeta.lng,
      alamat: bbmMeta.alamat,
    });

    setBbmOdometer('');
    setBbmLiters('');
    setBbmCost('');
    setBbmSpbu('');
    setBbmRute('');
    setBbmNote('');
    setBbmPhoto('');
    setBbmMeta({ lat: null, lng: null, alamat: '' });
  };

  const handleSubmitService = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    if (!selectedSrvVehicle) {
      onNotify('Tambahkan data kendaraan armada terlebih dahulu.', 'warning');
      return;
    }
    const odo = safeNum(srvOdometer, selectedSrvVehicle.odometerKm);
    const cost = Math.max(0, safeNum(srvCost, 0));
    if (odo < selectedSrvVehicle.odometerKm) {
      onNotify(
        `Odometer baru (${odo.toLocaleString('id-ID')} km) tidak boleh lebih kecil dari KM terakhir (${selectedSrvVehicle.odometerKm.toLocaleString('id-ID')} km).`,
        'warning'
      );
      return;
    }

    onAddLog({
      vehicleId: selectedSrvVehicle.id,
      type: srvLogType,
      driverName: srvDriver.trim() || defaultDriverName || 'Driver',
      odometerKm: odo,
      cost,
      serviceCategory: srvLogType === 'Perawatan' ? srvCategory : 'Perjalanan / Pengiriman',
      workshop: srvWorkshop.trim(),
      nextServiceKm: safeNum(srvNextKm, 0) > 0 ? safeNum(srvNextKm, 0) : undefined,
      nextServiceDate: srvNextDate || undefined,
      nextVehicleStatus: srvNextStatus,
      rute: srvRute.trim(),
      note:
        srvNote.trim() ||
        (srvLogType === 'Perawatan'
          ? `${srvCategory}${srvWorkshop.trim() ? ` di ${srvWorkshop.trim()}` : ''}`
          : `Pengantaran ${srvRute.trim() || 'operasional'}`),
      photo: srvPhoto,
      lat: srvMeta.lat,
      lng: srvMeta.lng,
      alamat: srvMeta.alamat,
    });

    setSrvOdometer('');
    setSrvCost('');
    setSrvWorkshop('');
    setSrvNextKm('');
    setSrvNextDate('');
    setSrvRute('');
    setSrvNote('');
    setSrvPhoto('');
    setSrvMeta({ lat: null, lng: null, alamat: '' });
  };

  const handleToggleEngineTest = () => {
    if (readOnly) return;
    if (!engineRunning) {
      setEngineRunning(true);
      setEngineStarted(true);
      onNotify('Uji mesin dimulai — pantau suara langsam, indikator dashboard & kebocoran.', 'info');
    } else {
      setEngineRunning(false);
    }
  };

  const handleUpdateChecklistStatus = (itemId: string, status: VehicleChecklistStatus) => {
    setCekChecklist((prev) =>
      prev.map((item) => (item.id === itemId ? { ...item, status } : item))
    );
  };

  const handleUpdateChecklistNote = (itemId: string, note: string) => {
    setCekChecklist((prev) =>
      prev.map((item) => (item.id === itemId ? { ...item, note } : item))
    );
  };

  const handleMarkAllChecklistGood = () => {
    setCekChecklist((prev) => prev.map((item) => ({ ...item, status: 'Baik', note: '' })));
  };

  const handleSubmitInspection = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    if (!selectedCekVehicle) {
      onNotify('Tambahkan data kendaraan armada terlebih dahulu.', 'warning');
      return;
    }
    if (!engineStarted) {
      onNotify(
        'Harap hidupkan mesin & centang uji mesin terlebih dahulu sebelum menyimpan cek kendaraan.',
        'warning'
      );
      return;
    }

    const odo = safeNum(cekOdometer, selectedCekVehicle.odometerKm);
    if (odo < selectedCekVehicle.odometerKm) {
      onNotify(
        `Odometer baru (${odo.toLocaleString('id-ID')} km) tidak boleh lebih kecil dari KM terakhir (${selectedCekVehicle.odometerKm.toLocaleString('id-ID')} km).`,
        'warning'
      );
      return;
    }

    const flagged = cekChecklist.filter((i) => i.status !== 'Baik');
    const summaryText =
      cekNote.trim() ||
      (flagged.length > 0
        ? `Temuan: ${flagged.map((f) => `${f.label} (${f.status}${f.note ? `: ${f.note}` : ''})`).join('; ')}`
        : `Semua ${cekChecklist.length} item baik · Mesin dihidupkan ${formatTimerMMSS(engineSeconds)} (${idleSound})`);

    onAddLog({
      vehicleId: selectedCekVehicle.id,
      type: 'Cek Kendaraan',
      driverName: cekDriver.trim() || defaultDriverName || 'Driver',
      odometerKm: odo,
      cost: 0,
      checkResult: cekEvaluation.result,
      nextVehicleStatus: cekEvaluation.nextStatus,
      checklistItems: cekChecklist.map((i) => ({ ...i })),
      engineCheck: {
        engineStarted: true,
        warmUpSeconds: engineSeconds,
        starterCondition,
        idleSound,
        dashboardWarning,
        exhaustSmoke,
        underbodyLeak,
        acCooling:
          selectedCekVehicle.jenis === 'Motor Operasional' ? 'Tidak Ada AC' : acCooling,
      },
      note: summaryText,
      photo: cekPhoto,
      lat: cekMeta.lat,
      lng: cekMeta.lng,
      alamat: cekMeta.alamat,
    });

    // Reset inspection form cleanly
    setEngineRunning(false);
    setEngineStarted(false);
    setEngineSeconds(0);
    setStarterCondition('Normal');
    setIdleSound('Halus & Stabil');
    setDashboardWarning('Normal (Semua Mati)');
    setExhaustSmoke('Normal / Bening');
    setUnderbodyLeak('Tidak Ada');
    setAcCooling(selectedCekVehicle.jenis === 'Motor Operasional' ? 'Tidak Ada AC' : 'Normal');
    setCekChecklist(buildChecklistForVehicle(selectedCekVehicle));
    setCekOdometer('');
    setCekNote('');
    setCekPhoto('');
    setCekMeta({ lat: null, lng: null, alamat: '' });
  };

  return (
    <div className="space-y-4">
      {/* KPI Header */}
      <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Kendaraan, Riwayat Servis, Cek Unit &amp; Konsumsi BBM
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Pantau armada, pengisian BBM (km/L), riwayat servis berkala, serta checklist pra-jalan &amp; uji hidupkan mesin.
            </p>
          </div>
          {!readOnly && (
            <button
              type="button"
              onClick={openAddVehicle}
              className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl bg-red-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Armada
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
          <div className="px-4 py-3 sm:px-5">
            <p className="text-xs font-medium text-slate-500">Armada Aktif</p>
            <p className="mt-1 text-lg font-extrabold text-slate-900 tabular-nums">
              {stats.siapCount} / {stats.totalUnits} unit
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
              {stats.dueServiceCount > 0
                ? `${stats.dueServiceCount} jatuh tempo servis`
                : stats.servisCount > 0
                  ? `${stats.servisCount} sedang perawatan`
                  : 'Semua unit siap jalan'}
            </p>
          </div>
          <div className="px-4 py-3 sm:px-5">
            <p className="text-xs font-medium text-slate-500">Konsumsi BBM</p>
            <p className="mt-1 text-lg font-extrabold text-emerald-700 tabular-nums">
              {stats.totalLiters.toLocaleString('id-ID', { maximumFractionDigits: 1 })} L
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
              {formatRp(stats.totalBbmCost)} · {stats.avgEff > 0 ? `${stats.avgEff.toFixed(1)} km/L` : '-'}
            </p>
          </div>
          <div className="px-4 py-3 sm:px-5">
            <p className="text-xs font-medium text-slate-500">Riwayat Servis</p>
            <p className="mt-1 text-lg font-extrabold text-amber-700 tabular-nums">
              {formatRp(stats.totalMaintCost)}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
              {stats.maintCount} catatan servis tercatat
            </p>
          </div>
          <div className="px-4 py-3 sm:px-5">
            <p className="text-xs font-medium text-slate-500">Cek Unit &amp; Mesin</p>
            <p className="mt-1 text-lg font-extrabold text-blue-700 tabular-nums">
              {stats.checkedTodayCount} / {stats.totalUnits} hari ini
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
              Total {stats.cekCount} inspeksi unit
            </p>
          </div>
        </div>
      </section>

      {/* Sub-navigation Tabs */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1 overflow-x-auto">
          {(
            [
              { id: 'bbm', label: 'Konsumsi BBM', icon: Fuel },
              { id: 'perawatan', label: `Riwayat Servis (${stats.maintCount})`, icon: Wrench },
              { id: 'cek', label: `Cek Kendaraan & Mesin (${stats.cekCount})`, icon: ClipboardCheck },
              { id: 'armada', label: `Daftar Armada (${vehicles.length})`, icon: Truck },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {subTab !== 'armada' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari log, driver, bengkel, hasil cek..."
                className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs text-slate-900 focus:bg-white"
              />
            </div>
            <select
              value={vehicleFilter}
              onChange={(e) => setVehicleFilter(e.target.value)}
              className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 focus:bg-white"
            >
              <option value="ALL">Semua Armada</option>
              {vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.kode} · {v.nopol}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* TAB 1: KONSUMSI BBM */}
      {subTab === 'bbm' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <form
            onSubmit={handleSubmitBbm}
            className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3.5"
          >
            <div>
              <h4 className="text-sm font-bold text-slate-900">Catat Pengisian Bahan Bakar (BBM)</h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Masukkan odometer terkini untuk memantau konsumsi km/liter dan foto nota SPBU.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kendaraan *</label>
                <select
                  value={selectedBbmVehicle?.id || ''}
                  onChange={(e) => setBbmVehicleId(e.target.value)}
                  disabled={readOnly || vehicles.length === 0}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                >
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.nopol} — {v.nama}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Driver *</label>
                <input
                  type="text"
                  required
                  value={bbmDriver}
                  disabled={readOnly}
                  onChange={(e) => setBbmDriver(e.target.value)}
                  placeholder="Nama driver"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Odometer Sekarang (KM) *
                </label>
                <input
                  type="number"
                  required
                  min={selectedBbmVehicle?.odometerKm || 0}
                  value={bbmOdometer}
                  disabled={readOnly}
                  onChange={(e) => setBbmOdometer(e.target.value)}
                  placeholder={
                    selectedBbmVehicle
                      ? `Min. ${selectedBbmVehicle.odometerKm}`
                      : 'Contoh: 42400'
                  }
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis BBM *</label>
                <select
                  value={bbmFuelType}
                  disabled={readOnly}
                  onChange={(e) =>
                    setBbmFuelType(e.target.value as NonNullable<VehicleLog['fuelType']>)
                  }
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                >
                  <option value="Solar / Bio Solar">Solar / Bio Solar</option>
                  <option value="Dexlite">Dexlite</option>
                  <option value="Pertamina Dex">Pertamina Dex</option>
                  <option value="Pertalite">Pertalite</option>
                  <option value="Pertamax">Pertamax</option>
                  <option value="Lainnya">Lainnya</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Jumlah (Liter) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.1"
                  required
                  value={bbmLiters}
                  disabled={readOnly}
                  onChange={(e) => setBbmLiters(e.target.value)}
                  placeholder="20"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Total Biaya (Rp) *</label>
                <input
                  type="number"
                  min="1000"
                  required
                  value={bbmCost}
                  disabled={readOnly}
                  onChange={(e) => setBbmCost(e.target.value)}
                  placeholder="136000"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                />
              </div>
            </div>

            {bbmPreview && (
              <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 tabular-nums">
                <span>
                  KM Terakhir:{' '}
                  <strong className="text-slate-900">{bbmPreview.prevKm.toLocaleString('id-ID')} km</strong>
                </span>
                {bbmPreview.distance > 0 && (
                  <span>
                    Tempuh:{' '}
                    <strong className="text-slate-900">+{bbmPreview.distance.toLocaleString('id-ID')} km</strong>
                    {bbmPreview.kmPerL > 0 ? ` · ${bbmPreview.kmPerL.toFixed(1)} km/L` : ''}
                  </span>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={bbmSpbu}
                disabled={readOnly}
                onChange={(e) => setBbmSpbu(e.target.value)}
                placeholder="Nama SPBU / Lokasi"
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
              />
              <input
                type="text"
                value={bbmRute}
                disabled={readOnly}
                onChange={(e) => setBbmRute(e.target.value)}
                placeholder="Rute / Keperluan pengiriman"
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
              />
            </div>

            <input
              type="text"
              value={bbmNote}
              disabled={readOnly}
              onChange={(e) => setBbmNote(e.target.value)}
              placeholder="Catatan tambahan (opsional)"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            />

            <div>
              <p className="text-xs font-semibold text-slate-700 mb-1.5">
                Foto Nota SPBU / Odometer (Kamera GPS)
              </p>
              <LiveGpsCamera
                value={bbmPhoto}
                onCapture={(res: WatermarkedCaptureResult) => {
                  setBbmPhoto(res.photo);
                  setBbmMeta({ lat: res.lat, lng: res.lng, alamat: res.alamat });
                }}
                noteText={`BBM ${selectedBbmVehicle?.nopol || ''} · ${bbmOdometer || selectedBbmVehicle?.odometerKm || 0} km · ${bbmLiters || 0}L`}
                badgeText="Nota BBM GPS"
                filePrefix={`bbm_${selectedBbmVehicle?.kode || 'knd'}`}
                compact
                readOnly={readOnly}
                onNotify={onNotify}
              />
            </div>

            <button
              type="submit"
              disabled={readOnly || !selectedBbmVehicle}
              className="w-full min-h-[44px] rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-45"
            >
              Simpan Pengisian BBM
            </button>
          </form>

          {/* BBM Logs Table */}
          <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900">Riwayat Konsumsi Bahan Bakar</h4>
              <span className="text-xs text-slate-500 tabular-nums">{filteredLogs.length} catatan</span>
            </div>

            {filteredLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Belum ada catatan pengisian BBM yang sesuai filter.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredLogs.map((l) => (
                  <div key={l.id} className="px-4 py-3.5 sm:px-5 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      {l.photo ? (
                        <button
                          type="button"
                          onClick={() => onOpenPhoto(l.photo, `BBM_${l.nopol}_${l.id}`)}
                          className="w-12 h-12 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-slate-100 hover:opacity-90"
                        >
                          <img src={l.photo} alt={l.vehicleName} className="w-full h-full object-cover" />
                        </button>
                      ) : l.driveUrl && isSafeHttpUrl(l.driveUrl) ? (
                        <a
                          href={l.driveUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-12 h-12 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 text-[10px] font-bold flex items-center justify-center shrink-0"
                        >
                          Drive
                        </a>
                      ) : (
                        <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center shrink-0">
                          <Fuel className="w-5 h-5" />
                        </div>
                      )}

                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-bold text-slate-900 truncate">
                          {l.vehicleName} · <span className="font-mono text-slate-600">{l.nopol}</span>
                        </p>
                        <p className="text-xs text-slate-700 tabular-nums">
                          {l.fuelType || 'BBM'} · <strong>{safeNum(l.liters, 0)} L</strong> · Odo{' '}
                          {l.odometerKm.toLocaleString('id-ID')} km
                          {typeof l.efficiencyKmPerLiter === 'number' && l.efficiencyKmPerLiter > 0
                            ? ` · ${l.efficiencyKmPerLiter.toFixed(1)} km/L`
                            : ''}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {formatDateTimeID(l.date)} · {l.driverName}
                          {l.workshop ? ` · ${l.workshop}` : ''}
                          {l.rute ? ` · ${l.rute}` : ''}
                        </p>
                        {l.note && <p className="text-[11px] text-slate-600">{l.note}</p>}
                      </div>
                    </div>

                    <div className="text-right shrink-0 tabular-nums">
                      <p className="text-sm font-bold text-emerald-700">{formatRp(l.cost)}</p>
                      <p className="text-[11px] text-slate-400">
                        {l.syncStatus === 'synced' ? 'Tersinkron' : 'Pending'}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: RIWAYAT SERVIS & OPERASIONAL */}
      {subTab === 'perawatan' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <form
            onSubmit={handleSubmitService}
            className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3.5"
          >
            <div>
              <h4 className="text-sm font-bold text-slate-900">Catat Servis / Perawatan &amp; Rute</h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Rekam ganti oli, servis bengkel, penggantian sparepart, jadwal servis berikutnya, atau log perjalanan armada.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100">
              {(['Perawatan', 'Operasional'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setSrvLogType(t)}
                  className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                    srvLogType === t
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t === 'Perawatan' ? 'Servis / Perawatan' : 'Perjalanan / Kirim'}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kendaraan *</label>
                <select
                  value={selectedSrvVehicle?.id || ''}
                  onChange={(e) => setSrvVehicleId(e.target.value)}
                  disabled={readOnly || vehicles.length === 0}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                >
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.nopol} — {v.nama}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Driver / PIC *</label>
                <input
                  type="text"
                  required
                  value={srvDriver}
                  disabled={readOnly}
                  onChange={(e) => setSrvDriver(e.target.value)}
                  placeholder="Nama driver / penanggung jawab"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Odometer (KM) *
                </label>
                <input
                  type="number"
                  required
                  min={selectedSrvVehicle?.odometerKm || 0}
                  value={srvOdometer}
                  disabled={readOnly}
                  onChange={(e) => setSrvOdometer(e.target.value)}
                  placeholder={
                    selectedSrvVehicle ? String(selectedSrvVehicle.odometerKm) : '42150'
                  }
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Status Armada Setelahnya
                </label>
                <select
                  value={srvNextStatus}
                  disabled={readOnly}
                  onChange={(e) => setSrvNextStatus(e.target.value as VehicleItem['status'])}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                >
                  <option value="Siap Operasional">Siap Operasional</option>
                  <option value="Dalam Perjalanan">Dalam Perjalanan</option>
                  <option value="Servis / Perawatan">Servis / Perawatan</option>
                  <option value="Rusak">Rusak</option>
                </select>
              </div>
            </div>

            {srvLogType === 'Perawatan' ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Jenis Servis / Perawatan *
                    </label>
                    <select
                      value={srvCategory}
                      disabled={readOnly}
                      onChange={(e) => setSrvCategory(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                    >
                      {SERVICE_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Biaya Servis (Rp)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={srvCost}
                      disabled={readOnly}
                      onChange={(e) => setSrvCost(e.target.value)}
                      placeholder="350000"
                      className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Nama Bengkel</label>
                    <input
                      type="text"
                      value={srvWorkshop}
                      disabled={readOnly}
                      onChange={(e) => setSrvWorkshop(e.target.value)}
                      placeholder="Bengkel tujuan"
                      className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Target Servis (KM)</label>
                    <input
                      type="number"
                      min="0"
                      value={srvNextKm}
                      disabled={readOnly}
                      onChange={(e) => setSrvNextKm(e.target.value)}
                      placeholder="Misal: 47000"
                      className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1">Tgl Servis Berikutnya</label>
                    <input
                      type="date"
                      value={srvNextDate}
                      disabled={readOnly}
                      onChange={(e) => setSrvNextDate(e.target.value)}
                      title="Tanggal servis berikutnya"
                      className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                    />
                  </div>
                </div>
              </>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  value={srvRute}
                  disabled={readOnly}
                  onChange={(e) => setSrvRute(e.target.value)}
                  placeholder="Rute pengiriman / tujuan *"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                />
                <input
                  type="number"
                  min="0"
                  value={srvCost}
                  disabled={readOnly}
                  onChange={(e) => setSrvCost(e.target.value)}
                  placeholder="Biaya tol/parkir/kuli (Rp)"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                />
              </div>
            )}

            <input
              type="text"
              value={srvNote}
              disabled={readOnly}
              onChange={(e) => setSrvNote(e.target.value)}
              placeholder={
                srvLogType === 'Perawatan'
                  ? 'Rincian sparepart yang diganti / hasil pengerjaan bengkel'
                  : 'Muatan barang / hasil pengantaran'
              }
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            />

            <div>
              <p className="text-xs font-semibold text-slate-700 mb-1.5">
                Foto Nota Bengkel / Part Lama &amp; Baru (Kamera GPS)
              </p>
              <LiveGpsCamera
                value={srvPhoto}
                onCapture={(res: WatermarkedCaptureResult) => {
                  setSrvPhoto(res.photo);
                  setSrvMeta({ lat: res.lat, lng: res.lng, alamat: res.alamat });
                }}
                noteText={`${srvLogType} ${selectedSrvVehicle?.nopol || ''} · ${srvOdometer || selectedSrvVehicle?.odometerKm || 0} km`}
                badgeText="Armada GPS Cam"
                filePrefix={`servis_${selectedSrvVehicle?.kode || 'knd'}`}
                compact
                readOnly={readOnly}
                onNotify={onNotify}
              />
            </div>

            <button
              type="submit"
              disabled={readOnly || !selectedSrvVehicle}
              className="w-full min-h-[44px] rounded-xl bg-red-700 px-4 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-45"
            >
              {srvLogType === 'Perawatan' ? 'Simpan Riwayat Servis' : 'Simpan Log Perjalanan'}
            </button>
          </form>

          {/* Right Panel: Per-Vehicle Service Schedule Tracker + Detailed Logs */}
          <div className="lg:col-span-7 space-y-4">
            {vehicles.length > 0 && (
              <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-4 py-3 sm:px-5 border-b border-slate-100 flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-amber-600" />
                    Kartu Jadwal &amp; Riwayat Servis Per Unit
                  </h4>
                  <span className="text-[11px] text-slate-500">{vehicles.length} armada</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
                  {vehicles.map((v) => {
                    const sum = serviceSummaryByVehicle.get(v.id);
                    const kmDue =
                      typeof v.servisBerikutnyaKm === 'number' &&
                      v.servisBerikutnyaKm > 0 &&
                      v.odometerKm >= v.servisBerikutnyaKm;
                    const kmRemaining =
                      typeof v.servisBerikutnyaKm === 'number' && v.servisBerikutnyaKm > 0
                        ? v.servisBerikutnyaKm - v.odometerKm
                        : null;
                    return (
                      <div key={v.id} className="p-3.5 sm:px-5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {v.nama} <span className="font-mono text-slate-500">({v.nopol})</span>
                          </p>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              kmDue
                                ? 'bg-red-50 text-red-700 border border-red-200'
                                : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}
                          >
                            {kmDue ? 'Jatuh Tempo Servis' : `${sum?.count || 0}x Servis`}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600 space-y-0.5 tabular-nums">
                          <p>
                            Odo kini: <strong>{v.odometerKm.toLocaleString('id-ID')} km</strong>
                            {kmRemaining !== null && (
                              <span className={kmRemaining <= 500 ? ' text-amber-700 font-semibold' : ''}>
                                {' '}
                                ·{' '}
                                {kmRemaining > 0
                                  ? `Sisa ${kmRemaining.toLocaleString('id-ID')} km`
                                  : `Lewat ${Math.abs(kmRemaining).toLocaleString('id-ID')} km`}
                              </span>
                            )}
                          </p>
                          <p>
                            Servis terakhir:{' '}
                            {sum?.lastLog
                              ? `${formatDateTimeID(sum.lastLog.date)} (${sum.lastLog.serviceCategory || 'Servis'})`
                              : v.lastServiceDate
                                ? formatDateTimeID(v.lastServiceDate)
                                : 'Belum tercatat'}
                          </p>
                          <p className="text-slate-500">
                            Total biaya servis: <strong className="text-slate-800">{formatRp(sum?.totalCost || 0)}</strong>
                            {v.servisBerikutnyaTgl ? ` · Jadwal: ${v.servisBerikutnyaTgl}` : ''}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-slate-900">
                  Riwayat Servis, Perawatan &amp; Perjalanan
                </h4>
                <span className="text-xs text-slate-500 tabular-nums">{filteredLogs.length} catatan</span>
              </div>

              {filteredLogs.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Belum ada catatan servis atau perjalanan armada yang sesuai filter.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {filteredLogs.map((l) => (
                    <div key={l.id} className="px-4 py-3.5 sm:px-5 flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        {l.photo ? (
                          <button
                            type="button"
                            onClick={() => onOpenPhoto(l.photo, `${l.type}_${l.nopol}`)}
                            className="w-12 h-12 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-slate-100 hover:opacity-90"
                          >
                            <img src={l.photo} alt={l.vehicleName} className="w-full h-full object-cover" />
                          </button>
                        ) : l.driveUrl && isSafeHttpUrl(l.driveUrl) ? (
                          <a
                            href={l.driveUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-12 h-12 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 text-[10px] font-bold flex items-center justify-center shrink-0"
                          >
                            Drive
                          </a>
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                            {l.type === 'Perawatan' ? (
                              <Wrench className="w-5 h-5" />
                            ) : (
                              <Route className="w-5 h-5" />
                            )}
                          </div>
                        )}

                        <div className="min-w-0 space-y-0.5">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {l.serviceCategory || l.type} ·{' '}
                            <span className="font-semibold text-slate-700">
                              {l.vehicleName} ({l.nopol})
                            </span>
                          </p>
                          <p className="text-xs text-slate-600 tabular-nums">
                            Odo {l.odometerKm.toLocaleString('id-ID')} km
                            {l.workshop ? ` · ${l.workshop}` : ''}
                            {l.rute ? ` · Rute: ${l.rute}` : ''}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {formatDateTimeID(l.date)} · {l.driverName}
                            {l.nextServiceKm
                              ? ` · Servis berikut: ${l.nextServiceKm.toLocaleString('id-ID')} km`
                              : ''}
                          </p>
                          {l.note && <p className="text-[11px] text-slate-600">{l.note}</p>}
                        </div>
                      </div>

                      <div className="text-right shrink-0 tabular-nums flex flex-col items-end gap-1">
                        <p className="text-sm font-bold text-slate-900">
                          {l.cost > 0 ? formatRp(l.cost) : 'Rp 0'}
                        </p>
                        <button
                          type="button"
                          onClick={() => setDetailLog(l)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                        >
                          <Eye className="w-3 h-3" />
                          Detail
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: CEK KENDARAAN (CHECKLIST & UJI MENGHIDUPKAN MESIN) */}
      {subTab === 'cek' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <form
            onSubmit={handleSubmitInspection}
            className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Cek Kendaraan Pra-Jalan &amp; Uji Menghidupkan Mesin
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Periksa seluruh komponen sesuai jenis unit, hidupkan mesin untuk memantau langsam &amp; indikator, lalu simpan hasil inspeksi.
                </p>
              </div>
              <button
                type="button"
                disabled={readOnly}
                onClick={handleMarkAllChecklistGood}
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-45"
              >
                Tandai Semua Checklist Baik
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kendaraan *</label>
                <select
                  value={selectedCekVehicle?.id || ''}
                  onChange={(e) => handleSelectCekVehicle(e.target.value)}
                  disabled={readOnly || vehicles.length === 0}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                >
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.nopol} — {v.nama}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Pemeriksa / Driver *</label>
                <input
                  type="text"
                  required
                  value={cekDriver}
                  disabled={readOnly}
                  onChange={(e) => setCekDriver(e.target.value)}
                  placeholder="Nama petugas cek"
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Odometer (KM) *</label>
                <input
                  type="number"
                  required
                  min={selectedCekVehicle?.odometerKm || 0}
                  value={cekOdometer}
                  disabled={readOnly}
                  onChange={(e) => setCekOdometer(e.target.value)}
                  placeholder={
                    selectedCekVehicle ? String(selectedCekVehicle.odometerKm) : '42150'
                  }
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                />
              </div>
            </div>

            {/* Bagian 1: Menghidupkan Mesin & Uji Pemanasan */}
            <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-3.5 sm:p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                      engineRunning
                        ? 'bg-emerald-600 text-white ring-2 ring-emerald-200'
                        : engineStarted
                          ? 'bg-blue-700 text-white'
                          : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    <Power className="w-4 h-4" />
                  </div>
                  <div>
                    <h5 className="text-xs font-bold text-slate-900">
                      Uji Menghidupkan Mesin (Pemanasan &amp; Cek Indikator) *
                    </h5>
                    <p className="text-[11px] text-slate-600">
                      Hidupkan mesin ± 2–3 menit tanpa beban untuk cek starter, langsam, indikator, asap &amp; kebocoran.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-extrabold text-slate-900 bg-white border border-slate-200 rounded-lg px-2.5 py-1 tabular-nums">
                    {formatTimerMMSS(engineSeconds)}
                  </span>
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={handleToggleEngineTest}
                    className={`inline-flex items-center gap-1.5 min-h-[36px] rounded-xl px-3 text-xs font-bold text-white transition-colors ${
                      engineRunning
                        ? 'bg-amber-600 hover:bg-amber-700'
                        : 'bg-emerald-700 hover:bg-emerald-800'
                    }`}
                  >
                    {engineRunning ? (
                      <>
                        <Square className="w-3.5 h-3.5" />
                        Matikan Timer
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        {engineStarted ? 'Lanjut Timer Mesin' : 'Hidupkan Mesin & Cek'}
                      </>
                    )}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 rounded-xl bg-white border border-blue-200 px-3 py-2 text-xs font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={engineStarted}
                  disabled={readOnly}
                  onChange={(e) => {
                    setEngineStarted(e.target.checked);
                    if (!e.target.checked) setEngineRunning(false);
                  }}
                  className="w-4 h-4 rounded text-emerald-700"
                />
                Saya sudah menghidupkan mesin kendaraan secara langsung &amp; memeriksa kondisi mesin menyala
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Kondisi Starter</label>
                  <select
                    value={starterCondition}
                    disabled={readOnly}
                    onChange={(e) =>
                      setStarterCondition(e.target.value as VehicleEngineCheck['starterCondition'])
                    }
                    className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium"
                  >
                    <option value="Normal">Normal (Langsung Hidup)</option>
                    <option value="Agak Berat">Agak Berat / Aki Lemah</option>
                    <option value="Bermasalah">Bermasalah / Sulit Hidup</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Suara Mesin &amp; Langsam</label>
                  <select
                    value={idleSound}
                    disabled={readOnly}
                    onChange={(e) =>
                      setIdleSound(e.target.value as VehicleEngineCheck['idleSound'])
                    }
                    className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium"
                  >
                    <option value="Halus & Stabil">Halus &amp; Stabil</option>
                    <option value="Bergetar / Kasar">Bergetar / Kasar</option>
                    <option value="Bunyi Tidak Wajar">Bunyi Tidak Wajar</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Indikator Dashboard</label>
                  <select
                    value={dashboardWarning}
                    disabled={readOnly}
                    onChange={(e) =>
                      setDashboardWarning(e.target.value as VehicleEngineCheck['dashboardWarning'])
                    }
                    className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium"
                  >
                    <option value="Normal (Semua Mati)">Normal (Semua Lampu Peringatan Mati)</option>
                    <option value="Ada Indikator Menyala">Ada Indikator Oli/Aki/Engine Menyala</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Asap Knalpot</label>
                  <select
                    value={exhaustSmoke}
                    disabled={readOnly}
                    onChange={(e) =>
                      setExhaustSmoke(e.target.value as VehicleEngineCheck['exhaustSmoke'])
                    }
                    className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium"
                  >
                    <option value="Normal / Bening">Normal / Bening</option>
                    <option value="Hitam Pekat">Hitam Pekat</option>
                    <option value="Putih Tebal">Putih Tebal (Gejala Oli/Radiator)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Kebocoran Bawah Mesin</label>
                  <select
                    value={underbodyLeak}
                    disabled={readOnly}
                    onChange={(e) =>
                      setUnderbodyLeak(e.target.value as VehicleEngineCheck['underbodyLeak'])
                    }
                    className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium"
                  >
                    <option value="Tidak Ada">Tidak Ada Tetesan / Rembesan</option>
                    <option value="Ada Rembesan">Ada Rembesan / Tetesan Oli/Air</option>
                  </select>
                </div>
                {selectedCekVehicle?.jenis !== 'Motor Operasional' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">AC &amp; Kipas Pendingin</label>
                    <select
                      value={acCooling}
                      disabled={readOnly}
                      onChange={(e) =>
                        setAcCooling(e.target.value as NonNullable<VehicleEngineCheck['acCooling']>)
                      }
                      className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium"
                    >
                      <option value="Normal">Kipas &amp; AC Normal</option>
                      <option value="Kurang Dingin">AC Kurang Dingin</option>
                      <option value="Tidak Ada AC">Unit Tanpa AC (Kipas Normal)</option>
                    </select>
                  </div>
                )}
              </div>
            </div>

            {/* Bagian 2: Checklist Komponen Apa Saja yang Perlu Dicek */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h5 className="text-xs font-bold text-slate-900">
                  Checklist Pemeriksaan Komponen ({selectedCekVehicle?.jenis || 'Armada'})
                </h5>
                <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
                  {cekEvaluation.baikCount}/{cekEvaluation.total} Baik
                  {cekEvaluation.perhatianCount > 0 ? ` · ${cekEvaluation.perhatianCount} Perhatian` : ''}
                  {cekEvaluation.rusakCount > 0 ? ` · ${cekEvaluation.rusakCount} Bermasalah` : ''}
                </span>
              </div>

              {groupedChecklist.map((group) => (
                <div
                  key={group.category}
                  className="rounded-xl border border-slate-200 overflow-hidden"
                >
                  <div className="bg-slate-50/80 px-3.5 py-2 border-b border-slate-200 text-xs font-bold text-slate-700">
                    {group.category}
                  </div>
                  <div className="divide-y divide-slate-100">
                    {group.items.map((item) => (
                      <div key={item.id} className="px-3.5 py-2.5 space-y-2">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-800">{item.label}</span>
                          <div className="inline-flex items-center gap-1 shrink-0">
                            {(['Baik', 'Perhatian', 'Rusak'] as const).map((st) => {
                              const active = item.status === st;
                              const activeCls =
                                st === 'Baik'
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : st === 'Perhatian'
                                    ? 'bg-amber-500 text-white border-amber-500'
                                    : 'bg-red-600 text-white border-red-600';
                              return (
                                <button
                                  key={st}
                                  type="button"
                                  disabled={readOnly}
                                  onClick={() => handleUpdateChecklistStatus(item.id, st)}
                                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                                    active
                                      ? activeCls
                                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                  }`}
                                >
                                  {st}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        {item.status !== 'Baik' && (
                          <input
                            type="text"
                            value={item.note || ''}
                            disabled={readOnly}
                            onChange={(e) => handleUpdateChecklistNote(item.id, e.target.value)}
                            placeholder={`Catatan temuan untuk "${item.label}"...`}
                            className="w-full min-h-[34px] rounded-lg border border-amber-200 bg-amber-50/40 px-2.5 text-xs focus:bg-white"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {/* Ringkasan Kelayakan & Foto */}
            <div
              className={`rounded-xl border px-3.5 py-3 flex flex-wrap items-center justify-between gap-2 ${
                cekEvaluation.result === 'Layak Jalan'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : cekEvaluation.result === 'Layak dengan Catatan'
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-red-200 bg-red-50 text-red-900'
              }`}
            >
              <div>
                <p className="text-xs font-medium opacity-80">
                  Kesimpulan Kelayakan Unit
                </p>
                <p className="text-sm font-extrabold">{cekEvaluation.result}</p>
              </div>
              <span className="text-xs font-semibold">
                Status unit otomatis: {cekEvaluation.nextStatus}
              </span>
            </div>

            <input
              type="text"
              value={cekNote}
              disabled={readOnly}
              onChange={(e) => setCekNote(e.target.value)}
              placeholder="Catatan tambahan hasil cek kendaraan / tindak lanjut mekanik (opsional)"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            />

            <div>
              <p className="text-xs font-semibold text-slate-700 mb-1.5">
                Foto Dashboard Mesin Menyala / Kondisi Unit (Kamera GPS)
              </p>
              <LiveGpsCamera
                value={cekPhoto}
                onCapture={(res: WatermarkedCaptureResult) => {
                  setCekPhoto(res.photo);
                  setCekMeta({ lat: res.lat, lng: res.lng, alamat: res.alamat });
                }}
                noteText={`Cek ${selectedCekVehicle?.nopol || ''} · ${cekEvaluation.result} · ${cekOdometer || selectedCekVehicle?.odometerKm || 0} km`}
                badgeText="Cek Kendaraan GPS"
                filePrefix={`cek_${selectedCekVehicle?.kode || 'knd'}`}
                compact
                readOnly={readOnly}
                onNotify={onNotify}
              />
            </div>

            <button
              type="submit"
              disabled={readOnly || !selectedCekVehicle}
              className="w-full min-h-[44px] rounded-xl bg-blue-700 px-4 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-45"
            >
              Simpan Hasil Cek Kendaraan &amp; Uji Mesin
            </button>
          </form>

          {/* Right Panel: Riwayat Cek Kendaraan */}
          <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-slate-900">Riwayat Cek Kendaraan</h4>
              <span className="text-xs text-slate-500 tabular-nums">{filteredLogs.length} inspeksi</span>
            </div>

            {filteredLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Belum ada riwayat pengecekan &amp; uji hidupkan mesin kendaraan.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredLogs.map((l) => {
                  const baikCount = (l.checklistItems || []).filter((i) => i.status === 'Baik').length;
                  const totalItems = (l.checklistItems || []).length;
                  const badgeColor =
                    l.checkResult === 'Tidak Layak / Perlu Servis'
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : l.checkResult === 'Layak dengan Catatan'
                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200';
                  return (
                    <div key={l.id} className="px-4 py-3.5 sm:px-5 space-y-2">
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-start gap-2.5 min-w-0">
                          {l.photo ? (
                            <button
                              type="button"
                              onClick={() => onOpenPhoto(l.photo, `Cek_${l.nopol}_${l.id}`)}
                              className="w-11 h-11 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-slate-100 hover:opacity-90"
                            >
                              <img src={l.photo} alt={l.vehicleName} className="w-full h-full object-cover" />
                            </button>
                          ) : l.driveUrl && isSafeHttpUrl(l.driveUrl) ? (
                            <a
                              href={l.driveUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-11 h-11 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 text-[10px] font-bold flex items-center justify-center shrink-0"
                            >
                              Drive
                            </a>
                          ) : (
                            <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                              <ClipboardCheck className="w-5 h-5" />
                            </div>
                          )}

                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              {l.vehicleName} <span className="font-mono text-slate-500">({l.nopol})</span>
                            </p>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              {formatDateTimeID(l.date)} · {l.driverName} · {l.odometerKm.toLocaleString('id-ID')} km
                            </p>
                          </div>
                        </div>

                        <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0 ${badgeColor}`}>
                          {l.checkResult || 'Dicek'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 bg-slate-50 rounded-xl px-3 py-2">
                        <span>
                          {totalItems > 0 ? `Checklist: ${baikCount}/${totalItems} baik` : 'Checklist tersimpan'}
                          {l.engineCheck?.engineStarted
                            ? ` · Mesin dites (${formatTimerMMSS(l.engineCheck.warmUpSeconds || 0)}, ${l.engineCheck.idleSound})`
                            : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => setDetailLog(l)}
                          className="inline-flex items-center gap-1 font-bold text-blue-700 hover:text-blue-800"
                        >
                          <Eye className="w-3 h-3" />
                          Lihat Detail
                        </button>
                      </div>

                      {l.note && <p className="text-[11px] text-slate-600">{l.note}</p>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: ARMADA & JADWAL */}
      {subTab === 'armada' && (
        <>
          {vehicles.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-3">
              <p className="text-sm text-slate-500">Belum ada data kendaraan terdaftar.</p>
              {!readOnly && (
                <button
                  type="button"
                  onClick={openAddVehicle}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tambah Armada Pertama
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {vehicles.map((v) => {
                const kmDue =
                  typeof v.servisBerikutnyaKm === 'number' &&
                  v.servisBerikutnyaKm > 0 &&
                  v.odometerKm >= v.servisBerikutnyaKm;
                const statusColor =
                  v.status === 'Siap Operasional'
                    ? 'text-emerald-700'
                    : v.status === 'Dalam Perjalanan'
                      ? 'text-blue-700'
                      : v.status === 'Rusak'
                        ? 'text-red-700'
                        : 'text-amber-700';

                return (
                  <div key={v.id} className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-col gap-3">
                    <div className="flex items-start gap-3">
                      {v.foto ? (
                        <button
                          type="button"
                          onClick={() => onOpenPhoto(v.foto, `Armada_${v.kode}`)}
                          className="w-16 h-16 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-slate-100"
                        >
                          <img src={v.foto} alt={v.nama} className="w-full h-full object-cover" />
                        </button>
                      ) : v.driveUrl && isSafeHttpUrl(v.driveUrl) ? (
                        <a
                          href={v.driveUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-16 h-16 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 text-[10px] font-bold flex items-center justify-center shrink-0"
                        >
                          Drive
                        </a>
                      ) : (
                        <div className="w-16 h-16 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                          <Truck className="w-6 h-6" />
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-mono text-[11px] text-slate-400">
                            {v.kode} · {v.nopol}
                          </span>
                          <span className={`font-bold text-[11px] ${statusColor}`}>{v.status}</span>
                        </div>
                        <h4 className="mt-1 text-sm font-bold text-slate-900 truncate">{v.nama}</h4>
                        <p className="mt-0.5 text-xs text-slate-500 truncate">
                          {v.jenis} · Driver: {v.driverUtama || '-'}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-slate-100 tabular-nums">
                      <div>
                        <p className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                          <Gauge className="w-3 h-3" /> Odometer
                        </p>
                        <p className="font-bold text-slate-900">{v.odometerKm.toLocaleString('id-ID')} km</p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                          {kmDue ? (
                            <AlertTriangle className="w-3 h-3 text-amber-600" />
                          ) : (
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          )}
                          Jadwal Servis
                        </p>
                        <p className={`font-bold ${kmDue ? 'text-amber-700' : 'text-slate-900'}`}>
                          {v.servisBerikutnyaKm
                            ? `${v.servisBerikutnyaKm.toLocaleString('id-ID')} km`
                            : v.servisBerikutnyaTgl || '-'}
                        </p>
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-600 space-y-0.5 bg-slate-50 rounded-xl px-3 py-2">
                      <p>
                        Cek Unit Terakhir:{' '}
                        <strong className="text-slate-800">
                          {v.lastCheckDate ? `${v.lastCheckResult || 'Selesai'} (${formatDateTimeID(v.lastCheckDate)})` : 'Belum dicek'}
                        </strong>
                      </p>
                      <p>
                        Servis Terakhir:{' '}
                        <strong className="text-slate-800">
                          {v.lastServiceDate ? formatDateTimeID(v.lastServiceDate) : 'Belum tercatat'}
                        </strong>
                      </p>
                      <p className="text-slate-500">
                        {v.catatan || '-'}
                        {v.masaStnk ? ` · STNK s/d ${v.masaStnk}` : ''}
                      </p>
                    </div>

                    <div className="mt-auto pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setBbmVehicleId(v.id);
                            setSubTab('bbm');
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
                        >
                          <Fuel className="w-3.5 h-3.5" />
                          BBM
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSrvVehicleId(v.id);
                            setSubTab('perawatan');
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 hover:text-amber-800"
                        >
                          <Wrench className="w-3.5 h-3.5" />
                          Servis
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            handleSelectCekVehicle(v.id);
                            setSubTab('cek');
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800"
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" />
                          Cek Unit
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() => openEditVehicle(v)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={readOnly}
                          onClick={() => onDeleteVehicle(v.id)}
                          className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:opacity-45"
                        >
                          Hapus
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Admin-only Activity History */}
      {isAdmin && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              Log Aktivitas Kendaraan, Servis, Cek Unit &amp; BBM (Admin)
            </h3>
            <span className="text-xs text-slate-500 tabular-nums">{activityLogs.length} aktivitas</span>
          </div>
          <div className="divide-y divide-slate-100 max-h-64 overflow-y-auto clean-scroll">
            {activityLogs.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                Belum ada log aktivitas kendaraan tercatat.
              </p>
            ) : (
              activityLogs.slice(0, 20).map((log) => (
                <div key={log.id} className="px-4 py-2.5 sm:px-5 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 truncate">
                      {log.action} · <span className="font-mono text-slate-400">{log.refId}</span>
                    </p>
                    <p className="text-[11px] text-slate-500 truncate">{log.detail}</p>
                  </div>
                  <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                    {formatDateTimeID(log.date)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Detail Modal for Servis / Cek Kendaraan */}
      <Modal
        open={Boolean(detailLog)}
        title={
          detailLog
            ? `${detailLog.type} — ${detailLog.vehicleName} (${detailLog.nopol})`
            : 'Detail Log Kendaraan'
        }
        onClose={() => setDetailLog(null)}
        maxWidth="max-w-lg"
      >
        {detailLog && (
          <div className="space-y-3 text-xs">
            <div className="rounded-xl bg-slate-50 p-3 space-y-1 text-slate-700">
              <p>
                Waktu: <strong className="text-slate-900">{formatDateTimeID(detailLog.date)}</strong>
              </p>
              <p>
                Driver / Petugas: <strong className="text-slate-900">{detailLog.driverName}</strong> · Odometer:{' '}
                <strong className="text-slate-900">{detailLog.odometerKm.toLocaleString('id-ID')} km</strong>
              </p>
              {detailLog.type === 'Perawatan' && (
                <>
                  <p>
                    Kategori: <strong className="text-slate-900">{detailLog.serviceCategory || '-'}</strong>
                    {detailLog.workshop ? ` · Bengkel: ${detailLog.workshop}` : ''}
                  </p>
                  <p>
                    Biaya: <strong className="text-slate-900">{formatRp(detailLog.cost)}</strong>
                    {detailLog.nextServiceKm
                      ? ` · Servis Berikut: ${detailLog.nextServiceKm.toLocaleString('id-ID')} km`
                      : ''}
                    {detailLog.nextServiceDate ? ` (${detailLog.nextServiceDate})` : ''}
                  </p>
                </>
              )}
              {detailLog.checkResult && (
                <p>
                  Hasil Kelayakan: <strong className="text-slate-900">{detailLog.checkResult}</strong>
                </p>
              )}
              {detailLog.note && (
                <p>
                  Catatan: <span className="text-slate-800">{detailLog.note}</span>
                </p>
              )}
            </div>

            {detailLog.engineCheck && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3 space-y-1.5">
                <p className="font-bold text-slate-900">
                  Hasil Uji Menghidupkan Mesin ({formatTimerMMSS(detailLog.engineCheck.warmUpSeconds || 0)})
                </p>
                <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-700">
                  <p>Starter: <strong>{detailLog.engineCheck.starterCondition}</strong></p>
                  <p>Suara &amp; Langsam: <strong>{detailLog.engineCheck.idleSound}</strong></p>
                  <p>Indikator Dashboard: <strong>{detailLog.engineCheck.dashboardWarning}</strong></p>
                  <p>Asap Knalpot: <strong>{detailLog.engineCheck.exhaustSmoke}</strong></p>
                  <p>Kebocoran Bawah: <strong>{detailLog.engineCheck.underbodyLeak}</strong></p>
                  {detailLog.engineCheck.acCooling && (
                    <p>AC / Kipas: <strong>{detailLog.engineCheck.acCooling}</strong></p>
                  )}
                </div>
              </div>
            )}

            {Array.isArray(detailLog.checklistItems) && detailLog.checklistItems.length > 0 && (
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="bg-slate-50 px-3 py-2 font-bold text-slate-700 border-b border-slate-200">
                  Rincian Checklist Pemeriksaan ({detailLog.checklistItems.length} item)
                </div>
                <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto clean-scroll">
                  {detailLog.checklistItems.map((it) => (
                    <div key={it.id} className="px-3 py-2 flex items-start justify-between gap-2">
                      <div>
                        <p className="font-medium text-slate-800">{it.label}</p>
                        <p className="text-[10px] text-slate-400">{it.category}</p>
                        {it.note && <p className="text-[11px] text-amber-700 mt-0.5">{it.note}</p>}
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                          it.status === 'Baik'
                            ? 'bg-emerald-50 text-emerald-700'
                            : it.status === 'Perhatian'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {it.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {detailLog.photo && (
              <button
                type="button"
                onClick={() => onOpenPhoto(detailLog.photo, `${detailLog.type}_${detailLog.nopol}`)}
                className="w-full rounded-xl overflow-hidden border border-slate-200"
              >
                <img
                  src={detailLog.photo}
                  alt={detailLog.vehicleName}
                  className="w-full max-h-56 object-cover"
                />
              </button>
            )}
          </div>
        )}
      </Modal>

      {/* Add / Edit Armada Modal */}
      <Modal
        open={showVehicleForm}
        title={editVehicle ? `Edit Armada — ${editVehicle.kode}` : 'Tambah Kendaraan Operasional'}
        onClose={() => setShowVehicleForm(false)}
        maxWidth="max-w-lg"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSaveVehicle({
              id: editVehicle?.id,
              nama: vNama.trim(),
              nopol: vNopol.trim().toUpperCase(),
              jenis: vJenis,
              driverUtama: vDriver.trim(),
              odometerKm: Math.max(0, safeNum(vOdometer, 0)),
              kapasitasTangkiLiter: safeNum(vTangki, 0) > 0 ? safeNum(vTangki, 0) : undefined,
              status: vStatus,
              servisBerikutnyaKm: safeNum(vNextKm, 0) > 0 ? safeNum(vNextKm, 0) : undefined,
              servisBerikutnyaTgl: vNextDate || undefined,
              masaStnk: vStnk || undefined,
              catatan: vCatatan.trim(),
              foto: vFoto,
            });
            setShowVehicleForm(false);
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              value={vNama}
              onChange={(e) => setVNama(e.target.value)}
              placeholder="Nama kendaraan (misal: Pick Up L300)"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            />
            <input
              type="text"
              required
              value={vNopol}
              onChange={(e) => setVNopol(e.target.value)}
              placeholder="Plat Nomor (misal: P 8421 VI)"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm uppercase focus:bg-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <select
              value={vJenis}
              onChange={(e) => setVJenis(e.target.value as VehicleItem['jenis'])}
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            >
              <option value="Mobil Box / Pick Up">Mobil Box / Pick Up</option>
              <option value="Motor Operasional">Motor Operasional</option>
              <option value="Truk / Angkutan">Truk / Angkutan</option>
              <option value="Lainnya">Lainnya</option>
            </select>
            <select
              value={vStatus}
              onChange={(e) => setVStatus(e.target.value as VehicleItem['status'])}
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            >
              <option value="Siap Operasional">Siap Operasional</option>
              <option value="Dalam Perjalanan">Dalam Perjalanan</option>
              <option value="Servis / Perawatan">Servis / Perawatan</option>
              <option value="Rusak">Rusak</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              value={vDriver}
              onChange={(e) => setVDriver(e.target.value)}
              placeholder="Driver utama"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            />
            <input
              type="number"
              min={0}
              required
              value={vOdometer}
              onChange={(e) => setVOdometer(e.target.value)}
              placeholder="Odometer KM"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
            />
            <input
              type="number"
              min={1}
              value={vTangki}
              onChange={(e) => setVTangki(e.target.value)}
              placeholder="Tangki (Liter)"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Servis Berikut (KM)</label>
              <input
                type="number"
                min={0}
                value={vNextKm}
                onChange={(e) => setVNextKm(e.target.value)}
                placeholder="45000"
                className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Tgl Servis Berikutnya</label>
              <input
                type="date"
                value={vNextDate}
                onChange={(e) => setVNextDate(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Masa STNK / KIR</label>
              <input
                type="date"
                value={vStnk}
                onChange={(e) => setVStnk(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
              />
            </div>
          </div>

          <input
            type="text"
            value={vCatatan}
            onChange={(e) => setVCatatan(e.target.value)}
            placeholder="Catatan kondisi unit / kelengkapan surat"
            className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
          />

          <div>
            <p className="text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
              <Camera className="w-3.5 h-3.5 text-slate-500" />
              Foto Unit Kendaraan (Opsional)
            </p>
            <LiveGpsCamera
              value={vFoto}
              onCapture={(res: WatermarkedCaptureResult) => setVFoto(res.photo)}
              noteText={`Armada ${vNopol || vNama || 'KDKMP'}`}
              badgeText="Armada GPS Cam"
              filePrefix={`armada_${editVehicle?.kode || 'baru'}`}
              compact
              readOnly={readOnly}
              onNotify={onNotify}
            />
          </div>

          <button
            type="submit"
            className="w-full min-h-[44px] rounded-xl bg-red-700 text-sm font-bold text-white hover:bg-red-800"
          >
            Simpan Data Kendaraan
          </button>
        </form>
      </Modal>
    </div>
  );
};
