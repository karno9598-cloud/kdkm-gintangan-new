import type { SubsidyRecord, Transaction } from '../types';
import { getWibParts, safeNum } from './format';

export interface DailyTransactionSummary {
  dateStr: string;
  posCount: number;
  posTunai: number;
  posQris: number;
  posTransfer: number;
  posNonTunai: number;
  posTotal: number;
  subsidiCount: number;
  subsidiTotal: number;
  allTransactionsCount: number;
  allTransactionsTotal: number;
}

export function getDailyTransactionSummary(
  transactions: Transaction[],
  subsidyRecords: SubsidyRecord[],
  targetDateStr = getWibParts(new Date()).dateStr
): DailyTransactionSummary {
  let posCount = 0;
  let posTunai = 0;
  let posQris = 0;
  let posTransfer = 0;

  for (const t of transactions) {
    const dt = new Date(t.date);
    if (Number.isNaN(dt.getTime())) continue;
    if (getWibParts(dt).dateStr !== targetDateStr) continue;
    const total = Math.max(0, safeNum(t.total, 0));
    posCount += 1;
    if (t.method === 'Tunai') posTunai += total;
    else if (t.method === 'QRIS') posQris += total;
    else posTransfer += total;
  }

  let subsidiCount = 0;
  let subsidiTotal = 0;
  for (const r of subsidyRecords) {
    const dt = new Date(r.date);
    if (Number.isNaN(dt.getTime())) continue;
    if (getWibParts(dt).dateStr !== targetDateStr) continue;
    subsidiCount += 1;
    subsidiTotal += Math.max(0, safeNum(r.total, 0));
  }

  const posNonTunai = posQris + posTransfer;
  const posTotal = posTunai + posNonTunai;

  return {
    dateStr: targetDateStr,
    posCount,
    posTunai,
    posQris,
    posTransfer,
    posNonTunai,
    posTotal,
    subsidiCount,
    subsidiTotal,
    allTransactionsCount: posCount + subsidiCount,
    allTransactionsTotal: posTotal + subsidiTotal,
  };
}

export interface TransferOcrData {
  nominalTransfer: number;
  kodeTransaksi?: string;
  bankAtauAplikasi: string;
  waktuTransfer: string;
  namaPengirim?: string;
  namaPenerima?: string;
  statusTransaksi?: string;
  ringkasan: string;
}

export interface TransferOcrResponse {
  ok: boolean;
  error?: string;
  data?: TransferOcrData;
}

function detectMime(dataUrl: string): 'image/jpeg' | 'image/png' | 'image/webp' {
  if (dataUrl.startsWith('data:image/png')) return 'image/png';
  if (dataUrl.startsWith('data:image/webp')) return 'image/webp';
  return 'image/jpeg';
}

export async function runTransferOcr(photoDataUrl: string): Promise<TransferOcrResponse> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  try {
    const res = await fetch('/api/ocr-shift', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: photoDataUrl,
        mimeType: detectMime(photoDataUrl),
        docType: 'TRANSFER',
      }),
      signal: ctrl.signal,
    });
    const json = (await res.json().catch(() => ({}))) as TransferOcrResponse;
    if (!res.ok && !json.error) {
      return { ok: false, error: 'Layanan OCR sedang sibuk atau belum tersedia. Silakan isi manual.' };
    }
    return json;
  } catch (err) {
    const isAbort =
      err instanceof Error &&
      (err.name === 'AbortError' || err.name === 'TimeoutError' || /aborted|timeout/i.test(err.message));
    return {
      ok: false,
      error: isAbort
        ? 'Pembacaan OCR bukti transfer melewati batas waktu. Silakan isi nominal manual.'
        : 'Tidak dapat menghubungi layanan OCR saat ini. Silakan isi manual.',
    };
  } finally {
    clearTimeout(timer);
  }
}
