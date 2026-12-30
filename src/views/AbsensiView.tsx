import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CalendarClock,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  FileScan,
  FileText,
  ImagePlus,
  Lock,
  LogIn,
  MessageCircle,
  MessageSquarePlus,
  Plus,
  Send,
  Share2,
  ShieldCheck,
  Shuffle,
  Trash2,
  UserCheck,
  UserX,
  Users,
  XCircle,
} from 'lucide-react';
import type {
  AdminRequest,
  AdminRequestActionKind,
  AdminRequestStatus,
  AdminRequestType,
  AttendanceRecord,
  Employee,
  EmployeeScheduleOverride,
  LoginLog,
  ScheduleDayStatus,
  ScheduleSwapScope,
} from '../types';
import { compressImageFile, formatDateTimeID, isSafeHttpUrl } from '../lib/format';
import { PORTAL_POSITIONS } from '../lib/permissions';
import {
  addDaysToDateKey,
  computeEmployeeDailySyncStatus,
  computeEmployeeScheduleSwap,
  computeEmployeeWeeklyHours,
  computeShiftCoverageForDate,
  computeWeeklyShiftCoverageWarnings,
  DEFAULT_WORK_DAYS,
  formatCompactShiftBadge,
  formatFullDateId,
  formatWorkDaysSummary,
  generateRandomizedWeeklySchedule,
  getShiftRule,
  getWeekColumnsWib,
  getWibDateKey,
  MAX_OFF_DAYS_PER_WEEK,
  MIN_NON_MANAGER_PER_SHIFT,
  MIN_WORK_DAYS_PER_WEEK,
  normalizeScheduleShift,
  normalizeWorkDays,
  type RandomizedWeeklyScheduleResult,
  resolveEmployeeScheduleForDate,
  SCHEDULE_SHIFTS,
  SHIFT_TIME_RULES,
  TEAM_ROLE_QUOTA_TARGET,
  validateWeeklyWorkDays,
  WEEK_DAY_OPTIONS,
} from '../lib/schedule';
import { Modal } from '../components/Modal';
import {
  EmployeeDossierModal,
  type EmployeeDossierPatch,
} from '../components/EmployeeDossierModal';

export interface EmployeeScheduleSavePayload {
  id?: string;
  name: string;
  role: string;
  workDays: number[];
  defaultShift: string;
  photo?: string;
  active: boolean;
}

export interface AdminRequestSubmitPayload {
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
}

interface AbsensiViewProps {
  records: AttendanceRecord[];
  employees?: Employee[];
  loginLogs?: LoginLog[];
  adminRequests?: AdminRequest[];
  isAdmin?: boolean;
  adminToken?: string | null;
  readOnly: boolean;
  activeUserName?: string;
  activeUserPosition?: string;
  subTab?: 'gps' | 'jadwal' | 'request';
  onSubTabChange?: (tab: 'gps' | 'jadwal' | 'request') => void;
  onSaveEmployee?: (payload: EmployeeScheduleSavePayload) => void;
  onSaveEmployeeDossier?: (employeeId: string, patch: EmployeeDossierPatch) => void;
  onToggleDateSchedule?: (
    employeeId: string,
    dateKey: string,
    nextStatus: ScheduleDayStatus | 'reset',
    shift?: string,
    note?: string
  ) => void;
  onSwapSchedules?: (params: {
    empAId: string;
    empBId: string;
    scope: ScheduleSwapScope;
    dateA?: string;
    dateB?: string;
    note?: string;
    anchorDateKey?: string;
  }) => void;
  onApplyRandomSchedule?: (
    updates: Array<{
      employeeId: string;
      workDays: number[];
      defaultShift: string;
      dateOverrides: Record<string, EmployeeScheduleOverride>;
    }>,
    summary: string
  ) => void;
  onDeleteEmployee?: (employeeId: string) => void;
  onSubmitRequest?: (payload: AdminRequestSubmitPayload) => void;
  onReviewRequest?: (
    requestId: string,
    decision: 'Disetujui' | 'Ditolak',
    adminNote?: string
  ) => void;
  onOpenWaAttendance?: (record: AttendanceRecord) => void;
  onShareWaAttendance?: (record: AttendanceRecord) => void | Promise<void>;
  waCcTags?: string;
  onSaveWaCcTags?: (ccTags: string) => void;
  onOpenPhoto: (src: string, title: string) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

function compactShiftLabel(shift: string): string {
  return formatCompactShiftBadge(shift);
}

const REQUEST_TYPE_LABELS: Record<AdminRequestType, string> = {
  jadwal: 'Jadwal Masuk & Libur',
  absensi: 'Data & Koreksi Absensi',
  karyawan: 'Data Nama Karyawan',
  akun: 'Akses Akun & Sesi Perangkat',
};

const ACTION_KIND_LABELS: Record<AdminRequestActionKind, string> = {
  tambah_karyawan: 'Tambah Karyawan Baru',
  ubah_karyawan: 'Ubah Data / Jabatan Karyawan',
  ubah_jadwal: 'Ubah Jadwal Masuk-Off',
  tukar_jadwal: 'Tukar Jadwal Antar Karyawan',
  koreksi_absensi: 'Koreksi / Susulan Absensi',
  permintaan_data: 'Permintaan Rekap / Data',
  keluarkan_akun: 'Keluarkan Akun (Sesi Perangkat)',
};

export const AbsensiView: React.FC<AbsensiViewProps> = ({
  records,
  employees = [],
  loginLogs = [],
  adminRequests = [],
  isAdmin = false,
  adminToken = null,
  readOnly,
  activeUserName = '',
  activeUserPosition = '',
  subTab,
  onSubTabChange,
  onSaveEmployee,
  onSaveEmployeeDossier,
  onToggleDateSchedule,
  onSwapSchedules,
  onApplyRandomSchedule,
  onDeleteEmployee,
  onSubmitRequest,
  onReviewRequest,
  onOpenWaAttendance,
  onShareWaAttendance,
  waCcTags = '',
  onSaveWaCcTags,
  onOpenPhoto,
  onNotify,
}) => {
  const todayWibKey = getWibDateKey();
  const canManageSchedule = isAdmin && !readOnly;

  const [internalSubTab, setInternalSubTab] = useState<'gps' | 'jadwal' | 'request'>(
    isAdmin ? 'gps' : 'jadwal'
  );
  const requestedSubTab = subTab ?? internalSubTab;
  // Non-Admin can NEVER access the attendance/portal-login monitoring tab
  const activeSubTab: 'gps' | 'jadwal' | 'request' =
    !isAdmin && requestedSubTab === 'gps' ? 'jadwal' : requestedSubTab;

  const handleChangeSubTab = (tab: 'gps' | 'jadwal' | 'request') => {
    if (!isAdmin && tab === 'gps') {
      setInternalSubTab('jadwal');
      onSubTabChange?.('jadwal');
      return;
    }
    setInternalSubTab(tab);
    onSubTabChange?.(tab);
  };

  // Admin monitoring filters
  const [statusFilter, setStatusFilter] = useState<'Semua' | AttendanceRecord['status']>('Semua');
  const [attSearchQuery, setAttSearchQuery] = useState('');
  const [loginSearchQuery, setLoginSearchQuery] = useState('');
  const [ccTextDraft, setCcTextDraft] = useState(() =>
    (waCcTags || '').replace(/\r\n/g, '\n')
  );
  useEffect(() => {
    setCcTextDraft((waCcTags || '').replace(/\r\n/g, '\n'));
  }, [waCcTags]);
  const normalizedCcText = ccTextDraft.replace(/\r\n/g, '\n').trim();

  // Schedule tab state
  const [selectedDateKey, setSelectedDateKey] = useState(todayWibKey);
  const [scheduleSearch, setScheduleSearch] = useState('');
  const [empModalOpen, setEmpModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
  const [empNameInput, setEmpNameInput] = useState('');
  const [empRoleInput, setEmpRoleInput] = useState<string>('Kasir');
  const [empShiftInput, setEmpShiftInput] = useState<string>('Shift Pagi');
  const [empWorkDaysInput, setEmpWorkDaysInput] = useState<number[]>(DEFAULT_WORK_DAYS);
  const [empPhotoInput, setEmpPhotoInput] = useState<string>('');
  const [empPhotoBusy, setEmpPhotoBusy] = useState(false);
  const [empActiveInput, setEmpActiveInput] = useState(true);
  const empCameraRef = React.useRef<HTMLInputElement | null>(null);
  const empFileRef = React.useRef<HTMLInputElement | null>(null);

  const [overrideTarget, setOverrideTarget] = useState<{
    employee: Employee;
    dateKey: string;
  } | null>(null);
  const [overrideMode, setOverrideMode] = useState<ScheduleDayStatus | 'reset'>('Masuk');
  const [overrideShift, setOverrideShift] = useState<string>('Shift Pagi');
  const [overrideNote, setOverrideNote] = useState('');
  const [autoCoverPartnerFull, setAutoCoverPartnerFull] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [dossierTarget, setDossierTarget] = useState<Employee | null>(null);
  const [randomModalOpen, setRandomModalOpen] = useState(false);
  const [randomPreview, setRandomPreview] = useState<RandomizedWeeklyScheduleResult | null>(null);
  const [swapModalOpen, setSwapModalOpen] = useState(false);
  const [swapScope, setSwapScope] = useState<ScheduleSwapScope>('harian');
  const [swapEmpAId, setSwapEmpAId] = useState('');
  const [swapEmpBId, setSwapEmpBId] = useState('');
  const [swapDateA, setSwapDateA] = useState(todayWibKey);
  const [swapDateB, setSwapDateB] = useState(todayWibKey);
  const [swapNote, setSwapNote] = useState('');

  // Admin request tab state
  const [reqType, setReqType] = useState<AdminRequestType>('jadwal');
  const [reqActionKind, setReqActionKind] = useState<AdminRequestActionKind>('tukar_jadwal');
  const [reqTargetName, setReqTargetName] = useState(() => activeUserName.trim());
  const [reqTargetRole, setReqTargetRole] = useState<string>(activeUserPosition || 'Kasir');
  const [reqTargetDate, setReqTargetDate] = useState(todayWibKey);
  const [reqSwapScope, setReqSwapScope] = useState<ScheduleSwapScope>('harian');
  const [reqSwapEmpAId, setReqSwapEmpAId] = useState('');
  const [reqSwapEmpBId, setReqSwapEmpBId] = useState('');
  const [reqSwapDateB, setReqSwapDateB] = useState(todayWibKey);
  const [reqScheduleStatus, setReqScheduleStatus] = useState<ScheduleDayStatus>('Off');
  const [reqShift, setReqShift] = useState<string>('Shift Pagi');
  const [reqWorkDays, setReqWorkDays] = useState<number[]>(DEFAULT_WORK_DAYS);
  const [reqAttendanceStatus, setReqAttendanceStatus] =
    useState<AttendanceRecord['status']>('Masuk');
  const [reqReason, setReqReason] = useState('');
  const [reqStatusFilter, setReqStatusFilter] = useState<'Semua' | AdminRequestStatus>('Semua');
  const [reqSearch, setReqSearch] = useState('');
  const [reviewModalTarget, setReviewModalTarget] = useState<{
    request: AdminRequest;
    decision: 'Disetujui' | 'Ditolak';
  } | null>(null);
  const [reviewAdminNote, setReviewAdminNote] = useState('');

  // Active employees & schedule computations
  const activeEmployees = useMemo(
    () => employees.filter((e) => e.active !== false),
    [employees]
  );

  const todayRoster = useMemo(
    () =>
      activeEmployees.map((emp) =>
        computeEmployeeDailySyncStatus(emp, todayWibKey, records, loginLogs)
      ),
    [activeEmployees, todayWibKey, records, loginLogs]
  );

  const todayMasukCount = todayRoster.filter((r) => r.schedule.status === 'Masuk').length;
  const todayOffCount = todayRoster.filter((r) => r.schedule.status === 'Off').length;
  const todayHadirCount = isAdmin
    ? todayRoster.filter(
        (r) =>
          r.presence === 'masuk_hadir' ||
          r.presence === 'masuk_pulang' ||
          r.presence === 'masuk_luar_jadwal'
      ).length
    : 0;

  // Admin-only attendance monitoring stats
  const adminTodayAttStats = useMemo(() => {
    if (!isAdmin) return { masuk: 0, pulang: 0, izin: 0, logins: 0 };
    const todayAtt = records.filter(
      (r) => r.timestampISO && getWibDateKey(r.timestampISO) === todayWibKey
    );
    const todayLogins = loginLogs.filter(
      (lg) => lg.timestampISO && getWibDateKey(lg.timestampISO) === todayWibKey
    );
    return {
      masuk: todayAtt.filter((a) => a.status === 'Masuk' || a.status === 'Hadir').length,
      pulang: todayAtt.filter((a) => a.status === 'Pulang').length,
      izin: todayAtt.filter((a) => a.status === 'Izin / Sakit').length,
      logins: todayLogins.length,
    };
  }, [isAdmin, records, loginLogs, todayWibKey]);

  const weekColumns = useMemo(() => getWeekColumnsWib(selectedDateKey), [selectedDateKey]);

  const selectedDayRoster = useMemo(
    () =>
      employees.map((emp) =>
        computeEmployeeDailySyncStatus(emp, selectedDateKey, records, loginLogs)
      ),
    [employees, selectedDateKey, records, loginLogs]
  );

  const filteredScheduleRoster = useMemo(() => {
    const q = scheduleSearch.trim().toLowerCase();
    if (!q) return selectedDayRoster;
    return selectedDayRoster.filter(
      (item) =>
        item.employee.name.toLowerCase().includes(q) ||
        item.employee.role.toLowerCase().includes(q)
    );
  }, [selectedDayRoster, scheduleSearch]);

  const selectedStats = useMemo(() => {
    const activeOnly = selectedDayRoster.filter((r) => r.employee.active !== false);
    const masukScheduled = activeOnly.filter((r) => r.schedule.status === 'Masuk').length;
    const offScheduled = activeOnly.filter((r) => r.schedule.status === 'Off').length;
    const hadir = isAdmin
      ? activeOnly.filter(
          (r) =>
            r.presence === 'masuk_hadir' ||
            r.presence === 'masuk_pulang' ||
            r.presence === 'masuk_luar_jadwal'
        ).length
      : 0;
    return {
      total: activeOnly.length,
      masukScheduled,
      offScheduled,
      hadir,
    };
  }, [selectedDayRoster, isAdmin]);

  // Role quota & weekly shift coverage
  const roleQuotaCounts = useMemo(() => {
    const counts: Record<keyof typeof TEAM_ROLE_QUOTA_TARGET, number> = {
      Kasir: 0,
      'Assistant Manager': 0,
      Pramuniaga: 0,
      Driver: 0,
      Manager: 0,
    };
    for (const emp of activeEmployees) {
      const r = (emp.role || '').trim();
      if (r in counts) {
        counts[r as keyof typeof TEAM_ROLE_QUOTA_TARGET] += 1;
      }
    }
    return counts;
  }, [activeEmployees]);

  const weeklyCoverageRows = useMemo(
    () => weekColumns.map((col) => ({ col, cov: computeShiftCoverageForDate(employees, col.dateKey) })),
    [employees, weekColumns]
  );

  const weeklyCoverageWarnings = useMemo(
    () => computeWeeklyShiftCoverageWarnings(employees, selectedDateKey),
    [employees, selectedDateKey]
  );

  // Employee modal validation & preview warnings
  const empWorkDaysValidation = useMemo(
    () => validateWeeklyWorkDays(empWorkDaysInput),
    [empWorkDaysInput]
  );

  const empPreviewCoverageWarnings = useMemo(() => {
    if (!empModalOpen) return [];
    const draftEmp: Employee = {
      id: editingEmp?.id || '__PREVIEW__',
      name: empNameInput.trim() || 'Karyawan Baru',
      role: empRoleInput,
      workDays: normalizeWorkDays(empWorkDaysInput),
      defaultShift: normalizeScheduleShift(empShiftInput),
      dateOverrides: editingEmp?.dateOverrides || {},
      active: empActiveInput,
      updatedAt: new Date().toISOString(),
    };
    const nextList = editingEmp
      ? employees.map((e) => (e.id === editingEmp.id ? draftEmp : e))
      : [...employees, draftEmp];
    return computeWeeklyShiftCoverageWarnings(nextList, selectedDateKey);
  }, [
    empModalOpen,
    editingEmp,
    empNameInput,
    empRoleInput,
    empWorkDaysInput,
    empShiftInput,
    empActiveInput,
    employees,
    selectedDateKey,
  ]);

  const overridePartner = useMemo(() => {
    if (!overrideTarget || activeEmployees.length !== 2) return null;
    return activeEmployees.find((e) => e.id !== overrideTarget.employee.id) || null;
  }, [overrideTarget, activeEmployees]);

  // Override preview warning
  const overridePreviewWarnings = useMemo(() => {
    if (!overrideTarget) return [];
    const nextList = employees.map((emp) => {
      if (emp.id === overrideTarget.employee.id) {
        const nextOv = { ...(emp.dateOverrides || {}) };
        if (overrideMode === 'reset') {
          delete nextOv[overrideTarget.dateKey];
        } else {
          nextOv[overrideTarget.dateKey] = {
            status: overrideMode,
            shift:
              overrideMode === 'Masuk'
                ? normalizeScheduleShift(overrideShift)
                : 'Libur',
            note: overrideNote.trim(),
            updatedAt: new Date().toISOString(),
          };
        }
        return { ...emp, dateOverrides: nextOv };
      }
      if (
        overrideMode === 'Off' &&
        overridePartner &&
        autoCoverPartnerFull &&
        emp.id === overridePartner.id
      ) {
        const nextOv = { ...(emp.dateOverrides || {}) };
        nextOv[overrideTarget.dateKey] = {
          status: 'Masuk',
          shift: 'Shift Full',
          note: 'Rekan libur · Pagi+Siang (07:00–17:00)',
          updatedAt: new Date().toISOString(),
        };
        return { ...emp, dateOverrides: nextOv };
      }
      return emp;
    });
    const cov = computeShiftCoverageForDate(nextList, overrideTarget.dateKey);
    const warns: string[] = [];
    if (!cov.pagiOk) {
      warns.push(
        cov.isCompactTeam
          ? 'Shift Pagi (07:00–12:00) belum ada petugas'
          : `Shift Pagi hanya ${cov.pagiNonManagerCount} non-Manager (min. ${MIN_NON_MANAGER_PER_SHIFT})`
      );
    }
    if (!cov.siangOk) {
      warns.push(
        cov.isCompactTeam
          ? 'Shift Siang (12:00–17:00) belum ada petugas'
          : `Shift Siang hanya ${cov.siangNonManagerCount} non-Manager (min. ${MIN_NON_MANAGER_PER_SHIFT})`
      );
    }
    return warns;
  }, [overrideTarget, overrideMode, overrideShift, overrideNote, overridePartner, autoCoverPartnerFull, employees]);

  // Request workDays validation
  const reqNeedsWorkDays =
    reqActionKind === 'tambah_karyawan' || reqActionKind === 'ubah_karyawan';
  const reqWorkDaysValidation = useMemo(
    () => validateWeeklyWorkDays(reqWorkDays),
    [reqWorkDays]
  );

  // Live schedule swap previews (Admin modal + Request form)
  const adminSwapPreview = useMemo(() => {
    if (!swapModalOpen) return null;
    return computeEmployeeScheduleSwap(employees, {
      empAId: swapEmpAId,
      empBId: swapEmpBId,
      scope: swapScope,
      dateA: swapDateA,
      dateB: swapDateB,
      note: swapNote,
      anchorDateKey: selectedDateKey,
    });
  }, [swapModalOpen, employees, swapEmpAId, swapEmpBId, swapScope, swapDateA, swapDateB, swapNote, selectedDateKey]);

  const effectiveReqEmpAId = useMemo(() => {
    if (reqSwapEmpAId && activeEmployees.some((e) => e.id === reqSwapEmpAId)) {
      return reqSwapEmpAId;
    }
    const me = activeEmployees.find(
      (e) => e.name.trim().toLowerCase() === activeUserName.trim().toLowerCase()
    );
    return me?.id || activeEmployees[0]?.id || '';
  }, [reqSwapEmpAId, activeEmployees, activeUserName]);

  const effectiveReqEmpBId = useMemo(() => {
    if (
      reqSwapEmpBId &&
      reqSwapEmpBId !== effectiveReqEmpAId &&
      activeEmployees.some((e) => e.id === reqSwapEmpBId)
    ) {
      return reqSwapEmpBId;
    }
    return activeEmployees.find((e) => e.id !== effectiveReqEmpAId)?.id || '';
  }, [reqSwapEmpBId, effectiveReqEmpAId, activeEmployees]);

  const reqSwapPreview = useMemo(() => {
    if (reqActionKind !== 'tukar_jadwal') return null;
    return computeEmployeeScheduleSwap(employees, {
      empAId: effectiveReqEmpAId,
      empBId: effectiveReqEmpBId,
      scope: reqSwapScope,
      dateA: reqTargetDate,
      dateB: reqSwapDateB,
      anchorDateKey: reqTargetDate || selectedDateKey,
    });
  }, [
    reqActionKind,
    employees,
    effectiveReqEmpAId,
    effectiveReqEmpBId,
    reqSwapScope,
    reqTargetDate,
    reqSwapDateB,
    selectedDateKey,
  ]);

  // Privacy-isolated request list (non-Admin sees ONLY own/target/partner requests)
  const visibleRequests = useMemo(() => {
    if (isAdmin) return adminRequests;
    const me = activeUserName.trim().toLowerCase();
    if (!me) return [];
    return adminRequests.filter(
      (item) =>
        item.requesterName.trim().toLowerCase() === me ||
        item.targetEmployeeName.trim().toLowerCase() === me ||
        (item.partnerEmployeeName || '').trim().toLowerCase() === me
    );
  }, [isAdmin, adminRequests, activeUserName]);

  const pendingRequestsCount = useMemo(
    () => visibleRequests.filter((r) => r.status === 'Menunggu Admin').length,
    [visibleRequests]
  );

  const filteredRequests = useMemo(() => {
    const q = reqSearch.trim().toLowerCase();
    return visibleRequests.filter((item) => {
      if (reqStatusFilter !== 'Semua' && item.status !== reqStatusFilter) return false;
      if (
        q &&
        !item.targetEmployeeName.toLowerCase().includes(q) &&
        !(item.partnerEmployeeName || '').toLowerCase().includes(q) &&
        !item.requesterName.toLowerCase().includes(q) &&
        !item.reason.toLowerCase().includes(q) &&
        !(item.adminNote || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [visibleRequests, reqSearch, reqStatusFilter]);

  // Filtered attendance & login logs (Admin only)
  const filteredAttendance = useMemo(() => {
    if (!isAdmin) return [];
    const q = attSearchQuery.trim().toLowerCase();
    return records.filter((a) => {
      if (statusFilter !== 'Semua' && a.status !== statusFilter) return false;
      if (
        q &&
        !a.employeeName.toLowerCase().includes(q) &&
        !a.location.toLowerCase().includes(q) &&
        !(a.alamat || '').toLowerCase().includes(q) &&
        !(a.note || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [isAdmin, records, statusFilter, attSearchQuery]);

  const filteredLoginLogs = useMemo(() => {
    if (!isAdmin) return [];
    const q = loginSearchQuery.trim().toLowerCase();
    return loginLogs.filter((lg) => {
      if (
        q &&
        !lg.name.toLowerCase().includes(q) &&
        !lg.position.toLowerCase().includes(q) &&
        !lg.shift.toLowerCase().includes(q) &&
        !lg.location.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [isAdmin, loginLogs, loginSearchQuery]);

  const openAddEmployeeModal = () => {
    if (!canManageSchedule) return;
    setEditingEmp(null);
    setEmpNameInput('');
    setEmpRoleInput('Kasir');
    setEmpShiftInput('Shift Pagi');
    setEmpWorkDaysInput([...DEFAULT_WORK_DAYS]);
    setEmpPhotoInput('');
    setEmpActiveInput(true);
    setEmpModalOpen(true);
  };

  const openEditEmployeeModal = (emp: Employee) => {
    if (!canManageSchedule) return;
    setEditingEmp(emp);
    setEmpNameInput(emp.name);
    setEmpRoleInput(emp.role || 'Kasir');
    setEmpShiftInput(normalizeScheduleShift(emp.defaultShift));
    setEmpWorkDaysInput(normalizeWorkDays(emp.workDays));
    setEmpPhotoInput(emp.photo || '');
    setEmpActiveInput(emp.active !== false);
    setEmpModalOpen(true);
  };

  const handleEmpPhotoPick = async (fileList: FileList | null) => {
    if (!canManageSchedule || !isAdmin || !fileList || fileList.length === 0) return;
    const file = fileList[0];
    if (!file.type.startsWith('image/')) {
      onNotify('Pilih file gambar JPG/PNG/WebP untuk foto karyawan.', 'warning');
      return;
    }
    setEmpPhotoBusy(true);
    try {
      const compressed = await compressImageFile(file, 640, 0.8);
      if (!compressed) {
        onNotify('Gagal memproses foto karyawan.', 'error');
        return;
      }
      setEmpPhotoInput(compressed);
      onNotify('Foto wajah karyawan siap disimpan.', 'success');
    } catch {
      onNotify('Terjadi kesalahan saat membaca foto.', 'error');
    } finally {
      setEmpPhotoBusy(false);
    }
  };

  const handleSaveEmployeeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageSchedule || !onSaveEmployee) return;
    if (!empNameInput.trim()) {
      onNotify('Nama karyawan wajib diisi.', 'error');
      return;
    }
    const validation = validateWeeklyWorkDays(empWorkDaysInput);
    if (!validation.ok) {
      onNotify(validation.error || `Jatah libur maksimal ${MAX_OFF_DAYS_PER_WEEK} hari/minggu.`, 'error');
      return;
    }
    onSaveEmployee({
      id: editingEmp?.id,
      name: empNameInput.trim(),
      role: empRoleInput.trim() || 'Kasir',
      workDays: normalizeWorkDays(empWorkDaysInput),
      defaultShift: normalizeScheduleShift(empShiftInput),
      ...(isAdmin ? { photo: empPhotoInput } : {}),
      active: empActiveInput,
    });
    setEmpModalOpen(false);
  };

  const openDateOverrideModal = (emp: Employee, dateKey: string) => {
    if (!canManageSchedule) return;
    const existingOv = emp.dateOverrides?.[dateKey];
    const resolved = resolveEmployeeScheduleForDate(emp, dateKey);
    setOverrideTarget({ employee: emp, dateKey });
    setAutoCoverPartnerFull(true);
    if (existingOv) {
      setOverrideMode(existingOv.status);
      setOverrideShift(normalizeScheduleShift(existingOv.shift || emp.defaultShift));
      setOverrideNote(existingOv.note || '');
    } else {
      setOverrideMode(resolved.status === 'Masuk' ? 'Off' : 'Masuk');
      setOverrideShift(normalizeScheduleShift(emp.defaultShift));
      setOverrideNote('');
    }
  };

  const handleSaveOverrideSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideTarget || !canManageSchedule || !onToggleDateSchedule) return;
    onToggleDateSchedule(
      overrideTarget.employee.id,
      overrideTarget.dateKey,
      overrideMode,
      overrideMode === 'Masuk' ? normalizeScheduleShift(overrideShift) : 'Libur',
      overrideNote.trim()
    );
    if (overrideMode === 'Off' && overridePartner && autoCoverPartnerFull) {
      onToggleDateSchedule(
        overridePartner.id,
        overrideTarget.dateKey,
        'Masuk',
        'Shift Full',
        'Rekan libur · Pagi+Siang (07:00–17:00)'
      );
    }
    setOverrideTarget(null);
  };

  const toggleWorkDay = (dayIdx: number) => {
    setEmpWorkDaysInput((prev) =>
      prev.includes(dayIdx) ? prev.filter((d) => d !== dayIdx) : [...prev, dayIdx]
    );
  };

  const openRandomScheduleModal = () => {
    if (!canManageSchedule || !isAdmin) return;
    if (activeEmployees.length === 0) {
      onNotify('Tambahkan karyawan aktif terlebih dahulu sebelum mengacak jadwal.', 'warning');
      return;
    }
    const generated = generateRandomizedWeeklySchedule(employees, selectedDateKey);
    setRandomPreview(generated);
    setRandomModalOpen(true);
  };

  const handleRerollRandomSchedule = () => {
    if (!canManageSchedule || !isAdmin) return;
    const generated = generateRandomizedWeeklySchedule(employees, selectedDateKey);
    setRandomPreview(generated);
  };

  const handleApplyRandomScheduleConfirm = () => {
    if (!canManageSchedule || !isAdmin || !randomPreview || !onApplyRandomSchedule) return;
    if (randomPreview.assignments.length === 0) {
      onNotify('Tidak ada jadwal yang bisa diterapkan.', 'warning');
      return;
    }
    const updates = randomPreview.assignments.map((plan) => {
      const dateOverrides: Record<string, EmployeeScheduleOverride> = {};
      for (const col of randomPreview.weekColumns) {
        const cell = plan.days[col.dateKey];
        if (!cell) continue;
        dateOverrides[col.dateKey] = {
          status: cell.status,
          shift: cell.status === 'Masuk' ? cell.shift : 'Libur',
          note: cell.note,
        };
      }
      return {
        employeeId: plan.employee.id,
        workDays: plan.workDays,
        defaultShift: plan.defaultShift,
        dateOverrides,
      };
    });
    const rangeLabel = `${randomPreview.weekColumns[0]?.dateLabel} – ${randomPreview.weekColumns[6]?.dateLabel}`;
    onApplyRandomSchedule(updates, `${randomPreview.summaryTitle} (${rangeLabel})`);
    setRandomModalOpen(false);
    setRandomPreview(null);
  };

  const handleReqTypeChange = (nextType: AdminRequestType) => {
    setReqType(nextType);
    if (nextType === 'jadwal') {
      setReqActionKind('tukar_jadwal');
      if (!reqTargetName.trim() && activeUserName.trim()) {
        setReqTargetName(activeUserName.trim());
      }
    } else if (nextType === 'absensi') {
      setReqActionKind('koreksi_absensi');
      if (!reqTargetName.trim() && activeUserName.trim()) {
        setReqTargetName(activeUserName.trim());
      }
    } else {
      setReqActionKind('tambah_karyawan');
      if (reqTargetName.trim() === activeUserName.trim()) {
        setReqTargetName('');
      }
    }
  };

  const openSwapScheduleModal = () => {
    if (!canManageSchedule || !isAdmin) return;
    if (activeEmployees.length < 2) {
      onNotify('Minimal perlu 2 karyawan aktif untuk menukar jadwal.', 'warning');
      return;
    }
    setSwapScope('harian');
    setSwapEmpAId(activeEmployees[0]?.id || '');
    setSwapEmpBId(activeEmployees[1]?.id || '');
    setSwapDateA(selectedDateKey);
    setSwapDateB(selectedDateKey);
    setSwapNote('');
    setSwapModalOpen(true);
  };

  const handleSwapModalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageSchedule || !isAdmin || !onSwapSchedules) return;
    if (!adminSwapPreview?.ok) {
      onNotify(adminSwapPreview?.error || 'Pilih dua karyawan yang berbeda.', 'error');
      return;
    }
    if (adminSwapPreview.noChange) {
      onNotify('Jadwal kedua karyawan sama persis, tidak ada yang ditukar.', 'warning');
      return;
    }
    onSwapSchedules({
      empAId: swapEmpAId,
      empBId: swapEmpBId,
      scope: swapScope,
      dateA: swapScope === 'harian' ? swapDateA : undefined,
      dateB: swapScope === 'harian' ? swapDateB : undefined,
      note: swapNote.trim(),
      anchorDateKey: selectedDateKey,
    });
    setSwapModalOpen(false);
  };

  const toggleReqWorkDay = (dayIdx: number) => {
    setReqWorkDays((prev) =>
      prev.includes(dayIdx) ? prev.filter((d) => d !== dayIdx) : [...prev, dayIdx]
    );
  };

  const handleRequestFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !onSubmitRequest) return;
    if (!reqReason.trim()) {
      onNotify('Alasan / rincian request wajib diisi agar Admin dapat memproses.', 'error');
      return;
    }
    if (reqActionKind === 'tukar_jadwal') {
      const empA = activeEmployees.find((emp) => emp.id === effectiveReqEmpAId);
      const empB = activeEmployees.find((emp) => emp.id === effectiveReqEmpBId);
      if (!empA || !empB || empA.id === empB.id) {
        onNotify('Pilih dua karyawan yang berbeda untuk request tukar jadwal.', 'error');
        return;
      }
      if (reqSwapPreview?.noChange) {
        onNotify('Jadwal kedua karyawan pada pilihan tersebut sudah sama persis.', 'warning');
        return;
      }
      onSubmitRequest({
        requestType: 'jadwal',
        actionKind: 'tukar_jadwal',
        targetEmployeeId: empA.id,
        targetEmployeeName: empA.name,
        targetRole: empA.role,
        swapScope: reqSwapScope,
        partnerEmployeeId: empB.id,
        partnerEmployeeName: empB.name,
        targetDate: reqSwapScope === 'harian' ? reqTargetDate : undefined,
        partnerDate: reqSwapScope === 'harian' ? reqSwapDateB : undefined,
        reason: reqReason.trim(),
      });
      setReqReason('');
      return;
    }
    if (!reqTargetName.trim()) {
      onNotify('Nama karyawan terkait wajib diisi.', 'error');
      return;
    }
    if (reqNeedsWorkDays) {
      const check = validateWeeklyWorkDays(reqWorkDays);
      if (!check.ok) {
        onNotify(check.error || `Jatah libur maksimal ${MAX_OFF_DAYS_PER_WEEK} hari/minggu.`, 'error');
        return;
      }
    }
    const matchedTargetEmp =
      employees.find((emp) => emp.name.trim().toLowerCase() === reqTargetName.trim().toLowerCase()) ||
      null;

    onSubmitRequest({
      requestType: reqType,
      actionKind: reqActionKind,
      targetEmployeeId: matchedTargetEmp?.id,
      targetEmployeeName: reqTargetName.trim(),
      targetRole: reqType === 'karyawan' ? reqTargetRole : matchedTargetEmp?.role,
      targetDate:
        reqActionKind === 'ubah_jadwal' || reqActionKind === 'koreksi_absensi'
          ? reqTargetDate
          : undefined,
      requestedScheduleStatus: reqActionKind === 'ubah_jadwal' ? reqScheduleStatus : undefined,
      requestedShift:
        reqActionKind === 'tambah_karyawan' ||
        reqActionKind === 'ubah_karyawan' ||
        (reqActionKind === 'ubah_jadwal' && reqScheduleStatus === 'Masuk')
          ? normalizeScheduleShift(reqShift)
          : undefined,
      requestedWorkDays: reqNeedsWorkDays ? normalizeWorkDays(reqWorkDays) : undefined,
      requestedAttendanceStatus:
        reqActionKind === 'koreksi_absensi' ? reqAttendanceStatus : undefined,
      reason: reqReason.trim(),
    });
    setReqReason('');
  };

  const openQuickRequestFromSchedule = (
    type: AdminRequestType,
    action: AdminRequestActionKind,
    targetName?: string
  ) => {
    setReqType(type);
    setReqActionKind(action);
    if (targetName) setReqTargetName(targetName);
    if (action === 'tukar_jadwal') {
      setReqTargetDate(selectedDateKey);
      setReqSwapDateB(selectedDateKey);
    }
    handleChangeSubTab('request');
  };

  const handleConfirmReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewModalTarget || !canManageSchedule || !onReviewRequest) return;
    onReviewRequest(
      reviewModalTarget.request.id,
      reviewModalTarget.decision,
      reviewAdminNote.trim()
    );
    setReviewModalTarget(null);
    setReviewAdminNote('');
  };

  return (
    <div className="space-y-4">
      {canManageSchedule && (
        <datalist id="kdkmp-employee-names">
          {activeEmployees.map((emp) => (
            <option key={emp.id} value={emp.name}>
              {emp.role}
            </option>
          ))}
        </datalist>
      )}

      {/* Top Sub-Tab Bar + Privacy-Safe Today Summary */}
      <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 sm:px-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 self-start">
          {isAdmin && (
            <button
              type="button"
              onClick={() => handleChangeSubTab('gps')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                activeSubTab === 'gps'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Log Absensi &amp; Login
            </button>
          )}
          <button
            type="button"
            onClick={() => handleChangeSubTab('jadwal')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
              activeSubTab === 'jadwal'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CalendarClock className="w-3.5 h-3.5" />
            Jadwal Masuk &amp; Libur
          </button>
          <button
            type="button"
            onClick={() => handleChangeSubTab('request')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
              activeSubTab === 'request'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            Request ke Admin
            {pendingRequestsCount > 0 && (
              <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-red-700 tabular-nums">
                ({pendingRequestsCount})
              </span>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
            <span className="w-2 h-2 rounded-full bg-emerald-600" />
            {isAdmin
              ? `${todayMasukCount} Jadwal Masuk (${todayHadirCount} Hadir)`
              : `${todayMasukCount} Jadwal Masuk`}
          </span>
          <span className="text-slate-300" aria-hidden="true">|</span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-600">
            <span className="w-2 h-2 rounded-full bg-slate-400" />
            {todayOffCount} Off / Libur
          </span>
        </div>
      </div>

      {/* TAB 1 (ADMIN ONLY): LOG ABSENSI OTOMATIS & PORTAL LOGIN */}
      {isAdmin && activeSubTab === 'gps' ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 sm:px-5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <p className="text-slate-700">
              Absensi <strong>Masuk</strong>, <strong>Pulang</strong>, dan <strong>Izin / Sakit</strong> dicatat otomatis dari <strong>Portal Login Awal</strong> (tanpa form manual di dalam dashboard) dan langsung tersinkron ke Google Spreadsheet &amp; Drive.
            </p>
            <span className="text-[11px] font-semibold text-red-700 inline-flex items-center gap-1 whitespace-nowrap">
              <Lock className="w-3.5 h-3.5" />
              Khusus Admin / Manager
            </span>
          </div>

          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Check-In Hari Ini</p>
              <p className="mt-1.5 text-xl sm:text-2xl font-bold text-emerald-700 tabular-nums">
                {adminTodayAttStats.masuk}
              </p>
              <p className="mt-1 text-xs text-slate-500">Dari portal login awal</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Check-Out Hari Ini</p>
              <p className="mt-1.5 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
                {adminTodayAttStats.pulang}
              </p>
              <p className="mt-1 text-xs text-slate-500">Target 5j / 10j (Full)</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Izin / Sakit Hari Ini</p>
              <p className="mt-1.5 text-xl sm:text-2xl font-bold text-amber-700 tabular-nums">
                {adminTodayAttStats.izin}
              </p>
              <p className="mt-1 text-xs text-slate-500">Tercatat lewat portal</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Sesi Login Hari Ini</p>
              <p className="mt-1.5 text-xl sm:text-2xl font-bold text-blue-700 tabular-nums">
                {adminTodayAttStats.logins}
              </p>
              <p className="mt-1 text-xs text-slate-500">Total log: {loginLogs.length}</p>
            </div>
          </section>

          {onSaveWaCcTags && (
            <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs sm:text-sm font-bold text-slate-900">
                    Teks CC Laporan Telegram
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Tulis teks biasa persis seperti yang ingin ditampilkan di akhir pesan Telegram (Check In, Check Out, Izin &amp; Close Shift).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={() => onSaveWaCcTags(normalizedCcText)}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50"
                >
                  Simpan Teks CC
                </button>
              </div>
              <div>
                <label htmlFor="absensi-cc-textarea" className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Blok Teks CC (multi-baris bebas)
                </label>
                <textarea
                  id="absensi-cc-textarea"
                  rows={4}
                  value={ccTextDraft}
                  disabled={readOnly}
                  onChange={(e) => setCcTextDraft(e.target.value)}
                  placeholder={'cc\n@~Nama Anggota 1\n@~Nama Anggota 2\n@~Nama Anggota 3'}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs leading-relaxed font-sans text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-400 resize-y"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>
                  Teks akan disisipkan apa adanya tanpa penambahan simbol atau perubahan karakter. Kosongkan jika tidak ingin menyertakan blok cc.
                </span>
                {normalizedCcText !== (waCcTags || '').replace(/\r\n/g, '\n').trim() && (
                  <span className="text-amber-700 font-semibold">Ada perubahan belum disimpan</span>
                )}
              </div>
            </section>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Automatic Attendance Feed */}
            <section className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-emerald-700" />
                  <h3 className="text-sm font-bold text-slate-900">Log Absensi Otomatis</h3>
                  <span className="text-xs font-semibold text-slate-500 tabular-nums">
                    ({records.length})
                  </span>
                </div>
                <input
                  type="text"
                  value={attSearchQuery}
                  onChange={(e) => setAttSearchQuery(e.target.value)}
                  placeholder="Cari nama / catatan / lokasi..."
                  aria-label="Cari log absensi"
                  className="min-h-[36px] w-full sm:w-52 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
                />
              </div>

              <div className="px-4 py-2.5 sm:px-5 border-b border-slate-100 bg-slate-50/60 overflow-x-auto clean-scroll">
                <div className="inline-flex items-center gap-1 rounded-xl bg-slate-200/70 p-1">
                  {(['Semua', 'Masuk', 'Pulang', 'Izin / Sakit'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        statusFilter === st
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div className="divide-y divide-slate-100 max-h-[580px] overflow-y-auto clean-scroll">
                {filteredAttendance.length === 0 ? (
                  <p className="p-8 text-center text-xs text-slate-500">
                    {records.length === 0
                      ? 'Belum ada absensi portal yang tercatat.'
                      : 'Tidak ada catatan absensi yang cocok dengan filter.'}
                  </p>
                ) : (
                  filteredAttendance.map((a) => {
                    const noteText = a.note || '';
                    const isLate = noteText.toLowerCase().includes('terlambat');
                    const isGrace = noteText.toLowerCase().includes('dalam toleransi');
                    const isEarly = noteText.toLowerCase().includes('lebih awal');
                    return (
                      <div key={a.id} className="px-4 py-3 sm:px-5 flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          {a.photo ? (
                            <button
                              type="button"
                              onClick={() => onOpenPhoto(a.photo, `Absensi_${a.employeeName}`)}
                              className="w-11 h-11 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-slate-100"
                            >
                              <img
                                src={a.photo}
                                alt={`Foto ${a.employeeName}`}
                                className="w-full h-full object-cover"
                              />
                            </button>
                          ) : a.driveUrl && isSafeHttpUrl(a.driveUrl) ? (
                            <a
                              href={a.driveUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="w-11 h-11 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 text-[10px] font-bold flex items-center justify-center shrink-0"
                            >
                              Drive
                            </a>
                          ) : (
                            <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 text-[10px] font-semibold flex items-center justify-center shrink-0">
                              Portal
                            </div>
                          )}
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              {a.employeeName}
                              {a.isRevised && (
                                <span className="ml-1.5 text-[11px] font-medium text-blue-700">
                                  (Koreksi)
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-slate-500 tabular-nums truncate">
                              {a.timestampText || formatDateTimeID(a.timestampISO)} · {a.location}
                            </p>
                            {noteText && (
                              <p
                                className={`text-[11px] leading-snug ${
                                  isLate
                                    ? 'text-red-700 font-semibold'
                                    : isEarly
                                      ? 'text-amber-700 font-semibold'
                                      : isGrace
                                        ? 'text-blue-700 font-semibold'
                                        : 'text-slate-600'
                                }`}
                              >
                                {noteText}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1.5 shrink-0">
                          <span
                            className={`text-xs font-bold whitespace-nowrap ${
                              a.status === 'Izin / Sakit'
                                ? 'text-amber-700'
                                : a.status === 'Pulang'
                                  ? isEarly
                                    ? 'text-amber-700'
                                    : 'text-blue-700'
                                  : isLate
                                    ? 'text-red-700'
                                    : 'text-emerald-700'
                            }`}
                          >
                            {a.status}
                          </span>
                          {isAdmin && (onOpenWaAttendance || onShareWaAttendance) && (
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              {onShareWaAttendance && (
                                <button
                                  type="button"
                                  onClick={() => void onShareWaAttendance(a)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                                  title={`Bagikan laporan absensi ${a.employeeName} ke WhatsApp`}
                                >
                                  <Share2 className="w-3 h-3" />
                                  Bagikan WA
                                </button>
                              )}
                              {onOpenWaAttendance && (
                                <button
                                  type="button"
                                  onClick={() => onOpenWaAttendance(a)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-800 hover:bg-sky-100 whitespace-nowrap"
                                  title={`Kirim laporan Telegram untuk ${a.employeeName}`}
                                >
                                  <MessageCircle className="w-3 h-3" />
                                  Telegram
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Portal Login Log Feed */}
            <section className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <LogIn className="w-4 h-4 text-red-700" />
                  <h3 className="text-sm font-bold text-slate-900">Riwayat Login Portal</h3>
                  <span className="text-xs font-semibold text-slate-500 tabular-nums">
                    ({loginLogs.length})
                  </span>
                </div>
                <input
                  type="text"
                  value={loginSearchQuery}
                  onChange={(e) => setLoginSearchQuery(e.target.value)}
                  placeholder="Cari petugas / posisi..."
                  aria-label="Cari riwayat login portal"
                  className="min-h-[36px] w-full sm:w-44 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
                />
              </div>

              <div className="divide-y divide-slate-100 max-h-[620px] overflow-y-auto clean-scroll">
                {filteredLoginLogs.length === 0 ? (
                  <p className="p-8 text-center text-xs text-slate-500">
                    {loginLogs.length === 0
                      ? 'Belum ada riwayat login portal.'
                      : 'Tidak ada data login yang cocok.'}
                  </p>
                ) : (
                  filteredLoginLogs.map((lg) => (
                    <div key={lg.id} className="px-4 py-3 sm:px-5 flex items-center gap-3">
                      {lg.photo ? (
                        <button
                          type="button"
                          onClick={() => onOpenPhoto(lg.photo, `Login_${lg.name}`)}
                          className="w-10 h-10 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-white"
                        >
                          <img src={lg.photo} alt={lg.name} className="w-full h-full object-cover" />
                        </button>
                      ) : lg.driveUrl && isSafeHttpUrl(lg.driveUrl) ? (
                        <a
                          href={lg.driveUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-10 h-10 rounded-xl border border-blue-200 bg-blue-50 text-blue-700 text-[10px] font-bold flex items-center justify-center shrink-0"
                        >
                          Drive
                        </a>
                      ) : (
                        <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold flex items-center justify-center shrink-0">
                          {lg.name.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-900 truncate">
                          {lg.name}{' '}
                          <span className="font-normal text-slate-500">· {lg.position}</span>
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums truncate">
                          {normalizeScheduleShift(lg.shift)} ·{' '}
                          {lg.timeText || formatDateTimeID(lg.timestampISO)}
                        </p>
                        <p className="text-[10px] text-slate-400 truncate">{lg.location}</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      ) : activeSubTab === 'jadwal' ? (
        /* TAB 2: JADWAL MASUK & LIBUR (6 JAM / HARI) */
        <div className="space-y-4">
          {/* KPI Cards (Hide presence/login KPI from non-Admin) */}
          <section className={`grid grid-cols-2 ${isAdmin ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-3.5`}>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Karyawan &amp; Manager Aktif</p>
              <p className="mt-1.5 text-xl sm:text-2xl font-bold text-slate-900 tabular-nums">
                {selectedStats.total} orang
              </p>
              <p className="mt-1 text-xs text-slate-500 truncate">
                {selectedStats.total <= 2
                  ? 'Mode 2 Karyawan: Pagi 07–12 · Siang 12–17 · Libur = Full'
                  : 'Target formasi: 6 karyawan + 1 Manager'}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Jadwal Masuk</p>
              <p className="mt-1.5 text-xl sm:text-2xl font-bold text-emerald-700 tabular-nums">
                {selectedStats.masukScheduled} orang
              </p>
              <p className="mt-1 text-xs text-slate-500 truncate">
                {selectedDateKey === todayWibKey ? 'Hari ini (WIB)' : formatFullDateId(selectedDateKey)}
              </p>
            </div>
            {isAdmin && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-medium text-slate-500">Tercatat Hadir / Login</p>
                <p className="mt-1.5 text-xl sm:text-2xl font-bold text-blue-700 tabular-nums">
                  {selectedStats.hadir} orang
                </p>
                <p className="mt-1 text-xs text-slate-500 truncate">
                  Sinkron otomatis portal login
                </p>
              </div>
            )}
            <div className="rounded-2xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Jadwal Off / Libur</p>
              <p className="mt-1.5 text-xl sm:text-2xl font-bold text-slate-700 tabular-nums">
                {selectedStats.offScheduled} orang
              </p>
              <p className="mt-1 text-xs text-slate-500 truncate">
                Maks. {MAX_OFF_DAYS_PER_WEEK} hari libur / minggu
              </p>
            </div>
          </section>

          {/* Compact Shift Rules & Admin Coverage Monitor */}
          {isAdmin ? (
            <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3 sm:px-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-slate-700" />
                  <h3 className="text-sm font-bold text-slate-900">
                    {weeklyCoverageRows[0]?.cov.isCompactTeam
                      ? 'Cakupan Shift Harian (Min. 1 Petugas / Shift · Libur = Shift Full)'
                      : `Formasi Tim & Cakupan Minimal ${MIN_NON_MANAGER_PER_SHIFT} Non-Manager / Shift`}
                  </h3>
                </div>
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  Pagi 07:00–12:00 · Siang 12:00–17:00 · Full 07:00–17:00 WIB
                </span>
              </div>

              <div className="p-4 sm:px-5 space-y-3">
                {activeEmployees.length > 2 && (
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs tabular-nums">
                    {(Object.keys(TEAM_ROLE_QUOTA_TARGET) as Array<keyof typeof TEAM_ROLE_QUOTA_TARGET>).map(
                      (roleKey) => {
                        const current = roleQuotaCounts[roleKey];
                        const target = TEAM_ROLE_QUOTA_TARGET[roleKey];
                        const matched = current === target;
                        return (
                          <span
                            key={roleKey}
                            className={matched ? 'text-slate-700' : 'text-amber-700 font-semibold'}
                          >
                            {roleKey}:{' '}
                            <strong className="font-mono">
                              {current}/{target}
                            </strong>
                          </span>
                        );
                      }
                    )}
                  </div>
                )}

                <div className="overflow-x-auto clean-scroll">
                  <div className="grid grid-cols-7 gap-2 min-w-[640px] text-center text-[11px] tabular-nums">
                    {weeklyCoverageRows.map(({ col, cov }) => {
                      const ok = cov.pagiOk && cov.siangOk;
                      const pagiDisplay = cov.isCompactTeam ? cov.pagiTotalCount : cov.pagiNonManagerCount;
                      const siangDisplay = cov.isCompactTeam ? cov.siangTotalCount : cov.siangNonManagerCount;
                      return (
                        <div
                          key={col.dateKey}
                          className={`rounded-xl border px-2 py-2 ${
                            ok
                              ? 'border-slate-200 bg-slate-50/70'
                              : 'border-amber-300 bg-amber-50/80'
                          }`}
                        >
                          <p className="font-bold text-slate-800">{col.shortDay}</p>
                          <p className={`mt-1 font-mono ${cov.pagiOk ? 'text-emerald-700' : 'text-amber-800 font-bold'}`}>
                            Pagi: {pagiDisplay}
                          </p>
                          <p className={`font-mono ${cov.siangOk ? 'text-emerald-700' : 'text-amber-800 font-bold'}`}>
                            Siang: {siangDisplay}
                          </p>
                          {cov.fullCount > 0 && (
                            <p className="font-mono text-[10px] font-bold text-amber-800 mt-0.5">
                              Full: {cov.fullCount}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {weeklyCoverageWarnings.length > 0 && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 space-y-1">
                    <p className="font-bold inline-flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                      {weeklyCoverageRows[0]?.cov.isCompactTeam
                        ? 'Peringatan: Ada Shift Belum Terisi'
                        : `Peringatan: Shift Kurang dari ${MIN_NON_MANAGER_PER_SHIFT} Karyawan Non-Manager`}
                    </p>
                    <p className="leading-relaxed">{weeklyCoverageWarnings.join(' · ')}</p>
                  </div>
                )}
              </div>
            </section>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 sm:px-5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 tabular-nums">
              <span>
                <strong className="text-slate-900">Jam Kerja Shift:</strong> Shift Pagi{' '}
                <span className="font-mono">07:00–12:00 WIB</span> · Shift Siang{' '}
                <span className="font-mono">12:00–17:00 WIB</span> · Shift Full (saat rekan libur){' '}
                <span className="font-mono">07:00–17:00 WIB</span>
              </span>
              <span className="text-[11px] text-slate-500">
                Libur maks. {MAX_OFF_DAYS_PER_WEEK} hari/minggu · Status absensi hanya tampil untuk Admin
              </span>
            </div>
          )}

          {/* Controls & Week Navigation */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:px-5 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedDateKey(addDaysToDateKey(selectedDateKey, -7))}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  title="Minggu Sebelumnya"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <input
                  type="date"
                  value={selectedDateKey}
                  onChange={(e) => {
                    if (e.target.value) setSelectedDateKey(e.target.value);
                  }}
                  aria-label="Pilih tanggal jadwal"
                  className="min-h-[38px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800 tabular-nums focus:bg-white"
                />
                <button
                  type="button"
                  onClick={() => setSelectedDateKey(addDaysToDateKey(selectedDateKey, 7))}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  title="Minggu Berikutnya"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                {selectedDateKey !== todayWibKey && (
                  <button
                    type="button"
                    onClick={() => setSelectedDateKey(todayWibKey)}
                    className="min-h-[38px] rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                  >
                    Kembali ke Hari Ini
                  </button>
                )}
                <span className="text-xs font-semibold text-slate-600 ml-1">
                  {formatFullDateId(selectedDateKey)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={scheduleSearch}
                  onChange={(e) => setScheduleSearch(e.target.value)}
                  placeholder="Cari nama / jabatan..."
                  aria-label="Cari karyawan di jadwal"
                  className="min-h-[38px] w-full sm:w-52 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
                />
                {canManageSchedule ? (
                  <>
                    <button
                      type="button"
                      onClick={openSwapScheduleModal}
                      className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
                    >
                      <ArrowLeftRight className="w-4 h-4 text-red-700" />
                      Tukar Jadwal
                    </button>
                    <button
                      type="button"
                      onClick={openRandomScheduleModal}
                      className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
                    >
                      <Shuffle className="w-4 h-4 text-red-700" />
                      Acak Jadwal
                    </button>
                    <button
                      type="button"
                      onClick={openAddEmployeeModal}
                      className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl bg-red-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-800 transition-colors whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" />
                      Tambah Karyawan
                    </button>
                  </>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        openQuickRequestFromSchedule('jadwal', 'tukar_jadwal', activeUserName)
                      }
                      className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
                    >
                      <ArrowLeftRight className="w-4 h-4 text-red-700" />
                      Request Tukar
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openQuickRequestFromSchedule('jadwal', 'ubah_jadwal', activeUserName)
                      }
                      className="inline-flex items-center gap-1.5 min-h-[38px] rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-700 hover:bg-red-100 transition-colors whitespace-nowrap"
                    >
                      <MessageSquarePlus className="w-4 h-4" />
                      Request ke Admin
                    </button>
                  </div>
                )}
              </div>
            </div>

            <p className="text-[11px] text-slate-500 leading-relaxed">
              {canManageSchedule
                ? `Klik sel tanggal (Sen–Min) untuk ubah Masuk / Off pada tanggal tertentu, atau klik "Atur Pola" untuk mengubah hari kerja mingguan (maks. ${MAX_OFF_DAYS_PER_WEEK} hari libur). Semua perubahan otomatis tersinkron ke Google Sheets & Drive.`
                : 'Mode posisi non-Admin hanya menampilkan jadwal Masuk & Off karyawan (read-only) tanpa status absensi maupun riwayat login.'}
            </p>
          </section>

          {/* Weekly Matrix Table */}
          <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3 sm:px-5 border-b border-slate-100 flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Jadwal Mingguan Masuk &amp; Libur (WIB)
              </h3>
              <span className="text-xs font-semibold text-slate-500 tabular-nums">
                {weekColumns[0]?.dateLabel} – {weekColumns[6]?.dateLabel}
              </span>
            </div>

            {filteredScheduleRoster.length === 0 ? (
              <p className="p-8 text-center text-xs text-slate-500">
                {employees.length === 0
                  ? 'Belum ada data karyawan. Manager dapat menambahkan karyawan baru lewat tombol Tambah Karyawan.'
                  : 'Tidak ada karyawan yang cocok dengan pencarian.'}
              </p>
            ) : (
              <div className="overflow-x-auto clean-scroll">
                <table className="w-full text-left border-collapse min-w-[820px]">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4 w-56">Karyawan &amp; Pola Mingguan</th>
                      <th className="py-3 px-3 w-48">
                        {isAdmin ? 'Status Kehadiran' : 'Jadwal'}{' '}
                        {selectedDateKey === todayWibKey ? 'Hari Ini' : 'Tanggal Dipilih'}
                      </th>
                      {weekColumns.map((col) => {
                        const isSelected = col.dateKey === selectedDateKey;
                        return (
                          <th key={col.dateKey} className="py-2 px-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => setSelectedDateKey(col.dateKey)}
                              className={`w-full rounded-lg px-2 py-1 text-center transition-colors ${
                                isSelected
                                  ? 'bg-red-700 text-white'
                                  : col.isToday
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    : 'hover:bg-slate-200/70 text-slate-700'
                              }`}
                            >
                              <span className="block text-[11px] font-extrabold">{col.shortDay}</span>
                              <span className="block text-[10px] font-medium opacity-85 tabular-nums">
                                {col.dateLabel}
                              </span>
                            </button>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredScheduleRoster.map((row) => {
                      const emp = row.employee;
                      const isInactive = emp.active === false;
                      const empShiftRule = getShiftRule(emp.defaultShift);
                      const weeklyStats = computeEmployeeWeeklyHours(emp, selectedDateKey);
                      return (
                        <tr
                          key={emp.id}
                          className={isInactive ? 'bg-slate-50/70 opacity-75' : 'hover:bg-slate-50/50'}
                        >
                          <td className="py-3 px-4 align-top">
                            <div className="flex items-start gap-2.5 min-w-0">
                              {emp.photo ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    isAdmin && onOpenPhoto(emp.photo || '', `Foto Wajah · ${emp.name}`)
                                  }
                                  className={`w-10 h-10 rounded-full overflow-hidden border border-slate-200 bg-slate-100 shrink-0 ${
                                    isAdmin ? 'cursor-pointer hover:ring-2 hover:ring-red-200' : 'cursor-default'
                                  }`}
                                  title={isAdmin ? `Lihat foto ${emp.name}` : emp.name}
                                >
                                  <img
                                    src={emp.photo}
                                    alt={emp.name}
                                    className="w-full h-full object-cover"
                                  />
                                </button>
                              ) : (
                                <div className="w-10 h-10 rounded-full border border-slate-200 bg-slate-100 flex items-center justify-center text-xs font-extrabold text-slate-500 shrink-0">
                                  {emp.name
                                    .split(/\s+/)
                                    .slice(0, 2)
                                    .map((part) => part[0]?.toUpperCase() || '')
                                    .join('') || '?'}
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="font-bold text-slate-900 truncate">
                                  {emp.name}
                                  {isInactive && (
                                    <span className="ml-1.5 text-[10px] font-semibold text-slate-500">
                                      (Non-Aktif)
                                    </span>
                                  )}
                                </p>
                                <p className="text-[11px] font-semibold text-slate-600 mt-0.5 tabular-nums">
                                  {emp.role} · {empShiftRule.shortLabel}
                                </p>
                                <p className="text-[10px] text-slate-500 mt-0.5 tabular-nums">
                                  {weeklyStats.workDaysCount} masuk · {weeklyStats.offDaysCount} off ·{' '}
                                  <strong className="text-slate-700">{weeklyStats.totalHours} jam/mgg</strong>
                                </p>
                                {isAdmin && (
                                  <div className="mt-0.5 space-y-0.5">
                                    <p
                                      className={`text-[10px] font-semibold ${
                                        emp.photo ? 'text-emerald-700' : 'text-amber-700'
                                      }`}
                                    >
                                      {emp.photo ? 'Foto scan wajah aktif' : 'Belum ada foto wajah'}
                                    </p>
                                    <p className="text-[10px] text-slate-500 tabular-nums">
                                      Berkas:{' '}
                                      <span className={emp.ktpPhoto || emp.ktpDriveUrl ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                                        KTP
                                      </span>{' '}
                                      ·{' '}
                                      <span className={emp.kkPhoto || emp.kkDriveUrl ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                                        KK
                                      </span>{' '}
                                      ·{' '}
                                      <span className={emp.phone ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                                        HP
                                      </span>{' '}
                                      ·{' '}
                                      <span className={emp.homeSharelocUrl || (emp.homeLat != null && emp.homeLng != null) ? 'text-emerald-700 font-semibold' : 'text-slate-400'}>
                                        Maps
                                      </span>
                                    </p>
                                  </div>
                                )}
                              </div>
                            </div>
                            {canManageSchedule && (
                              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditEmployeeModal(emp)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  Atur Pola
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDossierTarget(emp)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                                  title={`Upload KTP, KK, OCR, kontak & shareloc ${emp.name}`}
                                >
                                  <FileScan className="w-3 h-3" />
                                  Data / OCR
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(emp)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                                  title={`Hapus ${emp.name}`}
                                >
                                  <Trash2 className="w-3 h-3" />
                                  Hapus
                                </button>
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3 align-top">
                            {isAdmin ? (
                              <div className="space-y-1">
                                <span
                                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-bold ${
                                    row.presence === 'masuk_hadir' || row.presence === 'masuk_pulang'
                                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                      : row.presence === 'masuk_luar_jadwal'
                                        ? 'border-blue-200 bg-blue-50 text-blue-800'
                                        : row.presence === 'izin_sakit'
                                          ? 'border-amber-200 bg-amber-50 text-amber-800'
                                          : row.presence === 'masuk_belum_absen'
                                            ? 'border-amber-200 bg-amber-50/70 text-amber-900'
                                            : 'border-slate-200 bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                      row.presence === 'masuk_hadir' || row.presence === 'masuk_pulang'
                                        ? 'bg-emerald-600'
                                        : row.presence === 'masuk_luar_jadwal'
                                          ? 'bg-blue-600'
                                          : row.presence === 'izin_sakit' ||
                                              row.presence === 'masuk_belum_absen'
                                            ? 'bg-amber-500'
                                            : 'bg-slate-400'
                                    }`}
                                  />
                                  {row.presenceLabel}
                                </span>
                                <p className="text-[11px] text-slate-500 tabular-nums">
                                  {row.schedule.status === 'Masuk'
                                    ? `Jadwal: ${getShiftRule(row.schedule.shift).shortLabel}`
                                    : 'Jadwal: Off / Libur'}
                                  {row.schedule.note ? ` · ${row.schedule.note}` : ''}
                                </p>
                                {row.lastTimestampText && (
                                  <p className="text-[10px] text-slate-400 tabular-nums truncate max-w-[180px]">
                                    {row.lastTimestampText}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-1">
                                <span
                                  className={`inline-flex items-center rounded-lg border px-2 py-1 text-[11px] font-bold ${
                                    row.schedule.status === 'Masuk'
                                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                      : 'border-slate-200 bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {row.schedule.status === 'Masuk' ? 'Jadwal Masuk' : 'Off / Libur'}
                                </span>
                                <p className="text-[11px] text-slate-500 tabular-nums">
                                  {row.schedule.status === 'Masuk'
                                    ? getShiftRule(row.schedule.shift).shortLabel
                                    : 'Libur sesuai jadwal'}
                                  {row.schedule.note ? ` · ${row.schedule.note}` : ''}
                                </p>
                              </div>
                            )}
                          </td>

                          {weekColumns.map((col) => {
                            const cellSched = resolveEmployeeScheduleForDate(emp, col.dateKey);
                            const isMasuk = cellSched.status === 'Masuk';
                            const cellShiftNorm = isMasuk ? normalizeScheduleShift(cellSched.shift) : null;
                            const isFullShift = cellShiftNorm === 'Shift Full';
                            const is8hShift =
                              cellShiftNorm === 'Shift Pagi 8J' || cellShiftNorm === 'Shift Siang 8J';
                            const isOverride = cellSched.source === 'override';
                            const isSelectedCol = col.dateKey === selectedDateKey;
                            const cellStyle = isMasuk
                              ? isFullShift
                                ? 'border-amber-300 bg-amber-50 text-amber-900'
                                : is8hShift
                                  ? 'border-blue-300 bg-blue-50/80 text-blue-900'
                                  : isOverride
                                    ? 'border-emerald-400 bg-emerald-50 text-emerald-900'
                                    : 'border-emerald-200 bg-emerald-50/60 text-emerald-800'
                              : isOverride
                                ? 'border-amber-300 bg-amber-50 text-amber-900'
                                : 'border-slate-200 bg-slate-50 text-slate-500';
                            const content = (
                              <div
                                className={`w-full rounded-xl border px-1.5 py-2 text-center transition-colors ${cellStyle} ${
                                  isSelectedCol ? 'ring-1 ring-red-400/70' : ''
                                }`}
                              >
                                <span className="block text-[11px] font-extrabold leading-tight">
                                  {isMasuk ? (isFullShift ? 'Full' : 'Masuk') : 'Off'}
                                </span>
                                <span className="block text-[10px] font-medium mt-0.5 truncate tabular-nums">
                                  {isMasuk ? compactShiftLabel(cellSched.shift) : 'Libur'}
                                </span>
                                {isOverride && (
                                  <span className="block text-[10px] font-semibold text-blue-700 mt-0.5">
                                    Khusus
                                  </span>
                                )}
                              </div>
                            );
                            return (
                              <td key={col.dateKey} className="py-2.5 px-1.5 align-middle">
                                {canManageSchedule && !isInactive ? (
                                  <button
                                    type="button"
                                    onClick={() => openDateOverrideModal(emp, col.dateKey)}
                                    title={`Ubah jadwal ${emp.name} pada ${col.fullDay} (${col.dateLabel})`}
                                    className="w-full hover:opacity-85 transition-opacity text-left"
                                  >
                                    {content}
                                  </button>
                                ) : (
                                  content
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Daily Schedule Breakdown (Presence statuses strictly Admin-only) */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3 sm:px-5 border-b border-slate-100 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 text-emerald-700" />
                  <h3 className="text-sm font-bold text-slate-900">
                    Jadwal Masuk ({formatFullDateId(selectedDateKey)})
                  </h3>
                </div>
                <span className="text-xs font-bold text-emerald-700 tabular-nums">
                  {selectedDayRoster.filter((r) => r.schedule.status === 'Masuk').length} orang
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {selectedDayRoster.filter((r) => r.schedule.status === 'Masuk').length === 0 ? (
                  <p className="p-5 text-center text-xs text-slate-500">
                    Tidak ada karyawan terjadwal masuk pada tanggal ini.
                  </p>
                ) : (
                  selectedDayRoster
                    .filter((r) => r.schedule.status === 'Masuk')
                    .map((item) => {
                      const isPresent =
                        item.presence === 'masuk_hadir' || item.presence === 'masuk_pulang';
                      const rule = getShiftRule(item.schedule.shift);
                      return (
                        <div
                          key={item.employee.id}
                          className="px-4 py-3 sm:px-5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              {item.employee.name}{' '}
                              <span className="font-normal text-slate-500">
                                · {item.employee.role}
                              </span>
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5 truncate tabular-nums">
                              {rule.shortLabel} WIB
                              {item.schedule.note ? ` · ${item.schedule.note}` : ''}
                              {isAdmin && item.lastTimestampText
                                ? ` · ${item.lastTimestampText}`
                                : ''}
                            </p>
                          </div>
                          {isAdmin ? (
                            <div className="flex flex-col items-end gap-1 shrink-0">
                              <span
                                className={`inline-flex items-center gap-1.5 text-xs font-bold whitespace-nowrap ${
                                  isPresent
                                    ? 'text-emerald-700'
                                    : item.presence === 'izin_sakit'
                                      ? 'text-amber-700'
                                      : 'text-slate-600'
                                }`}
                              >
                                {isPresent ? (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                ) : (
                                  <Clock className="w-3.5 h-3.5 text-amber-600" />
                                )}
                                {isPresent
                                  ? item.presence === 'masuk_pulang'
                                    ? 'Sudah Pulang'
                                    : 'Hadir'
                                  : item.presence === 'izin_sakit'
                                    ? 'Izin / Sakit'
                                    : 'Belum Absen'}
                              </span>
                              {(() => {
                                if (!isPresent || (!onShareWaAttendance && !onOpenWaAttendance)) {
                                  return null;
                                }
                                const empKey = item.employee.name.trim().toLowerCase();
                                const openAttRec = records.find(
                                  (r) =>
                                    r.employeeName.trim().toLowerCase() === empKey &&
                                    (r.status === 'Masuk' || r.status === 'Hadir') &&
                                    Boolean(r.timestampISO) &&
                                    getWibDateKey(r.timestampISO) === selectedDateKey
                                );
                                const closeAttRec = records.find(
                                  (r) =>
                                    r.employeeName.trim().toLowerCase() === empKey &&
                                    r.status === 'Pulang' &&
                                    Boolean(r.timestampISO) &&
                                    getWibDateKey(r.timestampISO) === selectedDateKey
                                );
                                if (!openAttRec && !closeAttRec) return null;
                                const showSuffix = Boolean(openAttRec && closeAttRec);
                                return (
                                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                                    {openAttRec && onShareWaAttendance && (
                                      <button
                                        type="button"
                                        onClick={() => void onShareWaAttendance(openAttRec)}
                                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                                        title={`Bagikan absensi open shift ${item.employee.name} ke WhatsApp`}
                                      >
                                        <Share2 className="w-3 h-3" />
                                        {showSuffix ? 'WA Masuk' : 'Bagikan WA'}
                                      </button>
                                    )}
                                    {openAttRec && onOpenWaAttendance && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenWaAttendance(openAttRec)}
                                        className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-800 hover:bg-sky-100 whitespace-nowrap"
                                        title={`Kirim laporan Telegram absensi masuk ${item.employee.name}`}
                                      >
                                        <MessageCircle className="w-3 h-3" />
                                        {showSuffix ? 'TG Masuk' : 'Telegram'}
                                      </button>
                                    )}
                                    {closeAttRec && onShareWaAttendance && (
                                      <button
                                        type="button"
                                        onClick={() => void onShareWaAttendance(closeAttRec)}
                                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2 py-0.5 text-[10px] font-bold text-emerald-800 hover:bg-emerald-50 whitespace-nowrap"
                                        title={`Bagikan absensi close shift / pulang ${item.employee.name} ke WhatsApp`}
                                      >
                                        <Share2 className="w-3 h-3" />
                                        {showSuffix ? 'WA Pulang' : 'Bagikan WA'}
                                      </button>
                                    )}
                                    {closeAttRec && onOpenWaAttendance && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenWaAttendance(closeAttRec)}
                                        className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2 py-0.5 text-[10px] font-bold text-sky-800 hover:bg-sky-50 whitespace-nowrap"
                                        title={`Kirim laporan Telegram absensi pulang ${item.employee.name}`}
                                      >
                                        <MessageCircle className="w-3 h-3" />
                                        {showSuffix ? 'TG Pulang' : 'Telegram'}
                                      </button>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          ) : (
                            <span className="text-xs font-semibold text-emerald-700 shrink-0 tabular-nums">
                              {rule.name}
                            </span>
                          )}
                        </div>
                      );
                    })
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-4 py-3 sm:px-5 border-b border-slate-100 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <UserX className="w-4 h-4 text-slate-600" />
                  <h3 className="text-sm font-bold text-slate-900">
                    Jadwal Off / Libur ({formatFullDateId(selectedDateKey)})
                  </h3>
                </div>
                <span className="text-xs font-bold text-slate-600 tabular-nums">
                  {selectedDayRoster.filter((r) => r.schedule.status === 'Off').length} orang
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {selectedDayRoster.filter((r) => r.schedule.status === 'Off').length === 0 ? (
                  <p className="p-5 text-center text-xs text-slate-500">
                    Semua karyawan terjadwal masuk pada tanggal ini.
                  </p>
                ) : (
                  selectedDayRoster
                    .filter((r) => r.schedule.status === 'Off')
                    .map((item) => (
                      <div
                        key={item.employee.id}
                        className="px-4 py-3 sm:px-5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {item.employee.name}{' '}
                            <span className="font-normal text-slate-500">
                              · {item.employee.role}
                            </span>
                          </p>
                          <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                            {item.schedule.source === 'override'
                              ? `Libur khusus${item.schedule.note ? ` · ${item.schedule.note}` : ''}`
                              : item.employee.active === false
                                ? 'Karyawan non-aktif'
                                : 'Libur sesuai pola mingguan'}
                          </p>
                        </div>
                        <span
                          className={`text-xs font-bold shrink-0 ${
                            isAdmin && item.presence === 'masuk_luar_jadwal'
                              ? 'text-blue-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {isAdmin && item.presence === 'masuk_luar_jadwal'
                            ? 'Hadir (Luar Jadwal)'
                            : 'Off / Libur'}
                        </span>
                      </div>
                    ))
                )}
              </div>
            </div>
          </section>
        </div>
      ) : (
        /* TAB 3: REQUEST KE ADMIN (TERISOLASI PER PENGGUNA UNTUK NON-ADMIN) */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <form
            onSubmit={handleRequestFormSubmit}
            className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white overflow-hidden"
          >
            <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900">
                Ajukan Request ke Admin / Manager
              </h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Permintaan data karyawan, perubahan jadwal Masuk/Off, atau koreksi absensi otomatis tersinkron ke Google Sheets &amp; Drive.
              </p>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              {readOnly && (
                <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-xs font-semibold text-blue-800">
                  Mode Pengawas (Read-Only): hanya dapat melihat daftar request.
                </div>
              )}

              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Kategori Permintaan *
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'jadwal', label: 'Jadwal' },
                      { id: 'absensi', label: 'Absensi' },
                      { id: 'karyawan', label: 'Karyawan' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={readOnly}
                      onClick={() => handleReqTypeChange(opt.id)}
                      className={`min-h-[40px] rounded-xl border px-2 py-1.5 text-xs font-bold transition-colors ${
                        reqType === opt.id
                          ? 'border-red-600 bg-red-50 text-red-800'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="req-action" className="block text-xs font-semibold text-slate-700 mb-1">
                  Jenis Request *
                </label>
                <select
                  id="req-action"
                  disabled={readOnly}
                  value={reqActionKind}
                  onChange={(e) => setReqActionKind(e.target.value as AdminRequestActionKind)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                >
                  {reqType === 'jadwal' && (
                    <>
                      <option value="tukar_jadwal">Tukar Jadwal Shift / Hari Kerja (Sesama Karyawan)</option>
                      <option value="ubah_jadwal">Ubah Jadwal Masuk &amp; Off</option>
                      <option value="permintaan_data">Permintaan Data / Rekap Jadwal</option>
                    </>
                  )}
                  {reqType === 'absensi' && (
                    <>
                      <option value="koreksi_absensi">Koreksi / Susulan Data Absensi</option>
                      <option value="permintaan_data">Permintaan Data / Rekap Absensi</option>
                    </>
                  )}
                  {reqType === 'karyawan' && (
                    <>
                      <option value="tambah_karyawan">Tambah Data Karyawan Baru</option>
                      <option value="ubah_karyawan">Ubah Data / Posisi Karyawan</option>
                      <option value="permintaan_data">Permintaan Data Master Karyawan</option>
                    </>
                  )}
                </select>
              </div>

              {reqActionKind === 'tukar_jadwal' ? (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'harian', label: 'Tukar Tanggal / Shift' },
                        { id: 'pola', label: 'Tukar Pola Mingguan' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={readOnly}
                        onClick={() => setReqSwapScope(opt.id)}
                        className={`min-h-[38px] rounded-xl border px-2.5 text-xs font-bold transition-colors ${
                          reqSwapScope === opt.id
                            ? 'border-red-600 bg-red-50 text-red-800'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="req-swap-a" className="block text-xs font-semibold text-slate-700 mb-1">
                        Karyawan 1 *
                      </label>
                      <select
                        id="req-swap-a"
                        disabled={readOnly}
                        value={effectiveReqEmpAId}
                        onChange={(e) => setReqSwapEmpAId(e.target.value)}
                        className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs"
                      >
                        {activeEmployees.map((emp) => (
                          <option key={emp.id} value={emp.id}>
                            {emp.name} ({emp.role})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="req-swap-b" className="block text-xs font-semibold text-slate-700 mb-1">
                        Tukar dengan Karyawan 2 *
                      </label>
                      <select
                        id="req-swap-b"
                        disabled={readOnly}
                        value={effectiveReqEmpBId}
                        onChange={(e) => setReqSwapEmpBId(e.target.value)}
                        className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs"
                      >
                        {activeEmployees
                          .filter((emp) => emp.id !== effectiveReqEmpAId)
                          .map((emp) => (
                            <option key={emp.id} value={emp.id}>
                              {emp.name} ({emp.role})
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>

                  {reqSwapScope === 'harian' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="req-swap-date-a" className="block text-xs font-semibold text-slate-700 mb-1">
                          Tanggal 1 *
                        </label>
                        <input
                          id="req-swap-date-a"
                          type="date"
                          required
                          disabled={readOnly}
                          value={reqTargetDate}
                          onChange={(e) => {
                            const next = e.target.value;
                            if (reqSwapDateB === reqTargetDate) setReqSwapDateB(next);
                            setReqTargetDate(next);
                          }}
                          className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs tabular-nums"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label htmlFor="req-swap-date-b" className="text-xs font-semibold text-slate-700">
                            Tanggal 2 *
                          </label>
                          {reqSwapDateB !== reqTargetDate && (
                            <button
                              type="button"
                              onClick={() => setReqSwapDateB(reqTargetDate)}
                              className="text-[10px] font-bold text-red-700 hover:underline"
                            >
                              Samakan tanggal
                            </button>
                          )}
                        </div>
                        <input
                          id="req-swap-date-b"
                          type="date"
                          required
                          disabled={readOnly}
                          value={reqSwapDateB}
                          onChange={(e) => setReqSwapDateB(e.target.value)}
                          className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs tabular-nums"
                        />
                      </div>
                    </div>
                  )}

                  {reqSwapPreview?.ok && (
                    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 space-y-1.5 text-[11px]">
                      <p className="font-bold text-slate-800">
                        Pratinjau Sebelum → Sesudah
                      </p>
                      {reqSwapPreview.previewRows.map((row, idx) => (
                        <div
                          key={`${row.employeeId}-${row.label}-${idx}`}
                          className="flex flex-wrap items-center justify-between gap-1 text-slate-600 tabular-nums"
                        >
                          <span className="font-semibold text-slate-800 truncate">
                            {row.employeeName}{' '}
                            <span className="font-normal text-slate-400">({row.label})</span>
                          </span>
                          <span>
                            {row.beforeText} →{' '}
                            <strong className="text-emerald-700">{row.afterText}</strong>
                          </span>
                        </div>
                      ))}
                      {reqSwapPreview.noChange && (
                        <p className="text-amber-700 font-semibold pt-0.5">
                          Jadwal kedua karyawan sudah sama persis.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div>
                  <label htmlFor="req-target-name" className="block text-xs font-semibold text-slate-700 mb-1">
                    {reqActionKind === 'tambah_karyawan'
                      ? 'Nama Karyawan Baru *'
                      : 'Nama Karyawan Terkait *'}
                  </label>
                  <input
                    id="req-target-name"
                    type="text"
                    required
                    disabled={readOnly}
                    list={canManageSchedule ? 'kdkmp-employee-names' : undefined}
                    value={reqTargetName}
                    onChange={(e) => setReqTargetName(e.target.value)}
                    placeholder="Ketik nama lengkap karyawan"
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                  />
                </div>
              )}

              {(reqActionKind === 'ubah_jadwal' || reqActionKind === 'koreksi_absensi') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="req-date" className="block text-xs font-semibold text-slate-700 mb-1">
                      Tanggal *
                    </label>
                    <input
                      id="req-date"
                      type="date"
                      required
                      disabled={readOnly}
                      value={reqTargetDate}
                      onChange={(e) => setReqTargetDate(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
                    />
                  </div>
                  {reqActionKind === 'ubah_jadwal' ? (
                    <div>
                      <label htmlFor="req-sched-status" className="block text-xs font-semibold text-slate-700 mb-1">
                        Jadwal Diminta *
                      </label>
                      <select
                        id="req-sched-status"
                        disabled={readOnly}
                        value={reqScheduleStatus}
                        onChange={(e) => setReqScheduleStatus(e.target.value as ScheduleDayStatus)}
                        className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                      >
                        <option value="Masuk">Masuk</option>
                        <option value="Off">Off / Libur</option>
                      </select>
                    </div>
                  ) : (
                    <div>
                      <label htmlFor="req-att-status" className="block text-xs font-semibold text-slate-700 mb-1">
                        Status Absensi *
                      </label>
                      <select
                        id="req-att-status"
                        disabled={readOnly}
                        value={reqAttendanceStatus}
                        onChange={(e) =>
                          setReqAttendanceStatus(e.target.value as AttendanceRecord['status'])
                        }
                        className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                      >
                        <option value="Masuk">Absen Masuk</option>
                        <option value="Pulang">Absen Pulang</option>
                        <option value="Izin / Sakit">Izin / Sakit</option>
                      </select>
                    </div>
                  )}
                </div>
              )}

              {reqActionKind === 'ubah_jadwal' && reqScheduleStatus === 'Masuk' && (
                <div>
                  <label htmlFor="req-shift" className="block text-xs font-semibold text-slate-700 mb-1">
                    Shift Masuk Diminta
                  </label>
                  <select
                    id="req-shift"
                    disabled={readOnly}
                    value={normalizeScheduleShift(reqShift)}
                    onChange={(e) => setReqShift(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                  >
                    {SCHEDULE_SHIFTS.map((sh) => (
                      <option key={sh} value={sh}>
                        {SHIFT_TIME_RULES[sh].shortLabel} WIB
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {reqNeedsWorkDays && (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="req-role" className="block text-xs font-semibold text-slate-700 mb-1">
                        Posisi / Jabatan
                      </label>
                      <select
                        id="req-role"
                        disabled={readOnly}
                        value={reqTargetRole}
                        onChange={(e) => setReqTargetRole(e.target.value)}
                        className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs"
                      >
                        {PORTAL_POSITIONS.map((pos) => (
                          <option key={pos} value={pos}>
                            {pos}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="req-emp-shift" className="block text-xs font-semibold text-slate-700 mb-1">
                        Shift Utama
                      </label>
                      <select
                        id="req-emp-shift"
                        disabled={readOnly}
                        value={normalizeScheduleShift(reqShift)}
                        onChange={(e) => setReqShift(e.target.value)}
                        className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs"
                      >
                        {SCHEDULE_SHIFTS.map((sh) => (
                          <option key={sh} value={sh}>
                            {SHIFT_TIME_RULES[sh].shortLabel} WIB
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-slate-700">
                        Usulan Hari Kerja (maks. {MAX_OFF_DAYS_PER_WEEK} libur)
                      </span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          reqWorkDaysValidation.ok ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {reqWorkDaysValidation.workCount} masuk · {reqWorkDaysValidation.offCount} off
                      </span>
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                      {WEEK_DAY_OPTIONS.map((d) => {
                        const selected = reqWorkDays.includes(d.dayIndex);
                        return (
                          <button
                            key={d.dayIndex}
                            type="button"
                            disabled={readOnly}
                            onClick={() => toggleReqWorkDay(d.dayIndex)}
                            className={`rounded-lg border py-1.5 text-center text-[11px] font-bold transition-colors ${
                              selected
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                                : 'border-slate-200 bg-white text-slate-500'
                            }`}
                          >
                            {d.short}
                          </button>
                        );
                      })}
                    </div>
                    {!reqWorkDaysValidation.ok && (
                      <p className="text-[11px] font-semibold text-red-700">
                        {reqWorkDaysValidation.error}
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="req-reason" className="block text-xs font-semibold text-slate-700 mb-1">
                  Alasan &amp; Keterangan Lengkap *
                </label>
                <textarea
                  id="req-reason"
                  rows={3}
                  required
                  disabled={readOnly}
                  value={reqReason}
                  onChange={(e) => setReqReason(e.target.value)}
                  placeholder="Contoh: Tukar shift pagi karena keperluan keluarga / koreksi absen masuk portal"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:bg-white"
                />
              </div>

              <button
                type="submit"
                disabled={
                  readOnly ||
                  !reqReason.trim() ||
                  (reqActionKind === 'tukar_jadwal'
                    ? !reqSwapPreview?.ok || reqSwapPreview.noChange
                    : !reqTargetName.trim() || (reqNeedsWorkDays && !reqWorkDaysValidation.ok))
                }
                className="w-full min-h-[44px] rounded-xl bg-red-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-45 transition-colors inline-flex items-center justify-center gap-2"
              >
                <Send className="w-4 h-4" />
                Kirim Request ke Admin
              </button>
            </div>
          </form>

          <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-red-700" />
                <h3 className="text-sm font-bold text-slate-900">
                  {isAdmin
                    ? 'Daftar Request Karyawan & Persetujuan Admin'
                    : 'Riwayat Request Anda'}
                </h3>
                <span className="text-xs font-semibold text-slate-500 tabular-nums">
                  ({visibleRequests.length})
                </span>
              </div>
              <input
                type="text"
                value={reqSearch}
                onChange={(e) => setReqSearch(e.target.value)}
                placeholder="Cari nama / keterangan..."
                aria-label="Cari request admin"
                className="min-h-[36px] w-full sm:w-48 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs focus:bg-white"
              />
            </div>

            <div className="px-4 py-2.5 sm:px-5 border-b border-slate-100 bg-slate-50/60 flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 rounded-xl bg-slate-200/70 p-1">
                {(['Semua', 'Menunggu Admin', 'Disetujui', 'Ditolak'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setReqStatusFilter(st)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      reqStatusFilter === st
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
              {!canManageSchedule && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                  <Lock className="w-3 h-3" />
                  Hanya menampilkan request milik Anda
                </span>
              )}
            </div>

            <div className="divide-y divide-slate-100 max-h-[620px] overflow-y-auto clean-scroll">
              {filteredRequests.length === 0 ? (
                <p className="p-8 text-center text-xs text-slate-500">
                  {visibleRequests.length === 0
                    ? isAdmin
                      ? 'Belum ada pengajuan request karyawan, jadwal, atau koreksi absensi.'
                      : 'Anda belum memiliki riwayat request ke Admin.'
                    : 'Tidak ada request yang cocok dengan filter.'}
                </p>
              ) : (
                filteredRequests.map((req) => (
                  <div key={req.id} className="p-4 sm:px-5 space-y-2.5 hover:bg-slate-50/40">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <span className="font-bold text-slate-900">
                            {ACTION_KIND_LABELS[req.actionKind] || req.actionKind}
                          </span>
                          <span className="text-[11px] font-medium text-slate-500">
                            · {REQUEST_TYPE_LABELS[req.requestType]}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">{req.id}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          Pemohon: <strong className="text-slate-700">{req.requesterName}</strong> (
                          {req.requesterPosition}) · {formatDateTimeID(req.createdAt)}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-bold shrink-0 ${
                          req.status === 'Disetujui'
                            ? 'text-emerald-700'
                            : req.status === 'Ditolak'
                              ? 'text-red-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {req.status}
                      </span>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs text-slate-700 space-y-1">
                      {req.actionKind === 'tukar_jadwal' && req.partnerEmployeeName ? (
                        <p>
                          Tukar Jadwal:{' '}
                          <strong className="text-slate-900">{req.targetEmployeeName}</strong>{' '}
                          <span className="text-red-700 font-bold">↔</span>{' '}
                          <strong className="text-slate-900">{req.partnerEmployeeName}</strong>
                          {' · '}
                          <span className="font-semibold text-slate-700">
                            {req.swapScope === 'pola' ? 'Pola Mingguan' : 'Tanggal / Shift'}
                          </span>
                          {req.swapScope !== 'pola' && req.targetDate
                            ? ` · ${formatFullDateId(req.targetDate)}${
                                req.partnerDate && req.partnerDate !== req.targetDate
                                  ? ` ↔ ${formatFullDateId(req.partnerDate)}`
                                  : ''
                              }`
                            : ''}
                        </p>
                      ) : (
                        <p>
                          Karyawan Terkait:{' '}
                          <strong className="text-slate-900">{req.targetEmployeeName}</strong>
                          {req.targetRole ? ` · ${req.targetRole}` : ''}
                          {req.targetDate ? ` · Tanggal ${formatFullDateId(req.targetDate)}` : ''}
                        </p>
                      )}
                      {(req.requestedScheduleStatus ||
                        req.requestedShift ||
                        req.requestedAttendanceStatus) && (
                        <p className="text-[11px] text-slate-600">
                          Usulan:{' '}
                          <strong className="text-slate-800">
                            {req.requestedScheduleStatus
                              ? `${req.requestedScheduleStatus}${
                                  req.requestedShift
                                    ? ` (${getShiftRule(req.requestedShift).shortLabel})`
                                    : ''
                                }`
                              : req.requestedAttendanceStatus
                                ? `Absensi ${req.requestedAttendanceStatus}`
                                : req.requestedShift
                                  ? getShiftRule(req.requestedShift).shortLabel
                                  : ''}
                          </strong>
                          {req.requestedWorkDays && req.requestedWorkDays.length > 0
                            ? ` · ${formatWorkDaysSummary(req.requestedWorkDays)}`
                            : ''}
                        </p>
                      )}
                      <p className="text-slate-800 leading-relaxed whitespace-pre-wrap">
                        {req.reason}
                      </p>
                    </div>

                    {(req.adminNote || req.reviewedBy) && (
                      <p className="text-[11px] text-slate-600">
                        Keputusan Admin ({req.reviewedBy || 'Manager'}
                        {req.reviewedAt ? ` · ${formatDateTimeID(req.reviewedAt)}` : ''}):{' '}
                        <span className="font-semibold text-slate-800">
                          {req.adminNote ||
                            (req.status === 'Disetujui' ? 'Disetujui & diterapkan' : 'Ditolak')}
                        </span>
                      </p>
                    )}

                    {canManageSchedule && req.status === 'Menunggu Admin' && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setReviewModalTarget({ request: req, decision: 'Disetujui' });
                            setReviewAdminNote('');
                          }}
                          className="inline-flex items-center gap-1.5 min-h-[36px] rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 transition-colors"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Setujui &amp; Terapkan
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setReviewModalTarget({ request: req, decision: 'Ditolak' });
                            setReviewAdminNote('');
                          }}
                          className="inline-flex items-center gap-1.5 min-h-[36px] rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100 transition-colors"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Tolak
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Tambah / Edit Karyawan & Pola Mingguan (Manager/Admin) */}
      <Modal
        open={empModalOpen}
        title={
          editingEmp
            ? `Atur Jadwal Mingguan · ${editingEmp.name}`
            : 'Tambah Karyawan & Jadwal Kerja'
        }
        onClose={() => setEmpModalOpen(false)}
      >
        <form onSubmit={handleSaveEmployeeSubmit} className="space-y-4">
          {/* Admin-only Employee Face Photo Upload */}
          {isAdmin && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-col sm:flex-row sm:items-center gap-3.5">
              <div className="w-16 h-16 rounded-2xl overflow-hidden border border-slate-200 bg-white flex items-center justify-center shrink-0">
                {empPhotoInput ? (
                  <img
                    src={empPhotoInput}
                    alt="Foto wajah karyawan"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Users className="w-7 h-7 text-slate-300" />
                )}
              </div>
              <div className="flex-1 min-w-0 space-y-2">
                <div>
                  <p className="text-xs font-bold text-slate-900 inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-red-700" />
                    Foto Wajah Karyawan (Khusus Admin)
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Digunakan sebagai referensi verifikasi scan wajah otomatis saat karyawan login. Gunakan foto wajah jelas menghadap depan.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={empCameraRef}
                    type="file"
                    accept="image/*"
                    capture="user"
                    className="hidden"
                    onChange={(e) => {
                      void handleEmpPhotoPick(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <input
                    ref={empFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      void handleEmpPhotoPick(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={empPhotoBusy}
                    onClick={() => empCameraRef.current?.click()}
                    className="inline-flex items-center gap-1.5 min-h-[34px] rounded-lg bg-slate-900 px-3 text-[11px] font-bold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Ambil Kamera
                  </button>
                  <button
                    type="button"
                    disabled={empPhotoBusy}
                    onClick={() => empFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 min-h-[34px] rounded-lg border border-slate-200 bg-white px-3 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    {empPhotoBusy ? 'Memproses...' : 'Upload Foto'}
                  </button>
                  {empPhotoInput && (
                    <button
                      type="button"
                      onClick={() => setEmpPhotoInput('')}
                      className="inline-flex items-center gap-1 min-h-[34px] rounded-lg border border-red-200 bg-red-50 px-2.5 text-[11px] font-bold text-red-700 hover:bg-red-100"
                    >
                      <Trash2 className="w-3 h-3" />
                      Hapus
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="emp-name" className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Lengkap Karyawan *
              </label>
              <input
                id="emp-name"
                type="text"
                required
                value={empNameInput}
                onChange={(e) => setEmpNameInput(e.target.value)}
                placeholder="Contoh: Moh. Ghozainul Ilmi"
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
              />
            </div>
            <div>
              <label htmlFor="emp-role" className="block text-xs font-semibold text-slate-700 mb-1">
                Posisi / Jabatan *
              </label>
              <select
                id="emp-role"
                value={empRoleInput}
                onChange={(e) => setEmpRoleInput(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
              >
                {PORTAL_POSITIONS.map((pos) => (
                  <option key={pos} value={pos}>
                    {pos}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="emp-shift" className="block text-xs font-semibold text-slate-700 mb-1">
              Shift Utama
            </label>
            <select
              id="emp-shift"
              value={normalizeScheduleShift(empShiftInput)}
              onChange={(e) => setEmpShiftInput(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            >
              {SCHEDULE_SHIFTS.map((sh) => (
                <option key={sh} value={sh}>
                  {SHIFT_TIME_RULES[sh].windowLabel} — {sh}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">
                Hari Kerja Rutin (min. {MIN_WORK_DAYS_PER_WEEK} hari masuk · maks. {MAX_OFF_DAYS_PER_WEEK} hari libur)
              </span>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setEmpWorkDaysInput([1, 2, 3, 4, 5, 6])}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Sen–Sab (1 off)
                </button>
                <button
                  type="button"
                  onClick={() => setEmpWorkDaysInput([1, 2, 3, 4, 5])}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  Sen–Jum (2 off)
                </button>
                <button
                  type="button"
                  onClick={() => setEmpWorkDaysInput([1, 2, 3, 4, 5, 6, 0])}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  7 Hari (0 off)
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {WEEK_DAY_OPTIONS.map((d) => {
                const selected = empWorkDaysInput.includes(d.dayIndex);
                return (
                  <button
                    key={d.dayIndex}
                    type="button"
                    onClick={() => toggleWorkDay(d.dayIndex)}
                    className={`rounded-xl border py-2.5 px-1 text-center transition-colors ${
                      selected
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                        : 'border-slate-200 bg-slate-50 text-slate-500'
                    }`}
                  >
                    <span className="block text-xs font-extrabold">{d.short}</span>
                    <span className="block text-[10px] font-semibold mt-0.5">
                      {selected ? 'Masuk' : 'Off'}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-500">{formatWorkDaysSummary(empWorkDaysInput)}</span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  empWorkDaysValidation.ok ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {empWorkDaysValidation.workCount} masuk · {empWorkDaysValidation.offCount} off
              </span>
            </div>

            {!empWorkDaysValidation.ok && (
              <div className="rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                {empWorkDaysValidation.error}
              </div>
            )}

            {empWorkDaysValidation.ok && empPreviewCoverageWarnings.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 space-y-0.5">
                <p className="font-bold inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  Peringatan Kuota Shift:
                </p>
                <p className="text-[11px] leading-relaxed">
                  {empPreviewCoverageWarnings.join(' · ')}
                </p>
              </div>
            )}
          </div>

          <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={empActiveInput}
              onChange={(e) => setEmpActiveInput(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-red-700 focus:ring-red-600"
            />
            Karyawan aktif bekerja di KDKMP
          </label>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setEmpModalOpen(false)}
              className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={!empWorkDaysValidation.ok}
              className="min-h-[40px] rounded-xl bg-red-700 px-4 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-45"
            >
              Simpan &amp; Sinkronkan
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Override Jadwal Tanggal Tertentu */}
      <Modal
        open={Boolean(overrideTarget)}
        title={
          overrideTarget
            ? `Atur Tanggal · ${overrideTarget.employee.name}`
            : 'Atur Jadwal Tanggal'
        }
        onClose={() => setOverrideTarget(null)}
        maxWidth="max-w-md"
      >
        {overrideTarget && (
          <form onSubmit={handleSaveOverrideSubmit} className="space-y-4">
            <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
              Tanggal: <strong>{formatFullDateId(overrideTarget.dateKey)}</strong>
              <span className="block text-[11px] text-slate-500 mt-0.5">
                {overrideTarget.employee.role} · Pola normal:{' '}
                {formatWorkDaysSummary(overrideTarget.employee.workDays)}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'Masuk', label: 'Jadwal Masuk' },
                  { id: 'Off', label: 'Off / Libur' },
                  { id: 'reset', label: 'Ikuti Pola' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setOverrideMode(opt.id)}
                  className={`min-h-[42px] rounded-xl border px-2.5 py-2 text-xs font-bold transition-colors ${
                    overrideMode === opt.id
                      ? opt.id === 'Masuk'
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-900'
                        : opt.id === 'Off'
                          ? 'border-amber-500 bg-amber-50 text-amber-900'
                          : 'border-slate-700 bg-slate-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {overrideMode === 'Masuk' && (
              <div>
                <label htmlFor="ov-shift" className="block text-xs font-semibold text-slate-700 mb-1">
                  Shift pada Tanggal Ini
                </label>
                <select
                  id="ov-shift"
                  value={normalizeScheduleShift(overrideShift)}
                  onChange={(e) => setOverrideShift(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                >
                  {SCHEDULE_SHIFTS.map((sh) => (
                    <option key={sh} value={sh}>
                      {SHIFT_TIME_RULES[sh].windowLabel} — {sh}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {overrideMode !== 'reset' && (
              <div>
                <label htmlFor="ov-note" className="block text-xs font-semibold text-slate-700 mb-1">
                  Keterangan (opsional)
                </label>
                <input
                  id="ov-note"
                  type="text"
                  value={overrideNote}
                  onChange={(e) => setOverrideNote(e.target.value)}
                  placeholder={
                    overrideMode === 'Off'
                      ? 'Contoh: Cuti keluarga / Tukar libur'
                      : 'Contoh: Lembur / Tukar shift'
                  }
                  className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
                />
              </div>
            )}

            {overrideMode === 'Off' && overridePartner && (
              <label className="flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoCoverPartnerFull}
                  onChange={(e) => setAutoCoverPartnerFull(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-blue-400 text-blue-700 focus:ring-blue-600"
                />
                <span>
                  <strong className="block">
                    Otomatis jadwalkan {overridePartner.name} ke Shift Full (07:00–17:00 WIB)
                  </strong>
                  <span className="text-[11px] text-blue-800 leading-snug">
                    Karena tim berjumlah 2 karyawan, saat {overrideTarget.employee.name} libur maka{' '}
                    {overridePartner.name} mengisi Shift Pagi &amp; Siang.
                  </span>
                </span>
              </label>
            )}

            {overridePreviewWarnings.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <p className="font-bold inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  Peringatan Kuota Shift:
                </p>
                <p className="text-[11px] mt-0.5">{overridePreviewWarnings.join(' · ')}</p>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setOverrideTarget(null)}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                className="min-h-[40px] rounded-xl bg-red-700 px-4 text-xs font-bold text-white hover:bg-red-800"
              >
                Simpan Perubahan
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: Konfirmasi Hapus Karyawan */}
      <Modal
        open={Boolean(deleteTarget)}
        title="Hapus Data Karyawan"
        onClose={() => setDeleteTarget(null)}
        maxWidth="max-w-sm"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-xs text-slate-600 leading-relaxed">
              Hapus <strong>{deleteTarget.name}</strong> ({deleteTarget.role}) dari daftar jadwal
              karyawan? Riwayat absensi portal sebelumnya tetap tersimpan.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteEmployee?.(deleteTarget.id);
                  setDeleteTarget(null);
                }}
                className="min-h-[40px] rounded-xl bg-red-700 px-4 text-xs font-bold text-white hover:bg-red-800"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Konfirmasi Persetujuan / Penolakan Request oleh Admin */}
      <Modal
        open={Boolean(reviewModalTarget)}
        title={
          reviewModalTarget?.decision === 'Disetujui'
            ? 'Setujui & Terapkan Request Karyawan'
            : 'Tolak Request Karyawan'
        }
        onClose={() => setReviewModalTarget(null)}
        maxWidth="max-w-md"
      >
        {reviewModalTarget && (
          <form onSubmit={handleConfirmReviewSubmit} className="space-y-4">
            <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 space-y-1">
              <p>
                <strong>{ACTION_KIND_LABELS[reviewModalTarget.request.actionKind]}</strong> ·{' '}
                {reviewModalTarget.request.targetEmployeeName}
              </p>
              <p className="text-[11px] text-slate-500">
                Pemohon: {reviewModalTarget.request.requesterName} (
                {reviewModalTarget.request.requesterPosition})
              </p>
              <p className="text-slate-700 pt-1">{reviewModalTarget.request.reason}</p>
            </div>

            {reviewModalTarget.decision === 'Disetujui' && (
              <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                Menyetujui request ini akan otomatis memperbarui data karyawan/jadwal/absensi terkait serta menyinkronkannya ke Google Sheets &amp; Drive.
              </p>
            )}

            <div>
              <label htmlFor="review-admin-note" className="block text-xs font-semibold text-slate-700 mb-1">
                Catatan Admin (opsional)
              </label>
              <input
                id="review-admin-note"
                type="text"
                value={reviewAdminNote}
                onChange={(e) => setReviewAdminNote(e.target.value)}
                placeholder={
                  reviewModalTarget.decision === 'Disetujui'
                    ? 'Contoh: Disetujui sesuai kesepakatan shift'
                    : 'Contoh: Jadwal belum bisa ditukar karena kekurangan petugas'
                }
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setReviewModalTarget(null)}
                className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                className={`min-h-[40px] rounded-xl px-4 text-xs font-bold text-white ${
                  reviewModalTarget.decision === 'Disetujui'
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-red-700 hover:bg-red-800'
                }`}
              >
                {reviewModalTarget.decision === 'Disetujui'
                  ? 'Ya, Setujui & Terapkan'
                  : 'Ya, Tolak Request'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal: Acak Jadwal Mingguan Otomatis (Admin Only) */}
      <Modal
        open={Boolean(canManageSchedule && isAdmin && randomModalOpen && randomPreview)}
        title="Acak Jadwal Mingguan Otomatis"
        onClose={() => setRandomModalOpen(false)}
        maxWidth="max-w-5xl"
      >
        {randomPreview && (
          <div className="space-y-4">
            {/* Mode Summary Banner */}
            <div
              className={`rounded-xl border px-4 py-3 text-xs space-y-1 ${
                randomPreview.mode === 'full-7plus'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                  : 'border-blue-200 bg-blue-50 text-blue-950'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold text-sm">{randomPreview.summaryTitle}</p>
                <span className="font-mono text-[11px] font-semibold tabular-nums">
                  {randomPreview.weekColumns[0]?.dateLabel} – {randomPreview.weekColumns[6]?.dateLabel}
                </span>
              </div>
              <p className="leading-relaxed opacity-90">{randomPreview.summaryDetail}</p>
            </div>

            {randomPreview.warnings.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 space-y-1">
                <p className="font-bold inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                  Catatan Penyesuaian Jam Kerja
                </p>
                <p className="leading-relaxed">{randomPreview.warnings.join(' · ')}</p>
              </div>
            )}

            {/* Legend */}
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
                Pagi/Siang 5j (07–12 / 12–17)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" />
                Full 10j (07–17 · Pagi+Siang 1 Karyawan)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-500" />
                Adaptif 8j (07–15 / 09–17)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-slate-300" />
                Off / Libur
              </span>
            </div>

            {/* Preview Matrix */}
            <div className="overflow-x-auto clean-scroll rounded-xl border border-slate-200">
              <table className="w-full text-left border-collapse min-w-[780px] text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-3 w-48">Karyawan</th>
                    {randomPreview.weekColumns.map((col) => (
                      <th key={col.dateKey} className="py-2.5 px-1.5 text-center">
                        <span className="block font-extrabold text-slate-800">{col.shortDay}</span>
                        <span className="block text-[10px] font-medium text-slate-500 tabular-nums">
                          {col.dateLabel}
                        </span>
                      </th>
                    ))}
                    <th className="py-2.5 px-3 text-right w-28">Jam / Off</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {randomPreview.assignments.map((plan) => (
                    <tr key={plan.employee.id} className="hover:bg-slate-50/50">
                      <td className="py-2.5 px-3">
                        <p className="font-bold text-slate-900 truncate">{plan.employee.name}</p>
                        <p className="text-[10px] text-slate-500 truncate">{plan.employee.role}</p>
                      </td>
                      {randomPreview.weekColumns.map((col) => {
                        const cell = plan.days[col.dateKey];
                        const isMasuk = cell && cell.status === 'Masuk';
                        const cls = !isMasuk
                          ? 'border-slate-200 bg-slate-50 text-slate-400'
                          : cell.shift === 'Shift Full'
                            ? 'border-amber-300 bg-amber-50 text-amber-900 font-bold'
                            : cell.shift === 'Shift Pagi 8J' || cell.shift === 'Shift Siang 8J'
                              ? 'border-blue-300 bg-blue-50 text-blue-900 font-semibold'
                              : 'border-emerald-200 bg-emerald-50 text-emerald-800 font-semibold';
                        return (
                          <td key={col.dateKey} className="py-2 px-1">
                            <div
                              className={`rounded-lg border px-1.5 py-1.5 text-center text-[10px] tabular-nums ${cls}`}
                              title={cell?.note || ''}
                            >
                              {isMasuk ? formatCompactShiftBadge(cell.shift) : 'Off'}
                            </div>
                          </td>
                        );
                      })}
                      <td className="py-2.5 px-3 text-right tabular-nums">
                        <p
                          className={`font-bold ${
                            plan.totalHours > 40 ? 'text-red-700' : 'text-slate-900'
                          }`}
                        >
                          {plan.totalHours} jam
                        </p>
                        <p className="text-[10px] text-slate-500">{plan.offDaysCount} libur</p>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50/90 text-[10px] text-slate-600 tabular-nums">
                    <td className="py-2 px-3 font-bold text-slate-700">Cakupan / Hari</td>
                    {randomPreview.dailyCoverage.map((cov) => (
                      <td key={cov.dateKey} className="py-2 px-1 text-center">
                        {cov.totalWorking === 0 ? (
                          <span className="font-bold text-red-700">Kosong</span>
                        ) : cov.hasSolo ? (
                          <span className="font-bold text-amber-800">1 Full</span>
                        ) : (
                          <span>
                            P:{cov.pagiCount} · S:{cov.siangCount}
                          </span>
                        )}
                      </td>
                    ))}
                    <td className="py-2 px-3 text-right font-semibold text-slate-500">
                      {randomPreview.activeCount} aktif
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={handleRerollRandomSchedule}
                className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 text-xs font-bold text-slate-800 hover:bg-slate-50 transition-colors"
              >
                <Shuffle className="w-4 h-4 text-red-700" />
                Acak Ulang
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRandomModalOpen(false)}
                  className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleApplyRandomScheduleConfirm}
                  className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl bg-red-700 px-4 text-xs font-bold text-white hover:bg-red-800 transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Terapkan Jadwal Minggu Ini
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Tukar Jadwal Antar Karyawan (Admin Only) */}
      <Modal
        open={Boolean(canManageSchedule && isAdmin && swapModalOpen)}
        title="Tukar Jadwal Shift / Hari Kerja"
        onClose={() => setSwapModalOpen(false)}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSwapModalSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'harian', label: 'Tukar Tanggal / Shift' },
                { id: 'pola', label: 'Tukar Pola Mingguan' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSwapScope(opt.id)}
                className={`min-h-[42px] rounded-xl border px-3 text-xs font-bold transition-colors ${
                  swapScope === opt.id
                    ? 'border-red-600 bg-red-50 text-red-800'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <label htmlFor="swap-emp-a" className="block text-xs font-bold text-slate-800">
                Karyawan A
              </label>
              <select
                id="swap-emp-a"
                value={swapEmpAId}
                onChange={(e) => {
                  const nextA = e.target.value;
                  setSwapEmpAId(nextA);
                  if (swapEmpBId === nextA) {
                    const alt = activeEmployees.find((emp) => emp.id !== nextA);
                    setSwapEmpBId(alt?.id || '');
                  }
                }}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold"
              >
                {activeEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.role})
                  </option>
                ))}
              </select>
              {swapScope === 'harian' && (
                <div>
                  <label htmlFor="swap-date-a" className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Tanggal A
                  </label>
                  <input
                    id="swap-date-a"
                    type="date"
                    value={swapDateA}
                    onChange={(e) => {
                      const next = e.target.value;
                      if (swapDateB === swapDateA) setSwapDateB(next);
                      setSwapDateA(next);
                    }}
                    className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 text-xs tabular-nums"
                  />
                </div>
              )}
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <label htmlFor="swap-emp-b" className="block text-xs font-bold text-slate-800">
                Karyawan B
              </label>
              <select
                id="swap-emp-b"
                value={swapEmpBId}
                onChange={(e) => setSwapEmpBId(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold"
              >
                {activeEmployees
                  .filter((emp) => emp.id !== swapEmpAId)
                  .map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.role})
                    </option>
                  ))}
              </select>
              {swapScope === 'harian' && (
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label htmlFor="swap-date-b" className="text-[11px] font-semibold text-slate-600">
                      Tanggal B
                    </label>
                    {swapDateB !== swapDateA && (
                      <button
                        type="button"
                        onClick={() => setSwapDateB(swapDateA)}
                        className="text-[10px] font-bold text-red-700 hover:underline"
                      >
                        Samakan tanggal
                      </button>
                    )}
                  </div>
                  <input
                    id="swap-date-b"
                    type="date"
                    value={swapDateB}
                    onChange={(e) => setSwapDateB(e.target.value)}
                    className="w-full min-h-[38px] rounded-xl border border-slate-200 bg-white px-3 text-xs tabular-nums"
                  />
                </div>
              )}
            </div>
          </div>

          <p className="text-[11px] text-slate-500">
            {swapScope === 'harian'
              ? swapDateA === swapDateB
                ? 'Menukar status Masuk / Libur dan shift kedua karyawan pada tanggal yang dipilih.'
                : 'Menukar jadwal kedua tanggal secara silang agar total hari kerja & libur kedua karyawan tetap seimbang.'
              : 'Menukar seluruh pola hari kerja mingguan (Sen–Min) dan shift utama kedua karyawan.'}
          </p>

          {adminSwapPreview?.ok && (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-3.5 py-2 border-b border-slate-100 bg-slate-50 text-[11px] font-bold text-slate-700">
                Pratinjau Perubahan (Sebelum → Sesudah)
              </div>
              <div className="divide-y divide-slate-100 text-xs tabular-nums">
                {adminSwapPreview.previewRows.map((row, idx) => (
                  <div
                    key={`${row.employeeId}-${row.label}-${idx}`}
                    className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <span className="font-bold text-slate-900">{row.employeeName}</span>
                      <span className="ml-1.5 text-[11px] text-slate-500">{row.label}</span>
                    </div>
                    <div className="text-[11px]">
                      <span className="text-slate-500">{row.beforeText}</span>
                      <span className="mx-1.5 text-slate-400">→</span>
                      <span className="font-bold text-emerald-700">{row.afterText}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {adminSwapPreview?.ok && adminSwapPreview.noChange && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
              Jadwal kedua karyawan sudah sama persis, tidak ada perubahan yang dapat disimpan.
            </div>
          )}

          {adminSwapPreview?.ok &&
            !adminSwapPreview.noChange &&
            adminSwapPreview.coverageWarnings.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 space-y-0.5">
                <p className="font-bold inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  Peringatan Kuota Shift:
                </p>
                <p className="text-[11px]">{adminSwapPreview.coverageWarnings.join(' · ')}</p>
              </div>
            )}

          <div>
            <label htmlFor="swap-note" className="block text-xs font-semibold text-slate-700 mb-1">
              Catatan / Alasan Tukar (opsional)
            </label>
            <input
              id="swap-note"
              type="text"
              value={swapNote}
              onChange={(e) => setSwapNote(e.target.value)}
              placeholder="Contoh: Kesepakatan tukar shift pagi & siang"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setSwapModalOpen(false)}
              className="min-h-[40px] rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={!adminSwapPreview?.ok || adminSwapPreview.noChange}
              className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl bg-red-700 px-4 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-45 transition-colors"
            >
              <ArrowLeftRight className="w-4 h-4" />
              Tukar &amp; Sinkronkan
            </button>
          </div>
        </form>
      </Modal>

      {canManageSchedule && isAdmin && onSaveEmployeeDossier && (
        <EmployeeDossierModal
          open={Boolean(dossierTarget)}
          employee={dossierTarget}
          adminToken={adminToken}
          onClose={() => setDossierTarget(null)}
          onSaveDossier={onSaveEmployeeDossier}
          onOpenPhoto={onOpenPhoto}
          onNotify={onNotify}
        />
      )}
    </div>
  );
};
