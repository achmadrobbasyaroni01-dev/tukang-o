"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { AppRoute } from "./navigation";
import type { AuthSession } from "./auth";
import {
  MEMBERSHIP_PRICE,
  fetchMembershipPayments,
  fetchMemberships,
  formatDateTime,
  isMembershipActive,
  membershipStatusLabel,
  requestMembershipPayment,
  type Membership,
  type MembershipPayment,
} from "./finance-store";
import { formatRupiah } from "./order-store";

interface MembershipPanelProps {
  user: AuthSession;
  onNavigate: (path: AppRoute) => void;
  onChanged?: () => void;
}

function StatusPill({ status }: { status: string }) {
  const cls =
    status === "APPROVED" || status === "Aktif"
      ? "bg-hijau-muda text-primary border-primary/20"
      : status === "REJECTED" || status === "Kedaluwarsa"
        ? "bg-red-50 text-error border-red-200"
        : "bg-kuning-lembut text-warning border-accent/40";
  return (
    <span className={`inline-block rounded border px-2 py-0.5 text-label-sm font-semibold ${cls}`}>
      {status}
    </span>
  );
}

export default function MembershipPanel({ user, onNavigate, onChanged }: MembershipPanelProps) {
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [payments, setPayments] = useState<MembershipPayment[]>([]);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [m, p] = await Promise.all([fetchMemberships(), fetchMembershipPayments()]);
      setMemberships(m);
      setPayments(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat data membership.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      void load();
    });
  }, [load]);

  const membership = memberships[0] ?? null;
  const active = isMembershipActive(membership);
  const pending = useMemo(() => payments.find((item) => item.status === "PENDING") ?? null, [payments]);
  const approvedTotal = useMemo(
    () => payments.filter((item) => item.status === "APPROVED").reduce((sum, item) => sum + item.amount, 0),
    [payments],
  );

  const submitRequest = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || pending) return;
    setBusy(true);
    setError("");
    setSuccess("");
    const result = await requestMembershipPayment("TRANSFER", note);
    setBusy(false);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setNote("");
    setSuccess(
      "Pengajuan pembayaran membership tersimpan. Admin akan memverifikasi; masa aktif diperbarui setelah disetujui.",
    );
    await load();
    onChanged?.();
  };

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-6 p-4 sm:p-6 lg:p-8 animate-fade-in">
      <div className="flex flex-col justify-between gap-4 rounded-2xl bg-gradient-to-br from-primary-strong to-primary p-6 text-on-primary shadow-[0_12px_30px_rgba(6,78,59,0.2)] md:flex-row md:items-end">
        <div>
          <p className="mb-2 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[12px] font-semibold">
            <span className="h-1.5 w-1.5 rounded-full bg-kuning-utama" />
            Membership • Mitra Tukang O
          </p>
          <h1 className="text-[clamp(1.7rem,3vw,2.4rem)] font-bold tracking-tight">Membership Tukang</h1>
          <p className="mt-2 max-w-2xl text-[0.95rem] text-white/85">
            Membership wajib aktif agar Anda dapat menerima pekerjaan. Harga {formatRupiah(MEMBERSHIP_PRICE)} per bulan.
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

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm">
          <p className="text-[12px] font-medium uppercase tracking-wider text-on-surface-variant">Status Membership</p>
          <p className={`mt-2 text-[1.4rem] font-bold ${active ? "text-primary" : "text-error"}`}>
            {loading ? "Memuat..." : membershipStatusLabel(membership)}
          </p>
          <p className="mt-1 text-body-sm text-on-surface-variant">
            {active ? "Anda dapat menerima pekerjaan." : "Anda belum dapat menerima pekerjaan."}
          </p>
        </div>
        <div className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm">
          <p className="text-[12px] font-medium uppercase tracking-wider text-on-surface-variant">Masa Berlaku</p>
          <p className="mt-2 text-[1.05rem] font-bold text-on-surface">
            {membership?.startedAt ? formatDateTime(membership.startedAt) : "-"}
          </p>
          <p className="text-body-sm text-on-surface-variant">s.d.</p>
          <p className="text-[1.05rem] font-bold text-on-surface">{formatDateTime(membership?.expiresAt)}</p>
        </div>
        <div className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm">
          <p className="text-[12px] font-medium uppercase tracking-wider text-on-surface-variant">Harga Membership</p>
          <p className="mt-2 text-[1.4rem] font-bold text-primary">{formatRupiah(MEMBERSHIP_PRICE)}</p>
          <p className="mt-1 text-body-sm text-on-surface-variant">Per 30 hari. Total pembayaran disetujui: {formatRupiah(approvedTotal)}.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm">
          <h2 className="text-[1.15rem] font-semibold text-on-surface">Ajukan Pembayaran / Perpanjangan</h2>
          <p className="mt-1 text-body-sm text-on-surface-variant">
            Pembayaran dicatat manual lalu diverifikasi Admin. Tidak ada payment gateway pada sistem ini.
          </p>
          {pending ? (
            <div className="mt-4 rounded-xl border border-accent/40 bg-kuning-lembut p-4 text-body-sm text-on-surface">
              <p className="font-semibold">Pengajuan menunggu verifikasi Admin</p>
              <p className="mt-1 text-on-surface-variant">
                {formatRupiah(pending.amount)} • {pending.paymentMethod} • diajukan {formatDateTime(pending.createdAt)}
              </p>
            </div>
          ) : (
            <form onSubmit={submitRequest} className="mt-4 space-y-3">
              <div className="rounded-lg border border-outline-variant/70 bg-surface-low px-3 py-2 text-body-sm">
                <p className="text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Metode Pembayaran</p>
                <p className="mt-0.5 font-semibold text-on-surface">Transfer Bank ke Admin</p>
                <p className="text-label-sm text-on-surface-variant">Pembayaran tunai tidak lagi tersedia.</p>
              </div>
              <label className="block text-body-sm">
                <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">
                  Catatan (opsional)
                </span>
                <input
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Contoh: transfer BCA a.n. Budi"
                  className="w-full rounded-lg border border-outline-variant/70 bg-surface-lowest px-3 py-2"
                />
              </label>
              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-primary px-4 py-2.5 text-[13px] font-semibold text-on-primary shadow-sm disabled:cursor-not-allowed disabled:opacity-60"
              >
                {busy ? "Mengirim..." : `Ajukan Pembayaran ${formatRupiah(MEMBERSHIP_PRICE)}`}
              </button>
            </form>
          )}
        </section>

        <section className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm">
          <h2 className="text-[1.15rem] font-semibold text-on-surface">Riwayat Pembayaran Membership</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-body-sm">
              <thead>
                <tr className="border-b border-outline-variant/60 bg-surface-low/50 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                  <th className="px-3 py-2">Tanggal</th>
                  <th className="px-3 py-2">Nominal</th>
                  <th className="px-3 py-2">Metode</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/50">
                {payments.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-4 text-on-surface-variant">
                      Belum ada riwayat pembayaran.
                    </td>
                  </tr>
                ) : (
                  payments.map((item) => (
                    <tr key={item.id}>
                      <td className="px-3 py-2 text-on-surface-variant">{formatDateTime(item.createdAt)}</td>
                      <td className="px-3 py-2 font-semibold">{formatRupiah(item.amount)}</td>
                      <td className="px-3 py-2 text-on-surface-variant">{item.paymentMethod}</td>
                      <td className="px-3 py-2">
                        <StatusPill status={item.status} />
                        {item.rejectionReason ? (
                          <p className="mt-1 text-[11px] text-error">{item.rejectionReason}</p>
                        ) : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <p className="text-label-sm text-on-surface-variant">
        Akun: {user.name} • ID {user.id.slice(0, 8)}. Status membership diperiksa ulang oleh database setiap kali menerima pekerjaan.
      </p>
    </div>
  );
}
