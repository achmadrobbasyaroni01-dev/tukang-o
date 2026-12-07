"use client";

import { useEffect, useState } from "react";
import type { AppRoute } from "./navigation";
import { DashboardShell, type NavSection } from "./components/shell";
import {
  ORDER_STATUS_LABEL,
  formatOrderDate,
  formatOrderSchedule,
  formatRupiah,
  useOrders,
  type ServiceOrder,
} from "./order-store";
import { updateWithdrawalStatus, useWithdrawals, type WithdrawalStatus } from "./wallet-store";
import type { AuthSession } from "./auth";
import { createClient } from "@/lib/supabase/client";

type AdminView = "dashboard" | "pengguna" | "verifikasi" | "pesanan" | "laporan" | "pengaturan";

const SECTIONS: NavSection[] = [
  {
    title: "Menu Admin",
    items: [
      { id: "dashboard", path: "/admin", label: "Dashboard", icon: "dashboard" },
      { id: "pengguna", path: "/admin-pengguna", label: "Data Pengguna", icon: "group" },
      { id: "verifikasi", path: "/admin-verifikasi", label: "Verifikasi Tukang", icon: "verified_user" },
      { id: "pesanan", path: "/admin-pesanan", label: "Data Pesanan", icon: "assignment" },
      { id: "laporan", path: "/admin-laporan", label: "Laporan", icon: "summarize" },
    ],
  },
];

type ProfileRow = {
  id: string;
  email: string;
  full_name: string;
  role: string;
  phone?: string | null;
  approval_status?: string;
};

type CategoryRow = {
  id: number;
  name: string;
  label: string;
  price_multiple?: number | null;
  commission_rate?: number | null;
  is_active?: boolean;
};

const FALLBACK_CATEGORIES: CategoryRow[] = [
  { id: 1, name: "listrik", label: "Kelistrikan", price_multiple: 75000, commission_rate: 10, is_active: true },
  { id: 2, name: "pipa", label: "Pipa & Saluran Air", price_multiple: 70000, commission_rate: 10, is_active: true },
  { id: 3, name: "atap", label: "Perbaikan Atap", price_multiple: 80000, commission_rate: 12, is_active: true },
  { id: 4, name: "cat", label: "Cat & Dinding", price_multiple: 65000, commission_rate: 10, is_active: true },
];

const ACTIVITIES = [
  { id: "A1", text: "Pengajuan verifikasi tukang baru dari Ahmad Fauzi", time: "5 menit lalu", tone: "warning" },
  { id: "A2", text: "Pesanan #ORD-1092 diselesaikan oleh Slamet Riyadi", time: "20 menit lalu", tone: "success" },
  { id: "A3", text: "Pelanggan baru terdaftar: Bpk. Budi Santoso", time: "1 jam lalu", tone: "info" },
  { id: "A4", text: "Komplain pesanan #ORD-1085 menunggu tindak lanjut", time: "2 jam lalu", tone: "warning" },
];

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    Aktif: "bg-hijau-muda text-primary border-primary/20",
    Selesai: "bg-hijau-muda text-primary border-primary/20",
    Berhasil: "bg-hijau-muda text-primary border-primary/20",
    Disetujui: "bg-hijau-muda text-primary border-primary/20",
    Diproses: "bg-blue-50 text-info border-blue-200",
    Ditinjau: "bg-blue-50 text-info border-blue-200",
    Menunggu: "bg-kuning-lembut text-warning border-accent/40",
    MENUNGGU_TUKANG: "bg-kuning-lembut text-warning border-accent/40",
    DITERIMA: "bg-blue-50 text-info border-blue-200",
    DALAM_PENGERJAAN: "bg-blue-50 text-info border-blue-200",
    MENUNGGU_SERAH_TERIMA: "bg-kuning-lembut text-warning border-accent/40",
    SELESAI: "bg-hijau-muda text-primary border-primary/20",
    DIBATALKAN: "bg-red-50 text-error border-red-200",
    Pending: "bg-kuning-lembut text-warning border-accent/40",
    Nonaktif: "bg-slate-100 text-on-surface-variant border-outline-variant",
    Ditangguhkan: "bg-red-50 text-error border-red-200",
    Ditolak: "bg-red-50 text-error border-red-200",
    Gagal: "bg-red-50 text-error border-red-200",
  };
  return <span className={`inline-block rounded border px-2 py-0.5 text-label-sm font-semibold ${map[status] ?? "bg-slate-100 text-on-surface-variant border-outline-variant"}`}>{status}</span>;
}

function TabBar<T extends string>({ tabs, active, onChange }: { tabs: { id: T; label: string }[]; active: T; onChange: (id: T) => void }) {
  return (
    <div className="flex flex-wrap gap-2 border-b border-outline-variant pb-2">
      {tabs.map((t) => (
        <button key={t.id} type="button" onClick={() => onChange(t.id)} className={`rounded-md px-4 py-2 text-label-md font-semibold transition-colors ${active === t.id ? "bg-primary text-on-primary" : "bg-surface-lowest text-on-surface-variant border border-outline-variant hover:bg-hijau-muda hover:text-primary"}`}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

function PageHeader({ title, subtitle, badge }: { title: string; subtitle: string; badge?: string }) {
  return (
    <div className="flex flex-col justify-between gap-3 border-b border-outline-variant pb-4 md:flex-row md:items-end">
      <div>
        {badge ? <span className="mb-2 inline-block rounded bg-hijau-muda px-2 py-0.5 text-label-sm font-semibold uppercase tracking-wider text-primary">{badge}</span> : null}
        <h1 className="text-headline-lg text-on-surface">{title}</h1>
        <p className="text-body-md text-on-surface-variant">{subtitle}</p>
      </div>
      <div className="text-label-sm text-on-surface-variant">Data mockup • Pembaruan UI</div>
    </div>
  );
}

function Drawer({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex justify-end bg-black/20">
      <div className="h-full w-full max-w-md overflow-y-auto border-l border-outline-variant bg-surface-lowest p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between border-b border-outline-variant pb-3">
          <h3 className="text-headline-sm text-on-surface">{title}</h3>
          <button type="button" onClick={onClose} className="rounded border border-outline-variant px-2 py-1 text-label-sm hover:bg-surface">Tutup</button>
        </div>
        {children}
      </div>
    </div>
  );
}
export default function DashboardAdmin({
  onNavigate,
  view = "dashboard",
  user,
}: {
  onNavigate: (path: AppRoute) => void;
  view?: AdminView;
  user: AuthSession | null;
}) {
  const [userTab, setUserTab] = useState<"pelanggan" | "mitra">("pelanggan");
  const [pesananTab, setPesananTab] = useState<"daftar" | "kategori">("daftar");
  const [selectedUser, setSelectedUser] = useState<Record<string, string | number> | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<ServiceOrder | null>(null);
  const [periode, setPeriode] = useState("30 Hari Terakhir");
  const { orders } = useOrders();
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>(FALLBACK_CATEGORIES);
  const withdrawals = useWithdrawals();
  const [withdrawActionError, setWithdrawActionError] = useState("");
  const [withdrawActionSuccess, setWithdrawActionSuccess] = useState("");
  const [withdrawBusyId, setWithdrawBusyId] = useState<string | null>(null);
  // State untuk pengelolaan persetujuan TUKANG
  const [tukangRequests, setTukangRequests] = useState<ProfileRow[]>([]);
  const [tukangRequestsLoading, setTukangRequestsLoading] = useState(false);
  const [tukangRequestsError, setTukangRequestsError] = useState("");
  const [tukangBusyId, setTukangBusyId] = useState<string | null>(null);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    void (async () => {
      try {
        const { data } = await supabase
          .from("profiles")
          .select("id, email, full_name, role, phone");
        if (!cancelled && Array.isArray(data)) {
          setProfiles(data as ProfileRow[]);
        }
      } catch {
        // biarkan kosong
      }
      try {
        const { data } = await supabase
          .from("categories")
          .select("id, name, label, price_multiple, commission_rate, is_active");
        if (!cancelled && Array.isArray(data) && data.length) {
          setCategories(data as CategoryRow[]);
        }
      } catch {
        // fallback kategori tetap berlaku
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch permohonan TUKANG pending untuk verifikasi admin
  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    void (async () => {
      setTukangRequestsLoading(true);
      setTukangRequestsError("");
      try {
        const { data, error } = await supabase
          .from("profiles")
          .select("id, email, full_name, role, phone, approval_status")
          .ilike("role", "tukang")
          .eq("approval_status", "pending")
          .order("created_at", { ascending: true });

        if (!cancelled) {
          if (error) throw new Error(error.message);
          setTukangRequests(Array.isArray(data) ? (data as ProfileRow[]) : []);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setTukangRequestsError(err instanceof Error ? err.message : "Gagal memuat permohonan tukang.");
          setTukangRequests([]);
        }
      } finally {
        if (!cancelled) setTukangRequestsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // Setujui permohonan TUKANG
  const approveTukang = async (id: string) => {
    if (tukangBusyId) return;
    setTukangBusyId(id);
    setTukangRequestsError("");
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("profiles")
        .update({ approval_status: "approved" })
        .eq("id", id)
        .eq("role", "tukang");

      if (error) throw new Error(error.message);

      setTukangRequests((prev) => prev.filter((p) => p.id !== id));
    } catch (err: unknown) {
      setTukangRequestsError(err instanceof Error ? err.message : "Gagal menyetujui permohonan.");
    } finally {
      setTukangBusyId(null);
    }
  };

  // Tolak permohonan TUKANG
  const rejectTukang = async (id: string) => {
    if (tukangBusyId) return;
    setTukangBusyId(id);
    setTukangRequestsError("");
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("profiles")
        .update({ approval_status: "rejected" })
        .eq("id", id)
        .eq("role", "tukang");

      if (error) throw new Error(error.message);

      setTukangRequests((prev) => prev.filter((p) => p.id !== id));
    } catch (err: unknown) {
      setTukangRequestsError(err instanceof Error ? err.message : "Gagal menolak permohonan.");
    } finally {
      setTukangBusyId(null);
    }
  };

  const pelangganRows = profiles
    .filter((p) => String(p.role ?? "").toUpperCase() === "CLIENT")
    .map((p) => ({
      id: p.id.slice(0, 8),
      nama: p.full_name || p.email,
      email: p.email,
      telepon: p.phone || "-",
      pesanan: orders.filter((o) => o.customerId === p.id).length,
      status: "Aktif",
    }));

  const mitraRows = profiles
    .filter((p) => String(p.role ?? "").toUpperCase() === "TUKANG")
    .map((p) => {
      const mine = orders.filter((o) => o.tukangId === p.id);
      const done = mine.filter((o) => o.status === "SELESAI");
      const ratings = done.map((o) => o.review?.rating).filter((r): r is number => typeof r === "number");
      const avg = ratings.length ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : "-";
      const categoryLabels = [...new Set(done.map((o) => o.categoryLabel))];
      return {
        id: p.id.slice(0, 8),
        nama: p.full_name || p.email,
        keahlian: categoryLabels.slice(0, 2).join(", ") || "-",
        rating: avg,
        pekerjaan: done.length,
        status: "Aktif",
      };
    });

  const pendingWithdrawals = withdrawals.filter((item) => item.status === "MENUNGGU");
  const tukangNameById = Object.fromEntries(mitraRows.map((m) => [m.id, m.nama] as const));
  const stats = [
    { label: "Total Pelanggan", icon: "group", value: String(pelangganRows.length), note: "Konsumen aktif", accent: "bg-hijau-muda text-primary" },
    { label: "Mitra Tukang", icon: "engineering", value: String(mitraRows.length), note: "Mitra terdaftar", accent: "bg-hijau-muda text-primary" },
    { label: "Total Pesanan", icon: "assignment", value: String(orders.length), note: "Seluruh transaksi", accent: "bg-kuning-lembut text-on-surface" },
    {
      label: "Perlu Perhatian",
      icon: "warning",
      value: String(orders.filter((o) => o.status === "MENUNGGU_TUKANG").length + pendingWithdrawals.length),
      note: `${orders.filter((o) => o.status === "MENUNGGU_TUKANG").length} order, ${pendingWithdrawals.length} penarikan`,
      accent: "bg-kuning-lembut text-warning",
    },
  ];

  const kategoriRows = categories.map((k) => ({
    id: String(k.id),
    nama: k.label || k.name,
    tarif: `Rp ${(k.price_multiple ?? 0).toLocaleString("id-ID")} / jam`,
    komisi: `${k.commission_rate ?? 10}%`,
    status: k.is_active === false ? "Nonaktif" : "Aktif",
  }));

  const changeWithdrawalStatus = async (id: string, status: "DISETUJUI" | "DITOLAK") => {
    if (withdrawBusyId) return;
    setWithdrawActionError("");
    setWithdrawActionSuccess("");
    setWithdrawBusyId(id);
    const result = await updateWithdrawalStatus(id, status);
    setWithdrawBusyId(null);
    if (!result.ok) {
      setWithdrawActionError(result.reason);
      return;
    }
    setWithdrawActionSuccess(
      status === "DITOLAK"
        ? `Penarikan ${id} ditolak.`
        : `Penarikan ${id} disetujui.`,
    );
  };

  const withdrawalBadge = (status: WithdrawalStatus) => {
    const cls =
      status === "DISETUJUI"
        ? "bg-hijau-muda text-primary border-primary/20"
        : status === "DITOLAK"
          ? "bg-red-50 text-error border-red-200"
          : "bg-kuning-lembut text-warning border-accent/40";
    return <span className={`inline-block rounded border px-2 py-0.5 text-label-sm font-semibold ${cls}`}>{status}</span>;
  };

  const renderDashboard = () => (
    <div className="space-y-6 p-6">
      <PageHeader title="Dashboard Admin" subtitle="Ringkasan operasional, aktivitas terbaru, dan item yang membutuhkan perhatian." badge="Admin Overview" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((s) => {
          return (
          <div key={s.label} className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-label-sm uppercase tracking-wider text-on-surface-variant">{s.label}</p>
                <p className="mt-1 text-headline-lg text-on-surface">{s.value}</p>
                <p className="text-body-sm text-on-surface-variant">{s.note}</p>
              </div>
              <div className={`rounded-lg p-2 ${s.accent}`}><span className="material-symbols-outlined text-[20px]">{s.icon}</span></div>
            </div>
          </div>
          );
        })}
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2 rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between"><h2 className="text-headline-sm text-on-surface">Aktivitas Terbaru</h2><span className="text-label-sm text-on-surface-variant">Terbaru</span></div>
          <div className="space-y-2">
            {ACTIVITIES.map((a) => (
              <div key={a.id} className="flex items-start gap-3 rounded-lg border border-outline-variant bg-surface px-3 py-2">
                <span className={`mt-0.5 material-symbols-outlined text-[18px] ${a.tone === "warning" ? "text-warning" : a.tone === "success" ? "text-primary" : "text-info"}`}>{a.tone === "warning" ? "warning" : a.tone === "success" ? "check_circle" : "info"}</span>
                <div><p className="text-body-sm text-on-surface">{a.text}</p><p className="text-label-sm text-on-surface-variant">{a.time}</p></div>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm">
          <h2 className="mb-3 text-headline-sm text-on-surface">Perlu Perhatian</h2>
          <div className="space-y-3">
            <div className="rounded-lg border border-accent/30 bg-kuning-lembut p-3"><p className="text-label-md font-semibold text-on-surface">14 verifikasi tukang pending</p><p className="text-body-sm text-on-surface-variant">Butuh tinjauan dokumen dan portofolio.</p><button type="button" onClick={() => onNavigate("/admin-verifikasi")} className="mt-2 rounded bg-primary px-3 py-1.5 text-label-sm font-semibold text-on-primary">Tinjau Sekarang</button></div>
            <div className="rounded-lg border border-outline-variant bg-surface p-3"><p className="text-label-md font-semibold text-on-surface">{pendingWithdrawals.length} penarikan menunggu</p><p className="text-body-sm text-on-surface-variant">Persetujuan penarikan hanya dapat diproses oleh admin.</p></div>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm">
        <div className="mb-3 flex flex-col justify-between gap-2 md:flex-row md:items-end">
          <div>
            <h2 className="text-headline-sm text-on-surface">Persetujuan Penarikan</h2>
            <p className="text-body-sm text-on-surface-variant">Tukang hanya mengajukan penarikan. Admin memproses setuju/tolak.</p>
          </div>
          <span className="text-label-sm text-on-surface-variant">{pendingWithdrawals.length} menunggu</span>
        </div>
        {withdrawActionError ? <p className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-body-sm text-error">{withdrawActionError}</p> : null}
        {withdrawActionSuccess ? <p className="mb-3 rounded-md border border-primary/20 bg-hijau-muda px-3 py-2 text-body-sm text-primary">{withdrawActionSuccess}</p> : null}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead><tr className="border-b border-outline-variant bg-surface text-label-sm uppercase tracking-wider text-on-surface-variant">
              <th className="p-3">ID</th><th className="p-3">Tukang</th><th className="p-3">Nominal</th><th className="p-3">Rekening</th><th className="p-3">Tanggal</th><th className="p-3">Status</th><th className="p-3">Aksi</th>
            </tr></thead>
            <tbody className="divide-y divide-outline-variant">
              {withdrawals.length === 0 ? (
                <tr><td colSpan={7} className="p-4 text-body-sm text-on-surface-variant">Belum ada pengajuan penarikan.</td></tr>
              ) : withdrawals.map((item) => (
                <tr key={item.id} className="hover:bg-surface/60">
                  <td className="p-3 text-body-sm font-semibold text-primary">{item.id}</td>
                  <td className="p-3 text-body-sm text-on-surface">{tukangNameById[item.tukangId] ?? item.tukangId.slice(0, 8)}</td>
                  <td className="p-3 text-body-sm text-on-surface">{formatRupiah(item.amount)}</td>
                  <td className="p-3 text-body-sm text-on-surface-variant">{item.account}</td>
                  <td className="p-3 text-body-sm text-on-surface-variant">{formatOrderDate(item.updatedAt || item.createdAt)}</td>
                  <td className="p-3">{withdrawalBadge(item.status)}</td>
                  <td className="p-3">
                    {item.status === "MENUNGGU" ? (
                      <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={withdrawBusyId === item.id} onClick={() => void changeWithdrawalStatus(item.id, "DISETUJUI")} className="rounded-md bg-primary px-3 py-1.5 text-label-sm font-semibold text-on-primary disabled:opacity-60">Setujui</button>
                        <button type="button" disabled={withdrawBusyId === item.id} onClick={() => void changeWithdrawalStatus(item.id, "DITOLAK")} className="rounded-md border border-outline-variant bg-surface-lowest px-3 py-1.5 text-label-sm font-semibold text-on-surface disabled:opacity-60">Tolak</button>
                      </div>
                    ) : <span className="text-label-sm text-on-surface-variant">-</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );

  const renderPengguna = () => {
    const rows = userTab === "pelanggan" ? pelangganRows : mitraRows;
    type PelangganRow = typeof pelangganRows[number];
    type MitraRow = typeof mitraRows[number];
    return (
      <div className="space-y-6 p-6">
        <PageHeader title="Data Pengguna" subtitle="Kelola data pelanggan dan mitra tukang, status akun, dan detail pengguna." badge="Manajemen Pengguna" />
        <TabBar tabs={[{ id: "pelanggan", label: "Data Pelanggan" }, { id: "mitra", label: "Data Mitra Tukang" }]} active={userTab} onChange={setUserTab} />
        <div className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-lowest shadow-sm">
          <table className="w-full border-collapse text-left">
            <thead><tr className="border-b border-outline-variant bg-surface text-label-sm uppercase tracking-wider text-on-surface-variant">
              <th className="p-3">ID</th><th className="p-3">Nama</th><th className="p-3">{userTab === "pelanggan" ? "Email" : "Keahlian"}</th><th className="p-3">{userTab === "pelanggan" ? "Telepon" : "Rating"}</th><th className="p-3">{userTab === "pelanggan" ? "Pesanan" : "Pekerjaan"}</th><th className="p-3">Status</th><th className="p-3">Aksi</th>
            </tr></thead>
            <tbody className="divide-y divide-outline-variant">
              {rows.length === 0 ? (
                <tr><td colSpan={7} className="p-4 text-body-sm text-on-surface-variant">Belum ada data pengguna.</td></tr>
              ) : rows.map((r) => (
                <tr key={r.id} className="hover:bg-surface/60">
                  <td className="p-3 text-body-sm font-semibold text-primary">{r.id}</td>
                  <td className="p-3 text-body-sm text-on-surface">{r.nama}</td>
                  <td className="p-3 text-body-sm text-on-surface-variant">{userTab === "pelanggan" ? (r as PelangganRow).email : (r as MitraRow).keahlian}</td>
                  <td className="p-3 text-body-sm text-on-surface-variant">{userTab === "pelanggan" ? (r as PelangganRow).telepon : (r as MitraRow).rating}</td>
                  <td className="p-3 text-body-sm text-on-surface-variant">{userTab === "pelanggan" ? (r as PelangganRow).pesanan : (r as MitraRow).pekerjaan}</td>
                  <td className="p-3"><StatusBadge status={r.status} /></td>
                  <td className="p-3"><button type="button" onClick={() => setSelectedUser({ ...r, tipe: userTab } as Record<string, string | number>)} className="rounded border border-primary/30 px-3 py-1 text-label-sm font-semibold text-primary hover:bg-hijau-muda">Detail</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Drawer open={!!selectedUser} title="Detail Pengguna" onClose={() => setSelectedUser(null)}>
          {selectedUser ? <div className="space-y-3 text-body-sm"><p><span className="text-on-surface-variant">Tipe:</span> <b className="text-on-surface capitalize">{String(selectedUser.tipe)}</b></p><p><span className="text-on-surface-variant">ID:</span> <b className="text-on-surface">{String(selectedUser.id)}</b></p><p><span className="text-on-surface-variant">Nama:</span> <b className="text-on-surface">{String(selectedUser.nama)}</b></p><p><span className="text-on-surface-variant">Status:</span> <StatusBadge status={String(selectedUser.status)} /></p><p className="text-on-surface-variant">Detail lengkap (alamat, riwayat, dokumen) ditampilkan secara ringkas pada panel ini.</p></div> : null}
        </Drawer>
      </div>
    );
  };
  const renderVerifikasi = () => (
    <div className="space-y-6 p-6">
      <PageHeader title="Verifikasi Tukang" subtitle="Tinjau pengajuan mitra, periksa dokumen, dan lakukan persetujuan atau penolakan." badge="Verifikasi" />
      {tukangRequestsError ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-body-sm text-error">{tukangRequestsError}</div>
      ) : null}
      {tukangRequestsLoading ? (
        <div className="rounded-xl border border-outline-variant bg-surface-lowest p-8 text-center">
          <p className="text-body-sm text-on-surface-variant">Memuat permohonan tukang...</p>
        </div>
      ) : tukangRequests.length === 0 ? (
        <div className="rounded-xl border border-outline-variant bg-surface-lowest p-8 text-center">
          <p className="text-body-sm text-on-surface-variant">Tidak ada permohonan tukang yang menunggu persetujuan.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-lowest shadow-sm">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-outline-variant bg-surface text-label-sm uppercase tracking-wider text-on-surface-variant">
                <th className="p-3">ID</th><th className="p-3">Nama</th><th className="p-3">Email</th><th className="p-3">Telepon</th><th className="p-3">Tanggal Daftar</th><th className="p-3">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {tukangRequests.map((item) => (
                <tr key={item.id} className="hover:bg-surface/60">
                  <td className="p-3 text-body-sm font-semibold text-primary">{item.id.slice(0, 8)}</td>
                  <td className="p-3 text-body-sm text-on-surface">{item.full_name || item.email}</td>
                  <td className="p-3 text-body-sm text-on-surface-variant">{item.email}</td>
                  <td className="p-3 text-body-sm text-on-surface-variant">{item.phone ?? "-"}</td>
                  <td className="p-3 text-body-sm text-on-surface-variant">-</td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={tukangBusyId === item.id}
                        onClick={() => void approveTukang(item.id)}
                        className={`rounded-md px-3 py-1.5 text-label-sm font-semibold disabled:opacity-60 ${tukangBusyId === item.id ? "bg-surface-container text-on-surface-variant" : "bg-primary text-on-primary"}`}
                      >
                        Setujui
                      </button>
                      <button
                        type="button"
                        disabled={tukangBusyId === item.id}
                        onClick={() => {
                          if (window.confirm("Yakin ingin menolak permohonan tukang ini?")) {
                            void rejectTukang(item.id);
                          }
                        }}
                        className={`rounded-md border border-outline-variant px-3 py-1.5 text-label-sm font-semibold text-on-surface disabled:opacity-60 ${tukangBusyId === item.id ? "bg-surface-container text-on-surface-variant" : ""}`}
                      >
                        Tolak
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-label-sm text-on-surface-variant">Persetujuan dicatat secara permanen di database dan diterapkan pada semua sesi.</p>
    </div>
  );

  const renderPesanan = () => (
    <div className="space-y-6 p-6">
      <PageHeader title="Data Pesanan" subtitle="Pantau seluruh pesanan, status transaksi, dan master kategori/tarif layanan." badge="Manajemen Pesanan" />
      <TabBar tabs={[{ id: "daftar", label: "Daftar Semua Pesanan" }, { id: "kategori", label: "Master Kategori & Struktur Tarif" }]} active={pesananTab} onChange={setPesananTab} />
      {pesananTab === "daftar" ? (
        <div className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-lowest shadow-sm">
          <table className="w-full border-collapse text-left">
            <thead><tr className="border-b border-outline-variant bg-surface text-label-sm uppercase tracking-wider text-on-surface-variant">
              <th className="p-3">ID Pesanan</th><th className="p-3">Pelanggan</th><th className="p-3">Tukang</th><th className="p-3">Kategori</th><th className="p-3">Dibuat</th><th className="p-3">Status Update</th><th className="p-3">Total</th><th className="p-3">Status</th><th className="p-3">Aksi</th>
            </tr></thead>
            <tbody className="divide-y divide-outline-variant">
              {orders.map((o) => (
                <tr key={o.id} className="hover:bg-surface/60">
                  <td className="p-3 text-body-sm font-semibold text-primary">{o.id}</td>
                  <td className="p-3 text-body-sm">{o.customerName}</td>
                  <td className="p-3 text-body-sm text-on-surface-variant">{o.tukangName ?? "Menunggu penugasan"}</td>
                  <td className="p-3 text-body-sm text-on-surface-variant">{o.categoryLabel}</td>
                  <td className="p-3 text-body-sm text-on-surface-variant">{formatOrderDate(o.createdAt)}</td>
                  <td className="p-3 text-body-sm text-on-surface-variant">{formatOrderDate(o.updatedAt)}</td>
                  <td className="p-3 text-body-sm font-medium">{formatRupiah(o.totalCost)}</td>
                  <td className="p-3"><StatusBadge status={ORDER_STATUS_LABEL[o.status]} /></td>
                  <td className="p-3"><button type="button" onClick={() => setSelectedOrder(o)} className="rounded border border-primary/30 px-3 py-1 text-label-sm font-semibold text-primary hover:bg-hijau-muda">Detail</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-lowest shadow-sm">
          <table className="w-full border-collapse text-left">
            <thead><tr className="border-b border-outline-variant bg-surface text-label-sm uppercase tracking-wider text-on-surface-variant"><th className="p-3">ID</th><th className="p-3">Kategori Layanan</th><th className="p-3">Tarif Dasar</th><th className="p-3">Komisi Platform</th><th className="p-3">Status</th></tr></thead>
            <tbody className="divide-y divide-outline-variant">{kategoriRows.map((k) => (<tr key={k.id} className="hover:bg-surface/60"><td className="p-3 text-body-sm font-semibold text-primary">{k.id}</td><td className="p-3 text-body-sm">{k.nama}</td><td className="p-3 text-body-sm text-on-surface-variant">{k.tarif}</td><td className="p-3 text-body-sm text-on-surface-variant">{k.komisi}</td><td className="p-3"><StatusBadge status={k.status} /></td></tr>))}</tbody>
          </table>
        </div>
      )}
      <Drawer open={!!selectedOrder} title="Detail Pesanan" onClose={() => setSelectedOrder(null)}>
        {selectedOrder ? <div className="space-y-3 text-body-sm"><p><span className="text-on-surface-variant">ID:</span> <b className="text-on-surface">{selectedOrder.id}</b></p><p><span className="text-on-surface-variant">Pelanggan:</span> <b className="text-on-surface">{selectedOrder.customerName}</b></p><p><span className="text-on-surface-variant">Tukang:</span> <b className="text-on-surface">{selectedOrder.tukangName ?? "Menunggu penugasan"}</b></p><p><span className="text-on-surface-variant">Kategori:</span> <b className="text-on-surface">{selectedOrder.categoryLabel}</b></p><p><span className="text-on-surface-variant">Deskripsi:</span> <b className="text-on-surface">{selectedOrder.description}</b></p><p><span className="text-on-surface-variant">Alamat:</span> <b className="text-on-surface">{selectedOrder.address}</b></p><p><span className="text-on-surface-variant">Jadwal:</span> <b className="text-on-surface">{formatOrderSchedule(selectedOrder.schedule)}</b></p><p><span className="text-on-surface-variant">Total:</span> <b className="text-on-surface">{formatRupiah(selectedOrder.totalCost)}</b></p><p><span className="text-on-surface-variant">Status:</span> <StatusBadge status={ORDER_STATUS_LABEL[selectedOrder.status]} /></p><p><span className="text-on-surface-variant">Diperbarui:</span> <b className="text-on-surface">{formatOrderDate(selectedOrder.updatedAt)}</b></p><p><span className="text-on-surface-variant">Pengajuan Serah Terima:</span> <b className="text-on-surface">{selectedOrder.handover?.submittedAt ? `${selectedOrder.handover.submittedByName} · ${formatOrderDate(selectedOrder.handover.submittedAt)}` : "Belum diajukan"}</b></p><p><span className="text-on-surface-variant">Konfirmasi Pelanggan:</span> <b className="text-on-surface">{selectedOrder.handover?.confirmedAt ? `${selectedOrder.handover.confirmedByName ?? selectedOrder.customerName} · ${formatOrderDate(selectedOrder.handover.confirmedAt)}` : "Belum dikonfirmasi"}</b></p><p><span className="text-on-surface-variant">Checklist:</span> <b className="text-on-surface">{selectedOrder.checklist ? `${selectedOrder.checklist.filter((item) => item.done).length}/${selectedOrder.checklist.length} selesai` : "Belum tersedia"}</b></p><p><span className="text-on-surface-variant">Nota Material:</span> <b className="text-on-surface">{selectedOrder.notas?.length ?? 0} item</b></p><div className="rounded-lg border border-outline-variant bg-surface p-3 text-on-surface-variant">Rincian biaya: {selectedOrder.costBreakdown.map((item) => `${item.label} (${formatRupiah(item.amount)})`).join(", ")}</div></div> : null}
      </Drawer>
    </div>
  );
  const renderLaporan = () => (
    <div className="space-y-6 p-6">
      <PageHeader title="Laporan" subtitle="Statistik pengguna, transaksi, dan pekerjaan berdasarkan periode terpilih." badge="Laporan & Analitik" />
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-label-md text-on-surface-variant">Periode:</label>
        <select value={periode} onChange={(e) => setPeriode(e.target.value)} className="rounded-md border border-outline-variant bg-surface-lowest px-3 py-2 text-body-sm text-on-surface">
          <option>7 Hari Terakhir</option><option>30 Hari Terakhir</option><option>90 Hari Terakhir</option><option>Tahun Ini</option>
        </select>
        <span className="text-label-sm text-on-surface-variant">Filter periode laporan.</span>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm"><p className="text-label-sm uppercase text-on-surface-variant">Statistik Pengguna</p><p className="mt-1 text-headline-lg text-on-surface">+124</p><p className="text-body-sm text-on-surface-variant">Pengguna baru ({periode.toLowerCase()})</p><div className="mt-3 h-2 rounded bg-surface-high"><div className="h-2 rounded bg-primary" style={{ width: "72%" }} /></div></div>
        <div className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm"><p className="text-label-sm uppercase text-on-surface-variant">Statistik Transaksi</p><p className="mt-1 text-headline-lg text-on-surface">Rp 48,2 jt</p><p className="text-body-sm text-on-surface-variant">Nilai transaksi ({periode.toLowerCase()})</p><div className="mt-3 h-2 rounded bg-surface-high"><div className="h-2 rounded bg-accent" style={{ width: "64%" }} /></div></div>
        <div className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm"><p className="text-label-sm uppercase text-on-surface-variant">Statistik Pekerjaan</p><p className="mt-1 text-headline-lg text-on-surface">312</p><p className="text-body-sm text-on-surface-variant">Pekerjaan selesai ({periode.toLowerCase()})</p><div className="mt-3 h-2 rounded bg-surface-high"><div className="h-2 rounded bg-primary" style={{ width: "81%" }} /></div></div>
      </div>
      <div className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm">
        <h2 className="mb-3 text-headline-sm text-on-surface">Ringkasan Laporan</h2>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left"><thead><tr className="border-b border-outline-variant bg-surface text-label-sm uppercase tracking-wider text-on-surface-variant"><th className="p-3">Indikator</th><th className="p-3">Nilai</th><th className="p-3">Perubahan</th><th className="p-3">Status</th></tr></thead>
            <tbody className="divide-y divide-outline-variant text-body-sm">
              <tr><td className="p-3">Pengguna aktif</td><td className="p-3">1.830</td><td className="p-3 text-primary">+6.2%</td><td className="p-3"><StatusBadge status="Berhasil" /></td></tr>
              <tr><td className="p-3">Pesanan selesai</td><td className="p-3">2.145</td><td className="p-3 text-primary">+4.1%</td><td className="p-3"><StatusBadge status="Berhasil" /></td></tr>
              <tr><td className="p-3">Pesanan dibatalkan</td><td className="p-3">38</td><td className="p-3 text-warning">+1.3%</td><td className="p-3"><StatusBadge status="Menunggu" /></td></tr>
              <tr><td className="p-3">Komplain terbuka</td><td className="p-3">1</td><td className="p-3 text-error">Perlu tindakan</td><td className="p-3"><StatusBadge status="Ditangguhkan" /></td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );

  const renderPengaturan = () => (
    <div className="space-y-6 p-6">
      <PageHeader title="Pengaturan Sistem" subtitle="Konfigurasi dasar platform. Akses ini tersedia melalui Topbar Admin." badge="Sistem" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm"><h2 className="mb-3 text-headline-sm text-on-surface">Pengaturan Umum</h2><div className="space-y-3 text-body-sm"><label className="flex items-center justify-between"><span>Mode notifikasi email</span><input type="checkbox" defaultChecked className="accent-primary" /></label><label className="flex items-center justify-between"><span>Verifikasi tukang manual</span><input type="checkbox" defaultChecked className="accent-primary" /></label><label className="flex items-center justify-between"><span>Maintenance mode</span><input type="checkbox" className="accent-primary" /></label></div></div>
        <div className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm"><h2 className="mb-3 text-headline-sm text-on-surface">Biaya & SLA</h2><div className="space-y-3 text-body-sm"><div className="flex justify-between border-b border-outline-variant pb-2"><span className="text-on-surface-variant">Komisi default</span><span className="font-semibold">10%</span></div><div className="flex justify-between border-b border-outline-variant pb-2"><span className="text-on-surface-variant">SLA respon tukang</span><span className="font-semibold">15 menit</span></div><div className="flex justify-between"><span className="text-on-surface-variant">Batas penarikan minimum</span><span className="font-semibold">Rp 50.000</span></div></div><button type="button" onClick={() => alert("Pengaturan disimpan .")} className="mt-4 rounded bg-primary px-4 py-2 text-label-sm font-semibold text-on-primary">Simpan Pengaturan</button></div>
      </div>
      <p className="text-label-sm text-on-surface-variant">Pengaturan Sistem bukan menu sidebar; diakses dari ikon gear Topbar Admin.</p>
    </div>
  );

  const content = { dashboard: renderDashboard, pengguna: renderPengguna, verifikasi: renderVerifikasi, pesanan: renderPesanan, laporan: renderLaporan, pengaturan: renderPengaturan }[view];

  return (
    <DashboardShell
      sections={SECTIONS}
      activeId={view === "pengaturan" ? "dashboard" : view}
      user={{ name: user?.name ?? "Admin", id: user ? `ID: ${user.id.slice(0, 8)}` : "ID: -", icon: "admin_panel_settings" }}
      onNavigate={onNavigate}
      onSettingsClick={() => onNavigate("/admin-pengaturan")}
      settingsActive={view === "pengaturan"}
    >
      {content()}
    </DashboardShell>
  );
}
