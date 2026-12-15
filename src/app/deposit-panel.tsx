"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { AppRoute } from "./navigation";
import type { AuthSession } from "./auth";
import {
  MIN_DEPOSIT_TO_ACCEPT,
  PLATFORM_FEE,
  fetchDepositTopups,
  fetchWalletTransactions,
  fetchWallets,
  formatDateTime,
  requestDepositTopup,
  type DepositTopup,
  type TukangWallet,
  type WalletTransaction,
} from "./finance-store";
import { formatRupiah, useOrders } from "./order-store";

interface DepositPanelProps {
  user: AuthSession;
  onNavigate: (path: AppRoute) => void;
  onChanged?: () => void;
}

const TYPE_LABEL: Record<WalletTransaction["transactionType"], string> = {
  DEPOSIT: "Top-up Deposit",
  SERVICE_FEE: "Biaya Layanan",
  ADJUSTMENT: "Penyesuaian Admin",
  REFUND: "Refund",
  EARNING: "Pendapatan Jasa",
  WITHDRAWAL: "Penarikan",
};

function StatusPill({ status }: { status: string }) {
  const cls =
    status === "APPROVED"
      ? "bg-hijau-muda text-primary border-primary/20"
      : status === "REJECTED"
        ? "bg-red-50 text-error border-red-200"
        : "bg-kuning-lembut text-warning border-accent/40";
  return (
    <span className={`inline-block rounded border px-2 py-0.5 text-label-sm font-semibold ${cls}`}>{status}</span>
  );
}

export default function DepositPanel({ user, onNavigate, onChanged }: DepositPanelProps) {
  const { orders } = useOrders();
  const [wallets, setWallets] = useState<TukangWallet[]>([]);
  const [ledger, setLedger] = useState<WalletTransaction[]>([]);
  const [topups, setTopups] = useState<DepositTopup[]>([]);
  const [amount, setAmount] = useState("");
  const [proof, setProof] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [w, l, t] = await Promise.all([
        fetchWallets(),
        fetchWalletTransactions(),
        fetchDepositTopups(),
      ]);
      setWallets(w);
      setLedger(l);
      setTopups(t);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat data deposit.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      void load();
    });
  }, [load]);

  const wallet = wallets[0] ?? null;
  const balance = wallet?.balance ?? 0;
  const activeOrders = orders.filter(
    (order) =>
      order.tukangId === user.id &&
      (order.status === "DITERIMA" ||
        order.status === "DALAM_PENGERJAAN" ||
        order.status === "MENUNGGU_SERAH_TERIMA"),
  ).length;
  const reserved = activeOrders * MIN_DEPOSIT_TO_ACCEPT;
  const available = Math.max(0, balance - reserved);
  const pending = useMemo(() => topups.find((item) => item.status === "PENDING") ?? null, [topups]);
  const totalIn = useMemo(
    () =>
      ledger
        .filter((item) => item.transactionType === "DEPOSIT" && item.amount > 0)
        .reduce((sum, item) => sum + item.amount, 0),
    [ledger],
  );
  const totalFee = useMemo(
    () =>
      ledger
        .filter((item) => item.transactionType === "SERVICE_FEE")
        .reduce((sum, item) => sum + Math.abs(item.amount), 0),
    [ledger],
  );

  const submitTopup = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || pending) return;
    const parsed = Number(amount.replace(/[^\d]/g, ""));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError("Nominal top-up harus angka positif.");
      return;
    }
    setBusy(true);
    setError("");
    setSuccess("");
    const result = await requestDepositTopup(parsed, "TRANSFER", proof);
    setBusy(false);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setAmount("");
    setProof("");
    setSuccess("Pengajuan top-up tersimpan. Saldo bertambah setelah Admin memverifikasi.");
    await load();
    onChanged?.();
  };

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-6 p-4 sm:p-6 lg:p-8 animate-fade-in">
      <div className="flex flex-col justify-between gap-4 rounded-2xl bg-gradient-to-br from-primary-strong to-primary p-6 text-on-primary shadow-[0_12px_30px_rgba(6,78,59,0.2)] md:flex-row md:items-end">
        <div>
          <p className="mb-2 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[12px] font-semibold">
            <span className="h-1.5 w-1.5 rounded-full bg-kuning-utama" />
            Deposit • Mitra Tukang O
          </p>
          <h1 className="text-[clamp(1.7rem,3vw,2.4rem)] font-bold tracking-tight">Deposit Tukang</h1>
          <p className="mt-2 max-w-2xl text-[0.95rem] text-white/85">
            Saldo deposit digunakan untuk biaya layanan aplikasi {formatRupiah(PLATFORM_FEE)} per transaksi selesai.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate("/dashboard")}
          className="inline-flex items-center gap-2 rounded-xl bg-kuning-utama px-4 py-2.5 text-[13px] font-semibold text-on-surface"
        >
          <span className="material-symbols-outlined text-[18px]">arrow_back</span>
          Kembali ke Dashboard
        </button>
      </div>

      {error ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-body-sm text-error">
          {error}
        </div>
      ) : null}
      {success ? (
        <div role="status" className="rounded-xl border border-primary/20 bg-hijau-muda px-4 py-3 text-body-sm text-primary">
          {success}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {[
          { label: "Saldo Deposit", value: balance, accent: "text-primary" },
          { label: "Saldo Pendapatan", value: wallet?.earningsBalance ?? 0, accent: "text-primary-strong" },
          { label: "Tersedia (setelah reservasi)", value: available, accent: "text-on-surface" },
          { label: `Direservasi (${activeOrders} pekerjaan aktif)`, value: reserved, accent: "text-warning" },
          { label: "Total Biaya Layanan Terpotong", value: totalFee, accent: "text-error" },
        ].map((card) => (
          <div key={card.label} className="rounded-xl border border-outline-variant/60 bg-surface-lowest p-4 shadow-sm">
            <p className="text-[12px] font-medium text-on-surface-variant">{card.label}</p>
            <p className={`mt-2 text-[1.25rem] font-bold ${card.accent}`}>
              {loading ? "..." : formatRupiah(card.value)}
            </p>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-accent/40 bg-kuning-lembut/50 px-4 py-3 text-body-sm text-on-surface">
        Minimal saldo {formatRupiah(MIN_DEPOSIT_TO_ACCEPT)} per pekerjaan aktif untuk dapat menerima pesanan baru.
        Total deposit masuk yang tercatat: <strong>{formatRupiah(totalIn)}</strong>.
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm">
          <h2 className="text-[1.15rem] font-semibold text-on-surface">Ajukan Top-up Deposit</h2>
          <p className="mt-1 text-body-sm text-on-surface-variant">
            Admin memverifikasi permintaan sebelum saldo ditambahkan. Saldo tidak dapat diubah sendiri dari browser.
          </p>
          {pending ? (
            <div className="mt-4 rounded-xl border border-accent/40 bg-kuning-lembut p-4 text-body-sm">
              <p className="font-semibold">Top-up menunggu verifikasi Admin</p>
              <p className="mt-1 text-on-surface-variant">
                {formatRupiah(pending.amount)} • {pending.paymentMethod} • {formatDateTime(pending.createdAt)}
              </p>
            </div>
          ) : (
            <form onSubmit={submitTopup} className="mt-4 space-y-3">
              <label className="block text-body-sm">
                <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">
                  Nominal (Rp)
                </span>
                <input
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  inputMode="numeric"
                  placeholder="Contoh: 50000"
                  className="w-full rounded-lg border border-outline-variant/70 bg-surface-lowest px-3 py-2"
                />
              </label>
              <div className="rounded-lg border border-outline-variant/70 bg-surface-low px-3 py-2 text-body-sm">
                <p className="text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Metode Pembayaran</p>
                <p className="mt-0.5 font-semibold text-on-surface">Transfer Bank ke Admin</p>
                <p className="text-label-sm text-on-surface-variant">Top-up tunai tidak lagi tersedia.</p>
              </div>
              <label className="block text-body-sm">
                <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">
                  Bukti / Catatan Transfer (opsional)
                </span>
                <input
                  value={proof}
                  onChange={(event) => setProof(event.target.value)}
                  placeholder="Contoh: BCA 8832 a.n. Budi, 09 Des 2026"
                  className="w-full rounded-lg border border-outline-variant/70 bg-surface-lowest px-3 py-2"
                />
              </label>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-primary px-4 py-2.5 text-[13px] font-semibold text-on-primary shadow-sm disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy ? "Mengirim..." : "Ajukan Top-up"}
              </button>
            </form>
          )}
        </section>

        <section className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm">
          <h2 className="text-[1.15rem] font-semibold text-on-surface">Riwayat Pengajuan Top-up</h2>
          <div className="mt-3 max-h-80 space-y-2 overflow-y-auto">
            {topups.length === 0 ? (
              <p className="rounded-lg border border-dashed border-outline-variant bg-surface-low p-3 text-body-sm text-on-surface-variant">
                Belum ada pengajuan top-up.
              </p>
            ) : (
              topups.map((item) => (
                <div key={item.id} className="rounded-lg border border-outline-variant/60 bg-surface-low/40 p-3 text-body-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{formatRupiah(item.amount)}</span>
                    <StatusPill status={item.status} />
                  </div>
                  <p className="mt-1 text-[12px] text-on-surface-variant">
                    {item.paymentMethod} • {formatDateTime(item.createdAt)}
                  </p>
                  {item.rejectionReason ? <p className="mt-1 text-[12px] text-error">{item.rejectionReason}</p> : null}
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      <section className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm">
        <h2 className="text-[1.15rem] font-semibold text-on-surface">Ledger Saldo</h2>
        <p className="mt-1 text-body-sm text-on-surface-variant">
          Seluruh perubahan saldo tercatat permanen: top-up, biaya layanan, pendapatan jasa, penarikan, dan penyesuaian admin.
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-body-sm">
            <thead>
              <tr className="border-b border-outline-variant/60 bg-surface-low/50 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                <th className="px-3 py-2">Waktu</th>
                <th className="px-3 py-2">Jenis</th>
                <th className="px-3 py-2">Kategori</th>
                <th className="px-3 py-2">Keterangan</th>
                <th className="px-3 py-2 text-right">Nominal</th>
                <th className="px-3 py-2 text-right">Saldo Akhir</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/50">
              {ledger.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-4 text-on-surface-variant">
                    Belum ada mutasi saldo.
                  </td>
                </tr>
              ) : (
                ledger.map((item) => (
                  <tr key={item.id}>
                    <td className="px-3 py-2 text-on-surface-variant">{formatDateTime(item.createdAt)}</td>
                    <td className="px-3 py-2 font-medium">{TYPE_LABEL[item.transactionType]}</td>
                    <td className="px-3 py-2 text-on-surface-variant">{item.balanceKind === "EARNINGS" ? "Pendapatan" : "Deposit"}</td>
                    <td className="px-3 py-2 text-on-surface-variant">
                      {item.description ?? "-"}
                      {item.referenceId ? (
                        <span className="block text-[11px] text-outline">Ref: {item.referenceId.slice(0, 12)}</span>
                      ) : null}
                    </td>
                    <td className={`px-3 py-2 text-right font-bold ${item.amount < 0 ? "text-error" : "text-primary"}`}>
                      {item.amount > 0 ? "+" : ""}
                      {formatRupiah(item.amount)}
                    </td>
                    <td className="px-3 py-2 text-right">{formatRupiah(item.balanceAfter)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <p className="text-label-sm text-on-surface-variant">
        Akun: {user.name} • ID {user.id.slice(0, 8)}. Saldo tidak dapat negatif dan hanya berubah melalui transaksi ledger.
      </p>
    </div>
  );
}
