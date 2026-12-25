import type {
  AttendanceRecord,
  Employee,
  EmployeeScheduleOverride,
  LoginLog,
  ScheduleDayStatus,
  ScheduleSwapScope,
} from '../types';

export const STANDARD_SCHEDULE_SHIFTS = ['Shift Pagi', 'Shift Siang'] as const;
export const SCHEDULE_SHIFTS = [
  'Shift Pagi',
  'Shift Siang',
  'Shift Pagi 8J',
  'Shift Siang 8J',
  'Shift Full',
] as const;
export type ScheduleShiftName = (typeof SCHEDULE_SHIFTS)[number];

export interface ShiftTimeRule {
  name: ScheduleShiftName;
  shortLabel: string;
  compactBadge: string;
  checkInLabel: string;
  checkOutLabel: string;
  checkInHour: number;
  checkInMinute: number;
  checkOutHour: number;
  checkOutMinute: number;
  workHours: number;
  windowLabel: string;
  summaryText: string;
}

export const SHIFT_TIME_RULES: Record<ScheduleShiftName, ShiftTimeRule> = {
  'Shift Pagi': {
    name: 'Shift Pagi',
    shortLabel: 'Pagi (07:00–13:00)',
    compactBadge: 'Pagi 6j',
    checkInLabel: '07:00 WIB',
    checkOutLabel: '13:00 WIB',
    checkInHour: 7,
    checkInMinute: 0,
    checkOutHour: 13,
    checkOutMinute: 0,
    workHours: 6,
    windowLabel: '07:00–13:00 WIB · 6 jam kerja',
    summaryText: 'Check-In <= 07:00 WIB · Check-Out 13:00 WIB (6 jam)',
  },
  'Shift Siang': {
    name: 'Shift Siang',
    shortLabel: 'Siang (11:00–17:00+)',
    compactBadge: 'Siang 6j',
    checkInLabel: '11:00 WIB',
    checkOutLabel: '17:00+ WIB',
    checkInHour: 11,
    checkInMinute: 0,
    checkOutHour: 17,
    checkOutMinute: 0,
    workHours: 6,
    windowLabel: '11:00–17:00+ WIB · 6 jam kerja',
    summaryText: 'Check-In <= 11:00 WIB · Check-Out 17:00+ WIB (6 jam)',
  },
  'Shift Pagi 8J': {
    name: 'Shift Pagi 8J',
    shortLabel: 'Pagi 8J (07:00–15:00)',
    compactBadge: 'Pagi 8j',
    checkInLabel: '07:00 WIB',
    checkOutLabel: '15:00 WIB',
    checkInHour: 7,
    checkInMinute: 0,
    checkOutHour: 15,
    checkOutMinute: 0,
    workHours: 8,
    windowLabel: '07:00–15:00 WIB · 8 jam kerja',
    summaryText: 'Check-In <= 07:00 WIB · Check-Out 15:00 WIB (8 jam)',
  },
  'Shift Siang 8J': {
    name: 'Shift Siang 8J',
    shortLabel: 'Siang 8J (09:00–17:00)',
    compactBadge: 'Siang 8j',
    checkInLabel: '09:00 WIB',
    checkOutLabel: '17:00 WIB',
    checkInHour: 9,
    checkInMinute: 0,
    checkOutHour: 17,
    checkOutMinute: 0,
    workHours: 8,
    windowLabel: '09:00–17:00 WIB · 8 jam kerja',
    summaryText: 'Check-In <= 09:00 WIB · Check-Out 17:00 WIB (8 jam)',
  },
  'Shift Full': {
    name: 'Shift Full',
    shortLabel: 'Full (07:00–17:00)',
    compactBadge: 'Full 10j',
    checkInLabel: '07:00 WIB',
    checkOutLabel: '17:00 WIB',
    checkInHour: 7,
    checkInMinute: 0,
    checkOutHour: 17,
    checkOutMinute: 0,
    workHours: 10,
    windowLabel: '07:00–17:00 WIB · 10 jam kerja (Full)',
    summaryText: 'Check-In <= 07:00 WIB · Check-Out 17:00 WIB (10 jam · Sendirian)',
  },
};

export const MAX_OFF_DAYS_PER_WEEK = 2;
export const MIN_WORK_DAYS_PER_WEEK = 7 - MAX_OFF_DAYS_PER_WEEK; // 5 hari masuk
export const MIN_NON_MANAGER_PER_SHIFT = 2;
export const MAX_WEEKLY_HOURS_TARGET = 40;
export const LATE_TOLERANCE_MINUTES = 60;

export const TEAM_ROLE_QUOTA_TARGET = {
  Kasir: 1,
  'Assistant Manager': 2,
  Pramuniaga: 2,
  Driver: 1,
  Manager: 1,
} as const;

export const WEEK_DAY_OPTIONS: ReadonlyArray<{
  dayIndex: number;
  short: string;
  label: string;
}> = [
  { dayIndex: 1, short: 'Sen', label: 'Senin' },
  { dayIndex: 2, short: 'Sel', label: 'Selasa' },
  { dayIndex: 3, short: 'Rab', label: 'Rabu' },
  { dayIndex: 4, short: 'Kam', label: 'Kamis' },
  { dayIndex: 5, short: 'Jum', label: 'Jumat' },
  { dayIndex: 6, short: 'Sab', label: 'Sabtu' },
  { dayIndex: 0, short: 'Min', label: 'Minggu' },
];

export const DEFAULT_WORK_DAYS: number[] = [1, 2, 3, 4, 5];

export function normalizeScheduleShift(raw?: string | null): ScheduleShiftName {
  const val = (raw || '').trim().toLowerCase();
  if (val.includes('full') || val.includes('10j') || val.includes('10 jam')) {
    return 'Shift Full';
  }
  if (
    val.includes('pagi') &&
    (val.includes('8j') || val.includes('8 j') || val.includes('15:00') || val.includes('15.00'))
  ) {
    return 'Shift Pagi 8J';
  }
  if (
    (val.includes('siang') || val.includes('sore')) &&
    (val.includes('8j') || val.includes('8 j') || val.includes('09:00') || val.includes('09.00'))
  ) {
    return 'Shift Siang 8J';
  }
  if (val.includes('siang') || val.includes('sore')) return 'Shift Siang';
  return 'Shift Pagi';
}

export function getShiftRule(rawShift?: string | null): ShiftTimeRule {
  return SHIFT_TIME_RULES[normalizeScheduleShift(rawShift)];
}

export function formatCompactShiftBadge(shift?: string | null): string {
  const s = (shift || '').trim();
  if (!s || s === 'Libur' || s === '-') return 'Off';
  return getShiftRule(s).compactBadge;
}

export function suggestShiftByWibHour(hour: number): ScheduleShiftName {
  // Pagi 07:00-13:00, Siang 11:00-17:00+
  if (hour >= 10) return 'Shift Siang';
  return 'Shift Pagi';
}

export function getWibClockMinutes(input: Date | string = new Date()): {
  minutesOfDay: number;
  hhmm: string;
} {
  const dt = input instanceof Date ? input : new Date(input);
  const safeDt = Number.isNaN(dt.getTime()) ? new Date() : dt;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(safeDt);
  const h = Number(parts.find((p) => p.type === 'hour')?.value || '0');
  const m = Number(parts.find((p) => p.type === 'minute')?.value || '0');
  const hh = String(h).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  return {
    minutesOfDay: h * 60 + m,
    hhmm: `${hh}:${mm} WIB`,
  };
}

function formatMinutesToWibLabel(totalMinutes: number): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const hh = String(Math.floor(normalized / 60)).padStart(2, '0');
  const mm = String(normalized % 60).padStart(2, '0');
  return `${hh}:${mm} WIB`;
}

export function evaluatePortalAttendanceTiming(params: {
  shift: string;
  attendanceType: 'Masuk' | 'Pulang' | 'Izin / Sakit';
  timestampISO: string;
  checkInISO?: string;
}): {
  shiftRule: ShiftTimeRule;
  statusNote: string;
  onTime: boolean;
  withinGrace: boolean;
  workedMinutes: number | null;
} {
  const rule = getShiftRule(params.shift);
  const { minutesOfDay, hhmm } = getWibClockMinutes(params.timestampISO);

  if (params.attendanceType === 'Izin / Sakit') {
    return {
      shiftRule: rule,
      statusNote: `${rule.name} (${rule.windowLabel}) · Tercatat Izin / Sakit pukul ${hhmm}`,
      onTime: true,
      withinGrace: false,
      workedMinutes: null,
    };
  }

  if (params.attendanceType === 'Masuk') {
    const targetMin = rule.checkInHour * 60 + rule.checkInMinute;
    const graceLimitMin = targetMin + LATE_TOLERANCE_MINUTES;
    const graceLabel = formatMinutesToWibLabel(graceLimitMin);
    const lateDiff = minutesOfDay - targetMin;
    const onTime = lateDiff <= LATE_TOLERANCE_MINUTES;
    const withinGrace = lateDiff > 0 && lateDiff <= LATE_TOLERANCE_MINUTES;
    const overGrace = Math.max(0, lateDiff - LATE_TOLERANCE_MINUTES);

    const timingLabel =
      lateDiff <= 0
        ? `Tepat Waktu (target ${rule.checkInLabel}, toleransi ${LATE_TOLERANCE_MINUTES} mnt s.d. ${graceLabel})`
        : withinGrace
          ? `Dalam Toleransi ${lateDiff}/${LATE_TOLERANCE_MINUTES} mnt (batas ${graceLabel})`
          : `Terlambat ${overGrace} mnt lewat toleransi (${lateDiff} mnt dari ${rule.checkInLabel}, batas ${graceLabel})`;

    return {
      shiftRule: rule,
      statusNote: `${rule.name} (${rule.windowLabel}) · Check-In ${hhmm} · ${timingLabel}`,
      onTime,
      withinGrace,
      workedMinutes: null,
    };
  }

  // Pulang / Check-Out
  const targetOutMin = rule.checkOutHour * 60 + rule.checkOutMinute;
  const earlyDiff = targetOutMin - minutesOfDay;
  let workedMinutes: number | null = null;
  let durationPart = `Target pulang >= ${rule.checkOutLabel}`;

  if (params.checkInISO) {
    const inMs = new Date(params.checkInISO).getTime();
    const outMs = new Date(params.timestampISO).getTime();
    if (!Number.isNaN(inMs) && !Number.isNaN(outMs) && outMs >= inMs) {
      workedMinutes = Math.round((outMs - inMs) / 60000);
      const hrs = Math.floor(workedMinutes / 60);
      const mins = workedMinutes % 60;
      durationPart = `Durasi kerja ${hrs}j ${mins}m (target ${rule.workHours} jam)`;
    }
  }

  const onTime = earlyDiff <= 0;
  const outTiming = onTime
    ? `Check-Out ${hhmm} (memenuhi >= ${rule.checkOutLabel})`
    : `Check-Out ${hhmm} (${earlyDiff} mnt lebih awal dari ${rule.checkOutLabel})`;

  return {
    shiftRule: rule,
    statusNote: `${rule.name} · ${outTiming} · ${durationPart}`,
    onTime,
    withinGrace: false,
    workedMinutes,
  };
}

export function getWibDateKey(input: Date | string = new Date()): string {
  const dt = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(dt.getTime())) {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  }
  return dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
}

export function getWibDayIndex(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return new Date().getDay();
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0)).getUTCDay();
}

export function addDaysToDateKey(dateKey: string, offsetDays: number): string {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays, 12, 0, 0));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function formatShortDateId(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return dt.toLocaleDateString('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
  });
}

export function formatFullDateId(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  if (!y || !m || !d) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return dt.toLocaleDateString('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

export interface WeekDayColumn {
  dateKey: string;
  dayIndex: number;
  shortDay: string;
  fullDay: string;
  dateLabel: string;
  isToday: boolean;
}

export function getWeekColumnsWib(anchorDateKey: string): WeekDayColumn[] {
  const todayKey = getWibDateKey();
  const anchorDay = getWibDayIndex(anchorDateKey);
  const diffToMonday = anchorDay === 0 ? -6 : 1 - anchorDay;
  const mondayKey = addDaysToDateKey(anchorDateKey, diffToMonday);

  return WEEK_DAY_OPTIONS.map((opt, idx) => {
    const dk = addDaysToDateKey(mondayKey, idx);
    return {
      dateKey: dk,
      dayIndex: opt.dayIndex,
      shortDay: opt.short,
      fullDay: opt.label,
      dateLabel: formatShortDateId(dk),
      isToday: dk === todayKey,
    };
  });
}

export function normalizeWorkDays(raw?: number[]): number[] {
  if (!Array.isArray(raw)) return [...DEFAULT_WORK_DAYS];
  const valid = Array.from(
    new Set(raw.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))
  );
  return valid;
}

export function validateWeeklyWorkDays(workDays?: number[]): {
  ok: boolean;
  workCount: number;
  offCount: number;
  error?: string;
} {
  const days = normalizeWorkDays(workDays);
  const workCount = days.length;
  const offCount = 7 - workCount;
  if (offCount > MAX_OFF_DAYS_PER_WEEK) {
    return {
      ok: false,
      workCount,
      offCount,
      error: `Jatah libur maksimal ${MAX_OFF_DAYS_PER_WEEK} hari per minggu (minimal ${MIN_WORK_DAYS_PER_WEEK} hari masuk). Saat ini masih ${offCount} hari libur.`,
    };
  }
  return { ok: true, workCount, offCount };
}

export function isManagerRole(role?: string | null): boolean {
  const r = (role || '').trim().toLowerCase();
  if (!r) return false;
  if (r.includes('assistant') || r.includes('asisten')) return false;
  return r === 'manager' || r === 'admin';
}

export interface ShiftCoverageSummary {
  dateKey: string;
  pagiNonManagerCount: number;
  siangNonManagerCount: number;
  pagiManagerCount: number;
  siangManagerCount: number;
  fullCount: number;
  totalWorking: number;
  pagiOk: boolean;
  siangOk: boolean;
}

export function computeShiftCoverageForDate(
  employees: Employee[],
  dateKey: string
): ShiftCoverageSummary {
  let pagiNonManagerCount = 0;
  let siangNonManagerCount = 0;
  let pagiManagerCount = 0;
  let siangManagerCount = 0;
  let fullCount = 0;
  let totalWorking = 0;

  for (const emp of employees) {
    if (emp.active === false) continue;
    const sched = resolveEmployeeScheduleForDate(emp, dateKey);
    if (sched.status !== 'Masuk') continue;
    totalWorking += 1;
    const shift = normalizeScheduleShift(sched.shift);
    const mgr = isManagerRole(emp.role);
    if (shift === 'Shift Full') {
      fullCount += 1;
      if (mgr) {
        pagiManagerCount += 1;
        siangManagerCount += 1;
      } else {
        pagiNonManagerCount += 1;
        siangNonManagerCount += 1;
      }
    } else if (shift === 'Shift Pagi' || shift === 'Shift Pagi 8J') {
      if (mgr) pagiManagerCount += 1;
      else pagiNonManagerCount += 1;
    } else {
      if (mgr) siangManagerCount += 1;
      else siangNonManagerCount += 1;
    }
  }

  return {
    dateKey,
    pagiNonManagerCount,
    siangNonManagerCount,
    pagiManagerCount,
    siangManagerCount,
    fullCount,
    totalWorking,
    pagiOk: pagiNonManagerCount >= MIN_NON_MANAGER_PER_SHIFT,
    siangOk: siangNonManagerCount >= MIN_NON_MANAGER_PER_SHIFT,
  };
}

export function computeWeeklyShiftCoverageWarnings(
  employees: Employee[],
  anchorDateKey: string
): string[] {
  const cols = getWeekColumnsWib(anchorDateKey);
  const warnings: string[] = [];
  for (const col of cols) {
    const cov = computeShiftCoverageForDate(employees, col.dateKey);
    if (!cov.pagiOk) {
      warnings.push(
        `${col.shortDay} (${col.dateLabel}) Shift Pagi hanya ${cov.pagiNonManagerCount} non-Manager (min. ${MIN_NON_MANAGER_PER_SHIFT})`
      );
    }
    if (!cov.siangOk) {
      warnings.push(
        `${col.shortDay} (${col.dateLabel}) Shift Siang hanya ${cov.siangNonManagerCount} non-Manager (min. ${MIN_NON_MANAGER_PER_SHIFT})`
      );
    }
  }
  return warnings;
}

export interface ResolvedEmployeeSchedule {
  status: ScheduleDayStatus;
  shift: string;
  source: 'override' | 'weekly' | 'inactive';
  note: string;
}

export function resolveEmployeeScheduleForDate(
  emp: Employee,
  dateKey: string
): ResolvedEmployeeSchedule {
  const defaultShift = normalizeScheduleShift(emp.defaultShift);
  if (emp.active === false) {
    return {
      status: 'Off',
      shift: '-',
      source: 'inactive',
      note: 'Karyawan non-aktif',
    };
  }
  const ov = emp.dateOverrides?.[dateKey];
  if (ov && (ov.status === 'Masuk' || ov.status === 'Off')) {
    return {
      status: ov.status,
      shift: ov.status === 'Off' ? 'Libur' : normalizeScheduleShift(ov.shift || defaultShift),
      source: 'override',
      note: ov.note || '',
    };
  }
  const workDays = normalizeWorkDays(emp.workDays);
  const dayIdx = getWibDayIndex(dateKey);
  const isWork = workDays.includes(dayIdx);
  return {
    status: isWork ? 'Masuk' : 'Off',
    shift: isWork ? defaultShift : 'Libur',
    source: 'weekly',
    note: '',
  };
}

export type SyncedDailyPresenceState =
  | 'masuk_hadir'
  | 'masuk_pulang'
  | 'izin_sakit'
  | 'masuk_belum_absen'
  | 'masuk_luar_jadwal'
  | 'off_libur';

export interface SyncedEmployeeDayStatus {
  employee: Employee;
  schedule: ResolvedEmployeeSchedule;
  presence: SyncedDailyPresenceState;
  presenceLabel: string;
  lastTimestampText: string;
  lastLocation: string;
}

function matchesEmployeeName(employeeName: string, targetName: string): boolean {
  const a = employeeName.trim().toLowerCase();
  const b = targetName.trim().toLowerCase();
  if (!a || !b) return false;
  return a === b;
}

export function computeEmployeeDailySyncStatus(
  emp: Employee,
  dateKey: string,
  attendance: AttendanceRecord[],
  loginLogs: LoginLog[]
): SyncedEmployeeDayStatus {
  const schedule = resolveEmployeeScheduleForDate(emp, dateKey);

  const dayAtt = attendance.filter((a) => {
    if (!matchesEmployeeName(a.employeeName, emp.name)) return false;
    if (!a.timestampISO) return false;
    return getWibDateKey(a.timestampISO) === dateKey;
  });

  const dayLogins = loginLogs.filter((lg) => {
    if (!matchesEmployeeName(lg.name, emp.name)) return false;
    if (!lg.timestampISO) return false;
    return getWibDateKey(lg.timestampISO) === dateKey;
  });

  const hasIzin = dayAtt.find((a) => a.status === 'Izin / Sakit');
  const hasPulang = dayAtt.find((a) => a.status === 'Pulang');
  const hasMasukAtt = dayAtt.find((a) => a.status === 'Masuk' || a.status === 'Hadir');
  const latestAtt = dayAtt[0];
  const latestLogin = dayLogins[0];

  if (hasIzin && !hasMasukAtt) {
    return {
      employee: emp,
      schedule,
      presence: 'izin_sakit',
      presenceLabel: 'Izin / Sakit',
      lastTimestampText: hasIzin.timestampText || '',
      lastLocation: hasIzin.location || '',
    };
  }

  if (hasPulang && schedule.status === 'Masuk') {
    return {
      employee: emp,
      schedule,
      presence: 'masuk_pulang',
      presenceLabel: 'Masuk · Sudah Pulang',
      lastTimestampText: hasPulang.timestampText || '',
      lastLocation: hasPulang.location || '',
    };
  }

  if (hasMasukAtt || latestLogin) {
    const timeLabel =
      hasMasukAtt?.timestampText ||
      latestLogin?.timeText ||
      latestLogin?.timestampText ||
      '';
    const locLabel = hasMasukAtt?.location || latestLogin?.location || '';
    if (schedule.status === 'Off') {
      return {
        employee: emp,
        schedule,
        presence: 'masuk_luar_jadwal',
        presenceLabel: 'Masuk (Lembur / Luar Jadwal)',
        lastTimestampText: timeLabel,
        lastLocation: locLabel,
      };
    }
    return {
      employee: emp,
      schedule,
      presence: 'masuk_hadir',
      presenceLabel: 'Masuk (Tercatat Hadir)',
      lastTimestampText: timeLabel,
      lastLocation: locLabel,
    };
  }

  if (latestAtt && latestAtt.status === 'Pulang') {
    return {
      employee: emp,
      schedule,
      presence: 'masuk_pulang',
      presenceLabel: 'Sudah Pulang',
      lastTimestampText: latestAtt.timestampText || '',
      lastLocation: latestAtt.location || '',
    };
  }

  if (schedule.status === 'Off') {
    return {
      employee: emp,
      schedule,
      presence: 'off_libur',
      presenceLabel: 'Off / Libur',
      lastTimestampText: '',
      lastLocation: '',
    };
  }

  return {
    employee: emp,
    schedule,
    presence: 'masuk_belum_absen',
    presenceLabel: 'Jadwal Masuk (Belum Absen)',
    lastTimestampText: '',
    lastLocation: '',
  };
}

export function formatWorkDaysSummary(workDays?: number[]): string {
  const days = normalizeWorkDays(workDays);
  if (days.length === 7) return 'Setiap Hari (0 hari off)';
  if (days.length === 0) return 'Semua Hari Off';
  const masukLabels = WEEK_DAY_OPTIONS.filter((d) => days.includes(d.dayIndex)).map((d) => d.short);
  const offLabels = WEEK_DAY_OPTIONS.filter((d) => !days.includes(d.dayIndex)).map((d) => d.short);
  if (offLabels.length <= 2) {
    return `Masuk ${masukLabels.join(', ')} · Off ${offLabels.join(', ')}`;
  }
  return `Masuk ${masukLabels.join(', ')} (${offLabels.length} hari off)`;
}

export function computeEmployeeWeeklyHours(
  emp: Employee,
  anchorDateKey: string
): { totalHours: number; workDaysCount: number; offDaysCount: number; fullDayCount: number } {
  const cols = getWeekColumnsWib(anchorDateKey);
  let totalHours = 0;
  let workDaysCount = 0;
  let offDaysCount = 0;
  let fullDayCount = 0;
  for (const col of cols) {
    const sched = resolveEmployeeScheduleForDate(emp, col.dateKey);
    if (sched.status === 'Masuk') {
      const rule = getShiftRule(sched.shift);
      totalHours += rule.workHours;
      workDaysCount += 1;
      if (rule.name === 'Shift Full') fullDayCount += 1;
    } else {
      offDaysCount += 1;
    }
  }
  return { totalHours, workDaysCount, offDaysCount, fullDayCount };
}

export type RandomizedScheduleMode = 'full-7plus' | 'adaptive-lt7' | 'empty';

export interface RandomizedDayCell {
  status: ScheduleDayStatus;
  shift: ScheduleShiftName | 'Libur';
  workHours: number;
  note: string;
}

export interface RandomizedEmployeePlan {
  employee: Employee;
  workDays: number[];
  defaultShift: ScheduleShiftName;
  totalHours: number;
  workDaysCount: number;
  offDaysCount: number;
  fullDayCount: number;
  days: Record<string, RandomizedDayCell>;
}

export interface RandomizedDayCoverage {
  dateKey: string;
  shortDay: string;
  dateLabel: string;
  totalWorking: number;
  pagiCount: number;
  siangCount: number;
  fullCount: number;
  pagiNonManagerCount: number;
  siangNonManagerCount: number;
  coversUntil17: boolean;
  hasSolo: boolean;
}

export interface RandomizedWeeklyScheduleResult {
  mode: RandomizedScheduleMode;
  activeCount: number;
  summaryTitle: string;
  summaryDetail: string;
  warnings: string[];
  weekColumns: WeekDayColumn[];
  assignments: RandomizedEmployeePlan[];
  dailyCoverage: RandomizedDayCoverage[];
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Assigns exactly `offsPerEmp` distinct off-day indices (0..6) per employee
 * while respecting per-day maximum off counts so minimum daily staffing holds.
 */
function assignDistinctOffDays(
  empCount: number,
  offsPerEmp: number,
  maxOffPerDay: number
): number[][] {
  if (empCount === 0 || offsPerEmp <= 0) {
    return Array.from({ length: empCount }, () => []);
  }
  const totalOffs = empCount * offsPerEmp;
  const baseOff = Math.floor(totalOffs / 7);
  const remOff = totalOffs % 7;

  for (let attempt = 0; attempt < 250; attempt += 1) {
    const dayOrder = shuffleArray([0, 1, 2, 3, 4, 5, 6]);
    const dayCaps = new Array<number>(7).fill(baseOff);
    for (let k = 0; k < remOff; k += 1) {
      dayCaps[dayOrder[k]] += 1;
    }
    if (dayCaps.some((c) => c > maxOffPerDay)) {
      continue;
    }

    const assigned: number[][] = Array.from({ length: empCount }, () => []);
    const rem = [...dayCaps];
    const empOrder = shuffleArray(Array.from({ length: empCount }, (_, i) => i));
    let failed = false;

    for (const eIdx of empOrder) {
      const candidates = [0, 1, 2, 3, 4, 5, 6].filter((d) => rem[d] > 0);
      if (candidates.length < offsPerEmp) {
        failed = true;
        break;
      }
      // Prioritize days with highest remaining capacity, tie-break randomly
      const ranked = shuffleArray(candidates).sort((a, b) => rem[b] - rem[a]);
      for (let o = 0; o < offsPerEmp; o += 1) {
        const picked = ranked[o];
        assigned[eIdx].push(picked);
        rem[picked] -= 1;
      }
    }
    if (!failed) {
      return assigned;
    }
  }

  // Fallback round-robin (always succeeds when totalOffs <= 7 * empCount)
  const fallback: number[][] = Array.from({ length: empCount }, () => []);
  let cursor = Math.floor(Math.random() * 7);
  for (let o = 0; o < offsPerEmp; o += 1) {
    const empOrder = shuffleArray(Array.from({ length: empCount }, (_, i) => i));
    for (const eIdx of empOrder) {
      for (let step = 0; step < 7; step += 1) {
        const d = (cursor + step) % 7;
        if (!fallback[eIdx].includes(d)) {
          fallback[eIdx].push(d);
          cursor = (d + 1) % 7;
          break;
        }
      }
    }
  }
  return fallback;
}

function pickMostFrequentShift(counts: Record<ScheduleShiftName, number>): ScheduleShiftName {
  let best: ScheduleShiftName = 'Shift Pagi';
  let max = -1;
  for (const sh of SCHEDULE_SHIFTS) {
    if (counts[sh] > max) {
      max = counts[sh];
      best = sh;
    }
  }
  return best;
}

/**
 * Randomizes a fair, compliant weekly schedule for active employees:
 * - N >= 7: Every employee (including Manager) gets 2 off days, 6h shifts, and
 *   min. 2 non-Manager per shift (Pagi 07:00-13:00 & Siang 11:00-17:00+).
 * - N < 7: Adapts shifts to reach 17:00 WIB with max 8h/day (Pagi 8J / Siang 8J)
 *   whenever 2+ work on a day, or Shift Full (10h) ONLY on forced solo days,
 *   while balancing total weekly hours (target <= 40h/week).
 */
export function generateRandomizedWeeklySchedule(
  employees: Employee[],
  anchorDateKey: string
): RandomizedWeeklyScheduleResult {
  const weekColumns = getWeekColumnsWib(anchorDateKey);
  const activeEmployees = employees.filter((e) => e.active !== false);
  const activeCount = activeEmployees.length;

  if (activeCount === 0) {
    return {
      mode: 'empty',
      activeCount: 0,
      summaryTitle: 'Belum Ada Karyawan Aktif',
      summaryDetail: 'Tambahkan karyawan terlebih dahulu sebelum menggunakan fitur acak jadwal.',
      warnings: ['Belum ada karyawan aktif untuk diacak.'],
      weekColumns,
      assignments: [],
      dailyCoverage: [],
    };
  }

  // Matrix [empIdx][dayIdx 0..6]
  const matrix: Array<Array<RandomizedDayCell>> = Array.from({ length: activeCount }, () =>
    Array.from({ length: 7 }, () => ({
      status: 'Off',
      shift: 'Libur',
      workHours: 0,
      note: 'Acak jadwal mingguan',
    }))
  );

  const warnings: string[] = [];
  const totalHoursTracker = new Array<number>(activeCount).fill(0);
  const pagiCountTracker = new Array<number>(activeCount).fill(0);

  let mode: RandomizedScheduleMode = activeCount >= 7 ? 'full-7plus' : 'adaptive-lt7';
  let summaryTitle = '';
  let summaryDetail = '';

  const setWorkCell = (empIdx: number, dayIdx: number, shift: ScheduleShiftName, note: string) => {
    const rule = SHIFT_TIME_RULES[shift];
    matrix[empIdx][dayIdx] = {
      status: 'Masuk',
      shift,
      workHours: rule.workHours,
      note,
    };
    totalHoursTracker[empIdx] += rule.workHours;
    if (shift === 'Shift Pagi' || shift === 'Shift Pagi 8J') {
      pagiCountTracker[empIdx] += 1;
    }
  };

  if (activeCount >= 7) {
    summaryTitle = `Mode Formasi Lengkap (${activeCount} Karyawan · 6 Jam/Hari)`;
    summaryDetail =
      'Setiap karyawan termasuk Manager mendapat tepat 2 hari libur/minggu, jam kerja 6 jam/hari (30 jam/minggu), serta minimal 2 non-Manager di Shift Pagi dan Shift Siang.';

    const nonMgrIndices: number[] = [];
    const mgrIndices: number[] = [];
    activeEmployees.forEach((emp, idx) => {
      if (isManagerRole(emp.role)) mgrIndices.push(idx);
      else nonMgrIndices.push(idx);
    });

    const maxNonMgrOffPerDay = Math.max(2, nonMgrIndices.length - 4);
    const nonMgrOffs = assignDistinctOffDays(nonMgrIndices.length, 2, maxNonMgrOffPerDay);
    const nonMgrOffSetByEmp = new Map<number, Set<number>>();
    nonMgrIndices.forEach((eIdx, k) => {
      nonMgrOffSetByEmp.set(eIdx, new Set(nonMgrOffs[k]));
    });

    // Assign managers 2 random off days
    const mgrOffs = assignDistinctOffDays(mgrIndices.length, 2, Math.max(1, mgrIndices.length));
    const mgrOffSetByEmp = new Map<number, Set<number>>();
    mgrIndices.forEach((eIdx, k) => {
      mgrOffSetByEmp.set(eIdx, new Set(mgrOffs[k]));
    });

    for (const dayIdx of shuffleArray([0, 1, 2, 3, 4, 5, 6])) {
      const workingNonMgr = nonMgrIndices.filter((eIdx) => !nonMgrOffSetByEmp.get(eIdx)?.has(dayIdx));
      // Target balanced Pagi/Siang split, guarantee >= 2 each whenever workingNonMgr >= 4
      const shuffledNonMgr = shuffleArray(workingNonMgr).sort(
        (a, b) => pagiCountTracker[a] - pagiCountTracker[b]
      );
      let pagiQuota = Math.floor(shuffledNonMgr.length / 2);
      if (shuffledNonMgr.length % 2 === 1 && Math.random() < 0.5) {
        pagiQuota += 1;
      }
      if (shuffledNonMgr.length >= 4) {
        pagiQuota = Math.max(2, Math.min(shuffledNonMgr.length - 2, pagiQuota));
      }
      shuffledNonMgr.forEach((eIdx, pos) => {
        setWorkCell(
          eIdx,
          dayIdx,
          pos < pagiQuota ? 'Shift Pagi' : 'Shift Siang',
          'Acak otomatis (6j · 2 libur)'
        );
      });

      const workingMgr = mgrIndices.filter((eIdx) => !mgrOffSetByEmp.get(eIdx)?.has(dayIdx));
      for (const eIdx of workingMgr) {
        const assignPagi = pagiCountTracker[eIdx] < 3 ? Math.random() < 0.65 : Math.random() < 0.35;
        setWorkCell(
          eIdx,
          dayIdx,
          assignPagi ? 'Shift Pagi' : 'Shift Siang',
          'Acak otomatis (6j · 2 libur)'
        );
      }
    }

    if (nonMgrIndices.length < 6) {
      warnings.push(
        `Jumlah karyawan non-Manager saat ini ${nonMgrIndices.length} orang (< 6), sehingga pada beberapa shift jumlah non-Manager bisa kurang dari ${MIN_NON_MANAGER_PER_SHIFT} orang.`
      );
    }
  } else if (activeCount === 1) {
    summaryTitle = 'Mode Darurat 1 Karyawan (Full 10 Jam · Maks. 40 Jam/Minggu)';
    summaryDetail =
      'Hanya ada 1 karyawan aktif. Diberikan 4 hari Shift Full (07:00–17:00 WIB · 40 jam/minggu) dan 3 hari libur agar jam kerja tidak melebihi batas mingguan.';
    const pickedDays = shuffleArray([0, 1, 2, 3, 4, 5, 6]).slice(0, 4);
    for (const dayIdx of pickedDays) {
      setWorkCell(0, dayIdx, 'Shift Full', 'Sendirian (Full 10j · batas 40j/mgg)');
    }
    warnings.push(
      'Dengan 1 karyawan aktif, 3 hari dalam seminggu tidak ter-cover (Off) untuk menjaga batas 40 jam/minggu. Disarankan menambah minimal 1–2 karyawan.'
    );
  } else if (activeCount === 2) {
    summaryTitle = 'Mode Adaptif 2 Karyawan (Full 10 Jam + 1 Hari Serah Terima)';
    summaryDetail =
      'Karena tim hanya 2 orang, 6 hari dijalankan Shift Full (07:00–17:00 WIB · 10 jam) secara bergantian dan 1 hari berdua memakai shift 8 jam (07:00–15:00 & 09:00–17:00). Total tepat 38 jam/minggu & 3 hari libur per orang.';
    const dayOrder = shuffleArray([0, 1, 2, 3, 4, 5, 6]);
    const overlapDay = dayOrder[0];
    const soloDays = dayOrder.slice(1); // 6 days -> 3 each

    const empOrder = shuffleArray([0, 1]);
    soloDays.forEach((dIdx, k) => {
      setWorkCell(empOrder[k % 2], dIdx, 'Shift Full', 'Sendirian (Full 10j · 38j/mgg)');
    });
    const overlapOrder = shuffleArray([0, 1]);
    setWorkCell(overlapOrder[0], overlapDay, 'Shift Pagi 8J', 'Serah terima 8j (s.d. 15:00)');
    setWorkCell(overlapOrder[1], overlapDay, 'Shift Siang 8J', 'Serah terima 8j (s.d. 17:00)');
    warnings.push(
      'Tim berjumlah 2 orang: 6 hari wajib dijalani sendirian (Shift Full 10 jam/hari), namun jam kerja mingguan tetap seimbang 38 jam/orang.'
    );
  } else if (activeCount === 3 || activeCount === 4 || activeCount === 5) {
    const labelMap: Record<number, string> = {
      3: '6 hari berdua (Pagi 8J + Siang 8J) & 1 hari bertiga (8J/8J/6J) · ±38–40 jam/minggu & 2 libur/orang.',
      4: '6 hari bertiga (8J/8J/6J) & 1 hari berdua (Pagi 8J + Siang 8J) · ±34–38 jam/minggu & 2 libur/orang.',
      5: '4 hari berempat (6J) & 3 hari bertiga (8J/8J/6J) · ±32–34 jam/minggu & 2 libur/orang.',
    };
    summaryTitle = `Mode Adaptif ${activeCount} Karyawan (Maks. 8 Jam · Buka s.d. 17:00 WIB)`;
    summaryDetail = labelMap[activeCount];

    const maxOffPerDay = Math.max(1, activeCount - 2);
    const offs = assignDistinctOffDays(activeCount, 2, maxOffPerDay);
    const offSetByEmp = offs.map((arr) => new Set(arr));

    for (const dayIdx of shuffleArray([0, 1, 2, 3, 4, 5, 6])) {
      const working = [];
      for (let eIdx = 0; eIdx < activeCount; eIdx += 1) {
        if (!offSetByEmp[eIdx].has(dayIdx)) working.push(eIdx);
      }

      if (working.length === 1) {
        setWorkCell(working[0], dayIdx, 'Shift Full', 'Sendirian (Full 10j · adaptif)');
        warnings.push(
          `${weekColumns[dayIdx].shortDay} hanya 1 karyawan bertugas sehingga disesuaikan ke Shift Full (07:00–17:00).`
        );
      } else if (working.length === 2) {
        const ordered = shuffleArray(working).sort(
          (a, b) => pagiCountTracker[a] - pagiCountTracker[b]
        );
        setWorkCell(ordered[0], dayIdx, 'Shift Pagi 8J', 'Adaptif 8j (07:00–15:00)');
        setWorkCell(ordered[1], dayIdx, 'Shift Siang 8J', 'Adaptif 8j (09:00–17:00)');
      } else if (working.length === 3) {
        // Assign two lowest-hour employees to 8J shifts and the highest-hour employee to 6J shift
        const byHours = shuffleArray(working).sort(
          (a, b) => totalHoursTracker[a] - totalHoursTracker[b]
        );
        const pair8 = shuffleArray([byHours[0], byHours[1]]).sort(
          (a, b) => pagiCountTracker[a] - pagiCountTracker[b]
        );
        const third6 = byHours[2];
        setWorkCell(pair8[0], dayIdx, 'Shift Pagi 8J', 'Adaptif 8j (07:00–15:00)');
        setWorkCell(pair8[1], dayIdx, 'Shift Siang 8J', 'Adaptif 8j (09:00–17:00)');
        const thirdShift: ScheduleShiftName =
          pagiCountTracker[third6] <= 2 ? 'Shift Pagi' : 'Shift Siang';
        setWorkCell(third6, dayIdx, thirdShift, 'Adaptif 6j (penyeimbang jam)');
      } else {
        // 4+ employees working: clean 6h shifts
        const ordered = shuffleArray(working).sort(
          (a, b) => pagiCountTracker[a] - pagiCountTracker[b]
        );
        const pagiQuota = Math.max(2, Math.floor(ordered.length / 2));
        ordered.forEach((eIdx, pos) => {
          setWorkCell(
            eIdx,
            dayIdx,
            pos < pagiQuota ? 'Shift Pagi' : 'Shift Siang',
            'Adaptif 6j (min. 2/shift)'
          );
        });
      }
    }

    warnings.push(
      `Karena jumlah tim ${activeCount} orang (< 7), sebagian hari memakai shift 8 jam (07:00–15:00 & 09:00–17:00) agar gerai tetap beroperasi penuh sampai jam 17:00 WIB.`
    );
  } else {
    // activeCount === 6
    summaryTitle = 'Mode Adaptif 6 Karyawan (6 Jam/Hari · 2 Hari Libur)';
    summaryDetail =
      'Setiap karyawan mendapat 2 hari libur/minggu dengan jam kerja 6 jam/hari (30 jam/minggu). Setiap hari ada 4–5 orang bertugas (minimal 2 Pagi & 2 Siang).';

    const offs = assignDistinctOffDays(activeCount, 2, 2);
    const offSetByEmp = offs.map((arr) => new Set(arr));

    for (const dayIdx of shuffleArray([0, 1, 2, 3, 4, 5, 6])) {
      const working: number[] = [];
      for (let eIdx = 0; eIdx < activeCount; eIdx += 1) {
        if (!offSetByEmp[eIdx].has(dayIdx)) working.push(eIdx);
      }
      const ordered = shuffleArray(working).sort(
        (a, b) => pagiCountTracker[a] - pagiCountTracker[b]
      );
      let pagiQuota = Math.floor(ordered.length / 2);
      if (ordered.length % 2 === 1 && Math.random() < 0.5) pagiQuota += 1;
      if (ordered.length >= 4) {
        pagiQuota = Math.max(2, Math.min(ordered.length - 2, pagiQuota));
      }
      ordered.forEach((eIdx, pos) => {
        setWorkCell(
          eIdx,
          dayIdx,
          pos < pagiQuota ? 'Shift Pagi' : 'Shift Siang',
          'Acak adaptif (6j · 2 libur)'
        );
      });
    }
    const mgrCount = activeEmployees.filter((e) => isManagerRole(e.role)).length;
    if (mgrCount > 0) {
      warnings.push(
        `Total tim 6 orang (termasuk ${mgrCount} Manager): pada beberapa shift Manager turut membantu menutup kuota minimal 2 orang.`
      );
    }
  }

  // Build output plans & daily coverage
  const assignments: RandomizedEmployeePlan[] = activeEmployees.map((emp, eIdx) => {
    const days: Record<string, RandomizedDayCell> = {};
    const workDays: number[] = [];
    const shiftCounts: Record<ScheduleShiftName, number> = {
      'Shift Pagi': 0,
      'Shift Siang': 0,
      'Shift Pagi 8J': 0,
      'Shift Siang 8J': 0,
      'Shift Full': 0,
    };
    let totalHours = 0;
    let workDaysCount = 0;
    let offDaysCount = 0;
    let fullDayCount = 0;

    weekColumns.forEach((col, dIdx) => {
      const cell = matrix[eIdx][dIdx];
      days[col.dateKey] = cell;
      if (cell.status === 'Masuk' && cell.shift !== 'Libur') {
        workDays.push(col.dayIndex);
        workDaysCount += 1;
        totalHours += cell.workHours;
        shiftCounts[cell.shift] += 1;
        if (cell.shift === 'Shift Full') fullDayCount += 1;
      } else {
        offDaysCount += 1;
      }
    });

    return {
      employee: emp,
      workDays,
      defaultShift: pickMostFrequentShift(shiftCounts),
      totalHours,
      workDaysCount,
      offDaysCount,
      fullDayCount,
      days,
    };
  });

  const dailyCoverage: RandomizedDayCoverage[] = weekColumns.map((col) => {
    let totalWorking = 0;
    let pagiCount = 0;
    let siangCount = 0;
    let fullCount = 0;
    let pagiNonManagerCount = 0;
    let siangNonManagerCount = 0;

    for (const plan of assignments) {
      const cell = plan.days[col.dateKey];
      if (!cell || cell.status !== 'Masuk' || cell.shift === 'Libur') continue;
      totalWorking += 1;
      const mgr = isManagerRole(plan.employee.role);
      if (cell.shift === 'Shift Full') {
        fullCount += 1;
        pagiCount += 1;
        siangCount += 1;
        if (!mgr) {
          pagiNonManagerCount += 1;
          siangNonManagerCount += 1;
        }
      } else if (cell.shift === 'Shift Pagi' || cell.shift === 'Shift Pagi 8J') {
        pagiCount += 1;
        if (!mgr) pagiNonManagerCount += 1;
      } else {
        siangCount += 1;
        if (!mgr) siangNonManagerCount += 1;
      }
    }

    return {
      dateKey: col.dateKey,
      shortDay: col.shortDay,
      dateLabel: col.dateLabel,
      totalWorking,
      pagiCount,
      siangCount,
      fullCount,
      pagiNonManagerCount,
      siangNonManagerCount,
      coversUntil17: siangCount > 0 || fullCount > 0,
      hasSolo: totalWorking === 1,
    };
  });

  return {
    mode,
    activeCount,
    summaryTitle,
    summaryDetail,
    warnings,
    weekColumns,
    assignments,
    dailyCoverage,
  };
}

export interface ScheduleSwapPreviewRow {
  employeeId: string;
  employeeName: string;
  label: string;
  beforeText: string;
  afterText: string;
}

export interface ScheduleSwapEmployeePatch {
  employeeId: string;
  employeeName: string;
  workDays?: number[];
  defaultShift?: ScheduleShiftName;
  dateOverrides?: Record<string, EmployeeScheduleOverride>;
}

export interface ScheduleSwapResult {
  ok: boolean;
  noChange: boolean;
  error?: string;
  scope: ScheduleSwapScope;
  dateKeys: string[];
  summaryText: string;
  previewRows: ScheduleSwapPreviewRow[];
  patches: ScheduleSwapEmployeePatch[];
  coverageWarnings: string[];
}

function describeResolvedSchedule(sched: ResolvedEmployeeSchedule): string {
  if (sched.status === 'Off') return 'Off / Libur';
  return `Masuk (${formatCompactShiftBadge(sched.shift)})`;
}

function sortedUniqueDaysKey(days: number[]): string {
  return [...normalizeWorkDays(days)].sort((a, b) => a - b).join(',');
}

/**
 * Pure helper to preview and compute a symmetric schedule swap between two employees.
 * - scope='harian': If dateA === dateB, swaps their status/shift on that date.
 *   If dateA !== dateB, swaps both dates between A and B so total work/off days remain fair.
 * - scope='pola': Swaps weekly workDays and defaultShift between A and B.
 */
export function computeEmployeeScheduleSwap(
  employees: Employee[],
  params: {
    empAId: string;
    empBId: string;
    scope: ScheduleSwapScope;
    dateA?: string;
    dateB?: string;
    note?: string;
    anchorDateKey?: string;
  }
): ScheduleSwapResult {
  const { scope } = params;
  const empA = employees.find((e) => e.id === params.empAId);
  const empB = employees.find((e) => e.id === params.empBId);

  if (!empA || !empB) {
    return {
      ok: false,
      noChange: false,
      error: 'Pilih dua karyawan aktif yang berbeda untuk bertukar jadwal.',
      scope,
      dateKeys: [],
      summaryText: '',
      previewRows: [],
      patches: [],
      coverageWarnings: [],
    };
  }
  if (empA.id === empB.id) {
    return {
      ok: false,
      noChange: false,
      error: 'Tidak dapat menukar jadwal dengan karyawan yang sama.',
      scope,
      dateKeys: [],
      summaryText: '',
      previewRows: [],
      patches: [],
      coverageWarnings: [],
    };
  }

  const nowIso = new Date().toISOString();
  const baseNote = params.note?.trim() || 'Tukar jadwal sesama karyawan';
  const previewRows: ScheduleSwapPreviewRow[] = [];
  const coverageWarnings: string[] = [];

  if (scope === 'pola') {
    const daysA = normalizeWorkDays(empA.workDays);
    const daysB = normalizeWorkDays(empB.workDays);
    const shiftA = normalizeScheduleShift(empA.defaultShift);
    const shiftB = normalizeScheduleShift(empB.defaultShift);
    const samePattern =
      sortedUniqueDaysKey(daysA) === sortedUniqueDaysKey(daysB) && shiftA === shiftB;

    const beforeA = `${formatCompactShiftBadge(shiftA)} · ${formatWorkDaysSummary(daysA)}`;
    const afterA = `${formatCompactShiftBadge(shiftB)} · ${formatWorkDaysSummary(daysB)}`;
    const beforeB = `${formatCompactShiftBadge(shiftB)} · ${formatWorkDaysSummary(daysB)}`;
    const afterB = `${formatCompactShiftBadge(shiftA)} · ${formatWorkDaysSummary(daysA)}`;

    previewRows.push(
      {
        employeeId: empA.id,
        employeeName: empA.name,
        label: 'Pola Mingguan',
        beforeText: beforeA,
        afterText: afterA,
      },
      {
        employeeId: empB.id,
        employeeName: empB.name,
        label: 'Pola Mingguan',
        beforeText: beforeB,
        afterText: afterB,
      }
    );

    const anchor = params.anchorDateKey || getWibDateKey();
    const simulated = employees.map((emp) => {
      if (emp.id === empA.id) return { ...emp, workDays: daysB, defaultShift: shiftB };
      if (emp.id === empB.id) return { ...emp, workDays: daysA, defaultShift: shiftA };
      return emp;
    });
    coverageWarnings.push(...computeWeeklyShiftCoverageWarnings(simulated, anchor));

    return {
      ok: true,
      noChange: samePattern,
      scope,
      dateKeys: [],
      summaryText: `Tukar pola mingguan ${empA.name} ↔ ${empB.name}`,
      previewRows,
      patches: [
        { employeeId: empA.id, employeeName: empA.name, workDays: daysB, defaultShift: shiftB },
        { employeeId: empB.id, employeeName: empB.name, workDays: daysA, defaultShift: shiftA },
      ],
      coverageWarnings,
    };
  }

  // scope === 'harian'
  const dateA = (params.dateA || '').trim() || getWibDateKey();
  const dateB = (params.dateB || '').trim() || dateA;
  const dateKeys = dateA === dateB ? [dateA] : [dateA, dateB];

  const overridesA: Record<string, EmployeeScheduleOverride> = {};
  const overridesB: Record<string, EmployeeScheduleOverride> = {};
  let allIdentical = true;

  for (const dk of dateKeys) {
    const schedA = resolveEmployeeScheduleForDate(empA, dk);
    const schedB = resolveEmployeeScheduleForDate(empB, dk);
    const shiftA = schedA.status === 'Masuk' ? normalizeScheduleShift(schedA.shift) : 'Libur';
    const shiftB = schedB.status === 'Masuk' ? normalizeScheduleShift(schedB.shift) : 'Libur';
    if (schedA.status !== schedB.status || shiftA !== shiftB) {
      allIdentical = false;
    }

    overridesA[dk] = {
      status: schedB.status,
      shift: shiftB,
      note: `${baseNote} (dengan ${empB.name})`,
      updatedAt: nowIso,
    };
    overridesB[dk] = {
      status: schedA.status,
      shift: shiftA,
      note: `${baseNote} (dengan ${empA.name})`,
      updatedAt: nowIso,
    };

    const dateLabel = formatShortDateId(dk);
    previewRows.push(
      {
        employeeId: empA.id,
        employeeName: empA.name,
        label: dateLabel,
        beforeText: describeResolvedSchedule(schedA),
        afterText: describeResolvedSchedule(schedB),
      },
      {
        employeeId: empB.id,
        employeeName: empB.name,
        label: dateLabel,
        beforeText: describeResolvedSchedule(schedB),
        afterText: describeResolvedSchedule(schedA),
      }
    );
  }

  const simulated = employees.map((emp) => {
    if (emp.id === empA.id) {
      return { ...emp, dateOverrides: { ...(emp.dateOverrides || {}), ...overridesA } };
    }
    if (emp.id === empB.id) {
      return { ...emp, dateOverrides: { ...(emp.dateOverrides || {}), ...overridesB } };
    }
    return emp;
  });

  for (const dk of dateKeys) {
    const cov = computeShiftCoverageForDate(simulated, dk);
    const label = formatShortDateId(dk);
    if (!cov.pagiOk) {
      coverageWarnings.push(
        `${label}: Shift Pagi ${cov.pagiNonManagerCount} non-Manager (min. ${MIN_NON_MANAGER_PER_SHIFT})`
      );
    }
    if (!cov.siangOk) {
      coverageWarnings.push(
        `${label}: Shift Siang ${cov.siangNonManagerCount} non-Manager (min. ${MIN_NON_MANAGER_PER_SHIFT})`
      );
    }
  }

  const dateSummary =
    dateKeys.length === 1
      ? formatFullDateId(dateKeys[0])
      : `${formatShortDateId(dateKeys[0])} ↔ ${formatShortDateId(dateKeys[1])}`;

  return {
    ok: true,
    noChange: allIdentical,
    scope,
    dateKeys,
    summaryText: `Tukar jadwal ${empA.name} ↔ ${empB.name} (${dateSummary})`,
    previewRows,
    patches: [
      { employeeId: empA.id, employeeName: empA.name, dateOverrides: overridesA },
      { employeeId: empB.id, employeeName: empB.name, dateOverrides: overridesB },
    ],
    coverageWarnings,
  };
}
