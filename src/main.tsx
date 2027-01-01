import React from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

async function clearServiceWorkersAndCaches(): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch {
    // ignore SW unregister restrictions
  }
  try {
    if (typeof caches !== 'undefined' && caches?.keys) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // ignore Cache Storage errors
  }
}

if (import.meta.env.DEV) {
  // In Vite dev preview, any lingering Workbox SW causes stale HTML or module-import failures.
  void clearServiceWorkersAndCaches();
} else if (import.meta.env.PROD) {
  // Defer precache registration until after initial UI mount so slow mobile links aren't saturated on boot.
  const scheduleSw = () => {
    try {
      registerSW({ immediate: false });
    } catch {
      // ignore SW registration failure in restricted WebViews
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener(
      'load',
      () => {
        setTimeout(scheduleSw, 2500);
      },
      { once: true }
    );
  }
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const msg = error instanceof Error ? error.message : String(error || 'Kesalahan tidak diketahui');
    return { hasError: true, errorMessage: msg.slice(0, 220) };
  }

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[#f6f6f7] p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-sm text-center">
          <div className="w-12 h-12 mx-auto rounded-full bg-red-50 border border-red-200 flex items-center justify-center text-red-700 font-bold text-lg">
            !
          </div>
          <div className="space-y-1.5">
            <h1 className="text-base font-bold text-slate-900">Terjadi Kendala Tampilan</h1>
            <p className="text-xs text-slate-600 leading-relaxed">
              Aplikasi mengalami gangguan sementara saat memuat halaman. Data lokal Anda tetap aman.
            </p>
            {this.state.errorMessage && (
              <p className="text-[11px] font-mono text-red-700 bg-red-50 border border-red-100 rounded-lg px-3 py-2 break-words">
                {this.state.errorMessage}
              </p>
            )}
          </div>
          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="flex-1 min-h-[42px] rounded-xl bg-red-800 px-4 py-2 text-xs font-semibold text-white hover:bg-red-900"
            >
              Muat Ulang Halaman
            </button>
            <button
              type="button"
              onClick={() => {
                void clearServiceWorkersAndCaches().finally(() => {
                  window.location.reload();
                });
              }}
              className="flex-1 min-h-[42px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Bersihkan Cache &amp; Muat Ulang
            </button>
          </div>
        </div>
      </div>
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
