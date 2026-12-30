import type { GoodsReceiptDocType, GoodsReceiptPhoto, Product } from '../types';

export interface GoodsReceiptOcrItem {
  productName: string;
  qty: number;
  unit: string;
  unitPrice: number;
  subtotal: number;
  batch: string;
  expDate: string;
  note: string;
}

export interface GoodsReceiptOcrData {
  docType: GoodsReceiptDocType | '';
  docNumber: string;
  receivedDate: string;
  receivedTime: string;
  supplier: string;
  courier: string;
  totalAmount: number;
  notes: string;
  items: GoodsReceiptOcrItem[];
}

export interface GoodsReceiptOcrResponse {
  ok: true;
  model?: string;
  data: GoodsReceiptOcrData;
}

function detectMimeType(dataUrl: string): 'image/jpeg' | 'image/png' | 'image/webp' {
  const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,/i);
  if (!match) return 'image/jpeg';
  const raw = match[1].toLowerCase();
  if (raw === 'image/png') return 'image/png';
  if (raw === 'image/webp') return 'image/webp';
  return 'image/jpeg';
}

export async function extractGoodsReceiptFromPhotos(
  photos: GoodsReceiptPhoto[]
): Promise<{ ok: true; data: GoodsReceiptOcrData; model?: string } | { ok: false; error: string }> {
  const targetPhotos = photos.slice(0, 6).filter((p) => Boolean(p.photo));
  if (targetPhotos.length === 0) {
    return { ok: false, error: 'Belum ada foto STB atau Faktur untuk dipindai.' };
  }

  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), 35000);
  try {
    const res = await fetch('/api/ocr-goods-receipt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        images: targetPhotos.map((p) => ({
          imageBase64: p.photo,
          mimeType: detectMimeType(p.photo),
          label: p.label,
        })),
      }),
      signal: controller.signal,
    });

    const json = (await res.json().catch(() => null)) as
      | (GoodsReceiptOcrResponse & { error?: string })
      | { ok: false; error?: string }
      | null;

    if (!res.ok || !json || !json.ok) {
      return {
        ok: false,
        error:
          (json && 'error' in json && json.error) ||
          'Gagal membaca data dari foto faktur/STB. Silakan isi manual.',
      };
    }

    return { ok: true, data: json.data, model: json.model };
  } catch (err) {
    const isAbort =
      err instanceof Error &&
      (err.name === 'AbortError' || err.name === 'TimeoutError' || /aborted|timeout/i.test(err.message));
    return {
      ok: false,
      error: isAbort
        ? 'Pemindaian foto faktur/STB terlalu lama (timeout). Silakan coba ulang atau isi manual.'
        : 'Koneksi ke layanan baca faktur gagal. Pastikan jaringan stabil lalu coba lagi.',
    };
  } finally {
    globalThis.clearTimeout(timer);
  }
}

const UNIT_ALIAS_MAP: Record<string, string> = {
  pc: 'Pcs',
  pcs: 'Pcs',
  bh: 'Pcs',
  buah: 'Pcs',
  biji: 'Pcs',
  unit: 'Pcs',
  ea: 'Pcs',
  sak: 'Sak',
  zak: 'Sak',
  karung: 'Sak',
  bag: 'Sak',
  tabung: 'Tabung',
  tbg: 'Tabung',
  pouch: 'Pouch',
  pch: 'Pouch',
  bungkus: 'Bungkus',
  bks: 'Bungkus',
  bgks: 'Bungkus',
  kg: 'Kg',
  kilo: 'Kg',
  kilogram: 'Kg',
  dus: 'Dus',
  karton: 'Dus',
  ctn: 'Dus',
  carton: 'Dus',
  box: 'Dus',
  krtn: 'Dus',
  pack: 'Pack',
  pak: 'Pack',
  pck: 'Pack',
  pk: 'Pack',
  liter: 'Liter',
  ltr: 'Liter',
  lt: 'Liter',
  l: 'Liter',
  botol: 'Botol',
  btl: 'Botol',
};

export function normalizeReceiptUnit(rawUnit: string, knownUnits: string[]): string {
  const trimmed = rawUnit.trim();
  if (!trimmed) return 'Pcs';

  const lower = trimmed.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (UNIT_ALIAS_MAP[lower]) {
    return UNIT_ALIAS_MAP[lower];
  }

  const exactKnown = knownUnits.find((u) => u.toLowerCase() === trimmed.toLowerCase());
  if (exactKnown) return exactKnown;

  return trimmed.slice(0, 20);
}

function tokenizeProductText(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2);
}

/**
 * Matches an extracted invoice item name to the existing product catalog.
 * Returns null if confidence is too low so the row falls back cleanly to manual name entry.
 */
export function matchCatalogProduct(productName: string, products: Product[]): Product | null {
  const cleaned = productName.trim().toLowerCase();
  if (!cleaned || products.length === 0) return null;

  const exact = products.find((p) => p.name.trim().toLowerCase() === cleaned);
  if (exact) return exact;

  const queryTokens = tokenizeProductText(cleaned);
  if (queryTokens.length === 0) return null;
  const querySet = new Set(queryTokens);

  let best: { product: Product; score: number } | null = null;

  for (const product of products) {
    const pName = product.name.trim().toLowerCase();
    if (!pName) continue;

    // Strong substring match (avoid tiny 2-3 char accidental hits)
    if (
      (pName.length >= 5 && cleaned.includes(pName)) ||
      (cleaned.length >= 5 && pName.includes(cleaned))
    ) {
      const lengthRatio = Math.min(pName.length, cleaned.length) / Math.max(pName.length, cleaned.length);
      const score = 0.72 + 0.25 * lengthRatio;
      if (!best || score > best.score) best = { product, score };
      continue;
    }

    const prodTokens = tokenizeProductText(pName);
    if (prodTokens.length === 0) continue;

    let overlap = 0;
    for (const tok of prodTokens) {
      if (querySet.has(tok)) overlap += 1;
    }
    if (overlap === 0) continue;

    const precision = overlap / queryTokens.length;
    const recall = overlap / prodTokens.length;
    const f1 = (2 * precision * recall) / (precision + recall);

    if (f1 >= 0.68 && (!best || f1 > best.score)) {
      best = { product, score: f1 };
    }
  }

  return best ? best.product : null;
}
