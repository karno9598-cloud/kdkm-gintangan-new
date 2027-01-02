import type { FertilizerType, Product, RdkkRecipient, SubsidyRecord } from '../types';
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

export const FERTILIZER_LABELS: Record<FertilizerType, string> = {
  UREA: 'Pupuk Urea',
  NPK: 'NPK Phonska',
  NPK_KHUSUS: 'NPK Formula Khusus',
  ORGANIK: 'Pupuk Organik',
};

export function detectFertilizerType(product: Pick<Product, 'id' | 'sku' | 'name' | 'category'>): FertilizerType | null {
  const hay = `${product.id || ''} ${product.sku || ''} ${product.name || ''}`.toLowerCase();
  if (!/(pupuk|urea|phonska|npk|organik|petroganik|za)/.test(hay)) {
    return null;
  }
  if (/organik|petroganik/.test(hay)) return 'ORGANIK';
  if (/khusus|koko|kakau|kakao|formula/.test(hay) || /npkk/.test(hay)) return 'NPK_KHUSUS';
  if (/urea/.test(hay)) return 'UREA';
  if (/npk|phonska/.test(hay)) return 'NPK';
  return 'UREA';
}

export function getFertilizerUnitKg(product: Pick<Product, 'id' | 'sku' | 'name' | 'unit'>): number {
  const unitLower = String(product.unit || '').trim().toLowerCase();
  if (unitLower === 'kg' || unitLower === 'kilogram') return 1;
  const weightMatch = String(product.name || '').match(/(\d+(?:[.,]\d+)?)\s*kg/i);
  if (weightMatch) {
    const parsed = Number(weightMatch[1].replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const fType = detectFertilizerType({ ...product, category: 'Subsidi' });
  return fType === 'ORGANIK' ? 40 : 50;
}

export interface RdkkFertilizerQuotaDetail {
  type: FertilizerType;
  label: string;
  kuotaKg: number;
  terpakaiKg: number;
  sisaKg: number;
}

export interface RdkkFarmerQuotaSummary {
  recipient: RdkkRecipient;
  quotas: Record<FertilizerType, RdkkFertilizerQuotaDetail>;
  totalKuotaKg: number;
  totalTerpakaiKg: number;
  totalSisaKg: number;
}

export function getRdkkFarmerQuotaSummary(
  recipient: RdkkRecipient,
  records: SubsidyRecord[],
  products: Product[] = []
): RdkkFarmerQuotaSummary {
  const cleanNik = String(recipient.nik || '').replace(/\D/g, '');
  const prodById = new Map(products.map((p) => [p.id, p]));
  const usedKg: Record<FertilizerType, number> = {
    UREA: 0,
    NPK: 0,
    NPK_KHUSUS: 0,
    ORGANIK: 0,
  };

  for (const r of records) {
    const rNik = String(r.nik || '').replace(/\D/g, '');
    if (!cleanNik || rNik !== cleanNik) continue;

    let fType: FertilizerType | null = r.fertilizerType || null;
    const prod = prodById.get(r.itemId);
    if (!fType && prod) {
      fType = detectFertilizerType(prod);
    }
    if (!fType) {
      const nLower = String(r.itemName || '').toLowerCase();
      if (/organik|petroganik/.test(nLower)) fType = 'ORGANIK';
      else if (/khusus|kakao|koko/.test(nLower)) fType = 'NPK_KHUSUS';
      else if (/urea/.test(nLower)) fType = 'UREA';
      else if (/npk|phonska/.test(nLower)) fType = 'NPK';
    }
    if (!fType) continue;

    const kgPerUnit = prod
      ? getFertilizerUnitKg(prod)
      : fType === 'ORGANIK'
        ? 40
        : 50;
    const txKg = safeNum(r.unitKg, 0) > 0 ? safeNum(r.unitKg, 0) : safeNum(r.qty, 0) * kgPerUnit;
    usedKg[fType] += txKg;
  }

  const mk = (type: FertilizerType, rawQuota: number): RdkkFertilizerQuotaDetail => {
    const kuotaKg = Math.max(0, Math.round(safeNum(rawQuota, 0)));
    const terpakaiKg = Math.max(0, Math.round(usedKg[type]));
    return {
      type,
      label: FERTILIZER_LABELS[type],
      kuotaKg,
      terpakaiKg,
      sisaKg: Math.max(0, kuotaKg - terpakaiKg),
    };
  };

  const quotas: Record<FertilizerType, RdkkFertilizerQuotaDetail> = {
    UREA: mk('UREA', recipient.kuotaUreaKg),
    NPK: mk('NPK', recipient.kuotaNpkKg),
    NPK_KHUSUS: mk('NPK_KHUSUS', recipient.kuotaNpkKhususKg || 0),
    ORGANIK: mk('ORGANIK', recipient.kuotaOrganikKg || 0),
  };

  const totalKuotaKg =
    quotas.UREA.kuotaKg + quotas.NPK.kuotaKg + quotas.NPK_KHUSUS.kuotaKg + quotas.ORGANIK.kuotaKg;
  const totalTerpakaiKg =
    quotas.UREA.terpakaiKg +
    quotas.NPK.terpakaiKg +
    quotas.NPK_KHUSUS.terpakaiKg +
    quotas.ORGANIK.terpakaiKg;

  return {
    recipient,
    quotas,
    totalKuotaKg,
    totalTerpakaiKg,
    totalSisaKg: Math.max(0, totalKuotaKg - totalTerpakaiKg),
  };
}

export interface IpubersRuleResult {
  ok: boolean;
  reason?: string;
  recipient?: RdkkRecipient;
  fertilizerType?: FertilizerType;
  kgPerUnit: number;
  requestedKg: number;
  sisaKgBefore: number;
  sisaKgAfter: number;
  maxSakAllowed: number;
}

export function checkIpubersQuotaRule(params: {
  rdkkRecipients: RdkkRecipient[];
  records: SubsidyRecord[];
  products: Product[];
  nik: string;
  product: Product | undefined;
  qty: number;
}): IpubersRuleResult {
  const cleanNik = String(params.nik || '').replace(/\D/g, '').trim();
  if (cleanNik.length !== 16) {
    return {
      ok: false,
      reason: 'NIK Petani wajib terdiri dari 16 digit angka.',
      kgPerUnit: 50,
      requestedKg: 0,
      sisaKgBefore: 0,
      sisaKgAfter: 0,
      maxSakAllowed: 0,
    };
  }
  if (!params.product) {
    return {
      ok: false,
      reason: 'Pilih jenis pupuk bersubsidi terlebih dahulu.',
      kgPerUnit: 50,
      requestedKg: 0,
      sisaKgBefore: 0,
      sisaKgAfter: 0,
      maxSakAllowed: 0,
    };
  }
  const fType = detectFertilizerType(params.product);
  const kgPerUnit = getFertilizerUnitKg(params.product);
  const qty = Math.max(1, Math.floor(safeNum(params.qty, 1)));
  const requestedKg = qty * kgPerUnit;

  if (!fType) {
    return {
      ok: false,
      reason: 'Produk yang dipilih bukan termasuk kategori Pupuk Bersubsidi.',
      kgPerUnit,
      requestedKg,
      sisaKgBefore: 0,
      sisaKgAfter: 0,
      maxSakAllowed: 0,
    };
  }

  const recipient = params.rdkkRecipients.find(
    (r) => String(r.nik || '').replace(/\D/g, '') === cleanNik
  );
  if (!recipient) {
    return {
      ok: false,
      reason: `NIK ${maskId(cleanNik)} tidak terdaftar pada data e-RDKK penerima pupuk bersubsidi.`,
      fertilizerType: fType,
      kgPerUnit,
      requestedKg,
      sisaKgBefore: 0,
      sisaKgAfter: 0,
      maxSakAllowed: 0,
    };
  }
  if (!recipient.aktif) {
    return {
      ok: false,
      reason: `Status penerima ${recipient.nama} di e-RDKK sedang nonaktif.`,
      recipient,
      fertilizerType: fType,
      kgPerUnit,
      requestedKg,
      sisaKgBefore: 0,
      sisaKgAfter: 0,
      maxSakAllowed: 0,
    };
  }

  const summary = getRdkkFarmerQuotaSummary(recipient, params.records, params.products);
  const detail = summary.quotas[fType];
  const maxSakAllowed = Math.floor(detail.sisaKg / kgPerUnit);

  if (detail.kuotaKg <= 0) {
    return {
      ok: false,
      reason: `${recipient.nama} (${recipient.kelompokTani}) tidak memiliki alokasi kuota ${detail.label} di data RDKK.`,
      recipient,
      fertilizerType: fType,
      kgPerUnit,
      requestedKg,
      sisaKgBefore: detail.sisaKg,
      sisaKgAfter: detail.sisaKg,
      maxSakAllowed: 0,
    };
  }

  if (requestedKg > detail.sisaKg) {
    return {
      ok: false,
      reason: `Melebihi sisa kuota RDKK ${detail.label}! Sisa kuota ${recipient.nama}: ${detail.sisaKg} kg (${maxSakAllowed} ${params.product.unit || 'Sak'}), diminta ${requestedKg} kg.`,
      recipient,
      fertilizerType: fType,
      kgPerUnit,
      requestedKg,
      sisaKgBefore: detail.sisaKg,
      sisaKgAfter: detail.sisaKg,
      maxSakAllowed,
    };
  }

  return {
    ok: true,
    recipient,
    fertilizerType: fType,
    kgPerUnit,
    requestedKg,
    sisaKgBefore: detail.sisaKg,
    sisaKgAfter: Math.max(0, detail.sisaKg - requestedKg),
    maxSakAllowed,
  };
}
