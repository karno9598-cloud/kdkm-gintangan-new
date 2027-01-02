import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Package,
  RefreshCw,
  ShoppingBag,
  Store,
  Truck,
  User,
} from 'lucide-react';
import { formatDateTimeID, formatRp, isSafeHttpUrl } from '../lib/format';
import type { MarketplaceOrder, MarketplaceOrderItem, MarketplaceOrderStatus, Product } from '../types';

interface MarketplaceOrdersPanelProps {
  orders: MarketplaceOrder[];
  products: Product[];
  connected: boolean;
  martAppUrl?: string;
  loading: boolean;
  tenantMismatchError?: string | null;
  processingOrderId?: string | null;
  sourceView: 'pos' | 'gudang';
  onRefresh: () => Promise<void> | void;
  onProcessOrder: (order: MarketplaceOrder) => Promise<void> | void;
  onOpenCloudSettings?: () => void;
}

const STATUS_BADGE: Record<MarketplaceOrderStatus, { label: string; cls: string }> = {
  BARU: {
    label: 'Baru',
    cls: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  DIPROSES: {
    label: 'Diproses',
    cls: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  SELESAI: {
    label: 'Selesai',
    cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  BATAL: {
    label: 'Batal',
    cls: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

export function normalizeMarketplaceRows(rawRows: Array<Record<string, unknown>>): MarketplaceOrder[] {
  const result: MarketplaceOrder[] = [];
  for (const row of rawRows) {
    const orderId = String(row.order_id ?? row.orderId ?? row.id ?? '').trim();
    if (!orderId) continue;

    let items: MarketplaceOrderItem[] = [];
    const rawItems = row.items_json ?? row.itemsJson ?? row.items;
    if (Array.isArray(rawItems)) {
      items = rawItems
        .map((it) => {
          const obj = it as Record<string, unknown>;
          const qty = Math.max(0, Number(obj.qty ?? obj.quantity ?? 0) || 0);
          const price = Math.max(0, Number(obj.price ?? obj.harga ?? 0) || 0);
          const name = String(obj.name ?? obj.nama ?? obj.productName ?? 'Produk').trim();
          const sku = String(obj.sku ?? obj.kode ?? '').trim() || undefined;
          const productId = String(obj.productId ?? obj.product_id ?? '').trim() || undefined;
          return { sku, productId, name, qty, price, subtotal: Number(obj.subtotal) || qty * price };
        })
        .filter((it) => it.qty > 0);
    } else if (typeof rawItems === 'string' && rawItems.trim()) {
      try {
        const parsed = JSON.parse(rawItems);
        if (Array.isArray(parsed)) {
          items = parsed
            .map((it) => {
              const obj = it as Record<string, unknown>;
              const qty = Math.max(0, Number(obj.qty ?? obj.quantity ?? 0) || 0);
              const price = Math.max(0, Number(obj.price ?? obj.harga ?? 0) || 0);
              const name = String(obj.name ?? obj.nama ?? obj.productName ?? 'Produk').trim();
              const sku = String(obj.sku ?? obj.kode ?? '').trim() || undefined;
              const productId = String(obj.productId ?? obj.product_id ?? '').trim() || undefined;
              return { sku, productId, name, qty, price, subtotal: Number(obj.subtotal) || qty * price };
            })
            .filter((it) => it.qty > 0);
        }
      } catch {
        // Fallback: ignore unparseable JSON string
      }
    }

    const rawStatus = String(row.status_order ?? row.statusOrder ?? row.status ?? 'BARU')
      .trim()
      .toUpperCase();
    const statusOrder: MarketplaceOrderStatus =
      rawStatus === 'SELESAI'
        ? 'SELESAI'
        : rawStatus === 'DIPROSES'
          ? 'DIPROSES'
          : rawStatus === 'BATAL'
            ? 'BATAL'
            : 'BARU';

    const rawNotes = String(row.notes ?? row.catatan ?? '').trim();
    const tagMatch = rawNotes.match(/^\[(DELIVERY|PICKUP)(?:\s*·\s*([^\]]*))?\]\s*/i);
    let deliveryMode: 'DELIVERY' | 'PICKUP' | undefined;
    let distanceKm: number | undefined;
    let deliveryFee = 0;

    const rawMode = String(row.delivery_mode ?? row.deliveryMode ?? '').trim().toUpperCase();
    if (rawMode === 'DELIVERY' || rawMode === 'DELIVERY_ORDER' || rawMode === 'ANTAR') {
      deliveryMode = 'DELIVERY';
    } else if (rawMode === 'PICKUP' || rawMode === 'AMBIL') {
      deliveryMode = 'PICKUP';
    } else if (tagMatch) {
      deliveryMode = tagMatch[1].toUpperCase() === 'DELIVERY' ? 'DELIVERY' : 'PICKUP';
    }

    const rawDist = Number(row.distance_km ?? row.distanceKm);
    if (Number.isFinite(rawDist) && rawDist > 0) {
      distanceKm = Math.round(rawDist * 10) / 10;
    } else if (tagMatch?.[2]) {
      const dm = tagMatch[2].match(/([\d.,]+)\s*km/i);
      if (dm) {
        const parsedDist = Number(dm[1].replace(',', '.'));
        if (Number.isFinite(parsedDist) && parsedDist > 0) {
          distanceKm = Math.round(parsedDist * 10) / 10;
        }
      }
    }

    const rawFee = Number(row.delivery_fee ?? row.deliveryFee ?? row.ongkir);
    if (deliveryMode !== 'PICKUP') {
      if (Number.isFinite(rawFee) && rawFee > 0) {
        deliveryFee = Math.round(rawFee);
      } else if (tagMatch?.[2]) {
        const fm = tagMatch[2].match(/Transport\s*Rp\s*([\d.]+)/i);
        if (fm) {
          const parsedFee = Number(fm[1].replace(/\./g, ''));
          if (Number.isFinite(parsedFee) && parsedFee > 0) {
            deliveryFee = Math.round(parsedFee);
          }
        }
      }
    }
    if (!deliveryMode && deliveryFee > 0) {
      deliveryMode = 'DELIVERY';
    }

    const cleanNotes = tagMatch ? rawNotes.slice(tagMatch[0].length).trim() : rawNotes;
    const computedItemsSubtotal = items.reduce((sum, it) => sum + (it.subtotal ?? it.qty * it.price), 0);
    const itemsSubtotal = Number(row.items_subtotal ?? row.itemsSubtotal) || computedItemsSubtotal;
    const rawTotal = Number(row.total ?? row.total_amount ?? row.grand_total);
    const total =
      Number.isFinite(rawTotal) && rawTotal > 0 ? Math.max(rawTotal, itemsSubtotal + deliveryFee) : itemsSubtotal + deliveryFee;

    result.push({
      orderId,
      createdAt: String(row.created_at ?? row.createdAt ?? row.tanggal ?? row.timestamp ?? new Date().toISOString()),
      customerName: String(row.customer_name ?? row.customerName ?? row.nama_pembeli ?? 'Pembeli Publik').trim(),
      customerPhone: String(row.customer_phone ?? row.customerPhone ?? row.no_hp ?? '').trim(),
      customerAddress: String(row.customer_address ?? row.customerAddress ?? row.alamat ?? '').trim(),
      paymentMethod: String(row.payment_method ?? row.paymentMethod ?? row.metode_bayar ?? 'COD').trim(),
      notes: cleanNotes,
      items,
      itemsSubtotal,
      ...(deliveryMode ? { deliveryMode } : {}),
      ...(distanceKm !== undefined ? { distanceKm } : {}),
      ...(deliveryFee > 0 ? { deliveryFee } : {}),
      total,
      statusOrder,
      posRefId: String(row.pos_ref_id ?? row.posRefId ?? '').trim(),
      processedBy: String(row.processed_by ?? row.processedBy ?? '').trim(),
      processedAt: String(row.processed_at ?? row.processedAt ?? '').trim(),
    });
  }

  return result.sort((a, b) => {
    if (a.statusOrder === 'BARU' && b.statusOrder !== 'BARU') return -1;
    if (a.statusOrder !== 'BARU' && b.statusOrder === 'BARU') return 1;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export const MarketplaceOrdersPanel: React.FC<MarketplaceOrdersPanelProps> = ({
  orders,
  products,
  connected,
  martAppUrl,
  loading,
  tenantMismatchError,
  processingOrderId,
  sourceView,
  onRefresh,
  onProcessOrder,
  onOpenCloudSettings,
}) => {
  const [filter, setFilter] = useState<'ALL' | MarketplaceOrderStatus>('ALL');
  const safeMartUrl = martAppUrl && isSafeHttpUrl(martAppUrl) ? martAppUrl.trim() : '';

  const productIndex = useMemo(() => {
    const byId = new Map<string, Product>();
    const bySku = new Map<string, Product>();
    const byName = new Map<string, Product>();
    for (const p of products) {
      byId.set(p.id, p);
      if (p.sku) bySku.set(p.sku.trim().toUpperCase(), p);
      byName.set(p.name.trim().toLowerCase(), p);
    }
    return { byId, bySku, byName };
  }, [products]);

  const counts = useMemo(() => {
    const res = { ALL: orders.length, BARU: 0, DIPROSES: 0, SELESAI: 0, BATAL: 0 };
    for (const o of orders) {
      res[o.statusOrder] = (res[o.statusOrder] || 0) + 1;
    }
    return res;
  }, [orders]);

  const filteredOrders = useMemo(() => {
    if (filter === 'ALL') return orders;
    return orders.filter((o) => o.statusOrder === filter);
  }, [orders, filter]);

  const matchProduct = (item: MarketplaceOrderItem): Product | undefined => {
    if (item.productId && productIndex.byId.has(item.productId)) {
      return productIndex.byId.get(item.productId);
    }
    if (item.sku && productIndex.bySku.has(item.sku.trim().toUpperCase())) {
      return productIndex.bySku.get(item.sku.trim().toUpperCase());
    }
    return productIndex.byName.get(item.name.trim().toLowerCase());
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
            <ShoppingBag className="w-5 h-5 text-emerald-700" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Pesanan dari KDKMP Mart (Marketplace Publik)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              Menerima pesanan WA dari KDKMP Mart via Server Bridge &amp; tab <span className="font-mono font-semibold text-slate-700">Order_Marketplace</span>. Setelah pembeli deal &amp; transfer, kasir/gudang menekan{' '}
              <strong>Proses ke POS</strong> agar stok Gudang dipotong resmi, uang transport (jika Delivery) tercatat di Kas Retail, nomor <span className="font-mono">pos_ref_id</span> dicatat, dan status menjadi <strong>SELESAI</strong>.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {safeMartUrl && (
            <a
              href={safeMartUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Buka KDKMP Mart
            </a>
          )}
          {!connected && onOpenCloudSettings && (
            <button
              type="button"
              onClick={onOpenCloudSettings}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 text-xs font-bold text-amber-900 hover:bg-amber-100"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Hubungkan KDKMP Mart
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => void onRefresh()}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Memuat...' : 'Muat Pesanan'}
          </button>
        </div>
      </div>

      {tenantMismatchError && (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs text-red-900">
          <AlertTriangle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-bold">TENANT_MISMATCH — Pemrosesan Pesanan Diblokir</p>
            <p className="leading-relaxed">{tenantMismatchError}</p>
          </div>
        </div>
      )}

      {!connected && orders.length === 0 && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-5 text-center space-y-2">
          <Package className="w-7 h-7 text-slate-400 mx-auto" />
          <p className="text-xs font-semibold text-slate-700">
            Mode Server Bridge Aktif (Google Sheets Opsional)
          </p>
          <p className="text-xs text-slate-500 max-w-lg mx-auto">
            KDKMP Mart sudah dapat terhubung ke Server Bridge aplikasi ini, atau hubungkan juga URL Web App Google Apps Script di menu <strong>Sinkronisasi Cloud → KDKMP Mart</strong> agar pesanan masuk ke tab <span className="font-mono">Order_Marketplace</span>.
          </p>
        </div>
      )}

      {(connected || orders.length > 0) && (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            {(['ALL', 'BARU', 'SELESAI', 'BATAL'] as const).map((key) => {
              const active = filter === key;
              const label = key === 'ALL' ? 'Semua' : STATUS_BADGE[key].label;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`min-h-[34px] rounded-lg px-3 text-xs font-bold border transition-colors ${
                    active
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {label} ({counts[key] || 0})
                </button>
              );
            })}
          </div>

          {filteredOrders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-10 text-center space-y-1.5">
              <ShoppingBag className="w-7 h-7 text-slate-300 mx-auto" />
              <p className="text-xs font-semibold text-slate-700">
                {loading
                  ? 'Mengambil daftar pesanan dari Order_Marketplace...'
                  : 'Belum ada pesanan marketplace pada filter ini.'}
              </p>
              <p className="text-[11px] text-slate-500">
                Tekan <strong>Muat Pesanan</strong> untuk menyinkronkan pesanan terbaru dari aplikasi publik.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {filteredOrders.map((order) => {
                const badge = STATUS_BADGE[order.statusOrder];
                const isProcessing = processingOrderId === order.orderId;
                const stockIssues = order.items
                  .map((it) => {
                    const matched = matchProduct(it);
                    if (!matched) return `${it.name} (tidak ditemukan di stok)`;
                    if (matched.stock < it.qty) return `${matched.name} (stok ${matched.stock} < ${it.qty})`;
                    return null;
                  })
                  .filter(Boolean) as string[];

                return (
                  <div
                    key={order.orderId}
                    className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-extrabold text-slate-900">
                            {order.orderId}
                          </span>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${badge.cls}`}>
                            {badge.label}
                          </span>
                          {order.deliveryMode === 'DELIVERY' && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded border border-indigo-200 bg-indigo-50 text-indigo-800">
                              <Truck className="w-3 h-3" />
                              Delivery{order.distanceKm ? ` · ${order.distanceKm} km` : ''}
                            </span>
                          )}
                          {order.deliveryMode === 'PICKUP' && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded border border-slate-200 bg-slate-100 text-slate-700">
                              <Store className="w-3 h-3" />
                              Ambil di Toko
                            </span>
                          )}
                          {order.posRefId && (
                            <span className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-800">
                              POS: {order.posRefId}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                          <span className="inline-flex items-center gap-1 text-slate-700 font-semibold">
                            <User className="w-3 h-3" />
                            {order.customerName}
                            {order.customerPhone ? ` · ${order.customerPhone}` : ''}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {formatDateTimeID(order.createdAt)}
                          </span>
                          <span className="font-semibold text-slate-600">
                            Bayar: {order.paymentMethod || 'COD'}
                          </span>
                        </div>
                        {order.customerAddress && (
                          <p className="text-[11px] text-slate-500">{order.customerAddress}</p>
                        )}
                      </div>

                      <div className="text-left sm:text-right shrink-0">
                        <div className="text-[10px] uppercase tracking-wide font-semibold text-slate-400">
                          Total Pesanan
                        </div>
                        <div className="text-base font-extrabold tabular-nums text-slate-900">
                          {formatRp(order.total)}
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-100 bg-slate-50 divide-y divide-slate-100">
                      {order.items.length === 0 ? (
                        <div className="px-3 py-2 text-xs text-slate-500">
                          Rincian item belum terisi pada baris pesanan ini.
                        </div>
                      ) : (
                        order.items.map((it, idx) => {
                          const matched = matchProduct(it);
                          const low = matched ? matched.stock < it.qty : true;
                          return (
                            <div
                              key={`${order.orderId}-item-${idx}`}
                              className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <span className="font-semibold text-slate-800">{it.name}</span>
                                <span className="text-slate-500 ml-1.5">
                                  × {it.qty} @ {formatRp(it.price)}
                                </span>
                                {order.statusOrder === 'BARU' && (
                                  <span
                                    className={`ml-2 text-[10px] font-semibold ${
                                      low ? 'text-red-700' : 'text-emerald-700'
                                    }`}
                                  >
                                    {matched ? `(Stok gudang: ${matched.stock})` : '(Belum cocok SKU/nama)'}
                                  </span>
                                )}
                              </div>
                              <span className="font-bold tabular-nums text-slate-900 shrink-0">
                                {formatRp(it.subtotal ?? it.qty * it.price)}
                              </span>
                            </div>
                          );
                        })
                      )}
                      {order.deliveryFee && order.deliveryFee > 0 ? (
                        <div className="px-3 py-2 flex items-center justify-between gap-2 text-xs bg-indigo-50/50">
                          <div className="min-w-0 flex items-center gap-1.5 text-indigo-900">
                            <Truck className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
                            <span className="font-semibold">
                              Uang Transport / Delivery{order.distanceKm ? ` (${order.distanceKm} km)` : ''}
                            </span>
                            <span className="text-[10px] text-indigo-700/80">(non-stok)</span>
                          </div>
                          <span className="font-bold tabular-nums text-indigo-900 shrink-0">
                            {formatRp(order.deliveryFee)}
                          </span>
                        </div>
                      ) : null}
                    </div>

                    {order.notes && (
                      <p className="text-[11px] text-slate-600 italic">
                        Catatan pembeli: {order.notes}
                      </p>
                    )}

                    {order.statusOrder === 'BARU' && stockIssues.length > 0 && (
                      <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                        <span>
                          Perlu perhatian stok sebelum konfirmasi: {stockIssues.join('; ')}.
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-slate-500">
                        {order.statusOrder === 'SELESAI'
                          ? `Diproses oleh ${order.processedBy || 'Kasir'}${order.processedAt ? ` · ${formatDateTimeID(order.processedAt)}` : ''}`
                          : sourceView === 'gudang'
                            ? 'Konfirmasi akan langsung memotong stok Gudang dan mencatat transaksi POS.'
                            : 'Konfirmasi akan mencatat penjualan resmi POS & memotong stok Gudang.'}
                      </span>

                      {order.statusOrder === 'BARU' ? (
                        <button
                          type="button"
                          disabled={isProcessing || Boolean(tenantMismatchError) || order.items.length === 0}
                          onClick={() => void onProcessOrder(order)}
                          className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-45"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          {isProcessing ? 'Memproses...' : 'Proses ke POS'}
                        </button>
                      ) : order.statusOrder === 'SELESAI' ? (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                          <CheckCircle2 className="w-4 h-4" />
                          Sudah Masuk POS
                        </span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
};
