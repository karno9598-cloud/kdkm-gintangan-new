import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import type { Loan, Member } from '../types';
import { formatRp, maskId, safeNum } from '../lib/format';
import { Modal } from '../components/Modal';

interface SimpanPinjamViewProps {
  members: Member[];
  loans: Loan[];
  readOnly: boolean;
  onSimpanan: (memberId: string, jenis: 'pokok' | 'wajib' | 'sukarela', type: 'Masuk' | 'Keluar', amount: number) => void;
  onCreateLoan: (memberId: string, amount: number, tenor: number, purpose: string) => void;
  onPayLoan: (loanId: string, amount: number) => void;
}

export const SimpanPinjamView: React.FC<SimpanPinjamViewProps> = ({
  members,
  loans,
  readOnly,
  onSimpanan,
  onCreateLoan,
  onPayLoan,
}) => {
  const [subTab, setSubTab] = useState<'anggota' | 'pinjaman'>('anggota');
  const [showSimpanan, setShowSimpanan] = useState(false);
  const [showLoan, setShowLoan] = useState(false);
  const [activeLoan, setActiveLoan] = useState<Loan | null>(null);

  const [memberId, setMemberId] = useState(members[0]?.id || '');
  const [jenis, setJenis] = useState<'pokok' | 'wajib' | 'sukarela'>('wajib');
  const [mutasiType, setMutasiType] = useState<'Masuk' | 'Keluar'>('Masuk');
  const [amount, setAmount] = useState('50000');
  const [tenor, setTenor] = useState('10');
  const [purpose, setPurpose] = useState('');
  const [payAmount, setPayAmount] = useState('');

  const openSimpanan = () => {
    setMemberId(members[0]?.id || '');
    setAmount('50000');
    setShowSimpanan(true);
  };

  const openLoan = () => {
    setMemberId(members[0]?.id || '');
    setAmount('1000000');
    setTenor('10');
    setPurpose('');
    setShowLoan(true);
  };

  const openPay = (loan: Loan) => {
    const sisa = Math.max(0, safeNum(loan.amount) - safeNum(loan.paidAmount));
    setPayAmount(String(Math.min(sisa, Math.round(loan.amount / Math.max(1, loan.tenor)))));
    setActiveLoan(loan);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setSubTab('anggota')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === 'anggota' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Anggota &amp; Simpanan
          </button>
          <button
            type="button"
            onClick={() => setSubTab('pinjaman')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === 'pinjaman' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Pinjaman Aktif
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={readOnly}
            onClick={openSimpanan}
            className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-45 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Setor / Tarik
          </button>
          <button
            type="button"
            disabled={readOnly}
            onClick={openLoan}
            className="inline-flex items-center gap-1.5 min-h-[40px] rounded-xl bg-red-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-45 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Ajukan Pinjaman
          </button>
        </div>
      </div>

      {subTab === 'anggota' ? (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto clean-scroll">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="px-4 py-3 sm:px-5 font-semibold">ID &amp; Nama</th>
                  <th className="px-4 py-3 font-semibold">NIK (Masked)</th>
                  <th className="px-4 py-3 font-semibold text-right">Pokok</th>
                  <th className="px-4 py-3 font-semibold text-right">Wajib</th>
                  <th className="px-4 py-3 font-semibold text-right">Sukarela</th>
                  <th className="px-4 py-3 sm:px-5 font-semibold text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {members.map((m) => {
                  const total =
                    safeNum(m.savings.pokok) + safeNum(m.savings.wajib) + safeNum(m.savings.sukarela);
                  return (
                    <tr key={m.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 sm:px-5">
                        <p className="font-semibold text-slate-900">{m.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {m.id} · {m.address}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600">{maskId(m.nik)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatRp(m.savings.pokok)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatRp(m.savings.wajib)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatRp(m.savings.sukarela)}</td>
                      <td className="px-4 py-3 sm:px-5 text-right font-bold text-blue-700 tabular-nums">
                        {formatRp(total)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="overflow-x-auto clean-scroll">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="px-4 py-3 sm:px-5 font-semibold">ID &amp; Anggota</th>
                  <th className="px-4 py-3 font-semibold">Keperluan</th>
                  <th className="px-4 py-3 font-semibold text-right">Pinjaman</th>
                  <th className="px-4 py-3 font-semibold text-right">Terbayar</th>
                  <th className="px-4 py-3 font-semibold text-center">Status</th>
                  <th className="px-4 py-3 sm:px-5 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loans.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      Belum ada pinjaman aktif.
                    </td>
                  </tr>
                ) : (
                  loans.map((l) => {
                    const member = members.find((m) => m.id === l.memberId);
                    const sisa = Math.max(0, safeNum(l.amount) - safeNum(l.paidAmount));
                    return (
                      <tr key={l.id} className="hover:bg-slate-50/60">
                        <td className="px-4 py-3 sm:px-5">
                          <p className="font-semibold text-slate-900">{member?.name || l.memberId}</p>
                          <p className="text-[11px] text-slate-500">
                            {l.id} · Tenor {l.tenor} bln
                          </p>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{l.purpose}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{formatRp(l.amount)}</td>
                        <td className="px-4 py-3 text-right text-emerald-700 font-semibold tabular-nums">
                          {formatRp(l.paidAmount)}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                              sisa === 0 ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${sisa === 0 ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                            {sisa === 0 ? 'Lunas' : 'Aktif'}
                          </span>
                        </td>
                        <td className="px-4 py-3 sm:px-5 text-right">
                          {sisa > 0 ? (
                            <button
                              type="button"
                              disabled={readOnly}
                              onClick={() => openPay(l)}
                              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-45"
                            >
                              Bayar
                            </button>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal open={showSimpanan} title="Setor / Tarik Simpanan" onClose={() => setShowSimpanan(false)} maxWidth="max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSimpanan(memberId, jenis, mutasiType, Math.max(0, safeNum(amount, 0)));
            setShowSimpanan(false);
          }}
          className="space-y-3"
        >
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Anggota</label>
            <select
              value={memberId}
              onChange={(e) => setMemberId(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            >
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.id})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Simpanan</label>
              <select
                value={jenis}
                onChange={(e) => setJenis(e.target.value as 'pokok' | 'wajib' | 'sukarela')}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
              >
                <option value="wajib">Wajib</option>
                <option value="sukarela">Sukarela</option>
                <option value="pokok">Pokok</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Mutasi</label>
              <select
                value={mutasiType}
                onChange={(e) => setMutasiType(e.target.value as 'Masuk' | 'Keluar')}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
              >
                <option value="Masuk">Setor (+)</option>
                <option value="Keluar">Tarik (-)</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Nominal (Rp)</label>
            <input
              type="number"
              min={1000}
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
            />
          </div>
          <button
            type="submit"
            className="w-full min-h-[44px] rounded-xl bg-emerald-700 text-sm font-bold text-white hover:bg-emerald-800"
          >
            Simpan Mutasi
          </button>
        </form>
      </Modal>

      <Modal open={showLoan} title="Pengajuan Pinjaman" onClose={() => setShowLoan(false)} maxWidth="max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onCreateLoan(memberId, safeNum(amount, 0), safeNum(tenor, 10), purpose.trim());
            setShowLoan(false);
          }}
          className="space-y-3"
        >
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Anggota</label>
            <select
              value={memberId}
              onChange={(e) => setMemberId(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            >
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.id})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nominal (Rp)</label>
              <input
                type="number"
                min={50000}
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tenor (bulan)</label>
              <input
                type="number"
                min={1}
                max={36}
                required
                value={tenor}
                onChange={(e) => setTenor(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Keperluan</label>
            <input
              type="text"
              required
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="Contoh: Modal usaha anyaman bambu"
              className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm focus:bg-white"
            />
          </div>
          <button
            type="submit"
            className="w-full min-h-[44px] rounded-xl bg-red-700 text-sm font-bold text-white hover:bg-red-800"
          >
            Cairkan Pinjaman
          </button>
        </form>
      </Modal>

      <Modal
        open={Boolean(activeLoan)}
        title={`Bayar Angsuran — ${activeLoan?.id || ''}`}
        onClose={() => setActiveLoan(null)}
        maxWidth="max-w-md"
      >
        {activeLoan && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onPayLoan(activeLoan.id, safeNum(payAmount, 0));
              setActiveLoan(null);
            }}
            className="space-y-3"
          >
            <p className="text-xs text-slate-600">
              Sisa pokok pinjaman:{' '}
              <strong className="text-slate-900 tabular-nums">
                {formatRp(Math.max(0, safeNum(activeLoan.amount) - safeNum(activeLoan.paidAmount)))}
              </strong>
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nominal Angsuran (Rp)</label>
              <input
                type="number"
                min={1000}
                max={Math.max(1000, safeNum(activeLoan.amount) - safeNum(activeLoan.paidAmount))}
                required
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm tabular-nums focus:bg-white"
              />
            </div>
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-emerald-700 text-sm font-bold text-white hover:bg-emerald-800"
            >
              Simpan Angsuran
            </button>
          </form>
        )}
      </Modal>
    </div>
  );
};
