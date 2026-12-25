import type { SubsidyRecord } from '../types';
import { maskId, safeNum } from './format';

export const SUBSIDY_QUOTA_BY_KK: Record<string, number> = {
  P001: 2, // Beras SPHP 5kg: max 2 sak / KK / 30 hari
  P002: 2, // LPG 3kg: max 2 tabung / KK / 7 hari
};

export const SUBSIDY_WINDOW_DAYS: Record<string, number> = {
  P001: 30,
  P002: 7,
};

export const LPG_MAX_PER_NIK_PER_WEEK = 1;

export interface KKUsageSummary {
  qty: number;
  niks: string[];
  records: SubsidyRecord[];
}

export interface SubsidyRuleResult {
  ok: boolean;
  reason?: string;
  usedKK: number;
  quotaKK: number;
  windowDays: number;
  usedSameNik: number;
  requiresDifferentNik?: boolean;
}

export function getSubsidyUsageForKK(
  records: SubsidyRecord[],
  kk: string,
  itemId: string,
  windowDays: number,
  referenceDateIso?: string
): KKUsageSummary {
  const cleanKk = String(kk || '').replace(/\D/g, '').trim();
  if (!cleanKk) return { qty: 0, niks: [], records: [] };

  const days = Math.max(1, safeNum(windowDays, 7));
  const windowMs = days * 24 * 60 * 60 * 1000;
  const parsedRef = referenceDateIso ? new Date(referenceDateIso).getTime() : Number.NaN;
  const hasCustomRef = Number.isFinite(parsedRef);
  const refMs = hasCustomRef ? parsedRef : Date.now();
  const cutoff = refMs - windowMs;
  const upperCutoff = hasCustomRef ? refMs + windowMs : Number.POSITIVE_INFINITY;

  const matched = records.filter((r) => {
    if (String(r.kk || '').replace(/\D/g, '').trim() !== cleanKk) return false;
    if (r.itemId !== itemId) return false;
    const t = new Date(r.date).getTime();
    return Number.isFinite(t) && t >= cutoff && t <= upperCutoff;
  });

  const qty = matched.reduce((sum, r) => sum + safeNum(r.qty, 0), 0);
  const niks = Array.from(
    new Set(
      matched
        .map((r) => String(r.nik || '').replace(/\D/g, '').trim())
        .filter((n) => n.length > 0)
    )
  );
  return { qty, niks, records: matched };
}

/**
 * Enforces LPG 3kg rules consistently (fixes dead-code bug from original HTML):
 * 1. Max 2 tabung per KK dalam 7 hari.
 * 2. Max 1 tabung per NIK (KTP) dalam 7 hari, sehingga tabung ke-2 dalam KK yang sama
 *    wajib menggunakan KTP anggota keluarga berbeda dalam 1 KK.
 */
export function checkSubsidyQuotaRule(
  records: SubsidyRecord[],
  kk: string,
  nik: string,
  itemId: string,
  requestedQty: number,
  referenceDateIso?: string
): SubsidyRuleResult {
  const prodId = itemId || 'P002';
  const qty = Math.max(1, Math.floor(safeNum(requestedQty, 1)));
  const cleanKk = String(kk || '').replace(/\D/g, '').trim();
  const cleanNik = String(nik || '').replace(/\D/g, '').trim();
  const isLpg = prodId === 'P002';
  const quotaKK = SUBSIDY_QUOTA_BY_KK[prodId] ?? 2;
  const windowDays = SUBSIDY_WINDOW_DAYS[prodId] ?? (isLpg ? 7 : 30);

  const usage = getSubsidyUsageForKK(records, cleanKk, prodId, windowDays, referenceDateIso);
  const sameNikQty = cleanNik
    ? usage.records
        .filter((r) => String(r.nik || '').replace(/\D/g, '').trim() === cleanNik)
        .reduce((sum, r) => sum + safeNum(r.qty, 0), 0)
    : 0;

  if (usage.qty + qty > quotaKK) {
    return {
      ok: false,
      reason: `Kuota ${windowDays} hari KK ${maskId(cleanKk)} sudah tercapai (${usage.qty}/${quotaKK} unit).`,
      usedKK: usage.qty,
      quotaKK,
      windowDays,
      usedSameNik: sameNikQty,
    };
  }

  if (isLpg) {
    if (qty > LPG_MAX_PER_NIK_PER_WEEK) {
      return {
        ok: false,
        reason: `Untuk LPG 3kg, setiap KTP/NIK maksimal ${LPG_MAX_PER_NIK_PER_WEEK} tabung per 7 hari. Untuk 2 tabung dalam 1 KK, input dua transaksi memakai KTP anggota berbeda.`,
        usedKK: usage.qty,
        quotaKK,
        windowDays,
        usedSameNik: sameNikQty,
        requiresDifferentNik: true,
      };
    }

    if (cleanNik && sameNikQty + qty > LPG_MAX_PER_NIK_PER_WEEK) {
      return {
        ok: false,
        reason: `NIK ${maskId(cleanNik)} sudah mengambil ${sameNikQty} tabung LPG 3kg dalam 7 hari terakhir. Sisa kuota KK (${quotaKK - usage.qty}) wajib memakai KTP berbeda dalam KK yang sama.`,
        usedKK: usage.qty,
        quotaKK,
        windowDays,
        usedSameNik: sameNikQty,
        requiresDifferentNik: true,
      };
    }
  }

  return {
    ok: true,
    usedKK: usage.qty,
    quotaKK,
    windowDays,
    usedSameNik: sameNikQty,
  };
}
