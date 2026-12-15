"use client";

import { useEffect, useState } from "react";
import type { AppRoute } from "./navigation";
import { DashboardShell, type NavSection } from "./components/shell";
import {
  ORDER_STATUS_LABEL,
  fetchPaymentReports,
  formatOrderDate,
  formatOrderSchedule,
  formatRupiah,
  reviewTransferPayment,
  useOrders,
  type PaymentReport,
  type ServiceOrder,
} from "./order-store";
import { updateWithdrawalStatus, useWithdrawals, type WithdrawalStatus } from "./wallet-store";
import type { AuthSession } from "./auth";
import { createClient } from "@/lib/supabase/client";
import { formatPercent, parsePercentInput, parseRupiahInteger, toPercentInput, toRupiahInput } from "@/lib/rupiah";
import {
  AdminAuditPanel,
  AdminDepositPanel,
  AdminFinanceReport,
  AdminMembershipPanel,
} from "./admin-finance";
import {
  adminSetUserActive,
  fetchActivityLogs,
  fetchDepositTopups,
  fetchFinanceTransactions,
  fetchMembershipPayments,
  fetchMemberships,
  fetchWalletTransactions,
  formatDateTime,
  isMembershipActive,
  type AdminActivityLog,
  type DepositTopup,
  type FinanceTransaction,
  type Membership,
  type MembershipPayment,
  type WalletTransaction,
} from "./finance-store";

type AdminView =
  | "dashboard"
  | "pengguna"
  | "verifikasi"
  | "pesanan"
  | "membership"
  | "deposit"
  | "laporan"
  | "audit"
  | "pengaturan";

const SECTIONS: NavSection[] = [
  {
    title: "Menu Admin",
    items: [
      { id: "dashboard", path: "/admin", label: "Dashboard", icon: "dashboard" },
      { id: "pengguna", path: "/admin-pengguna", label: "Data Pengguna", icon: "group" },
      { id: "verifikasi", path: "/admin-verifikasi", label: "Verifikasi Tukang", icon: "verified_user" },
      { id: "pesanan", path: "/admin-pesanan", label: "Data Pesanan", icon: "assignment" },
      { id: "membership", path: "/admin-membership", label: "Membership", icon: "workspace_premium" },
      { id: "deposit", path: "/admin-deposit", label: "Deposit", icon: "account_balance_wallet" },
      { id: "laporan", path: "/admin-laporan", label: "Laporan Keuangan", icon: "summarize" },
      { id: "audit", path: "/admin-audit", label: "Audit Aktivitas", icon: "policy" },
    ],
  },
];

const ADMIN_OPEN_REPORTS_KEY = "tukang-o:admin-open-payment-reports";

type ProfileRow = {
  id: string;
  email: string;
  full_name: string;
  role: string;
  phone?: string | null;
  approval_status?: string;
  is_active?: boolean;
  created_at?: string;
};

type CategoryRow = {
  id: number;
  name: string;
  label: string;
  price_multiple?: number | null;
  commission_rate?: number | null;
  is_active?: boolean;
};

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

function reportStatusLabel(status: PaymentReport["status"]): string {
  if (status === "PENDING") return "Menunggu";
  if (status === "NEEDS_CLARIFICATION") return "Ditinjau";
  if (status === "APPROVED") return "Disetujui";
  return "Ditolak";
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
      <div className="text-label-sm text-on-surface-variant">Data langsung dari Supabase</div>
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
  const [pesananTab, setPesananTab] = useState<"daftar" | "kategori" | "laporan">(() => {
    if (typeof window === "undefined") return "daftar";
    try {
      if (window.sessionStorage.getItem(ADMIN_OPEN_REPORTS_KEY) === "1") {
        window.sessionStorage.removeItem(ADMIN_OPEN_REPORTS_KEY);
        return "laporan";
      }
    } catch {
      return "daftar";
    }
    return "daftar";
  });
  const [paymentReports, setPaymentReports] = useState<PaymentReport[]>([]);
  const [reportsError, setReportsError] = useState("");
  const [reportNotice, setReportNotice] = useState("");
  const [reportBusyId, setReportBusyId] = useState("");
  const [reportVersion, setReportVersion] = useState(0);
  const [reportStatusFilter, setReportStatusFilter] = useState<PaymentReport["status"] | "SEMUA">("SEMUA");
  const [selectedReport, setSelectedReport] = useState<PaymentReport | null>(null);

  useEffect(() => {
    let active = true;
    fetchPaymentReports()
      .then((items) => {
        if (!active) return;
        setPaymentReports(items);
        setReportsError("");
      })
      .catch((error: unknown) => {
        if (!active) return;
        setReportsError(error instanceof Error ? error.message : "Gagal memuat laporan pembayaran.");
      });
    return () => {
      active = false;
    };
  }, [reportVersion]);

  useEffect(() => {
    const refreshReports = () => setReportVersion((value) => value + 1);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") refreshReports();
    }, 30000);
    window.addEventListener("focus", refreshReports);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refreshReports);
    };
  }, []);

  const openPaymentReports = () => {
    try {
      window.sessionStorage.setItem(ADMIN_OPEN_REPORTS_KEY, "1");
    } catch {
      setReportVersion((value) => value + 1);
    }
    onNavigate("/admin-pesanan");
  };

  const reviewReport = async (report: PaymentReport, decision: "APPROVE" | "REJECT" | "CLARIFY") => {
    if (reportBusyId) return;
    let reason = "";
    if (decision === "APPROVE") {
      if (
        !window.confirm(
          `Setujui transfer pesanan ${report.orderId} sebesar ${formatRupiah(report.amount)}? Pesanan diselesaikan satu kali, biaya layanan Rp2.000 dipotong dari deposit, dan pendapatan jasa dikreditkan ke saldo tukang.`,
        )
      ) {
        return;
      }
    } else {
      const input = window.prompt(
        decision === "REJECT" ? "Alasan penolakan laporan (wajib):" : "Keterangan klarifikasi yang diminta (wajib):",
      );
      if (!input || !input.trim()) return;
      reason = input.trim();
    }
    setReportBusyId(report.id);
    setReportsError("");
    setReportNotice("");
    const result = await reviewTransferPayment(report.id, decision, reason || undefined);
    setReportBusyId("");
    if (!result.ok) {
      setReportsError(result.reason);
      return;
    }
    setReportNotice(
      decision === "APPROVE"
        ? "Transfer disetujui, pesanan selesai, dan saldo pendapatan tukang diperbarui."
        : decision === "REJECT"
          ? "Laporan transfer ditolak."
          : "Admin meminta klarifikasi tambahan.",
    );
    setSelectedReport(null);
    setReportVersion((value) => value + 1);
    await loadFinanceOverview();
  };
  const [selectedUser, setSelectedUser] = useState<Record<string, unknown> | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<ServiceOrder | null>(null);
  const [userSearch, setUserSearch] = useState("");
  const [orderSearch, setOrderSearch] = useState("");
  const [orderStatusFilter, setOrderStatusFilter] = useState("SEMUA");
  const [categoryForm, setCategoryForm] = useState({
    id: null as number | null,
    name: "",
    label: "",
    price_multiple: "",
    commission_rate: "10",
    is_active: true,
  });
  const [categoryError, setCategoryError] = useState("");
  const [categorySuccess, setCategorySuccess] = useState("");
  const [categoryBusy, setCategoryBusy] = useState(false);
  const { orders } = useOrders();
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const withdrawals = useWithdrawals();
  const [withdrawActionError, setWithdrawActionError] = useState("");
  const [withdrawActionSuccess, setWithdrawActionSuccess] = useState("");
  const [withdrawBusyId, setWithdrawBusyId] = useState<string | null>(null);
  // State untuk pengelolaan persetujuan TUKANG
  const [tukangRequests, setTukangRequests] = useState<ProfileRow[]>([]);
  const [tukangRequestsLoading, setTukangRequestsLoading] = useState(false);
  const [tukangRequestsError, setTukangRequestsError] = useState("");
  const [tukangBusyId, setTukangBusyId] = useState<string | null>(null);
  // Data keuangan untuk dashboard & statistik.
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [membershipPayments, setMembershipPayments] = useState<MembershipPayment[]>([]);
  const [financeTransactions, setFinanceTransactions] = useState<FinanceTransaction[]>([]);
  const [walletTransactions, setWalletTransactions] = useState<WalletTransaction[]>([]);
  const [depositTopups, setDepositTopups] = useState<DepositTopup[]>([]);
  const [activityLogs, setActivityLogs] = useState<AdminActivityLog[]>([]);
  const [userActionError, setUserActionError] = useState("");
  const [userActionSuccess, setUserActionSuccess] = useState("");
  const [userBusyId, setUserBusyId] = useState<string | null>(null);

  const loadProfiles = async () => {
    const supabase = createClient();
    const { data } = await supabase
      .from("profiles")
      .select("id, email, full_name, role, phone, approval_status, is_active, created_at")
      .order("created_at", { ascending: true });
    if (Array.isArray(data)) setProfiles(data as ProfileRow[]);
  };

  const loadCategories = async () => {
    const supabase = createClient();
    const { data } = await supabase
      .from("categories")
      .select("id, name, label, price_multiple, commission_rate, is_active")
      .order("id", { ascending: true });
    if (Array.isArray(data)) setCategories(data as CategoryRow[]);
  };

  const loadFinanceOverview = async () => {
    try {
      const [m, p, f, t, logs, ledger] = await Promise.all([
        fetchMemberships(),
        fetchMembershipPayments(),
        fetchFinanceTransactions(),
        fetchDepositTopups(),
        fetchActivityLogs(8),
        fetchWalletTransactions(1000),
      ]);
      setMemberships(m);
      setMembershipPayments(p);
      setFinanceTransactions(f);
      setDepositTopups(t);
      setActivityLogs(logs);
      setWalletTransactions(ledger);
    } catch {
      // Statistik finansial tetap menampilkan nilai yang sudah dimuat.
    }
  };

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.all([loadProfiles(), loadCategories()]);
      if (cancelled) return;
      await loadFinanceOverview();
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
      setProfiles((prev) =>
        prev.map((p) => (p.id === id ? { ...p, approval_status: "approved" } : p)),
      );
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
      setProfiles((prev) =>
        prev.map((p) => (p.id === id ? { ...p, approval_status: "rejected" } : p)),
      );
    } catch (err: unknown) {
      setTukangRequestsError(err instanceof Error ? err.message : "Gagal menolak permohonan.");
    } finally {
      setTukangBusyId(null);
    }
  };

  const accountStatus = (p: ProfileRow) => {
    if (p.is_active === false) return "Nonaktif";
    if (String(p.role ?? "").toLowerCase() === "tukang" && p.approval_status && p.approval_status !== "approved") {
      return p.approval_status === "pending" ? "Pending" : "Ditolak";
    }
    return "Aktif";
  };

  const pelangganRows = profiles
    .filter((p) => String(p.role ?? "").toUpperCase() === "CLIENT")
    .map((p) => ({
      id: p.id.slice(0, 8),
      rawId: p.id,
      nama: p.full_name || p.email,
      email: p.email,
      telepon: p.phone || "-",
      pesanan: orders.filter((o) => o.customerId === p.id).length,
      status: accountStatus(p),
      isActive: p.is_active !== false,
      role: p.role,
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
        rawId: p.id,
        nama: p.full_name || p.email,
        keahlian: categoryLabels.slice(0, 2).join(", ") || "-",
        rating: avg,
        pekerjaan: done.length,
        status: accountStatus(p),
        isActive: p.is_active !== false,
        role: p.role,
      };
    });

  const setAccountActive = async (rawId: string, active: boolean) => {
    if (userBusyId) return;
    setUserActionError("");
    setUserActionSuccess("");
    setUserBusyId(rawId);
    const result = await adminSetUserActive(rawId, active);
    setUserBusyId(null);
    if (!result.ok) {
      setUserActionError(result.reason);
      return;
    }
    setUserActionSuccess(active ? "Akun diaktifkan kembali." : "Akun dinonaktifkan.");
    setProfiles((prev) => prev.map((p) => (p.id === rawId ? { ...p, is_active: active } : p)));
  };

  const pendingWithdrawals = withdrawals.filter((item) => item.status === "MENUNGGU");
  const isReportOpen = (report: PaymentReport) =>
    report.status === "PENDING" || report.status === "NEEDS_CLARIFICATION";
  const pendingPaymentReports = paymentReports.filter(isReportOpen).length;
  const orderById = new Map(orders.map((order) => [order.id, order] as const));
  const visiblePaymentReports = paymentReports
    .filter((report) => reportStatusFilter === "SEMUA" || report.status === reportStatusFilter)
    .sort(
      (left, right) =>
        (isReportOpen(right) ? 1 : 0) - (isReportOpen(left) ? 1 : 0) ||
        right.createdAt.localeCompare(left.createdAt),
    );
  const tukangNameById = Object.fromEntries(mitraRows.map((m) => [m.rawId, m.nama] as const));
  const tukangVerified = profiles.filter(
    (p) => String(p.role ?? "").toLowerCase() === "tukang" && p.approval_status === "approved",
  ).length;
  const membershipActive = memberships.filter((item) => isMembershipActive(item)).length;
  const membershipExpired = memberships.filter((item) => !isMembershipActive(item) && item.expiresAt).length;
  const ordersProcessing = orders.filter(
    (o) => o.status === "DITERIMA" || o.status === "DALAM_PENGERJAAN" || o.status === "MENUNGGU_SERAH_TERIMA",
  ).length;
  const ordersCompleted = orders.filter((o) => o.status === "SELESAI").length;
  const membershipRevenue = membershipPayments
    .filter((p) => p.status === "APPROVED")
    .reduce((sum, p) => sum + p.amount, 0);
  const customerServiceRevenue = financeTransactions
    .filter((f) => f.paymentStatus === "PAID" && f.paymentMethod === "TRANSFER")
    .reduce((sum, f) => sum + f.platformFee, 0);
  const depositServiceRevenue = walletTransactions
    .filter((t) => t.transactionType === "SERVICE_FEE")
    .reduce((sum, t) => sum + Math.abs(t.amount), 0);
  const platformRevenue = membershipRevenue + customerServiceRevenue + depositServiceRevenue;
  const pendingMembershipPayments = membershipPayments.filter((p) => p.status === "PENDING").length;
  const pendingTopups = depositTopups.filter((t) => t.status === "PENDING").length;
  const pendingOrders = orders.filter((o) => o.status === "MENUNGGU_TUKANG").length;
  const stats = [
    { label: "Total Pengguna", icon: "group", value: String(profiles.length), note: `${pelangganRows.length} pelanggan • ${mitraRows.length} tukang`, accent: "bg-hijau-muda text-primary" },
    { label: "Total Pelanggan", icon: "person", value: String(pelangganRows.length), note: "Akun role CLIENT", accent: "bg-hijau-muda text-primary" },
    { label: "Total Tukang", icon: "handyman", value: String(mitraRows.length), note: "Akun role TUKANG", accent: "bg-hijau-muda text-primary" },
    { label: "Tukang Terverifikasi", icon: "verified_user", value: String(tukangVerified), note: "Approval disetujui", accent: "bg-hijau-muda text-primary" },
    { label: "Membership Aktif", icon: "workspace_premium", value: String(membershipActive), note: `${membershipExpired} kedaluwarsa`, accent: "bg-hijau-muda text-primary" },
    { label: "Total Pesanan", icon: "assignment", value: String(orders.length), note: `${ordersProcessing} diproses • ${ordersCompleted} selesai`, accent: "bg-kuning-lembut text-on-surface" },
    { label: "Total Transaksi", icon: "receipt_long", value: String(financeTransactions.length), note: "Tagihan tercatat", accent: "bg-kuning-lembut text-on-surface" },
    { label: "Pendapatan Platform", icon: "payments", value: formatRupiah(platformRevenue), note: "Membership + fee pelanggan + fee deposit", accent: "bg-hijau-muda text-primary" },
    {
      label: "Perlu Perhatian",
      icon: "warning",
      value: String(pendingOrders + pendingWithdrawals.length + pendingMembershipPayments + pendingTopups + pendingPaymentReports),
      note: `${pendingOrders} order, ${pendingPaymentReports} laporan transfer, ${pendingMembershipPayments} membership, ${pendingTopups} top-up, ${pendingWithdrawals.length} penarikan`,
      accent: "bg-kuning-lembut text-warning",
    },
  ];

  const orderQuery = orderSearch.trim().toLowerCase();
  const filteredOrders = orders.filter((order) => {
    if (orderStatusFilter !== "SEMUA" && order.status !== orderStatusFilter) return false;
    if (!orderQuery) return true;
    return `${order.id} ${order.customerName} ${order.tukangName ?? ""} ${order.categoryLabel}`
      .toLowerCase()
      .includes(orderQuery);
  });

  const changeWithdrawalStatus = async (id: string, status: "DISETUJUI" | "DITOLAK") => {
    if (withdrawBusyId) return;
    let reason = "";
    if (status === "DITOLAK") {
      const input = window.prompt("Alasan penolakan penarikan (wajib):");
      if (!input || !input.trim()) return;
      reason = input.trim();
    }
    setWithdrawActionError("");
    setWithdrawActionSuccess("");
    setWithdrawBusyId(id);
    const result = await updateWithdrawalStatus(id, status, reason || undefined);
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
    await loadFinanceOverview();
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

  const resetCategoryForm = () =>
    setCategoryForm({ id: null, name: "", label: "", price_multiple: "", commission_rate: "10", is_active: true });

  const saveCategory = async (event: React.FormEvent) => {
    event.preventDefault();
    if (categoryBusy) return;
    setCategoryError("");
    setCategorySuccess("");
    const name = categoryForm.name.trim().toLowerCase().replace(/\s+/g, "_");
    const label = categoryForm.label.trim();
    const price = parseRupiahInteger(categoryForm.price_multiple);
    const commissionPercent = parsePercentInput(categoryForm.commission_rate);
    if (!name || !label) {
      setCategoryError("Nama dan label kategori wajib diisi.");
      return;
    }
    if (price === null) {
      setCategoryError("Tarif dasar harus berupa angka Rupiah bulat, contoh 50000.");
      return;
    }
    if (commissionPercent === null || commissionPercent < 0 || commissionPercent > 100) {
      setCategoryError("Komisi harus berupa angka persen antara 0 dan 100.");
      return;
    }
    setCategoryBusy(true);
    const supabase = createClient();
    const payload = {
      name,
      label,
      price_multiple: price,
      commission_rate: Number((commissionPercent / 100).toFixed(4)),
      is_active: categoryForm.is_active,
    };
    const result =
      categoryForm.id === null
        ? await supabase.from("categories").insert(payload)
        : await supabase.from("categories").update(payload).eq("id", categoryForm.id);
    setCategoryBusy(false);
    if (result.error) {
      setCategoryError(result.error.message);
      return;
    }
    setCategorySuccess(categoryForm.id === null ? "Kategori ditambahkan." : "Kategori diperbarui.");
    resetCategoryForm();
    await loadCategories();
  };

  const toggleCategoryActive = async (category: CategoryRow) => {
    if (categoryBusy) return;
    setCategoryError("");
    setCategorySuccess("");
    setCategoryBusy(true);
    const supabase = createClient();
    const { error } = await supabase
      .from("categories")
      .update({ is_active: category.is_active === false })
      .eq("id", category.id);
    setCategoryBusy(false);
    if (error) {
      setCategoryError(error.message);
      return;
    }
    setCategorySuccess("Status kategori diperbarui.");
    await loadCategories();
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
      <div className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-headline-sm text-on-surface">Rincian Pendapatan Platform</h2>
            <p className="text-body-sm text-on-surface-variant">Tiga sumber terpisah; biaya layanan pelanggan hanya dihitung dari transaksi transfer yang sudah PAID.</p>
          </div>
          <p className="text-headline-sm font-bold text-primary">{formatRupiah(platformRevenue)}</p>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="rounded-lg border border-outline-variant bg-surface px-3 py-2">
            <p className="text-label-sm uppercase tracking-wider text-on-surface-variant">Membership</p>
            <p className="mt-1 font-semibold text-on-surface">{formatRupiah(membershipRevenue)}</p>
            <p className="text-label-sm text-on-surface-variant">Pembayaran disetujui</p>
          </div>
          <div className="rounded-lg border border-outline-variant bg-surface px-3 py-2">
            <p className="text-label-sm uppercase tracking-wider text-on-surface-variant">Fee Layanan Pelanggan</p>
            <p className="mt-1 font-semibold text-on-surface">{formatRupiah(customerServiceRevenue)}</p>
            <p className="text-label-sm text-on-surface-variant">Hanya transaksi transfer PAID</p>
          </div>
          <div className="rounded-lg border border-outline-variant bg-surface px-3 py-2">
            <p className="text-label-sm uppercase tracking-wider text-on-surface-variant">Fee Deposit Tukang</p>
            <p className="mt-1 font-semibold text-on-surface">{formatRupiah(depositServiceRevenue)}</p>
            <p className="text-label-sm text-on-surface-variant">Dari ledger SERVICE_FEE</p>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2 rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between"><h2 className="text-headline-sm text-on-surface">Aktivitas Terbaru</h2><span className="text-label-sm text-on-surface-variant">Dari audit log</span></div>
          <div className="space-y-2">
            {activityLogs.length === 0 ? (
              <p className="rounded-lg border border-dashed border-outline-variant bg-surface px-3 py-4 text-body-sm text-on-surface-variant">
                Belum ada aktivitas admin tercatat.
              </p>
            ) : activityLogs.map((log) => (
              <div key={log.id} className="flex items-start gap-3 rounded-lg border border-outline-variant bg-surface px-3 py-2">
                <span className="mt-0.5 material-symbols-outlined text-[18px] text-primary">history</span>
                <div>
                  <p className="text-body-sm text-on-surface">{log.description ?? log.action}</p>
                  <p className="text-label-sm text-on-surface-variant">{formatDateTime(log.createdAt)}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm">
          <h2 className="mb-3 text-headline-sm text-on-surface">Perlu Perhatian</h2>
          <div className="space-y-3">
            <div className={`rounded-lg border p-3 ${pendingPaymentReports > 0 ? "border-accent/30 bg-kuning-lembut" : "border-outline-variant bg-surface"}`}>
              <p className="text-label-md font-semibold text-on-surface">{pendingPaymentReports} laporan transfer menunggu verifikasi</p>
              <p className="text-body-sm text-on-surface-variant">Verifikasi transfer oleh admin diperlukan sebelum pesanan diselesaikan dan saldo tukang dikreditkan.</p>
              {pendingPaymentReports > 0 ? (
                <button type="button" onClick={openPaymentReports} className="mt-2 rounded bg-primary px-3 py-1.5 text-label-sm font-semibold text-on-primary">Tinjau Laporan</button>
              ) : null}
            </div>
            <div className="rounded-lg border border-accent/30 bg-kuning-lembut p-3"><p className="text-label-md font-semibold text-on-surface">{tukangRequests.length} verifikasi tukang pending</p><p className="text-body-sm text-on-surface-variant">Butuh tinjauan dokumen dan portofolio.</p><button type="button" onClick={() => onNavigate("/admin-verifikasi")} className="mt-2 rounded bg-primary px-3 py-1.5 text-label-sm font-semibold text-on-primary">Tinjau Sekarang</button></div>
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
    type PelangganRow = typeof pelangganRows[number];
    type MitraRow = typeof mitraRows[number];
    const query = userSearch.trim().toLowerCase();
    const baseRows = userTab === "pelanggan" ? pelangganRows : mitraRows;
    const rows = baseRows.filter((r) => {
      if (!query) return true;
      const haystack =
        userTab === "pelanggan"
          ? `${r.nama} ${(r as PelangganRow).email} ${(r as PelangganRow).telepon}`
          : `${r.nama} ${(r as MitraRow).keahlian}`;
      return haystack.toLowerCase().includes(query);
    });
    return (
      <div className="space-y-6 p-6">
        <PageHeader title="Data Pengguna" subtitle="Kelola data pelanggan dan mitra tukang, status akun, dan detail pengguna." badge="Manajemen Pengguna" />
        <TabBar tabs={[{ id: "pelanggan", label: "Data Pelanggan" }, { id: "mitra", label: "Data Mitra Tukang" }]} active={userTab} onChange={setUserTab} />
        {userActionError ? <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-body-sm text-error">{userActionError}</div> : null}
        {userActionSuccess ? <div role="status" className="rounded-md border border-primary/20 bg-hijau-muda px-3 py-2 text-body-sm text-primary">{userActionSuccess}</div> : null}
        <div className="flex flex-wrap items-center gap-2">
          <input value={userSearch} onChange={(e) => setUserSearch(e.target.value)} placeholder="Cari nama, email, telepon..." className="w-full max-w-sm rounded-md border border-outline-variant bg-surface-lowest px-3 py-2 text-body-sm" />
          <span className="text-label-sm text-on-surface-variant">{rows.length} pengguna ditampilkan</span>
        </div>
        <div className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-lowest shadow-sm">
          <table className="w-full border-collapse text-left">
            <thead><tr className="border-b border-outline-variant bg-surface text-label-sm uppercase tracking-wider text-on-surface-variant">
              <th className="p-3">ID</th><th className="p-3">Nama</th><th className="p-3">{userTab === "pelanggan" ? "Email" : "Keahlian"}</th><th className="p-3">{userTab === "pelanggan" ? "Telepon" : "Rating"}</th><th className="p-3">{userTab === "pelanggan" ? "Pesanan" : "Pekerjaan"}</th><th className="p-3">Status</th><th className="p-3">Aksi</th>
            </tr></thead>
            <tbody className="divide-y divide-outline-variant">
              {rows.length === 0 ? (
                <tr><td colSpan={7} className="p-4 text-body-sm text-on-surface-variant">Belum ada data pengguna.</td></tr>
              ) : rows.map((r) => (
                <tr key={r.rawId} className="hover:bg-surface/60">
                  <td className="p-3 text-body-sm font-semibold text-primary">{r.id}</td>
                  <td className="p-3 text-body-sm text-on-surface">{r.nama}</td>
                  <td className="p-3 text-body-sm text-on-surface-variant">{userTab === "pelanggan" ? (r as PelangganRow).email : (r as MitraRow).keahlian}</td>
                  <td className="p-3 text-body-sm text-on-surface-variant">{userTab === "pelanggan" ? (r as PelangganRow).telepon : (r as MitraRow).rating}</td>
                  <td className="p-3 text-body-sm text-on-surface-variant">{userTab === "pelanggan" ? (r as PelangganRow).pesanan : (r as MitraRow).pekerjaan}</td>
                  <td className="p-3"><StatusBadge status={r.status} /></td>
                  <td className="p-3">
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => setSelectedUser({ ...r, tipe: userTab })} className="rounded border border-primary/30 px-3 py-1 text-label-sm font-semibold text-primary hover:bg-hijau-muda">Detail</button>
                      <button type="button" disabled={userBusyId === r.rawId} onClick={() => void setAccountActive(r.rawId, !r.isActive)} className={`rounded border px-3 py-1 text-label-sm font-semibold disabled:opacity-60 ${r.isActive ? "border-red-200 text-error hover:bg-red-50" : "border-primary/30 text-primary hover:bg-hijau-muda"}`}>
                        {userBusyId === r.rawId ? "Memproses..." : r.isActive ? "Nonaktifkan" : "Aktifkan"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Drawer open={!!selectedUser} title="Detail Pengguna" onClose={() => setSelectedUser(null)}>
          {selectedUser ? <div className="space-y-3 text-body-sm"><p><span className="text-on-surface-variant">Tipe:</span> <b className="text-on-surface capitalize">{String(selectedUser.tipe)}</b></p><p><span className="text-on-surface-variant">ID:</span> <b className="break-all text-on-surface">{String(selectedUser.rawId ?? selectedUser.id)}</b></p><p><span className="text-on-surface-variant">Nama:</span> <b className="text-on-surface">{String(selectedUser.nama)}</b></p><p><span className="text-on-surface-variant">Status:</span> <StatusBadge status={String(selectedUser.status)} /></p><p className="text-on-surface-variant">Nonaktifkan akun menggunakan tombol pada tabel. Tindakan ini tercatat pada audit aktivitas.</p></div> : null}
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
      <TabBar tabs={[{ id: "daftar", label: "Daftar Semua Pesanan" }, { id: "laporan", label: `Laporan Pembayaran Pelanggan${pendingPaymentReports > 0 ? ` (${pendingPaymentReports})` : ""}` }, { id: "kategori", label: "Master Kategori & Struktur Tarif" }]} active={pesananTab} onChange={(tab) => { setPesananTab(tab); if (tab === "laporan") setReportVersion((value) => value + 1); }} />
      {pesananTab === "daftar" ? (
        <div className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-lowest shadow-sm">
          <div className="flex flex-wrap items-center gap-2 border-b border-outline-variant bg-surface/60 p-3">
            <input value={orderSearch} onChange={(e) => setOrderSearch(e.target.value)} placeholder="Cari ID, pelanggan, tukang, kategori..." className="w-full max-w-sm rounded-md border border-outline-variant bg-surface-lowest px-3 py-2 text-body-sm" />
            <select value={orderStatusFilter} onChange={(e) => setOrderStatusFilter(e.target.value)} className="rounded-md border border-outline-variant bg-surface-lowest px-3 py-2 text-body-sm">
              <option value="SEMUA">Semua Status</option>
              <option value="MENUNGGU_TUKANG">Menunggu Tukang</option>
              <option value="DITERIMA">Diterima</option>
              <option value="DALAM_PENGERJAAN">Dalam Pengerjaan</option>
              <option value="MENUNGGU_SERAH_TERIMA">Menunggu Serah Terima</option>
              <option value="SELESAI">Selesai</option>
              <option value="DIBATALKAN">Dibatalkan</option>
            </select>
            <span className="text-label-sm text-on-surface-variant">{filteredOrders.length} dari {orders.length} pesanan</span>
          </div>
          <table className="w-full border-collapse text-left">
            <thead><tr className="border-b border-outline-variant bg-surface text-label-sm uppercase tracking-wider text-on-surface-variant">
              <th className="p-3">ID Pesanan</th><th className="p-3">Pelanggan</th><th className="p-3">Tukang</th><th className="p-3">Kategori</th><th className="p-3">Dibuat</th><th className="p-3">Status</th><th className="p-3 text-right">Harga Jasa</th><th className="p-3 text-right">Biaya Layanan</th><th className="p-3 text-right">Total Tagihan</th><th className="p-3">Status Bayar</th><th className="p-3">Aksi</th>
            </tr></thead>
            <tbody className="divide-y divide-outline-variant">
              {filteredOrders.length === 0 ? (
                <tr><td colSpan={11} className="p-4 text-body-sm text-on-surface-variant">Tidak ada pesanan yang cocok.</td></tr>
              ) : filteredOrders.map((o) => {
                const bill = o.bill;
                return (
                  <tr key={o.id} className="hover:bg-surface/60">
                    <td className="p-3 text-body-sm font-semibold text-primary">{o.id}</td>
                    <td className="p-3 text-body-sm">{o.customerName}</td>
                    <td className="p-3 text-body-sm text-on-surface-variant">{o.tukangName ?? "Menunggu penugasan"}</td>
                    <td className="p-3 text-body-sm text-on-surface-variant">{o.categoryLabel}</td>
                    <td className="p-3 text-body-sm text-on-surface-variant">{formatOrderDate(o.createdAt)}</td>
                    <td className="p-3"><StatusBadge status={ORDER_STATUS_LABEL[o.status]} /></td>
                    <td className="p-3 text-right text-body-sm">{bill ? formatRupiah(bill.serviceAmount) : "-"}</td>
                    <td className="p-3 text-right text-body-sm">{bill ? formatRupiah(bill.platformFee) : "-"}</td>
                    <td className="p-3 text-right text-body-sm font-semibold">{bill ? formatRupiah(bill.totalAmount) : "-"}</td>
                    <td className="p-3">
                      {bill ? <StatusBadge status={bill.paymentStatus === "PAID" ? "Lunas" : bill.paymentStatus === "CASH_CONFIRMED" ? "Tunai historis" : bill.paymentMethod === "TRANSFER" ? "Menunggu transfer" : "Pending"} /> : <span className="text-label-sm text-on-surface-variant">Belum ditagih</span>}
                    </td>
                    <td className="p-3"><button type="button" onClick={() => setSelectedOrder(o)} className="rounded border border-primary/30 px-3 py-1 text-label-sm font-semibold text-primary hover:bg-hijau-muda">Detail</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : pesananTab === "laporan" ? (
        <div className="space-y-3">
          {reportsError ? <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-body-sm text-error">{reportsError}</div> : null}
          {reportNotice ? <div role="status" className="rounded-md border border-primary/20 bg-hijau-muda px-3 py-2 text-body-sm text-primary">{reportNotice}</div> : null}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <select value={reportStatusFilter} onChange={(event) => setReportStatusFilter(event.target.value as PaymentReport["status"] | "SEMUA")} className="rounded-md border border-outline-variant bg-surface-lowest px-3 py-2 text-body-sm">
                <option value="SEMUA">Semua Status</option>
                <option value="PENDING">Menunggu Verifikasi</option>
                <option value="NEEDS_CLARIFICATION">Menunggu Klarifikasi</option>
                <option value="APPROVED">Disetujui</option>
                <option value="REJECTED">Ditolak</option>
              </select>
              <span className="text-label-sm text-on-surface-variant">{visiblePaymentReports.length} dari {paymentReports.length} laporan • {pendingPaymentReports} menunggu</span>
            </div>
            <button type="button" onClick={() => setReportVersion((value) => value + 1)} className="rounded-md border border-outline-variant bg-surface-lowest px-3 py-2 text-label-sm font-semibold text-on-surface hover:bg-surface">Muat Ulang</button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-lowest shadow-sm">
            <table className="w-full border-collapse text-left">
              <thead><tr className="border-b border-outline-variant bg-surface text-label-sm uppercase tracking-wider text-on-surface-variant">
                <th className="p-3">Dibuat</th><th className="p-3">ID Pesanan</th><th className="p-3">Pelanggan</th><th className="p-3">Tukang</th><th className="p-3 text-right">Tagihan</th><th className="p-3 text-right">Nominal Transfer</th><th className="p-3">Metode</th><th className="p-3">Referensi / Bukti</th><th className="p-3">Catatan Pelanggan</th><th className="p-3">Status</th><th className="p-3">Keputusan</th><th className="p-3">Aksi</th>
              </tr></thead>
              <tbody className="divide-y divide-outline-variant">
                {visiblePaymentReports.length === 0 ? (
                  <tr><td colSpan={12} className="p-4 text-body-sm text-on-surface-variant">Belum ada laporan pembayaran pelanggan.</td></tr>
                ) : visiblePaymentReports.map((report) => {
                  const order = orderById.get(report.orderId);
                  return (
                    <tr key={report.id} className="hover:bg-surface/60">
                      <td className="p-3 text-body-sm text-on-surface-variant">{formatOrderDate(report.createdAt)}</td>
                      <td className="p-3 text-body-sm font-semibold text-primary">{report.orderId}</td>
                      <td className="p-3 text-body-sm text-on-surface">{order?.customerName ?? "-"}</td>
                      <td className="p-3 text-body-sm text-on-surface-variant">{order?.tukangName ?? "-"}</td>
                      <td className="p-3 text-right text-body-sm text-on-surface-variant">{order?.bill ? formatRupiah(order.bill.totalAmount) : "-"}</td>
                      <td className="p-3 text-right text-body-sm font-semibold text-on-surface">{formatRupiah(report.amount)}</td>
                      <td className="p-3 text-body-sm">{report.paymentMethod === "TRANSFER" ? "Transfer" : "Tunai historis"}</td>
                      <td className="p-3 text-body-sm text-on-surface-variant">
                        <p>Ref: {report.paymentReference ?? "-"}</p>
                        <p>Bukti: {report.paymentProof ?? "-"}</p>
                      </td>
                      <td className="p-3 text-body-sm text-on-surface-variant">{report.note ?? "-"}</td>
                      <td className="p-3"><StatusBadge status={reportStatusLabel(report.status)} /></td>
                      <td className="p-3 text-body-sm text-on-surface-variant">{report.decisionReason ?? "-"}</td>
                      <td className="p-3">
                        <div className="flex flex-wrap gap-2">
                          <button type="button" onClick={() => setSelectedReport(report)} className="rounded border border-primary/30 px-3 py-1 text-label-sm font-semibold text-primary hover:bg-hijau-muda">Detail</button>
                          {isReportOpen(report) ? (
                            <button type="button" disabled={reportBusyId === report.id} onClick={() => void reviewReport(report, "APPROVE")} className="rounded bg-primary px-3 py-1 text-label-sm font-semibold text-on-primary disabled:opacity-60">Setujui</button>
                          ) : (
                            <span className="self-center text-label-sm text-on-surface-variant">Selesai ditinjau</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-label-sm text-on-surface-variant">Menyetujui laporan menyelesaikan transaksi satu kali setelah admin memverifikasi dana transfer. Menolak atau meminta klarifikasi tidak mengubah status pesanan maupun deposit.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {categoryError ? <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-body-sm text-error">{categoryError}</div> : null}
          {categorySuccess ? <div role="status" className="rounded-md border border-primary/20 bg-hijau-muda px-3 py-2 text-body-sm text-primary">{categorySuccess}</div> : null}
          <form onSubmit={saveCategory} className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm">
            <h2 className="mb-3 text-headline-sm text-on-surface">{categoryForm.id === null ? "Tambah Kategori" : `Edit Kategori #${categoryForm.id}`}</h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
              <label className="block text-body-sm">
                <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Nama Teknis</span>
                <input value={categoryForm.name} onChange={(e) => setCategoryForm((prev) => ({ ...prev, name: e.target.value }))} placeholder="listrik" className="w-full rounded-md border border-outline-variant bg-surface-lowest px-3 py-2" />
              </label>
              <label className="block text-body-sm">
                <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Label</span>
                <input value={categoryForm.label} onChange={(e) => setCategoryForm((prev) => ({ ...prev, label: e.target.value }))} placeholder="Kelistrikan" className="w-full rounded-md border border-outline-variant bg-surface-lowest px-3 py-2" />
              </label>
              <label className="block text-body-sm">
                <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Tarif Dasar</span>
                <input value={categoryForm.price_multiple} onChange={(e) => setCategoryForm((prev) => ({ ...prev, price_multiple: e.target.value }))} onBlur={(e) => { const parsed = parseRupiahInteger(e.target.value); if (parsed !== null) setCategoryForm((prev) => ({ ...prev, price_multiple: String(parsed) })); }} inputMode="numeric" placeholder="75000" className="w-full rounded-md border border-outline-variant bg-surface-lowest px-3 py-2" />
              </label>
              <label className="block text-body-sm">
                <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Komisi (%)</span>
                <input value={categoryForm.commission_rate} onChange={(e) => setCategoryForm((prev) => ({ ...prev, commission_rate: e.target.value }))} onBlur={(e) => { const parsed = parsePercentInput(e.target.value); if (parsed !== null) setCategoryForm((prev) => ({ ...prev, commission_rate: String(parsed) })); }} inputMode="decimal" placeholder="10" className="w-full rounded-md border border-outline-variant bg-surface-lowest px-3 py-2" />
              </label>
              <label className="flex items-end gap-2 pb-2 text-body-sm">
                <input type="checkbox" checked={categoryForm.is_active} onChange={(e) => setCategoryForm((prev) => ({ ...prev, is_active: e.target.checked }))} className="h-4 w-4 accent-primary" />
                <span>Kategori aktif</span>
              </label>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="submit" disabled={categoryBusy} className="rounded-md bg-primary px-4 py-2 text-label-sm font-semibold text-on-primary disabled:opacity-60">
                {categoryBusy ? "Menyimpan..." : categoryForm.id === null ? "Tambah Kategori" : "Simpan Perubahan"}
              </button>
              {categoryForm.id !== null ? (
                <button type="button" onClick={resetCategoryForm} className="rounded-md border border-outline-variant bg-surface-lowest px-4 py-2 text-label-sm font-semibold text-on-surface">Batal Edit</button>
              ) : null}
            </div>
          </form>
          <div className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-lowest shadow-sm">
            <table className="w-full border-collapse text-left">
              <thead><tr className="border-b border-outline-variant bg-surface text-label-sm uppercase tracking-wider text-on-surface-variant"><th className="p-3">ID</th><th className="p-3">Nama Teknis</th><th className="p-3">Label</th><th className="p-3">Tarif Dasar</th><th className="p-3">Komisi</th><th className="p-3">Status</th><th className="p-3">Aksi</th></tr></thead>
              <tbody className="divide-y divide-outline-variant">
                {categories.length === 0 ? (
                  <tr><td colSpan={7} className="p-4 text-body-sm text-on-surface-variant">Belum ada kategori.</td></tr>
                ) : categories.map((k) => (
                  <tr key={k.id} className="hover:bg-surface/60">
                    <td className="p-3 text-body-sm font-semibold text-primary">{k.id}</td>
                    <td className="p-3 text-body-sm">{k.name}</td>
                    <td className="p-3 text-body-sm">{k.label}</td>
                    <td className="p-3 text-body-sm text-on-surface-variant">{formatRupiah(k.price_multiple ?? 0)}</td>
                    <td className="p-3 text-body-sm text-on-surface-variant">{formatPercent(k.commission_rate)}</td>
                    <td className="p-3"><StatusBadge status={k.is_active === false ? "Nonaktif" : "Aktif"} /></td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => setCategoryForm({ id: k.id, name: k.name, label: k.label, price_multiple: toRupiahInput(k.price_multiple), commission_rate: toPercentInput(k.commission_rate), is_active: k.is_active !== false })} className="rounded border border-primary/30 px-3 py-1 text-label-sm font-semibold text-primary hover:bg-hijau-muda">Edit</button>
                        <button type="button" disabled={categoryBusy} onClick={() => void toggleCategoryActive(k)} className="rounded border border-outline-variant px-3 py-1 text-label-sm font-semibold text-on-surface disabled:opacity-60">{k.is_active === false ? "Aktifkan" : "Nonaktifkan"}</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <Drawer open={!!selectedOrder} title="Detail Pesanan" onClose={() => setSelectedOrder(null)}>
        {selectedOrder ? <div className="space-y-3 text-body-sm"><p><span className="text-on-surface-variant">ID:</span> <b className="text-on-surface">{selectedOrder.id}</b></p><p><span className="text-on-surface-variant">Pelanggan:</span> <b className="text-on-surface">{selectedOrder.customerName}</b></p><p><span className="text-on-surface-variant">Tukang:</span> <b className="text-on-surface">{selectedOrder.tukangName ?? "Menunggu penugasan"}</b></p><p><span className="text-on-surface-variant">Kategori:</span> <b className="text-on-surface">{selectedOrder.categoryLabel}</b></p><p><span className="text-on-surface-variant">Deskripsi:</span> <b className="text-on-surface">{selectedOrder.description}</b></p><p><span className="text-on-surface-variant">Alamat:</span> <b className="text-on-surface">{selectedOrder.address}</b></p><p><span className="text-on-surface-variant">Jadwal:</span> <b className="text-on-surface">{formatOrderSchedule(selectedOrder.schedule)}</b></p><p><span className="text-on-surface-variant">Total Tagihan:</span> <b className="text-on-surface">{formatRupiah(selectedOrder.bill ? selectedOrder.bill.totalAmount : selectedOrder.totalCost)}</b></p><p><span className="text-on-surface-variant">Status:</span> <StatusBadge status={ORDER_STATUS_LABEL[selectedOrder.status]} /></p><p><span className="text-on-surface-variant">Diperbarui:</span> <b className="text-on-surface">{formatOrderDate(selectedOrder.updatedAt)}</b></p><p><span className="text-on-surface-variant">Pengajuan Serah Terima:</span> <b className="text-on-surface">{selectedOrder.handover?.submittedAt ? `${selectedOrder.handover.submittedByName} · ${formatOrderDate(selectedOrder.handover.submittedAt)}` : "Belum diajukan"}</b></p><p><span className="text-on-surface-variant">Konfirmasi Pembayaran:</span> <b className="text-on-surface">{selectedOrder.handover?.paymentConfirmedAt ? `${selectedOrder.handover.paymentConfirmedByName ?? selectedOrder.tukangName ?? "Tukang"} · ${formatOrderDate(selectedOrder.handover.paymentConfirmedAt)}` : selectedOrder.handover?.confirmedAt ? `${selectedOrder.handover.confirmedByName ?? selectedOrder.customerName} · ${formatOrderDate(selectedOrder.handover.confirmedAt)} (data lama)` : "Belum dikonfirmasi"}</b></p><p><span className="text-on-surface-variant">Checklist:</span> <b className="text-on-surface">{selectedOrder.checklist ? `${selectedOrder.checklist.filter((item) => item.done).length}/${selectedOrder.checklist.length} selesai` : "Belum tersedia"}</b></p><p><span className="text-on-surface-variant">Nota Material:</span> <b className="text-on-surface">{selectedOrder.notas?.length ?? 0} item</b></p><div className="rounded-lg border border-outline-variant bg-surface p-3 text-on-surface-variant">Rincian biaya: {selectedOrder.costBreakdown.map((item) => `${item.label} (${formatRupiah(item.amount)})`).join(", ")}</div></div> : null}
      </Drawer>
      <Drawer open={!!selectedReport} title="Detail Laporan Transfer" onClose={() => setSelectedReport(null)}>
        {selectedReport ? (
          <div className="space-y-3 text-body-sm">
            <p><span className="text-on-surface-variant">Status:</span> <StatusBadge status={reportStatusLabel(selectedReport.status)} /></p>
            <p><span className="text-on-surface-variant">ID Pesanan:</span> <b className="text-on-surface">{selectedReport.orderId}</b></p>
            <p><span className="text-on-surface-variant">Pelanggan:</span> <b className="text-on-surface">{orderById.get(selectedReport.orderId)?.customerName ?? "-"}</b></p>
            <p><span className="text-on-surface-variant">Tukang:</span> <b className="text-on-surface">{orderById.get(selectedReport.orderId)?.tukangName ?? "-"}</b></p>
            <p><span className="text-on-surface-variant">Tagihan Pesanan:</span> <b className="text-on-surface">{orderById.get(selectedReport.orderId)?.bill ? formatRupiah(orderById.get(selectedReport.orderId)!.bill!.totalAmount) : "-"}</b></p>
            <p><span className="text-on-surface-variant">Nominal Transfer:</span> <b className="text-on-surface">{formatRupiah(selectedReport.amount)}</b></p>
            <p><span className="text-on-surface-variant">Metode:</span> <b className="text-on-surface">{selectedReport.paymentMethod === "TRANSFER" ? "Transfer" : "Tunai historis"}</b></p>
            <p><span className="text-on-surface-variant">Referensi:</span> <b className="text-on-surface">{selectedReport.paymentReference ?? "-"}</b></p>
            <p><span className="text-on-surface-variant">Bukti Transfer:</span> <b className="text-on-surface">{selectedReport.paymentProof ?? "-"}</b></p>
            <p><span className="text-on-surface-variant">Catatan Pelanggan:</span> <b className="text-on-surface">{selectedReport.note ?? "-"}</b></p>
            <p><span className="text-on-surface-variant">Dibuat:</span> <b className="text-on-surface">{formatOrderDate(selectedReport.createdAt)}</b></p>
            <p><span className="text-on-surface-variant">Keputusan:</span> <b className="text-on-surface">{selectedReport.decisionReason ?? "-"}</b></p>
            <p><span className="text-on-surface-variant">Ditinjau:</span> <b className="text-on-surface">{selectedReport.reviewedAt ? formatOrderDate(selectedReport.reviewedAt) : "Belum ditinjau"}</b></p>
            {selectedReport.status !== "APPROVED" && isReportOpen(selectedReport) ? (
              <div className="flex flex-wrap gap-2 border-t border-outline-variant pt-3">
                <button type="button" disabled={reportBusyId === selectedReport.id} onClick={() => void reviewReport(selectedReport, "APPROVE")} className="rounded bg-primary px-3 py-1.5 text-label-sm font-semibold text-on-primary disabled:opacity-60">Setujui</button>
                <button type="button" disabled={reportBusyId === selectedReport.id} onClick={() => void reviewReport(selectedReport, "REJECT")} className="rounded border border-outline-variant px-3 py-1.5 text-label-sm font-semibold text-on-surface disabled:opacity-60">Tolak</button>
                <button type="button" disabled={reportBusyId === selectedReport.id} onClick={() => void reviewReport(selectedReport, "CLARIFY")} className="rounded border border-outline-variant px-3 py-1.5 text-label-sm font-semibold text-on-surface disabled:opacity-60">Minta Klarifikasi</button>
              </div>
            ) : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  );
  const renderLaporan = () => <AdminFinanceReport />;

  const renderPengaturan = () => (
    <div className="space-y-6 p-6">
      <PageHeader title="Pengaturan Sistem" subtitle="Konfigurasi dasar platform. Akses ini tersedia melalui Topbar Admin." badge="Sistem" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm"><h2 className="mb-3 text-headline-sm text-on-surface">Pengaturan Umum</h2><div className="space-y-3 text-body-sm"><label className="flex items-center justify-between gap-3"><span>Mode notifikasi email</span><input type="checkbox" defaultChecked disabled className="accent-primary" /></label><label className="flex items-center justify-between gap-3"><span>Verifikasi tukang manual</span><input type="checkbox" defaultChecked disabled className="accent-primary" /></label><label className="flex items-center justify-between gap-3"><span>Maintenance mode</span><input type="checkbox" disabled className="accent-primary" /></label><p className="text-label-sm text-on-surface-variant">Konfigurasi ini belum tersimpan ke database; perubahan dilakukan oleh pengembang. Panel ini hanya menampilkan nilai yang berlaku.</p></div></div>
        <div className="rounded-xl border border-outline-variant bg-surface-lowest p-4 shadow-sm"><h2 className="mb-3 text-headline-sm text-on-surface">Biaya & SLA</h2><div className="space-y-3 text-body-sm"><div className="flex justify-between border-b border-outline-variant pb-2"><span className="text-on-surface-variant">Biaya layanan platform</span><span className="font-semibold">Rp 2.000 / transaksi</span></div><div className="flex justify-between border-b border-outline-variant pb-2"><span className="text-on-surface-variant">Harga membership</span><span className="font-semibold">Rp 30.000 / bulan</span></div><div className="flex justify-between"><span className="text-on-surface-variant">Deposit minimum terima kerja</span><span className="font-semibold">Rp 2.000</span></div></div><p className="mt-4 rounded bg-surface-low px-3 py-2 text-label-sm text-on-surface-variant">Nilai biaya bersifat tetap sesuai proposal dan diatur di database, bukan di panel ini.</p></div>
      </div>
      <p className="text-label-sm text-on-surface-variant">Pengaturan Sistem bukan menu sidebar; diakses dari ikon gear Topbar Admin.</p>
    </div>
  );

  const content = {
    dashboard: renderDashboard,
    pengguna: renderPengguna,
    verifikasi: renderVerifikasi,
    pesanan: renderPesanan,
    membership: () => <AdminMembershipPanel />,
    deposit: () => <AdminDepositPanel />,
    laporan: renderLaporan,
    audit: () => <AdminAuditPanel />,
    pengaturan: renderPengaturan,
  }[view];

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
