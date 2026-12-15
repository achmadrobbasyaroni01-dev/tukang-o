"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatRupiah, useOrders } from "./order-store";
import {
  MEMBERSHIP_PRICE,
  PLATFORM_FEE,
  adminAdjustWallet,
  fetchActivityLogs,
  fetchDepositTopups,
  fetchFinanceTransactions,
  fetchMembershipPayments,
  fetchMemberships,
  fetchWalletTransactions,
  fetchWallets,
  formatDateTime,
  isMembershipActive,
  membershipStatusLabel,
  reviewDepositTopup,
  reviewMembershipPayment,
  type AdminActivityLog,
  type DepositTopup,
  type FinanceTransaction,
  type Membership,
  type MembershipPayment,
  type TukangWallet,
  type WalletTransaction,
} from "./finance-store";

const WALLET_TYPE_LABEL: Record<WalletTransaction["transactionType"], string> = {
  DEPOSIT: "Deposit",
  SERVICE_FEE: "Biaya Layanan",
  ADJUSTMENT: "Penyesuaian",
  REFUND: "Refund",
  EARNING: "Pendapatan Jasa",
  WITHDRAWAL: "Penarikan",
};

export type AdminProfile = {
  id: string;
  email: string;
  full_name: string;
  role: string;
  phone?: string | null;
  approval_status?: string;
  is_active?: boolean;
};

type ProfileMap = Map<string, AdminProfile>;

function profileName(profiles: ProfileMap, id: string | null | undefined): string {
  if (!id) return "-";
  const profile = profiles.get(id);
  return profile?.full_name || profile?.email || id.slice(0, 8);
}

function StatusPill({ status }: { status: string }) {
  const normalized = status.toUpperCase();
  const cls =
    normalized === "APPROVED" || normalized === "PAID" || normalized === "ACTIVE" || normalized === "AKTIF"
      ? "bg-hijau-muda text-primary border-primary/20"
      : normalized === "REJECTED" || normalized === "EXPIRED" || normalized === "KEDALUWARSA"
        ? "bg-red-50 text-error border-red-200"
        : "bg-kuning-lembut text-warning border-accent/40";
  return <span className={`inline-block rounded border px-2 py-0.5 text-label-sm font-semibold ${cls}`}>{status}</span>;
}

function Metric({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl border border-outline-variant/60 bg-surface-lowest p-4 shadow-sm">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">{label}</p>
      <p className="mt-1 text-[1.3rem] font-bold text-on-surface">{value}</p>
      {note ? <p className="mt-0.5 text-[12px] text-on-surface-variant">{note}</p> : null}
    </div>
  );
}

function PanelError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-body-sm text-error">
      {message}
    </div>
  );
}

function PanelSuccess({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div role="status" className="rounded-xl border border-primary/20 bg-hijau-muda px-4 py-3 text-body-sm text-primary">
      {message}
    </div>
  );
}

function useProfiles() {
  const [profiles, setProfiles] = useState<AdminProfile[]>([]);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const supabase = createClient();
    const { data, error: err } = await supabase
      .from("profiles")
      .select("id, email, full_name, role, phone, approval_status, is_active")
      .order("created_at", { ascending: true });
    if (err) {
      setError(err.message);
      return;
    }
    setProfiles((data ?? []) as AdminProfile[]);
  }, []);
  useEffect(() => {
    queueMicrotask(() => {
      void load();
    });
  }, [load]);
  const map = useMemo(() => new Map(profiles.map((profile) => [profile.id, profile])), [profiles]);
  return { profiles, profileMap: map, profilesError: error, reloadProfiles: load };
}

// ===========================================================================
// MEMBERSHIP
// ===========================================================================
export function AdminMembershipPanel() {
  const { profileMap, profilesError } = useProfiles();
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [payments, setPayments] = useState<MembershipPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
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

  const review = async (payment: MembershipPayment, approve: boolean) => {
    if (busyId) return;
    let reason = "";
    if (!approve) {
      const input = window.prompt("Alasan penolakan pembayaran membership:");
      if (input === null) return;
      reason = input.trim();
      if (!reason) {
        setError("Alasan penolakan wajib diisi.");
        return;
      }
    }
    setBusyId(payment.id);
    setError("");
    setSuccess("");
    const result = await reviewMembershipPayment(payment.id, approve, reason);
    setBusyId("");
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setSuccess(
      approve
        ? `Membership ${profileName(profileMap, payment.tukangId)} disetujui dan diperpanjang 30 hari.`
        : `Pembayaran membership ${profileName(profileMap, payment.tukangId)} ditolak.`,
    );
    await load();
  };

  const activeCount = memberships.filter((item) => isMembershipActive(item)).length;
  const expiredCount = memberships.filter((item) => !isMembershipActive(item) && item.expiresAt).length;
  const pendingPayments = payments.filter((item) => item.status === "PENDING");
  const approvedRevenue = payments
    .filter((item) => item.status === "APPROVED")
    .reduce((sum, item) => sum + item.amount, 0);

  return (
    <div className="space-y-6 p-6">
      <div className="border-b border-outline-variant pb-4">
        <span className="mb-2 inline-block rounded bg-hijau-muda px-2 py-0.5 text-label-sm font-semibold uppercase tracking-wider text-primary">
          Keuangan
        </span>
        <h1 className="text-headline-lg text-on-surface">Membership Tukang</h1>
        <p className="text-body-md text-on-surface-variant">
          Kelola masa aktif membership dan verifikasi pembayaran {formatRupiah(MEMBERSHIP_PRICE)} / bulan.
        </p>
      </div>

      <PanelError message={error || profilesError} />
      <PanelSuccess message={success} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Membership Aktif" value={String(activeCount)} />
        <Metric label="Membership Kedaluwarsa" value={String(expiredCount)} />
        <Metric label="Pembayaran Menunggu" value={String(pendingPayments.length)} />
        <Metric label="Pendapatan Membership" value={formatRupiah(approvedRevenue)} note="Pembayaran disetujui" />
      </div>

      <section className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm">
        <h2 className="mb-3 text-headline-sm text-on-surface">Pembayaran Menunggu Verifikasi</h2>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-outline-variant bg-surface text-label-sm uppercase tracking-wider text-on-surface-variant">
                <th className="p-3">Tanggal</th>
                <th className="p-3">Tukang</th>
                <th className="p-3">Nominal</th>
                <th className="p-3">Metode</th>
                <th className="p-3">Catatan</th>
                <th className="p-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {loading ? (
                <tr><td colSpan={6} className="p-4 text-body-sm text-on-surface-variant">Memuat...</td></tr>
              ) : pendingPayments.length === 0 ? (
                <tr><td colSpan={6} className="p-4 text-body-sm text-on-surface-variant">Tidak ada pembayaran menunggu.</td></tr>
              ) : (
                pendingPayments.map((payment) => (
                  <tr key={payment.id}>
                    <td className="p-3 text-body-sm text-on-surface-variant">{formatDateTime(payment.createdAt)}</td>
                    <td className="p-3 text-body-sm font-semibold">{profileName(profileMap, payment.tukangId)}</td>
                    <td className="p-3 text-body-sm">{formatRupiah(payment.amount)}</td>
                    <td className="p-3 text-body-sm text-on-surface-variant">{payment.paymentMethod}</td>
                    <td className="p-3 text-body-sm text-on-surface-variant">{payment.note || "-"}</td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={busyId === payment.id} onClick={() => void review(payment, true)} className="rounded-md bg-primary px-3 py-1.5 text-label-sm font-semibold text-on-primary disabled:opacity-60">Setujui</button>
                        <button type="button" disabled={busyId === payment.id} onClick={() => void review(payment, false)} className="rounded-md border border-outline-variant bg-surface-lowest px-3 py-1.5 text-label-sm font-semibold text-on-surface disabled:opacity-60">Tolak</button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm">
        <h2 className="mb-3 text-headline-sm text-on-surface">Daftar Membership</h2>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-outline-variant bg-surface text-label-sm uppercase tracking-wider text-on-surface-variant">
                <th className="p-3">Tukang</th>
                <th className="p-3">Paket</th>
                <th className="p-3">Mulai</th>
                <th className="p-3">Berakhir</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {memberships.length === 0 ? (
                <tr><td colSpan={5} className="p-4 text-body-sm text-on-surface-variant">Belum ada data membership.</td></tr>
              ) : (
                memberships.map((item) => (
                  <tr key={item.id}>
                    <td className="p-3 text-body-sm font-semibold">{profileName(profileMap, item.tukangId)}</td>
                    <td className="p-3 text-body-sm text-on-surface-variant">{item.planName}</td>
                    <td className="p-3 text-body-sm text-on-surface-variant">{formatDateTime(item.startedAt)}</td>
                    <td className="p-3 text-body-sm text-on-surface-variant">{formatDateTime(item.expiresAt)}</td>
                    <td className="p-3"><StatusPill status={membershipStatusLabel(item)} /></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm">
        <h2 className="mb-3 text-headline-sm text-on-surface">Riwayat Pembayaran</h2>
        <div className="max-h-96 overflow-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-outline-variant bg-surface text-label-sm uppercase tracking-wider text-on-surface-variant">
                <th className="p-3">Tanggal</th>
                <th className="p-3">Tukang</th>
                <th className="p-3">Nominal</th>
                <th className="p-3">Status</th>
                <th className="p-3">Diverifikasi</th>
                <th className="p-3">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {payments.length === 0 ? (
                <tr><td colSpan={6} className="p-4 text-body-sm text-on-surface-variant">Belum ada riwayat pembayaran.</td></tr>
              ) : (
                payments.map((item) => (
                  <tr key={item.id}>
                    <td className="p-3 text-body-sm text-on-surface-variant">{formatDateTime(item.createdAt)}</td>
                    <td className="p-3 text-body-sm">{profileName(profileMap, item.tukangId)}</td>
                    <td className="p-3 text-body-sm">{formatRupiah(item.amount)}</td>
                    <td className="p-3"><StatusPill status={item.status} /></td>
                    <td className="p-3 text-body-sm text-on-surface-variant">{formatDateTime(item.verifiedAt)}</td>
                    <td className="p-3 text-body-sm text-on-surface-variant">{item.rejectionReason || item.note || "-"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// ===========================================================================
// DEPOSIT
// ===========================================================================
export function AdminDepositPanel() {
  const { profileMap, profiles, profilesError } = useProfiles();
  const { orders } = useOrders();
  const [wallets, setWallets] = useState<TukangWallet[]>([]);
  const [ledger, setLedger] = useState<WalletTransaction[]>([]);
  const [topups, setTopups] = useState<DepositTopup[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [adjust, setAdjust] = useState({ tukangId: "", amount: "", description: "" });

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [w, l, t] = await Promise.all([fetchWallets(), fetchWalletTransactions(), fetchDepositTopups()]);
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

  const activeOrdersByTukang = useMemo(() => {
    const map = new Map<string, number>();
    for (const order of orders) {
      if (!order.tukangId) continue;
      if (
        order.status === "DITERIMA" ||
        order.status === "DALAM_PENGERJAAN" ||
        order.status === "MENUNGGU_SERAH_TERIMA"
      ) {
        map.set(order.tukangId, (map.get(order.tukangId) ?? 0) + 1);
      }
    }
    return map;
  }, [orders]);

  const review = async (topup: DepositTopup, approve: boolean) => {
    if (busyId) return;
    let reason = "";
    if (!approve) {
      const input = window.prompt("Alasan penolakan top-up deposit:");
      if (input === null) return;
      reason = input.trim();
      if (!reason) {
        setError("Alasan penolakan wajib diisi.");
        return;
      }
    }
    setBusyId(topup.id);
    setError("");
    setSuccess("");
    const result = await reviewDepositTopup(topup.id, approve, reason);
    setBusyId("");
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setSuccess(
      approve
        ? `Top-up ${formatRupiah(topup.amount)} untuk ${profileName(profileMap, topup.tukangId)} disetujui.`
        : `Top-up ${profileName(profileMap, topup.tukangId)} ditolak.`,
    );
    await load();
  };

  const submitAdjust = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!adjust.tukangId) {
      setError("Pilih tukang terlebih dahulu.");
      return;
    }
    const amount = Number(adjust.amount.replace(/[^\d-]/g, ""));
    if (!Number.isInteger(amount) || amount === 0) {
      setError("Nominal penyesuaian harus angka bulat dan tidak nol (boleh negatif).");
      return;
    }
    if (!adjust.description.trim()) {
      setError("Deskripsi penyesuaian wajib diisi.");
      return;
    }
    setBusyId("adjust");
    setError("");
    setSuccess("");
    const result = await adminAdjustWallet(adjust.tukangId, amount, adjust.description);
    setBusyId("");
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setSuccess(`Saldo ${profileName(profileMap, adjust.tukangId)} disesuaikan ${formatRupiah(amount)} (tercatat di ledger).`);
    setAdjust({ tukangId: "", amount: "", description: "" });
    await load();
  };

  const pendingTopups = topups.filter((item) => item.status === "PENDING");
  const totalDeposit = wallets.reduce((sum, item) => sum + item.balance, 0);
  const totalEarnings = wallets.reduce((sum, item) => sum + item.earningsBalance, 0);
  const totalIn = ledger
    .filter((item) => item.transactionType === "DEPOSIT" && item.amount > 0)
    .reduce((sum, item) => sum + item.amount, 0);
  const totalFee = ledger
    .filter((item) => item.transactionType === "SERVICE_FEE")
    .reduce((sum, item) => sum + Math.abs(item.amount), 0);

  return (
    <div className="space-y-6 p-6">
      <div className="border-b border-outline-variant pb-4">
        <span className="mb-2 inline-block rounded bg-hijau-muda px-2 py-0.5 text-label-sm font-semibold uppercase tracking-wider text-primary">
          Keuangan
        </span>
        <h1 className="text-headline-lg text-on-surface">Deposit Tukang</h1>
        <p className="text-body-md text-on-surface-variant">
          Pantau saldo, verifikasi top-up, dan lakukan penyesuaian saldo yang selalu tercatat di ledger.
        </p>
      </div>

      <PanelError message={error || profilesError} />
      <PanelSuccess message={success} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Metric label="Total Saldo Deposit" value={formatRupiah(totalDeposit)} />
        <Metric label="Total Saldo Pendapatan" value={formatRupiah(totalEarnings)} />
        <Metric label="Top-up Menunggu" value={String(pendingTopups.length)} />
        <Metric label="Total Deposit Masuk" value={formatRupiah(totalIn)} />
        <Metric label="Total Biaya Layanan" value={formatRupiah(totalFee)} note={`${formatRupiah(PLATFORM_FEE)} / transaksi`} />
      </div>

      <section className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm">
        <h2 className="mb-3 text-headline-sm text-on-surface">Permintaan Top-up</h2>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-outline-variant bg-surface text-label-sm uppercase tracking-wider text-on-surface-variant">
                <th className="p-3">Tanggal</th><th className="p-3">Tukang</th><th className="p-3">Nominal</th><th className="p-3">Metode</th><th className="p-3">Bukti</th><th className="p-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {loading ? (
                <tr><td colSpan={6} className="p-4 text-body-sm text-on-surface-variant">Memuat...</td></tr>
              ) : pendingTopups.length === 0 ? (
                <tr><td colSpan={6} className="p-4 text-body-sm text-on-surface-variant">Tidak ada top-up menunggu.</td></tr>
              ) : (
                pendingTopups.map((topup) => (
                  <tr key={topup.id}>
                    <td className="p-3 text-body-sm text-on-surface-variant">{formatDateTime(topup.createdAt)}</td>
                    <td className="p-3 text-body-sm font-semibold">{profileName(profileMap, topup.tukangId)}</td>
                    <td className="p-3 text-body-sm">{formatRupiah(topup.amount)}</td>
                    <td className="p-3 text-body-sm text-on-surface-variant">{topup.paymentMethod}</td>
                    <td className="p-3 text-body-sm text-on-surface-variant">{topup.paymentProof || "-"}</td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={busyId === topup.id} onClick={() => void review(topup, true)} className="rounded-md bg-primary px-3 py-1.5 text-label-sm font-semibold text-on-primary disabled:opacity-60">Setujui</button>
                        <button type="button" disabled={busyId === topup.id} onClick={() => void review(topup, false)} className="rounded-md border border-outline-variant bg-surface-lowest px-3 py-1.5 text-label-sm font-semibold text-on-surface disabled:opacity-60">Tolak</button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm">
          <h2 className="mb-3 text-headline-sm text-on-surface">Saldo Seluruh Tukang</h2>
          <div className="max-h-80 overflow-auto">
            <table className="w-full border-collapse text-left text-body-sm">
              <thead>
                <tr className="border-b border-outline-variant bg-surface text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                  <th className="p-2">Tukang</th><th className="p-2 text-right">Saldo</th><th className="p-2 text-right">Pendapatan</th><th className="p-2 text-right">Reservasi</th><th className="p-2 text-right">Tersedia</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {wallets.length === 0 ? (
                  <tr><td colSpan={5} className="p-3 text-on-surface-variant">Belum ada wallet.</td></tr>
                ) : (
                  wallets.map((wallet) => {
                    const reserved = (activeOrdersByTukang.get(wallet.tukangId) ?? 0) * PLATFORM_FEE;
                    return (
                      <tr key={wallet.id}>
                        <td className="p-2 font-medium">{profileName(profileMap, wallet.tukangId)}</td>
                        <td className="p-2 text-right">{formatRupiah(wallet.balance)}</td>
                        <td className="p-2 text-right text-primary">{formatRupiah(wallet.earningsBalance)}</td>
                        <td className="p-2 text-right text-warning">{formatRupiah(reserved)}</td>
                        <td className="p-2 text-right font-semibold text-primary">{formatRupiah(Math.max(0, wallet.balance - reserved))}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm">
          <h2 className="mb-1 text-headline-sm text-on-surface">Penyesuaian Saldo (Ledger)</h2>
          <p className="mb-3 text-body-sm text-on-surface-variant">Saldo tidak dapat diedit langsung. Setiap penyesuaian menghasilkan catatan ledger.</p>
          <form onSubmit={submitAdjust} className="space-y-3">
            <label className="block text-body-sm">
              <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Tukang</span>
              <select value={adjust.tukangId} onChange={(event) => setAdjust((prev) => ({ ...prev, tukangId: event.target.value }))} className="w-full rounded-md border border-outline-variant bg-surface-lowest px-3 py-2">
                <option value="">Pilih tukang</option>
                {profiles.filter((profile) => profile.role.toUpperCase() === "TUKANG").map((profile) => (
                  <option key={profile.id} value={profile.id}>{profile.full_name || profile.email}</option>
                ))}
              </select>
            </label>
            <label className="block text-body-sm">
              <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Nominal (boleh negatif)</span>
              <input value={adjust.amount} onChange={(event) => setAdjust((prev) => ({ ...prev, amount: event.target.value }))} placeholder="Contoh: 10000 atau -5000" className="w-full rounded-md border border-outline-variant bg-surface-lowest px-3 py-2" />
            </label>
            <label className="block text-body-sm">
              <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Deskripsi</span>
              <input value={adjust.description} onChange={(event) => setAdjust((prev) => ({ ...prev, description: event.target.value }))} placeholder="Alasan penyesuaian" className="w-full rounded-md border border-outline-variant bg-surface-lowest px-3 py-2" />
            </label>
            <button type="submit" disabled={busyId === "adjust"} className="rounded-md bg-primary px-4 py-2 text-label-sm font-semibold text-on-primary disabled:opacity-60">
              {busyId === "adjust" ? "Menyimpan..." : "Simpan Penyesuaian"}
            </button>
          </form>
        </section>
      </div>

      <section className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm">
        <h2 className="mb-3 text-headline-sm text-on-surface">Riwayat Ledger Saldo</h2>
        <div className="max-h-96 overflow-auto">
          <table className="w-full border-collapse text-left text-body-sm">
            <thead>
              <tr className="border-b border-outline-variant bg-surface text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                <th className="p-2">Waktu</th><th className="p-2">Tukang</th><th className="p-2">Jenis</th><th className="p-2">Kategori</th><th className="p-2">Referensi</th><th className="p-2 text-right">Nominal</th><th className="p-2 text-right">Saldo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {ledger.length === 0 ? (
                <tr><td colSpan={7} className="p-3 text-on-surface-variant">Belum ada mutasi.</td></tr>
              ) : (
                ledger.map((item) => (
                  <tr key={item.id}>
                    <td className="p-2 text-on-surface-variant">{formatDateTime(item.createdAt)}</td>
                    <td className="p-2">{profileName(profileMap, item.tukangId)}</td>
                    <td className="p-2">{WALLET_TYPE_LABEL[item.transactionType] ?? item.transactionType}</td>
                    <td className="p-2 text-on-surface-variant">{item.balanceKind === "EARNINGS" ? "Pendapatan" : "Deposit"}</td>
                    <td className="p-2 text-on-surface-variant">{item.referenceId ? item.referenceId.slice(0, 12) : "-"}</td>
                    <td className={`p-2 text-right font-semibold ${item.amount < 0 ? "text-error" : "text-primary"}`}>{item.amount > 0 ? "+" : ""}{formatRupiah(item.amount)}</td>
                    <td className="p-2 text-right">{formatRupiah(item.balanceAfter)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// ===========================================================================
// LAPORAN KEUANGAN
// ===========================================================================
type PeriodKey = "today" | "week" | "month" | "year" | "custom";

function periodRange(period: PeriodKey, from: string, to: string): { start: Date; end: Date } {
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period === "today") return { start: startOfDay, end: now };
  if (period === "week") {
    const day = (startOfDay.getDay() + 6) % 7;
    return { start: new Date(startOfDay.getTime() - day * 86400000), end: now };
  }
  if (period === "month") return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: now };
  if (period === "year") return { start: new Date(now.getFullYear(), 0, 1), end: now };
  const start = from ? new Date(`${from}T00:00:00`) : new Date(0);
  const end = to ? new Date(`${to}T23:59:59`) : now;
  return { start, end };
}

function inRange(value: string | null | undefined, range: { start: Date; end: Date }): boolean {
  if (!value) return false;
  const time = new Date(value).getTime();
  return Number.isFinite(time) && time >= range.start.getTime() && time <= range.end.getTime();
}

function downloadCsv(filename: string, lines: string[][]) {
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const content = "\uFEFF" + lines.map((line) => line.map(escape).join(",")).join("\r\n");
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function AdminFinanceReport() {
  const { profileMap, profilesError } = useProfiles();
  const [finance, setFinance] = useState<FinanceTransaction[]>([]);
  const [membershipPayments, setMembershipPayments] = useState<MembershipPayment[]>([]);
  const [topups, setTopups] = useState<DepositTopup[]>([]);
  const [ledger, setLedger] = useState<WalletTransaction[]>([]);
  const [period, setPeriod] = useState<PeriodKey>("month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      try {
        const [f, m, t, l] = await Promise.all([
          fetchFinanceTransactions(),
          fetchMembershipPayments(),
          fetchDepositTopups(),
          fetchWalletTransactions(1000),
        ]);
        setFinance(f);
        setMembershipPayments(m);
        setTopups(t);
        setLedger(l);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Gagal memuat laporan keuangan.");
      }
    })();
  }, []);

  const range = useMemo(() => periodRange(period, from, to), [period, from, to]);

  const scopedFinance = finance.filter((item) => inRange(item.paidAt ?? item.createdAt, range));
  const paidFinance = scopedFinance.filter((item) => item.paymentStatus === "PAID");
  const unpaidFinance = finance.filter(
    (item) => item.paymentStatus !== "PAID" && inRange(item.createdAt, range),
  );
  const scopedMembership = membershipPayments.filter(
    (item) => item.status === "APPROVED" && inRange(item.verifiedAt ?? item.createdAt, range),
  );
  const scopedTopups = topups.filter(
    (item) => item.status === "APPROVED" && inRange(item.verifiedAt ?? item.createdAt, range),
  );
  const scopedLedger = ledger.filter((item) => inRange(item.createdAt, range));

  const membershipRevenue = scopedMembership.reduce((sum, item) => sum + item.amount, 0);
  const transferPaidFinance = paidFinance.filter((item) => item.paymentMethod === "TRANSFER");
  const customerServiceRevenue = transferPaidFinance.reduce((sum, item) => sum + item.platformFee, 0);
  const depositServiceRevenue = scopedLedger
    .filter((item) => item.transactionType === "SERVICE_FEE")
    .reduce((sum, item) => sum + Math.abs(item.amount), 0);
  const totalPlatformRevenue = membershipRevenue + customerServiceRevenue + depositServiceRevenue;
  const transferServiceValue = transferPaidFinance.reduce((sum, item) => sum + item.serviceAmount, 0);
  const historicalCashServiceValue = paidFinance
    .filter((item) => item.paymentMethod === "CASH")
    .reduce((sum, item) => sum + item.serviceAmount, 0);
  const totalCustomerBills = paidFinance.reduce((sum, item) => sum + item.totalAmount, 0);
  const depositIn = scopedLedger
    .filter((item) => item.transactionType === "DEPOSIT" && item.amount > 0)
    .reduce((sum, item) => sum + item.amount, 0);
  const depositUsed = depositServiceRevenue;

  const summaryRows: string[][] = [
    ["Metrik", "Nilai"],
    ["Pendapatan Membership", String(membershipRevenue)],
    ["Pendapatan Fee Layanan Pelanggan (Transfer)", String(customerServiceRevenue)],
    ["Pendapatan Fee Deposit Tukang", String(depositServiceRevenue)],
    ["Total Pendapatan Platform", String(totalPlatformRevenue)],
    ["Total Transaksi Selesai", String(paidFinance.length)],
    ["Nilai Jasa Transfer/Escrow", String(transferServiceValue)],
    ["Nilai Jasa Tunai Historis", String(historicalCashServiceValue)],
    ["Total Tagihan Pelanggan", String(totalCustomerBills)],
    ["Total Deposit Masuk", String(depositIn)],
    ["Total Deposit Terpotong", String(depositUsed)],
    ["Transaksi Belum Dibayar", String(unpaidFinance.length)],
    ["Pembayaran Dikonfirmasi", String(paidFinance.length)],
  ];

  const exportCsv = () => {
    const detailRows: string[][] = [
      ["Order ID", "Tukang", "Pelanggan", "Metode", "Harga Jasa", "Biaya Layanan", "Total Tagihan", "Status", "Dibayar Pada"],
      ...scopedFinance.map((item) => [
        item.orderId,
        profileName(profileMap, item.tukangId),
        profileName(profileMap, item.customerId),
        item.paymentMethod,
        String(item.serviceAmount),
        String(item.platformFee),
        String(item.totalAmount),
        item.paymentStatus,
        item.paidAt ?? "",
      ]),
    ];
    downloadCsv(
      `laporan-keuangan-${range.start.toISOString().slice(0, 10)}-${range.end.toISOString().slice(0, 10)}.csv`,
      [...summaryRows, [], ...detailRows],
    );
  };

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-col justify-between gap-3 border-b border-outline-variant pb-4 md:flex-row md:items-end">
        <div>
          <span className="mb-2 inline-block rounded bg-hijau-muda px-2 py-0.5 text-label-sm font-semibold uppercase tracking-wider text-primary">
            Keuangan
          </span>
          <h1 className="text-headline-lg text-on-surface">Laporan Keuangan</h1>
          <p className="text-body-md text-on-surface-variant">
            Pendapatan platform dipisahkan dari uang jasa yang diterima tukang.
          </p>
        </div>
        <button type="button" onClick={exportCsv} className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-label-sm font-semibold text-on-primary">
          <span className="material-symbols-outlined text-[18px]">download</span>
          Ekspor CSV
        </button>
      </div>

      <PanelError message={error || profilesError} />

      <div className="flex flex-wrap items-end gap-2">
        <label className="text-body-sm">
          <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Periode</span>
          <select value={period} onChange={(event) => setPeriod(event.target.value as PeriodKey)} className="rounded-md border border-outline-variant bg-surface-lowest px-3 py-2 text-body-sm">
            <option value="today">Hari Ini</option>
            <option value="week">Minggu Ini</option>
            <option value="month">Bulan Ini</option>
            <option value="year">Tahun Ini</option>
            <option value="custom">Rentang Tanggal</option>
          </select>
        </label>
        {period === "custom" ? (
          <>
            <label className="text-body-sm">
              <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Dari</span>
              <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="rounded-md border border-outline-variant bg-surface-lowest px-3 py-2" />
            </label>
            <label className="text-body-sm">
              <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Sampai</span>
              <input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="rounded-md border border-outline-variant bg-surface-lowest px-3 py-2" />
            </label>
          </>
        ) : null}
        <span className="pb-2 text-label-sm text-on-surface-variant">
          {formatDateTime(range.start.toISOString())} — {formatDateTime(range.end.toISOString())}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Pendapatan Membership" value={formatRupiah(membershipRevenue)} />
        <Metric label="Fee Pelanggan (Transfer)" value={formatRupiah(customerServiceRevenue)} note={`${transferPaidFinance.length} transaksi transfer`} />
        <Metric label="Fee Deposit Tukang" value={formatRupiah(depositServiceRevenue)} note="Dari ledger SERVICE_FEE" />
        <Metric label="Total Pendapatan Platform" value={formatRupiah(totalPlatformRevenue)} note="Tiga sumber, tanpa double count" />
        <Metric label="Nilai Jasa Transfer/Escrow" value={formatRupiah(transferServiceValue)} note="Bukan pendapatan platform" />
        <Metric label="Nilai Jasa Tunai Historis" value={formatRupiah(historicalCashServiceValue)} note="Data lama, bukan pendapatan platform" />
        <Metric label="Total Tagihan Pelanggan" value={formatRupiah(totalCustomerBills)} />
        <Metric label="Deposit Masuk" value={formatRupiah(depositIn)} note={`${scopedTopups.length} top-up disetujui`} />
        <Metric label="Deposit Terpotong" value={formatRupiah(depositUsed)} />
        <Metric label="Belum Dibayar / Dikonfirmasi" value={`${unpaidFinance.length} / ${paidFinance.length}`} />
      </div>

      <section className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm">
        <h2 className="mb-3 text-headline-sm text-on-surface">Transaksi pada Periode</h2>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-outline-variant bg-surface text-label-sm uppercase tracking-wider text-on-surface-variant">
                <th className="p-3">Order</th><th className="p-3">Tukang</th><th className="p-3">Pelanggan</th><th className="p-3">Metode</th><th className="p-3 text-right">Jasa</th><th className="p-3 text-right">Layanan</th><th className="p-3 text-right">Tagihan</th><th className="p-3">Status</th><th className="p-3">Dibayar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {scopedFinance.length === 0 ? (
                <tr><td colSpan={9} className="p-4 text-body-sm text-on-surface-variant">Belum ada transaksi pada periode ini.</td></tr>
              ) : (
                scopedFinance.map((item) => (
                  <tr key={item.id}>
                    <td className="p-3 font-mono text-[12px] font-semibold text-primary">{item.orderId.slice(0, 8)}</td>
                    <td className="p-3 text-body-sm">{profileName(profileMap, item.tukangId)}</td>
                    <td className="p-3 text-body-sm">{profileName(profileMap, item.customerId)}</td>
                    <td className="p-3 text-body-sm">{item.paymentMethod === "TRANSFER" ? "Transfer" : "Tunai historis"}</td>
                    <td className="p-3 text-right text-body-sm">{formatRupiah(item.serviceAmount)}</td>
                    <td className="p-3 text-right text-body-sm">{formatRupiah(item.platformFee)}</td>
                    <td className="p-3 text-right text-body-sm font-semibold">{formatRupiah(item.totalAmount)}</td>
                    <td className="p-3"><StatusPill status={item.paymentStatus} /></td>
                    <td className="p-3 text-body-sm text-on-surface-variant">{formatDateTime(item.paidAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// ===========================================================================
// AUDIT AKTIVITAS
// ===========================================================================
export function AdminAuditPanel() {
  const { profileMap, profilesError } = useProfiles();
  const [logs, setLogs] = useState<AdminActivityLog[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        setLogs(await fetchActivityLogs(300));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Gagal memuat log aktivitas.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const filtered = logs.filter((log) => {
    const query = search.trim().toLowerCase();
    if (!query) return true;
    return [log.action, log.targetType, log.targetId, log.description, profileName(profileMap, log.adminId)]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(query));
  });

  return (
    <div className="space-y-6 p-6">
      <div className="border-b border-outline-variant pb-4">
        <span className="mb-2 inline-block rounded bg-hijau-muda px-2 py-0.5 text-label-sm font-semibold uppercase tracking-wider text-primary">
          Keamanan
        </span>
        <h1 className="text-headline-lg text-on-surface">Audit Aktivitas</h1>
        <p className="text-body-md text-on-surface-variant">
          Jejak tindakan admin: verifikasi, membership, deposit, kategori, dan status akun.
        </p>
      </div>

      <PanelError message={error || profilesError} />

      <input
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Cari aksi, admin, atau objek..."
        className="w-full max-w-md rounded-md border border-outline-variant bg-surface-lowest px-3 py-2 text-body-sm"
      />

      <section className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-outline-variant bg-surface text-label-sm uppercase tracking-wider text-on-surface-variant">
                <th className="p-3">Waktu</th><th className="p-3">Admin</th><th className="p-3">Aksi</th><th className="p-3">Objek</th><th className="p-3">Deskripsi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {loading ? (
                <tr><td colSpan={5} className="p-4 text-body-sm text-on-surface-variant">Memuat...</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={5} className="p-4 text-body-sm text-on-surface-variant">Belum ada aktivitas tercatat.</td></tr>
              ) : (
                filtered.map((log) => (
                  <tr key={log.id}>
                    <td className="p-3 text-body-sm text-on-surface-variant">{formatDateTime(log.createdAt)}</td>
                    <td className="p-3 text-body-sm font-semibold">{log.adminId ? profileName(profileMap, log.adminId) : "Sistem / SQL Editor"}</td>
                    <td className="p-3 text-body-sm"><span className="rounded bg-surface-container px-2 py-0.5 font-mono text-[11px]">{log.action}</span></td>
                    <td className="p-3 text-body-sm text-on-surface-variant">{log.targetType ?? "-"}{log.targetId ? ` · ${log.targetId.slice(0, 8)}` : ""}</td>
                    <td className="p-3 text-body-sm text-on-surface-variant">{log.description ?? "-"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
