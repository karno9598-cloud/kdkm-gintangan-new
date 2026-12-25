import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Minus,
  Plus,
  ScanText,
  Search,
  Trash2,
} from 'lucide-react';
import type { CartItem, Product, Role, SubsidyRecord, Transaction } from '../types';
import { formatRp, safeNum } from '../lib/format';
import { LiveGpsCamera } from '../components/LiveGpsCamera';
import { getDailyTransactionSummary, runTransferOcr } from '../lib/reconcile';

interface POSViewProps {
  products: Product[];
  transactions?: Transaction[];
  subsidyRecords?: SubsidyRecord[];
  role: Role;
  readOnly: boolean;
  defaultCashier?: string;
  onCheckout: (payload: {
    items: CartItem[];
    method: Transaction['method'];
    paid: number;
    cashier: string;
    transferNominal?: number;
    transferPhoto?: string;
  }) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const POSView: React.FC<POSViewProps> = ({
  products,
  transactions = [],
  subsidyRecords = [],
  role,
  readOnly,
  defaultCashier,
  onCheckout,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'Semua' | 'Reguler' | 'Subsidi'>('Semua');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [method, setMethod] = useState<Transaction['method']>('Tunai');
  const [paidInput, setPaidInput] = useState<string>('');
  const [cashier, setCashier] = useState(
    defaultCashier || (role === 'admin' ? 'Manager' : 'Kasir')
  );

  // Bukti Transfer OCR state (when method === 'Transfer')
  const [transferPhoto, setTransferPhoto] = useState('');
  const [transferNominalInput, setTransferNominalInput] = useState('');
  const [tfOcrLoading, setTfOcrLoading] = useState(false);
  const [tfOcrMessage, setTfOcrMessage] = useState<{
    text: string;
    tone: 'info' | 'ok' | 'warn';
    suggestedNominal?: number;
  } | null>(null);
  const [allowMismatchSubmit, setAllowMismatchSubmit] = useState(false);

  useEffect(() => {
    if (defaultCashier) {
      setCashier((prev) =>
        !prev || prev === 'Kasir' || prev === 'Manager' ? defaultCashier : prev
      );
    }
  }, [defaultCashier]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter(
      (p) =>
        (category === 'Semua' || p.category === category) &&
        (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q))
    );
  }, [products, category, search]);

  const subtotal = useMemo(
    () => cart.reduce((sum, item) => sum + safeNum(item.qty) * safeNum(item.price), 0),
    [cart]
  );

  const dailySummary = useMemo(
    () => getDailyTransactionSummary(transactions, subsidyRecords),
    [transactions, subsidyRecords]
  );

  const effectivePaid = method === 'Tunai' ? (paidInput === '' ? subtotal : safeNum(paidInput, 0)) : subtotal;
  const change = method === 'Tunai' ? Math.max(0, effectivePaid - subtotal) : 0;

  const nominalTfVal = Math.max(0, safeNum(transferNominalInput, 0));
  const hasNominalTf = transferNominalInput.trim() !== '';
  const allDailyWithCurrent = dailySummary.allTransactionsTotal + subtotal;
  const posDailyWithCurrent = dailySummary.posTotal + subtotal;
  const posTransferWithCurrent = dailySummary.posTransfer + subtotal;

  const matchesCurrentCart = hasNominalTf && subtotal > 0 && nominalTfVal === subtotal;
  const matchesAllDailyWithCurrent =
    hasNominalTf && allDailyWithCurrent > 0 && nominalTfVal === allDailyWithCurrent;
  const matchesAllDailyRecorded =
    hasNominalTf && dailySummary.allTransactionsTotal > 0 && nominalTfVal === dailySummary.allTransactionsTotal;
  const matchesPosTransferDaily =
    hasNominalTf && posTransferWithCurrent > 0 && nominalTfVal === posTransferWithCurrent;

  const isTransferOverallMatch =
    matchesCurrentCart ||
    matchesAllDailyWithCurrent ||
    matchesAllDailyRecorded ||
    matchesPosTransferDaily;

  const diffCurrentCart = nominalTfVal - subtotal;
  const diffAllDaily = nominalTfVal - allDailyWithCurrent;

  useEffect(() => {
    setAllowMismatchSubmit(false);
  }, [transferNominalInput, subtotal, method]);

  const handleScanTransferOcr = async (
    photoDataUrl: string,
    options?: { forceOverwrite?: boolean }
  ) => {
    if (!photoDataUrl || readOnly) return;
    setTfOcrLoading(true);
    setTfOcrMessage({
      text: 'Membaca nominal bukti transfer dengan OCR...',
      tone: 'info',
    });
    try {
      const json = await runTransferOcr(photoDataUrl);
      if (!json.ok || !json.data) {
        setTfOcrMessage({
          text: json.error || 'OCR belum bisa membaca bukti TF. Silakan isi nominal manual.',
          tone: 'warn',
        });
        return;
      }
      const nominal = safeNum(json.data.nominalTransfer, 0);
      if (nominal <= 0) {
        setTfOcrMessage({
          text: 'Nominal transfer pada foto belum terbaca jelas. Coba foto lebih terang/tegak atau isi manual.',
          tone: 'warn',
        });
        return;
      }
      const infoParts = [
        json.data.bankAtauAplikasi,
        json.data.waktuTransfer,
      ].filter(Boolean);
      const infoText = infoParts.length > 0 ? ` (${infoParts.join(' · ')})` : '';
      const shouldOverwrite = Boolean(options?.forceOverwrite) || transferNominalInput.trim() === '';
      if (shouldOverwrite) {
        setTransferNominalInput(String(nominal));
        const matched =
          (subtotal > 0 && nominal === subtotal) ||
          (allDailyWithCurrent > 0 && nominal === allDailyWithCurrent) ||
          (dailySummary.allTransactionsTotal > 0 && nominal === dailySummary.allTransactionsTotal);
        setTfOcrMessage({
          text: `Terbaca ${formatRp(nominal)}${infoText}. Nominal TF terisi otomatis — ${
            matched ? 'COCOK dengan nilai transaksi.' : 'periksa kecocokan dengan total transaksi.'
          }`,
          tone: matched ? 'ok' : 'warn',
        });
        onNotify(
          `OCR Bukti TF terbaca ${formatRp(nominal)}${matched ? ' (Cocok)' : ' (Cek selisih)'}.`,
          matched ? 'success' : 'warning'
        );
      } else {
        setTfOcrMessage({
          text: `Terbaca ${formatRp(nominal)}${infoText}. Klik Terapkan untuk mengganti nominal.`,
          tone: 'info',
          suggestedNominal: nominal,
        });
      }
    } catch {
      setTfOcrMessage({
        text: 'Gagal menghubungi layanan OCR. Silakan ketik nominal bukti TF manual.',
        tone: 'warn',
      });
    } finally {
      setTfOcrLoading(false);
    }
  };

  const addToCart = (product: Product) => {
    if (readOnly) {
      onNotify('Mode Pengawas (Read-Only): tidak dapat membuat transaksi.', 'warning');
      return;
    }
    if (safeNum(product.stock) <= 0) {
      onNotify('Stok barang habis.', 'error');
      return;
    }
    setCart((prev) => {
      const existing = prev.find((x) => x.id === product.id);
      if (existing) {
        if (existing.qty + 1 > safeNum(product.stock)) {
          onNotify(`Stok tersedia hanya ${product.stock} ${product.unit}.`, 'warning');
          return prev;
        }
        return prev.map((x) => (x.id === product.id ? { ...x, qty: x.qty + 1 } : x));
      }
      return [...prev, { id: product.id, name: product.name, qty: 1, price: safeNum(product.sellPrice) }];
    });
  };

  const changeQty = (productId: string, delta: number) => {
    if (readOnly) return;
    const prod = products.find((p) => p.id === productId);
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.id !== productId) return item;
          const nextQty = item.qty + delta;
          if (prod && nextQty > safeNum(prod.stock)) {
            onNotify(`Melebihi stok tersedia (${prod.stock}).`, 'warning');
            return item;
          }
          return { ...item, qty: nextQty };
        })
        .filter((item) => item.qty > 0)
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || cart.length === 0) return;
    if (method === 'Tunai' && effectivePaid < subtotal) {
      onNotify('Uang diterima kurang dari total pembayaran.', 'error');
      return;
    }
    if (method === 'Transfer' && hasNominalTf && !isTransferOverallMatch && !allowMismatchSubmit) {
      onNotify(
        `Nominal Bukti TF (${formatRp(nominalTfVal)}) tidak cocok dengan nilai transaksi (${formatRp(subtotal)}). Centang konfirmasi selisih jika tetap ingin lanjut.`,
        'warning'
      );
      return;
    }
    for (const item of cart) {
      const prod = products.find((p) => p.id === item.id);
      if (!prod || safeNum(prod.stock) < item.qty) {
        onNotify(`Stok ${item.name} tidak mencukupi.`, 'error');
        return;
      }
    }
    onCheckout({
      items: cart,
      method,
      paid: effectivePaid,
      cashier: cashier.trim() || role,
      ...(method === 'Transfer' && hasNominalTf ? { transferNominal: nominalTfVal } : {}),
      ...(method === 'Transfer' && transferPhoto ? { transferPhoto } : {}),
    });
    setCart([]);
    setPaidInput('');
    setTransferPhoto('');
    setTransferNominalInput('');
    setTfOcrMessage(null);
    setAllowMismatchSubmit(false);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      <div className="lg:col-span-8 space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari produk atau SKU..."
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-200 focus:border-red-600"
            />
          </div>
          <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1 shrink-0">
            {(['Semua', 'Reguler', 'Subsidi'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  category === cat
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Ringkasan Nilai Transaksi Hari Ini (WIB) untuk pantauan cepat kasir */}
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-slate-100">
          <div className="px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-500">POS Hari Ini ({dailySummary.posCount})</p>
            <p className="text-sm font-bold text-slate-900 tabular-nums">{formatRp(dailySummary.posTotal)}</p>
          </div>
          <div className="px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-500">Transfer Hari Ini</p>
            <p className="text-sm font-bold text-blue-700 tabular-nums">{formatRp(dailySummary.posTransfer)}</p>
          </div>
          <div className="px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-500">QRIS Hari Ini</p>
            <p className="text-sm font-bold text-slate-900 tabular-nums">{formatRp(dailySummary.posQris)}</p>
          </div>
          <div className="px-3.5 py-2.5 bg-slate-50/70">
            <p className="text-[11px] font-medium text-slate-600">
              Seluruh Transaksi Hari Ini ({dailySummary.allTransactionsCount})
            </p>
            <p className="text-sm font-bold text-emerald-700 tabular-nums">
              {formatRp(dailySummary.allTransactionsTotal)}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {filteredProducts.length === 0 ? (
            <div className="col-span-full rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Produk tidak ditemukan.
            </div>
          ) : (
            filteredProducts.map((p) => {
              const out = safeNum(p.stock) <= 0;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={out || readOnly}
                  onClick={() => addToCart(p)}
                  className="text-left rounded-2xl border border-slate-200 bg-white p-4 hover:border-red-300 hover:bg-red-50/30 disabled:opacity-45 disabled:cursor-not-allowed transition-colors flex flex-col justify-between gap-2.5 min-h-[120px]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className={p.category === 'Subsidi' ? 'text-red-700 font-semibold' : 'text-blue-700 font-semibold'}>
                        {p.category}
                      </span>
                      <span className={`tabular-nums ${out ? 'text-red-600 font-semibold' : ''}`}>
                        {p.stock} {p.unit}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm font-bold text-slate-900 leading-snug">{p.name}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-400">{p.sku}</p>
                  </div>
                  <p className="text-sm font-bold text-emerald-700 tabular-nums">{formatRp(p.sellPrice)}</p>
                </button>
              );
            })
          )}
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="lg:col-span-4 rounded-2xl border border-slate-200 bg-white overflow-hidden lg:sticky lg:top-20"
      >
        <div className="px-4 py-3.5 sm:px-5 border-b border-slate-100 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">Keranjang Belanja</h3>
          <button
            type="button"
            disabled={cart.length === 0 || readOnly}
            onClick={() => {
              setCart([]);
              setPaidInput('');
            }}
            className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 hover:text-red-800 disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Kosongkan
          </button>
        </div>

        <div className="px-4 sm:px-5 divide-y divide-slate-100 max-h-[240px] overflow-y-auto clean-scroll">
          {cart.length === 0 ? (
            <p className="py-7 text-center text-xs text-slate-500">
              Pilih produk di sebelah kiri untuk memulai transaksi.
            </p>
          ) : (
            cart.map((item) => (
              <div key={item.id} className="py-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 truncate">{item.name}</p>
                  <p className="text-[11px] text-slate-500 tabular-nums">
                    {formatRp(item.price)} x {item.qty} = {formatRp(item.price * item.qty)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => changeQty(item.id, -1)}
                    className="w-8 h-8 inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
                    aria-label="Kurangi jumlah"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-6 text-center text-xs font-bold tabular-nums">{item.qty}</span>
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => changeQty(item.id, 1)}
                    className="w-8 h-8 inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
                    aria-label="Tambah jumlah"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="p-4 sm:p-5 border-t border-slate-100 space-y-3.5 bg-slate-50/40">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">Total Bayar</span>
            <span className="text-xl font-bold text-red-700 tabular-nums">{formatRp(subtotal)}</span>
          </div>

          <div>
            <label htmlFor="pos-method" className="block text-xs font-semibold text-slate-700 mb-1">
              Metode Pembayaran
            </label>
            <select
              id="pos-method"
              disabled={readOnly}
              value={method}
              onChange={(e) => {
                const next = e.target.value as Transaction['method'];
                setMethod(next);
                if (next !== 'Tunai') setPaidInput('');
                if (next !== 'Transfer') {
                  setTfOcrMessage(null);
                  setAllowMismatchSubmit(false);
                }
              }}
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900"
            >
              <option value="Tunai">Tunai</option>
              <option value="QRIS">QRIS</option>
              <option value="Transfer">Transfer Bank</option>
            </select>
          </div>

          {method === 'Tunai' && (
            <div>
              <label htmlFor="pos-paid" className="block text-xs font-semibold text-slate-700 mb-1">
                Uang Diterima (Rp)
              </label>
              <input
                id="pos-paid"
                type="number"
                min={0}
                disabled={readOnly}
                value={paidInput}
                onChange={(e) => setPaidInput(e.target.value)}
                placeholder={String(subtotal)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm tabular-nums text-slate-900"
              />
              {cart.length > 0 && (
                <div className="mt-1.5 flex items-center justify-between text-xs">
                  <span className="text-slate-500">Kembalian</span>
                  <span className={`font-bold tabular-nums ${effectivePaid < subtotal ? 'text-red-700' : 'text-emerald-700'}`}>
                    {effectivePaid < subtotal
                      ? `Kurang ${formatRp(subtotal - effectivePaid)}`
                      : formatRp(change)}
                  </span>
                </div>
              )}
            </div>
          )}

          {method === 'Transfer' && (
            <div className="rounded-xl border border-blue-200/80 bg-white p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    Kamera OCR Bukti Transfer
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Foto struk TF untuk isi otomatis &amp; cek kecocokan
                  </p>
                </div>
                {transferPhoto && (
                  <button
                    type="button"
                    disabled={readOnly || tfOcrLoading}
                    onClick={() => void handleScanTransferOcr(transferPhoto, { forceOverwrite: true })}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50 shrink-0"
                  >
                    {tfOcrLoading ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <ScanText className="w-3 h-3" />
                    )}
                    Scan Ulang
                  </button>
                )}
              </div>

              <LiveGpsCamera
                value={transferPhoto}
                onCapture={(res) => {
                  setTransferPhoto(res.photo);
                  void handleScanTransferOcr(res.photo, { forceOverwrite: true });
                }}
                noteText={`POS Transfer · Tagihan ${formatRp(subtotal)}`}
                badgeText="Bukti TF POS"
                filePrefix="pos_transfer"
                compact
                readOnly={readOnly}
                onNotify={onNotify}
              />

              {tfOcrMessage && (
                <div
                  className={`rounded-xl border px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                    tfOcrMessage.tone === 'ok'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : tfOcrMessage.tone === 'warn'
                        ? 'border-amber-200 bg-amber-50 text-amber-800'
                        : 'border-blue-200 bg-blue-50 text-blue-800'
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    {tfOcrLoading && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                    <span>{tfOcrMessage.text}</span>
                  </span>
                  {tfOcrMessage.suggestedNominal !== undefined && (
                    <button
                      type="button"
                      onClick={() => {
                        setTransferNominalInput(String(tfOcrMessage.suggestedNominal));
                        setTfOcrMessage({
                          text: `Nominal ${formatRp(tfOcrMessage.suggestedNominal)} diterapkan dari OCR.`,
                          tone: 'ok',
                        });
                      }}
                      className="rounded-lg bg-emerald-700 px-2 py-1 text-[11px] font-bold text-white hover:bg-emerald-800 shrink-0"
                    >
                      Terapkan
                    </button>
                  )}
                </div>
              )}

              <div>
                <label htmlFor="pos-tf-nominal" className="block text-xs font-semibold text-slate-700 mb-1">
                  Nilai Bukti Transfer (Rp)
                </label>
                <input
                  id="pos-tf-nominal"
                  type="number"
                  min={0}
                  disabled={readOnly}
                  value={transferNominalInput}
                  onChange={(e) => setTransferNominalInput(e.target.value)}
                  placeholder={subtotal > 0 ? String(subtotal) : 'Terisi otomatis dari OCR'}
                  className="w-full min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums text-slate-900 focus:bg-white"
                />
              </div>

              {hasNominalTf && (
                <div
                  className={`rounded-xl border p-2.5 space-y-1.5 text-[11px] ${
                    isTransferOverallMatch
                      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                      : 'border-red-200 bg-red-50/70 text-red-950'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-bold">
                    {isTransferOverallMatch ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                        <span className="text-emerald-800">COCOK DENGAN TRANSAKSI</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
                        <span className="text-red-800">TIDAK COCOK / SELISIH</span>
                      </>
                    )}
                  </div>
                  <div className="space-y-1 text-[11px] tabular-nums">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">Transaksi ini ({formatRp(subtotal)})</span>
                      <span className={`font-bold ${matchesCurrentCart ? 'text-emerald-700' : 'text-red-700'}`}>
                        {matchesCurrentCart
                          ? 'Cocok'
                          : `${diffCurrentCart > 0 ? '+' : ''}${formatRp(diffCurrentCart)}`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">
                        Total Transfer hari ini ({formatRp(posTransferWithCurrent)})
                      </span>
                      <span className={`font-bold ${matchesPosTransferDaily ? 'text-emerald-700' : 'text-slate-700'}`}>
                        {matchesPosTransferDaily ? 'Cocok' : formatRp(nominalTfVal - posTransferWithCurrent)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600">
                        Seluruh transaksi hari ini ({formatRp(allDailyWithCurrent)})
                      </span>
                      <span
                        className={`font-bold ${
                          matchesAllDailyWithCurrent || matchesAllDailyRecorded
                            ? 'text-emerald-700'
                            : 'text-slate-700'
                        }`}
                      >
                        {matchesAllDailyWithCurrent || matchesAllDailyRecorded
                          ? 'Cocok'
                          : `${diffAllDaily > 0 ? '+' : ''}${formatRp(diffAllDaily)}`}
                      </span>
                    </div>
                  </div>
                  {!isTransferOverallMatch && (
                    <label className="pt-1.5 border-t border-red-200/80 flex items-start gap-2 cursor-pointer text-[11px] font-semibold text-red-900">
                      <input
                        type="checkbox"
                        checked={allowMismatchSubmit}
                        onChange={(e) => setAllowMismatchSubmit(e.target.checked)}
                        className="mt-0.5 accent-red-700"
                      />
                      <span>Tetap proses transaksi meski nilai TF selisih</span>
                    </label>
                  )}
                </div>
              )}
            </div>
          )}

          <div>
            <label htmlFor="pos-cashier" className="block text-xs font-semibold text-slate-700 mb-1">
              Kasir
            </label>
            <input
              id="pos-cashier"
              type="text"
              disabled={readOnly}
              value={cashier}
              onChange={(e) => setCashier(e.target.value)}
              required
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900"
            />
          </div>

          <button
            type="submit"
            disabled={cart.length === 0 || readOnly}
            className="w-full min-h-[46px] rounded-xl bg-red-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-45 transition-colors"
          >
            Bayar &amp; Cetak Struk
          </button>
        </div>
      </form>
    </div>
  );
};

