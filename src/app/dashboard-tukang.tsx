"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import type { AppRoute } from "./navigation";
import { DashboardShell, type NavSection } from "./components/shell";
import {
  ORDER_NOTA_MAX_FILE_SIZE,
  ORDER_NOTA_MIME_TYPES,
  ORDER_STATUS_LABEL,
  acceptOrder,
  fetchOrderById,
  formatOrderDate,
  formatOrderSchedule,
  formatRupiah,
  getDateKeyInJakarta,
  parseOrderSchedule,
  submitHandover,
  proposeOrderPrice,
  uploadOrderNotaPhoto,
  updateOrderWork,
  useOrders,
  type OrderChecklistItem,
  type OrderMaterialNota,
  type OrderStatus,
  type PriceStatus,
  type ServiceOrder,
} from "./order-store";
import type { AuthSession } from "./auth";
import { createClient } from "@/lib/supabase/client";
import {
  requestWithdrawal,
  useWallet,
  useWithdrawals,
} from "./wallet-store";
import MembershipPanel from "./membership-panel";
import DepositPanel from "./deposit-panel";
import {
  MIN_DEPOSIT_TO_ACCEPT,
  PLATFORM_FEE,
  fetchMemberships,
  fetchWallets,
  isMembershipActive,
  membershipStatusLabel,
  type Membership,
} from "./finance-store";

type TukangView = "dashboard" | "pesanan" | "aktif" | "detail" | "riwayat" | "membership" | "deposit" | "profil";
type AktifTab = "tindakan" | "jadwal";
type RiwayatTab = "proyek" | "dompet";

interface JobMasuk {
  id: string;
  pelanggan: string;
  kategori: string;
  alamat: string;
  tanggal: string;
  jam: string;
  statusLabel: string;
  total: string;
  accepted: boolean;
}

interface JobAktif {
  id: string;
  pelanggan: string;
  telepon: string;
  kategori: string;
  alamat: string;
  jadwal: string;
  status: "Berangkat" | "Dikerjakan" | "Menunggu Konfirmasi";
  statusRaw: OrderStatus;
  priceStatus: PriceStatus;
  agreedServiceAmount?: number;
  checklist: OrderChecklistItem[];
  notas: OrderMaterialNota[];
  submittedAt?: string;
}

interface RiwayatProyek {
  id: string;
  tanggal: string;
  pelanggan: string;
  pekerjaan: string;
  kotor: number;
  komisi: number;
  bersih: number;
  rating: number;
  ulasan: string;
}

interface Mutasi {
  id: string;
  tanggal: string;
  ket: string;
  nominal: string;
  tipe: "masuk" | "keluar" | "escrow" | "ditolak";
}

function createNotaId() {
  return `NOTA-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
}

function createWithdrawKey() {
  return `WD-KEY-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

type CalendarOrder = { order: ServiceOrder; dateKey: string; timeKey?: string };

const CALENDAR_MONTH_NAMES = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

function calendarPad(value: number): string {
  return String(value).padStart(2, "0");
}

function formatCalendarDateKey(year: number, month: number, day: number): string {
  return `${year}-${calendarPad(month)}-${calendarPad(day)}`;
}

function addDaysToDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days, 12));
  return formatCalendarDateKey(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

function startOfWeekKey(dateKey: string): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay();
  return addDaysToDateKey(dateKey, -((weekday + 6) % 7));
}

function shiftMonthDateKey(dateKey: string, months: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const shiftedTotal = year * 12 + (month - 1) + months;
  const shiftedYear = Math.floor(shiftedTotal / 12);
  const shiftedMonth = (shiftedTotal % 12) + 1;
  const maxDay = new Date(Date.UTC(shiftedYear, shiftedMonth, 0, 12)).getUTCDate();
  return formatCalendarDateKey(shiftedYear, shiftedMonth, Math.min(day, maxDay));
}

function formatCalendarMonthYear(dateKey: string): string {
  const [year, month] = dateKey.split("-").map(Number);
  return `${CALENDAR_MONTH_NAMES[month - 1]} ${year}`;
}

function calendarSortKey(item: CalendarOrder): string {
  return `${item.dateKey}T${item.timeKey ?? "00:00"}`;
}

function validateNotaFile(file: File): string {
  if (!ORDER_NOTA_MIME_TYPES.includes(file.type)) return "Format file harus JPG, PNG, atau WebP.";
  if (file.size === 0) return "File nota kosong.";
  if (file.size > ORDER_NOTA_MAX_FILE_SIZE) return "Ukuran file maksimal 5 MB.";
  return "";
}


interface DashboardTukangProps {
  onNavigate: (path: AppRoute) => void;
  user: AuthSession;
  view?: TukangView;
  selectedOrderId?: string | null;
  returnPath?: AppRoute | null;
  returnTab?: string | null;
  initialTab?: string | null;
  onOpenOrderDetail: (orderId: string, returnPath: AppRoute, tab?: string) => void;
  onSelectOrder: (orderId: string, path: AppRoute, tab?: string) => void;
  onOpenWallet: () => void;
  onRiwayatTabChange: (tab: RiwayatTab) => void;
  onBackFromDetail: () => void;
}

const SECTIONS: NavSection[] = [
  {
    title: "Menu Mitra Tukang",
    items: [
      { id: "dashboard", path: "/dashboard", label: "Dashboard", icon: "handyman" },
      { id: "pesanan", path: "/tukang-pesanan", label: "Pesanan Masuk", icon: "inbox" },
      { id: "aktif", path: "/tukang-aktif", label: "Pekerjaan Aktif", icon: "construction" },
      { id: "riwayat", path: "/tukang-riwayat", label: "Riwayat Pekerjaan", icon: "history" },
      { id: "membership", path: "/tukang-membership", label: "Membership", icon: "workspace_premium" },
      { id: "deposit", path: "/tukang-deposit", label: "Deposit", icon: "account_balance_wallet" },
    ],
  },
];




function formatRp(n: number) {
  return "Rp " + n.toLocaleString("id-ID");
}

function toAktifStatus(status: OrderStatus): JobAktif["status"] {
  if (status === "DITERIMA") return "Berangkat";
  if (status === "MENUNGGU_SERAH_TERIMA") return "Menunggu Konfirmasi";
  return "Dikerjakan";
}

function defaultChecklist(orderId: string): OrderChecklistItem[] {
  return [
    { id: `${orderId}-1`, label: "Konfirmasi detail pekerjaan ke pelanggan", done: false },
    { id: `${orderId}-2`, label: "Pemeriksaan kondisi lokasi", done: false },
    { id: `${orderId}-3`, label: "Pengerjaan sesuai permintaan", done: false },
    { id: `${orderId}-4`, label: "Uji fungsi & dokumentasi hasil", done: false },
  ];
}


function TabBar<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: { id: T; label: string; icon: string }[];
  active: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2 rounded-2xl border border-outline-variant/60 bg-surface-lowest p-2 shadow-sm">
      {tabs.map((t) => {
        const isActive = t.id === active;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChange(t.id)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold transition-colors ${
              isActive
                ? "bg-primary text-on-primary shadow-sm"
                : "text-on-surface-variant hover:bg-hijau-muda hover:text-primary"
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">{t.icon}</span>
            <span>{t.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function PageHeader({
  module,
  title,
  subtitle,
  right,
}: {
  module: string;
  title: string;
  subtitle: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col justify-between gap-4 rounded-2xl bg-gradient-to-br from-primary-strong to-primary p-6 text-on-primary shadow-[0_12px_30px_rgba(6,78,59,0.2)] md:flex-row md:items-end">
      <div>
        <p className="mb-2 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[12px] font-semibold">
          <span className="h-1.5 w-1.5 rounded-full bg-kuning-utama" />
          {module} • Mitra Tukang O
        </p>
        <h1 className="text-[clamp(1.7rem,3vw,2.4rem)] font-bold tracking-tight">{title}</h1>
        <p className="mt-2 max-w-2xl text-[0.95rem] text-white/85">{subtitle}</p>
      </div>
      {right ? <div className="flex shrink-0 items-center gap-3">{right}</div> : null}
    </div>
  );
}

export default function DashboardTukang({
  onNavigate,
  user,
  view = "dashboard",
  selectedOrderId = null,
  returnPath = null,
  returnTab = null,
  initialTab = null,
  onOpenOrderDetail,
  onSelectOrder,
  onOpenWallet,
  onRiwayatTabChange,
  onBackFromDetail,
}: DashboardTukangProps) {
  const tukang = { id: user.id, name: user.name };
  const { orders, refresh } = useOrders();
  const wallet = useWallet(orders, tukang.id);
  const withdrawals = useWithdrawals();
  const [checklistOverrides, setChecklistOverrides] = useState<Record<string, JobAktif["checklist"]>>({});
  const [selectedAktifId, setSelectedAktifId] = useState(
    selectedOrderId ??
      orders.find(
        (order) =>
          order.tukangId === tukang.id &&
          (order.status === "DITERIMA" ||
            order.status === "DALAM_PENGERJAAN" ||
            order.status === "MENUNGGU_SERAH_TERIMA"),
      )?.id ??
      "",
  );
  const [aktifTab, setAktifTab] = useState<AktifTab>(initialTab === "jadwal" ? "jadwal" : "tindakan");
  const [riwayatTab, setRiwayatTab] = useState<RiwayatTab>(initialTab === "dompet" ? "dompet" : "proyek");
  const [nota, setNota] = useState({ nama: "", harga: "" });
  const [notaFile, setNotaFile] = useState<File | null>(null);
  const [notaPreview, setNotaPreview] = useState("");
  const [notasByJob, setNotasByJob] = useState<Record<string, OrderMaterialNota[]>>({});
  const [workError, setWorkError] = useState("");
  const [workSuccess, setWorkSuccess] = useState("");
  const [savingWork, setSavingWork] = useState("");
  const [submittingHandover, setSubmittingHandover] = useState("");
  const [checkingCompletion, setCheckingCompletion] = useState("");
  const [calendarWeekStartKey, setCalendarWeekStartKey] = useState<string | null>(null);
  const [calendarTodayKey, setCalendarTodayKey] = useState<string | null>(null);
  const notaFileInputRef = useRef<HTMLInputElement | null>(null);
  const notaSubmitLock = useRef(false);
  const [handoverModalJob, setHandoverModalJob] = useState<JobAktif | null>(null);
  const [incompleteModal, setIncompleteModal] = useState<{
    jobId: string;
    items: OrderChecklistItem[];
  } | null>(null);
  const [confirmCompleteModal, setConfirmCompleteModal] = useState<JobAktif | null>(null);
  const [finalPrice, setFinalPrice] = useState("");
  const [priceProposalModalJob, setPriceProposalModalJob] = useState<JobAktif | null>(null);
  const [priceProposalAmount, setPriceProposalAmount] = useState("");
  const [proposingPrice, setProposingPrice] = useState(false);
  const [withdraw, setWithdraw] = useState({
    nominal: "",
    customBank: "",
    customNumber: "",
    customName: "",
  });
  const [withdrawError, setWithdrawError] = useState("");
  const [withdrawSuccess, setWithdrawSuccess] = useState("");
  const [withdrawing, setWithdrawing] = useState(false);
  const withdrawKeyRef = useRef("");
  const [acceptError, setAcceptError] = useState("");
  const [acceptingId, setAcceptingId] = useState("");
  const [membership, setMembership] = useState<Membership | null>(null);
  const [depositBalance, setDepositBalance] = useState<number | null>(null);
  const [financeVersion, setFinanceVersion] = useState(0);
  const [profilForm, setProfilForm] = useState({
    name: user.name,
    phone: user.phone ?? "",
    address: user.address ?? "",
  });
  const [profilBusy, setProfilBusy] = useState(false);
  const [profilError, setProfilError] = useState("");
  const [profilSuccess, setProfilSuccess] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [memberships, wallets] = await Promise.all([fetchMemberships(), fetchWallets()]);
        if (cancelled) return;
        setMembership(memberships[0] ?? null);
        setDepositBalance(wallets[0]?.balance ?? 0);
      } catch {
        if (!cancelled) {
          setMembership(null);
          setDepositBalance(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [financeVersion]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const today = getDateKeyInJakarta();
      setCalendarTodayKey(today);
      setCalendarWeekStartKey(startOfWeekKey(today));
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (notaPreview) URL.revokeObjectURL(notaPreview);
    };
  }, [notaPreview]);

  const jobsMasuk: JobMasuk[] = orders
    .filter(
      (order) =>
        (order.status === "MENUNGGU_TUKANG" && !order.tukangId) ||
        (order.status === "DITERIMA" && order.tukangId === tukang.id),
    )
    .map((order) => ({
      id: order.id,
      pelanggan: order.customerName,
      kategori: order.categoryLabel,
      alamat: order.address,
      tanggal: formatOrderSchedule(order.schedule),
      jam: "",
      statusLabel: ORDER_STATUS_LABEL[order.status],
      total: formatRupiah(order.totalCost),
      accepted: order.status !== "MENUNGGU_TUKANG",
    }));

  const jobsAktif: JobAktif[] = orders
    .filter(
      (order) =>
        order.tukangId === tukang.id &&
        (order.status === "DITERIMA" ||
          order.status === "DALAM_PENGERJAAN" ||
          order.status === "MENUNGGU_SERAH_TERIMA"),
    )
    .map((order) => ({
      id: order.id,
      pelanggan: order.customerName,
      telepon: "-",
      kategori: order.categoryLabel,
      alamat: order.address,
      jadwal: formatOrderSchedule(order.schedule),
      status: toAktifStatus(order.status),
      statusRaw: order.status,
      priceStatus: order.priceStatus,
      agreedServiceAmount: order.agreedServiceAmount,
      checklist: order.checklist?.length
        ? order.checklist
        : checklistOverrides[order.id] ?? defaultChecklist(order.id),
      notas: order.notas ?? notasByJob[order.id] ?? [],
      submittedAt: order.handover?.submittedAt,
    }));

  const selectedAktif = jobsAktif.find((job) => job.id === selectedAktifId) ?? null;
  const membershipActive = isMembershipActive(membership);
  const activeJobCount = jobsAktif.length;
  const depositRequired = MIN_DEPOSIT_TO_ACCEPT * (activeJobCount + 1);
  const depositSufficient = (depositBalance ?? 0) >= depositRequired;
  const detailOrder: ServiceOrder | null = orders.find((order) => order.id === selectedOrderId) ?? null;
  const detailVisible =
    detailOrder && (!detailOrder.tukangId || detailOrder.tukangId === tukang.id);

  const calendarScheduledOrders: CalendarOrder[] = orders.flatMap((order) => {
    if (order.tukangId !== tukang.id) return [];
    if (order.status === "SELESAI" || order.status === "DIBATALKAN") return [];
    const schedule = parseOrderSchedule(order.schedule);
    if (!schedule) return [];
    return [{ order, dateKey: schedule.dateKey, timeKey: schedule.timeKey }];
  });
  calendarScheduledOrders.sort((left, right) => calendarSortKey(left).localeCompare(calendarSortKey(right)));

  const todayKey = calendarTodayKey ?? getDateKeyInJakarta();
  const calendarWeekDays = calendarWeekStartKey
    ? Array.from({ length: 7 }, (_, index) => addDaysToDateKey(calendarWeekStartKey, index))
    : [];
  const upcomingAgenda = calendarTodayKey
    ? calendarScheduledOrders.filter((item) => item.dateKey >= todayKey)
    : [];
  const calendarEventsForDay = (dateKey: string) => calendarScheduledOrders.filter((item) => item.dateKey === dateKey);

  const riwayatRows: RiwayatProyek[] = orders
    .filter(
      (order) =>
        order.tukangId === tukang.id &&
        (order.status === "SELESAI" || order.status === "DIBATALKAN"),
    )
    .map((order) => {
      const gross =
        order.status === "SELESAI"
          ? order.bill
            ? order.bill.totalAmount
            : Math.round(order.totalCost)
          : 0;
      const commission =
        order.status === "SELESAI" ? (order.bill ? order.bill.platformFee : PLATFORM_FEE) : 0;
      return {
        id: order.id,
        tanggal: formatOrderDate(order.updatedAt || order.createdAt),
        pelanggan: order.customerName,
        pekerjaan: order.categoryLabel,
        kotor: gross,
        komisi: commission,
        bersih: Math.max(0, gross - commission),
        rating: order.review?.rating ?? 0,
        ulasan:
          order.status === "DIBATALKAN"
            ? "Pesanan dibatalkan, tidak dihitung sebagai pendapatan."
            : order.review?.comment ?? "Menunggu ulasan pelanggan.",
      };
    });

  const mutasiRows: Mutasi[] = [
    ...wallet.earningsByOrder.map((item) => ({
      id: `EARN-${item.orderId}`,
      tanggal: formatOrderDate(item.createdAt),
      ket: `Pendapatan bersih ${item.orderId}`,
      nominal: `+${formatRp(item.net)}`,
      tipe: "masuk" as const,
    })),
    ...withdrawals
      .filter((item) => item.tukangId === tukang.id)
      .map((item) => ({
        id: item.id,
        tanggal: formatOrderDate(item.updatedAt),
        ket:
          item.status === "DITOLAK"
            ? `Penarikan ditolak ${item.id} (saldo dikembalikan)`
            : item.status === "DISETUJUI"
              ? `Penarikan berhasil ${item.id}`
              : `Penarikan ${item.id} menunggu diproses`,
        nominal: `${item.status === "DITOLAK" ? "" : "-"}${formatRp(item.amount)}`,
        tipe: (
          item.status === "DITOLAK" ? "ditolak" : item.status === "DISETUJUI" ? "keluar" : "escrow"
        ) as Mutasi["tipe"],
      })),
  ].sort((left, right) => right.tanggal.localeCompare(left.tanggal));

  const handleAccept = async (id: string) => {
    if (acceptingId) return;
    setAcceptingId(id);
    setAcceptError("");
    try {
      const result = await acceptOrder(id, tukang);
      if (!result.ok) {
        setAcceptError(result.reason);
        return;
      }
      refresh();
      onSelectOrder(id, "/tukang-aktif", "tindakan");
    } catch {
      setAcceptError("Gagal menerima pesanan. Silakan coba lagi.");
    } finally {
      setAcceptingId("");
    }
  };

  const persistWork = async (job: JobAktif, checklist: OrderChecklistItem[], notas: OrderMaterialNota[]) => {
    setWorkError("");
    setWorkSuccess("");
    setSavingWork(job.id);
    try {
      const result = await updateOrderWork(job.id, tukang, { checklist, notas });
      if (!result.ok) {
        setWorkError(result.reason);
        return false;
      }
      refresh();
      return true;
    } catch (error) {
      setWorkError(error instanceof Error ? error.message : "Gagal menyimpan progres pekerjaan. Silakan coba lagi.");
      return false;
    } finally {
      setSavingWork("");
    }
  };

  const toggleChecklist = async (jobId: string, itemId: string) => {
    const job = jobsAktif.find((item) => item.id === jobId);
    if (!job || savingWork) return;
    const next = job.checklist.map((item) =>
      item.id === itemId ? { ...item, done: !item.done, updatedAt: new Date().toISOString() } : item,
    );
    setChecklistOverrides((prev) => ({ ...prev, [jobId]: next }));
    await persistWork(job, next, job.notas);
  };

  const handleNotaFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setWorkSuccess("");
    if (!file) {
      setNotaFile(null);
      setNotaPreview("");
      return;
    }
    const fileError = validateNotaFile(file);
    if (fileError) {
      setNotaFile(null);
      setNotaPreview("");
      setWorkError(fileError);
      e.target.value = "";
      return;
    }
    setWorkError("");
    setNotaFile(file);
    setNotaPreview(URL.createObjectURL(file));
  };

  const removeNotaFile = () => {
    setNotaFile(null);
    setNotaPreview("");
    if (notaFileInputRef.current) notaFileInputRef.current.value = "";
  };

  const submitNota = async (e: React.FormEvent) => {
    e.preventDefault();
    const job = selectedAktif;
    if (!job || savingWork || notaSubmitLock.current) return;

    setWorkError("");
    setWorkSuccess("");

    if (!notaFile) {
      setWorkError("Pilih foto nota terlebih dahulu.");
      return;
    }
    const fileError = validateNotaFile(notaFile);
    if (fileError) {
      setWorkError(fileError);
      return;
    }

    const nama = nota.nama.trim();
    const harga = Number(nota.harga.replace(/[^\d]/g, ""));
    if (!nama || !Number.isFinite(harga) || harga <= 0) {
      setWorkError("Nama komponen dan harga nota wajib diisi dengan benar.");
      return;
    }

    notaSubmitLock.current = true;
    try {
      const notaId = createNotaId();
      const uploadResult = await uploadOrderNotaPhoto(job.id, notaId, notaFile);
      if (!uploadResult.ok) {
        setWorkError(uploadResult.reason);
        return;
      }

      const nextNotas: OrderMaterialNota[] = [
        ...job.notas,
        {
          id: notaId,
          nama,
          harga,
          foto: uploadResult.path,
          namaFile: notaFile.name,
          createdAt: new Date().toISOString(),
        },
      ];
      setNotasByJob((prev) => ({ ...prev, [job.id]: nextNotas }));
      const saved = await persistWork(job, job.checklist, nextNotas);
      if (saved) {
        setNota({ nama: "", harga: "" });
        setNotaFile(null);
        setNotaPreview("");
        if (notaFileInputRef.current) notaFileInputRef.current.value = "";
        setWorkSuccess("Nota berhasil dikirim ke pelanggan.");
      }
    } catch (error) {
      setWorkError(error instanceof Error ? error.message : "Gagal mengirim nota. Silakan coba lagi.");
    } finally {
      notaSubmitLock.current = false;
    }
  };

  const selesaiPekerjaan = async () => {
    const job = selectedAktif;
    if (!job || submittingHandover || checkingCompletion) return;
    setWorkError("");
    setWorkSuccess("");

    // Cache UI bisa tertinggal (mis. client baru menyetujui harga di sesi lain),
    // jadi keputusan penyelesaian selalu memakai data pesanan terbaru dari server.
    setCheckingCompletion(job.id);
    try {
      const fresh = await fetchOrderById(job.id);
      if (!fresh) {
        setWorkError("Gagal memuat data pesanan terbaru. Periksa koneksi lalu coba lagi.");
        return;
      }
      if (fresh.tukangId !== tukang.id) {
        setWorkError("Pesanan ini bukan milik akun tukang yang sedang login.");
        return;
      }

      const freshJob: JobAktif = {
        ...job,
        status: toAktifStatus(fresh.status),
        statusRaw: fresh.status,
        priceStatus: fresh.priceStatus,
        agreedServiceAmount: fresh.agreedServiceAmount,
        checklist: fresh.checklist?.length ? fresh.checklist : job.checklist,
        notas: fresh.notas ?? job.notas,
        submittedAt: fresh.handover?.submittedAt,
      };

      if (freshJob.statusRaw === "MENUNGGU_SERAH_TERIMA" || freshJob.statusRaw === "SELESAI") {
        refresh();
        setWorkSuccess(
          freshJob.statusRaw === "SELESAI"
            ? "Pekerjaan ini sudah selesai."
            : "Serah terima sudah diajukan sebelumnya. Pelanggan dapat melanjutkan pembayaran.",
        );
        return;
      }

      const incomplete = freshJob.checklist.filter((item) => !item.done);
      if (freshJob.checklist.length === 0 || incomplete.length > 0) {
        setIncompleteModal({ jobId: freshJob.id, items: freshJob.checklist });
        return;
      }

      // Harga sudah disepakati: lanjutkan langsung ke konfirmasi serah terima
      if (freshJob.priceStatus === "DISEPAKATI") {
        const agreed = freshJob.agreedServiceAmount;
        if (!agreed || !Number.isInteger(agreed) || agreed <= 0) {
          setWorkError("Harga jasa telah disepakati tetapi nominal tidak tersedia. Muat ulang halaman lalu coba lagi.");
          return;
        }
        setFinalPrice(String(agreed));
        setConfirmCompleteModal(freshJob);
        return;
      }

      // Harga sudah diajukan, menunggu persetujuan pelanggan
      if (freshJob.priceStatus === "DIAJUKAN") {
        setWorkError("Harga jasa telah diajukan kepada pelanggan. Tunggu persetujuan pelanggan sebelum mengajukan serah terima.");
        return;
      }

      // Harga belum diajukan atau ditolak: tampilkan formulir pengajuan harga
      setPriceProposalAmount("");
      setPriceProposalModalJob(freshJob);
    } catch {
      setWorkError("Gagal memuat data pesanan terbaru. Periksa koneksi lalu coba lagi.");
    } finally {
      setCheckingCompletion("");
    }
  };

  const handleProposePrice = async () => {
    const job = priceProposalModalJob;
    if (!job || proposingPrice) return;

    const amount = Number(priceProposalAmount.replace(/[^\d]/g, ""));
    if (!Number.isInteger(amount) || amount <= 0) {
      setWorkError("Nominal harga jasa harus angka bulat positif.");
      return;
    }

    setProposingPrice(true);
    setWorkError("");

    try {
      const result = await proposeOrderPrice(job.id, amount, [], "");
      if (!result.ok) {
        setWorkError(result.reason);
        return;
      }
      setPriceProposalModalJob(null);
      setProposingPrice(false);
      setWorkSuccess("Harga jasa telah diajukan kepada pelanggan. Tunggu persetujuan pelanggan sebelum mengajukan serah terima.");
    } catch {
      setProposingPrice(false);
      setWorkError("Gagal mengajukan harga jasa. Silakan coba lagi.");
    }
  };

  const confirmSelesaiPekerjaan = async () => {
    const job = confirmCompleteModal;
    if (!job || submittingHandover) return;
    const serviceAmount = Number(finalPrice.replace(/[^\d]/g, ""));
    if (!Number.isInteger(serviceAmount) || serviceAmount <= 0) {
      setWorkError("Harga jasa final wajib diisi dengan angka positif.");
      return;
    }
    const agreed = job.agreedServiceAmount;
    if (typeof agreed === "number" && serviceAmount !== agreed) {
      setWorkError(`Nominal harus sama dengan harga jasa yang telah disepakati (${formatRp(agreed)}).`);
      return;
    }
    setWorkError("");
    setWorkSuccess("");
    setSubmittingHandover(job.id);
    try {
      const result = await submitHandover(job.id, serviceAmount);
      if (!result.ok) {
        setWorkError(result.reason);
        return;
      }
      refresh();
      setFinanceVersion((value) => value + 1);
      setConfirmCompleteModal(null);
      const successMsg = result.alreadySubmitted
        ? "Pengajuan serah terima sudah tersimpan sebelumnya."
        : `Pekerjaan diajukan. Tagihan pelanggan ${formatRp(serviceAmount + PLATFORM_FEE)} (jasa ${formatRp(serviceAmount)} + layanan ${formatRp(PLATFORM_FEE)}). Pelanggan akan transfer ke rekening platform; admin memverifikasi sebelum pesanan selesai.`;
      setWorkSuccess(successMsg);
    } catch {
      setWorkError("Gagal mengajukan penyelesaian pekerjaan. Silakan coba lagi.");
    } finally {
      setSubmittingHandover("");
    }
  };

  const submitWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setWithdrawError("");
    setWithdrawSuccess("");
    const trimmed = withdraw.nominal.trim();
    if (!trimmed) {
      setWithdrawError("Nominal penarikan wajib diisi.");
      return;
    }
    if (/^-/.test(trimmed)) {
      setWithdrawError("Nominal tidak boleh negatif.");
      return;
    }
    const cleaned = trimmed.replace(/^Rp\s*/i, "").replace(/[.,\s]/g, "");
    if (!/^\d+$/.test(cleaned)) {
      setWithdrawError("Nominal harus berupa angka yang valid.");
      return;
    }
    const amount = Number(cleaned);
    if (amount <= 0) {
      setWithdrawError("Nominal harus lebih dari nol.");
      return;
    }
    if (amount > wallet.available) {
      setWithdrawError(`Nominal melebihi saldo tersedia (${formatRp(wallet.available)}).`);
      return;
    }

    const account = [withdraw.customBank.trim(), withdraw.customNumber.trim(), withdraw.customName.trim()]
      .filter(Boolean)
      .join(" - ");
    if (!withdraw.customBank.trim() || !withdraw.customNumber.trim() || !withdraw.customName.trim()) {
      setWithdrawError("Bank, nomor rekening, dan nama pemilik wajib diisi.");
      return;
    }
    if (withdrawing) return;
    if (!withdrawKeyRef.current) {
      withdrawKeyRef.current = createWithdrawKey();
    }

    setWithdrawing(true);
    try {
      const result = await requestWithdrawal({
        amount,
        account,
        idempotencyKey: withdrawKeyRef.current,
      });
      if (!result.ok) {
        setWithdrawError(result.reason);
        return;
      }
      setWithdrawSuccess(`Penarikan ${result.withdrawal.id} diajukan. Saldo tertahan diperbarui.`);
      withdrawKeyRef.current = "";
      setWithdraw((prev) => ({
        ...prev,
        nominal: "",
        customBank: "",
        customNumber: "",
        customName: "",
      }));
    } catch {
      setWithdrawError("Gagal mengajukan penarikan. Silakan coba lagi.");
    } finally {
      setWithdrawing(false);
    }
  };

  const statusBadge = (job: Pick<JobAktif, "status" | "statusRaw">) => {
    if (job.statusRaw === "SELESAI") {
      return <span className="inline-flex rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-primary">Selesai</span>;
    }
    const cls =
      job.status === "Dikerjakan"
        ? "bg-hijau-muda text-primary-strong"
        : job.status === "Berangkat"
          ? "bg-blue-50 text-info"
          : "bg-kuning-lembut text-warning";
    return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${cls}`}>{job.status}</span>;
  };

  const withdrawalBadge = (status: "MENUNGGU" | "DISETUJUI" | "DITOLAK") => {
    const cls =
      status === "DISETUJUI"
        ? "bg-hijau-muda text-primary-strong"
        : status === "DITOLAK"
          ? "bg-red-50 text-error"
          : "bg-kuning-lembut text-warning";
    const label = status === "MENUNGGU" ? "MENUNGGU PERSETUJUAN ADMIN" : status;
    return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${cls}`}>{label}</span>;
  };


  const renderDashboard = () => {
    const masuk = jobsMasuk.filter((j) => !j.accepted).length;
    const diproses = jobsAktif.length;
    const selesai = orders.filter((order) => order.tukangId === tukang.id && order.status === "SELESAI").length;
    return (
      <div className="mx-auto w-full max-w-[1400px] space-y-6 p-4 sm:p-6 lg:p-8 animate-fade-in">
        <PageHeader
          module="Dashboard"
          title="Dashboard Tukang"
          subtitle="Kelola pesanan masuk, pantau pekerjaan aktif, dan kendalikan saldo Anda."
          right={
            <div className="flex items-center gap-3 rounded-2xl bg-white/10 p-2 backdrop-blur-sm">
              <div className="flex items-center gap-2 px-2">
                <span className={`h-2.5 w-2.5 rounded-full ${membershipActive && depositSufficient ? "bg-kuning-utama" : "bg-white/50"}`} />
                <span className="text-[13px] font-medium">
                  {membershipActive && depositSufficient ? "Siap menerima pesanan" : "Belum siap menerima pesanan"}
                </span>
              </div>
            </div>
          }
        />

        <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {[
            { icon: "inbox", label: "Pesanan Masuk", value: masuk, note: "Menunggu respons Anda", tone: "bg-kuning-lembut text-warning" },
            { icon: "construction", label: "Pekerjaan Aktif", value: diproses, note: "Sedang dalam pengerjaan", tone: "bg-hijau-muda text-primary" },
            { icon: "task_alt", label: "Pekerjaan Selesai", value: selesai, note: "Total pekerjaan tuntas", tone: "bg-surface-low text-primary-strong" },
          ].map((card) => (
            <div key={card.label} className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${card.tone}`}>
                  <span className="material-symbols-outlined text-[22px]">{card.icon}</span>
                </div>
              </div>
              <p className="mt-4 text-[13px] font-medium text-on-surface-variant">{card.label}</p>
              <p className="mt-1 text-[2rem] font-bold leading-none tracking-tight text-on-surface">{String(card.value).padStart(2, "0")}</p>
              <p className="mt-2 text-[12px] text-on-surface-variant">{card.note}</p>
            </div>
          ))}
        </section>

        <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className={`rounded-2xl border p-5 shadow-sm ${membershipActive ? "border-primary/20 bg-hijau-muda/40" : "border-accent/40 bg-kuning-lembut/40"}`}>
            <p className="text-[12px] font-medium uppercase tracking-wider text-on-surface-variant">Membership</p>
            <p className={`mt-1 text-[1.15rem] font-bold ${membershipActive ? "text-primary" : "text-warning"}`}>{membershipStatusLabel(membership)}</p>
            <p className="text-[12px] text-on-surface-variant">Berakhir: {membership?.expiresAt ? formatOrderDate(membership.expiresAt) : "-"}</p>
            <button type="button" onClick={() => onNavigate("/tukang-membership")} className="mt-3 rounded-lg bg-primary px-3 py-1.5 text-[12px] font-semibold text-on-primary">Kelola Membership</button>
          </div>
          <div className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm">
            <p className="text-[12px] font-medium uppercase tracking-wider text-on-surface-variant">Saldo Deposit</p>
            <p className="mt-1 text-[1.15rem] font-bold text-primary">{formatRp(depositBalance ?? 0)}</p>
            <p className="text-[12px] text-on-surface-variant">Direservasi: {formatRp(MIN_DEPOSIT_TO_ACCEPT * activeJobCount)} • Tersedia: {formatRp(Math.max(0, (depositBalance ?? 0) - MIN_DEPOSIT_TO_ACCEPT * activeJobCount))}</p>
            <button type="button" onClick={() => onNavigate("/tukang-deposit")} className="mt-3 rounded-lg bg-primary px-3 py-1.5 text-[12px] font-semibold text-on-primary">Kelola Deposit</button>
          </div>
          <div className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm">
            <p className="text-[12px] font-medium uppercase tracking-wider text-on-surface-variant">Biaya Layanan</p>
            <p className="mt-1 text-[1.15rem] font-bold text-on-surface">{formatRp(PLATFORM_FEE)} / transaksi</p>
            <p className="text-[12px] text-on-surface-variant">Dipotong dari deposit setelah admin memverifikasi transfer pelanggan.</p>
            <button type="button" onClick={() => onNavigate("/tukang-deposit")} className="mt-3 rounded-lg border border-outline-variant px-3 py-1.5 text-[12px] font-semibold text-on-surface">Riwayat Deposit & Biaya</button>
          </div>
        </section>

        <section className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[1.2rem] font-semibold text-on-surface">Ringkasan Saldo</h2>
              <p className="text-body-sm text-on-surface-variant">Pantau pendapatan, dana tertahan, dan penarikan.</p>
            </div>
            <button type="button" onClick={onOpenWallet} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-[13px] font-semibold text-on-primary shadow-sm hover:bg-primary-strong">
              <span className="material-symbols-outlined text-[18px]">account_balance_wallet</span>
              Kelola Dompet
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: "Saldo Tersedia", value: wallet.available, accent: "text-primary" },
              { label: "Saldo Tertahan", value: wallet.held, accent: "text-warning" },
              { label: "Total Pendapatan", value: wallet.earnings, accent: "text-on-surface" },
              { label: "Penarikan Berhasil", value: wallet.withdrawn, accent: "text-on-surface-variant" },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-outline-variant/50 bg-surface-low/50 p-4">
                <p className="text-[12px] font-medium text-on-surface-variant">{item.label}</p>
                <p className={`mt-2 text-[1.15rem] font-bold tracking-tight ${item.accent}`}>{formatRp(item.value)}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <button type="button" onClick={() => onNavigate("/tukang-pesanan")} className="group rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 text-left shadow-sm transition-all hover:border-primary/30 hover:shadow-md">
            <div className="flex items-center justify-between">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-kuning-lembut text-warning">
                <span className="material-symbols-outlined">inbox</span>
              </div>
              <span className="text-[2rem] font-bold text-on-surface">{masuk}</span>
            </div>
            <p className="mt-4 font-semibold text-on-surface">Pesanan menunggu respons</p>
            <p className="text-body-sm text-on-surface-variant">Lihat dan terima pekerjaan baru dari pelanggan.</p>
          </button>
          <button type="button" onClick={() => onNavigate("/tukang-aktif")} className="group rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 text-left shadow-sm transition-all hover:border-primary/30 hover:shadow-md">
            <div className="flex items-center justify-between">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-hijau-muda text-primary">
                <span className="material-symbols-outlined">construction</span>
              </div>
              <span className="text-[2rem] font-bold text-on-surface">{diproses}</span>
            </div>
            <p className="mt-4 font-semibold text-on-surface">Pekerjaan aktif</p>
            <p className="text-body-sm text-on-surface-variant">Lanjutkan checklist, nota, dan serah terima pekerjaan.</p>
          </button>
        </section>
      </div>
    );
  };
  const renderPesananMasuk = () => {
    const available = jobsMasuk.filter((j) => !j.accepted).length;
    return (
      <div className="mx-auto w-full max-w-[1400px] space-y-6 p-4 sm:p-6 lg:p-8 animate-fade-in">
        <PageHeader module="Pesanan" title="Pesanan Masuk" subtitle="Tinjau permintaan baru dan terima pekerjaan yang sesuai." />
        {acceptError ? <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-body-sm text-error">{acceptError}</div> : null}
        {!membershipActive || !depositSufficient ? (
          <div className="rounded-xl border border-accent/50 bg-kuning-lembut px-4 py-3 text-body-sm">
            <p className="font-semibold text-on-surface">Syarat menerima pekerjaan belum terpenuhi</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-on-surface-variant">
              {!membershipActive ? <li>Membership belum aktif (status: {membershipStatusLabel(membership)}).</li> : null}
              {!depositSufficient ? <li>Saldo deposit kurang: dibutuhkan {formatRp(depositRequired)} untuk {activeJobCount + 1} pekerjaan aktif, saldo {formatRp(depositBalance ?? 0)}.</li> : null}
            </ul>
            <div className="mt-2 flex flex-wrap gap-2">
              {!membershipActive ? <button type="button" onClick={() => onNavigate("/tukang-membership")} className="rounded-lg bg-primary px-3 py-1.5 text-[12px] font-semibold text-on-primary">Kelola Membership</button> : null}
              {!depositSufficient ? <button type="button" onClick={() => onNavigate("/tukang-deposit")} className="rounded-lg bg-primary px-3 py-1.5 text-[12px] font-semibold text-on-primary">Top-up Deposit</button> : null}
            </div>
          </div>
        ) : null}
        <section className="rounded-2xl border border-outline-variant/60 bg-surface-lowest shadow-sm">
          <div className="flex flex-col justify-between gap-3 border-b border-outline-variant/60 p-5 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-[1.2rem] font-semibold text-on-surface">Daftar Pesanan Masuk</h2>
              <p className="text-body-sm text-on-surface-variant">{available} permintaan tersedia untuk ditindaklanjuti.</p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-hijau-muda px-3 py-1 text-[12px] font-semibold text-primary">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" /> Data diperbarui
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left">
              <thead>
                <tr className="border-b border-outline-variant/60 bg-surface-low/50 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                  <th className="px-5 py-3">Pesanan</th>
                  <th className="px-5 py-3">Pelanggan</th>
                  <th className="px-5 py-3">Kategori & Lokasi</th>
                  <th className="px-5 py-3">Jadwal</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/50">
                {jobsMasuk.map((job) => (
                  <tr key={job.id} className="hover:bg-surface-low/30">
                    <td className="px-5 py-4 align-top">
                      <p className="font-mono text-[13px] font-semibold text-primary">{job.id}</p>
                      <p className="mt-1 text-[12px] text-on-surface-variant">{job.total}</p>
                    </td>
                    <td className="px-5 py-4 align-top">
                      <p className="font-semibold text-on-surface">{job.pelanggan}</p>
                      <p className="text-[12px] text-on-surface-variant">{job.statusLabel}</p>
                    </td>
                    <td className="px-5 py-4 align-top">
                      <p className="font-medium text-on-surface">{job.kategori}</p>
                      <p className="mt-1 max-w-xs text-[12px] leading-relaxed text-on-surface-variant">{job.alamat}</p>
                    </td>
                            <td className="px-5 py-4 align-top text-[13px] text-on-surface-variant">
                              <p className="font-medium text-on-surface">{job.tanggal}</p>
                              {job.jam ? <p>{job.jam}</p> : null}
                            </td>
                    <td className="px-5 py-4 align-top">
                      <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => onOpenOrderDetail(job.id, "/tukang-pesanan")} className="rounded-lg border border-outline-variant/70 px-3 py-2 text-[12px] font-semibold text-on-surface hover:bg-surface-low">Detail</button>
                        <button type="button" disabled={job.accepted || acceptingId !== ""} onClick={() => void handleAccept(job.id)} className={`rounded-lg px-3 py-2 text-[12px] font-semibold transition-colors ${job.accepted || acceptingId !== "" ? "cursor-not-allowed bg-surface-container text-on-surface-variant" : "bg-primary text-on-primary hover:bg-primary-strong"}`}>
                          {job.accepted ? "Diterima" : acceptingId === job.id ? "Memproses..." : "Terima"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <div className="rounded-2xl border border-kuning-utama/25 bg-kuning-lembut/35 p-4 sm:p-5">
          <div className="flex gap-3">
            <span className="material-symbols-outlined text-warning">info</span>
            <p className="text-[13px] text-on-surface-variant"><span className="font-semibold text-on-surface">Catatan operasional:</span> Setelah menerima pesanan, lanjutkan ke Pekerjaan Aktif untuk checklist, nota material, dan serah terima.</p>
          </div>
        </div>
      </div>
    );
  };

  const renderAktif = () => {
    const activeJob = selectedAktif;
    return (
    <div className="mx-auto w-full max-w-[1400px] space-y-6 p-4 sm:p-6 lg:p-8 animate-fade-in">
      <PageHeader module="Pekerjaan" title="Pekerjaan Aktif" subtitle="Kelola eksekusi lapangan dan agenda kunjungan yang telah disepakati." />
      {workError ? (
        <div role="alert" className="border-2 border-error bg-red-50 px-4 py-3 text-body-sm text-error">{workError}</div>
      ) : null}
      {workSuccess ? (
        <div role="status" className="border-2 border-primary bg-hijau-muda px-4 py-3 text-body-sm text-primary-strong">{workSuccess}</div>
      ) : null}
      <TabBar<AktifTab>
        tabs={[
          { id: "tindakan", label: "Tindakan & Eksekusi Lapangan", icon: "build" },
          { id: "jadwal", label: "Jadwal & Agenda Kalender", icon: "event_available" },
        ]}
        active={aktifTab}
        onChange={setAktifTab}
      />

      {aktifTab === "tindakan" && !activeJob ? (
        <div className="border-2 border-dashed border-primary-strong bg-surface-low p-8 text-center">
          <p className="text-[1.15rem] font-semibold text-on-surface">Pekerjaan tidak ditemukan</p>
          <p className="mt-1 text-body-md text-primary-strong">Pilih pekerjaan yang ditugaskan kepada Anda.</p>
          <button type="button" onClick={() => onNavigate("/tukang-pesanan")} className="mt-4 border border-outline-variant/70 bg-primary px-4 py-2.5 text-[13px] font-semibold text-on-primary rounded-xl shadow-sm">
            Kembali ke Pesanan Masuk
          </button>
        </div>
      ) : aktifTab === "tindakan" && activeJob ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="space-y-3 xl:col-span-4">
            <div className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-4 shadow-sm">
              <p className="mb-2 text-[13px] font-semibold text-on-surface">Daftar Pekerjaan Ditangani</p>
              <div className="space-y-2">
                {jobsAktif.map((j) => (
                  <button key={j.id} type="button" onClick={() => setSelectedAktifId(j.id)} className={`w-full rounded-xl border p-3 text-left transition-colors ${selectedAktifId === j.id ? "border-primary bg-primary text-on-primary shadow-sm" : "border-outline-variant/60 bg-surface-low/30 hover:border-primary/30 hover:bg-hijau-muda/30"}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold">{j.id}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${selectedAktifId === j.id ? "bg-white/15 text-white" : j.statusRaw === "SELESAI" ? "bg-primary/10 text-primary" : j.status === "Menunggu Konfirmasi" ? "bg-kuning-lembut text-warning" : j.status === "Dikerjakan" ? "bg-hijau-muda text-primary-strong" : "bg-blue-50 text-info"}`}>
                        {j.statusRaw === "SELESAI" ? "Selesai" : j.status}
                      </span>
                    </div>
                    <p className="mt-1 text-[13px] font-semibold">{j.pelanggan}</p>
                    <p className={`text-[12px] ${selectedAktifId === j.id ? "text-white/85" : "text-on-surface-variant"}`}>{j.kategori}</p>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-4 xl:col-span-8">
            <div className="border border-outline-variant/70 bg-surface-lowest p-4 shadow-sm">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-primary-strong/30 pb-2">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Detail Pesanan Aktif</p>
                  <h2 className="text-headline-sm text-primary-strong">{activeJob.id} — {activeJob.pelanggan}</h2>
                </div>
                {statusBadge(activeJob)}
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 text-body-sm">
                <div className="border border-primary-strong/30 bg-surface-low p-2"><p className="text-label-sm text-on-surface-variant">Kategori</p><p className="font-semibold text-primary-strong">{activeJob.kategori}</p></div>
                <div className="border border-primary-strong/30 bg-surface-low p-2"><p className="text-label-sm text-on-surface-variant">Jadwal</p><p className="font-semibold text-primary-strong">{activeJob.jadwal}</p></div>
                <div className="border border-primary-strong/30 bg-surface-low p-2"><p className="text-label-sm text-on-surface-variant">Telepon Pelanggan</p><p className="font-semibold text-primary-strong">{activeJob.telepon}</p></div>
                <div className="border border-primary-strong/30 bg-surface-low p-2"><p className="text-label-sm text-on-surface-variant">Alamat</p><p className="font-semibold text-primary-strong">{activeJob.alamat}</p></div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(activeJob.alamat)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 border border-outline-variant/70 bg-primary px-3 py-2 text-[12px] font-semibold text-on-primary rounded-lg shadow-sm">
                  <span className="material-symbols-outlined text-[16px]">navigation</span>Navigasi ke Lokasi
                </a>
                <button type="button" onClick={() => alert(`Menghubungi ${activeJob.telepon}.`)} className="inline-flex items-center gap-1 border border-outline-variant/70 bg-surface-lowest px-3 py-2 text-[12px] font-semibold text-on-surface rounded-lg border border-outline-variant/70">
                  <span className="material-symbols-outlined text-[16px]">call</span>Hubungi Pelanggan
                </button>
                <button type="button" onClick={() => onOpenOrderDetail(activeJob.id, "/tukang-aktif", aktifTab)} className="inline-flex items-center gap-1 border border-outline-variant/70 bg-surface-lowest px-3 py-2 text-[12px] font-semibold text-on-surface rounded-lg border border-outline-variant/70">
                  <span className="material-symbols-outlined text-[16px]">open_in_new</span>Detail Pekerjaan
                </button>
              </div>
            </div>

            <div id="checklist-prosedur" className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm scroll-mt-24">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[13px] font-semibold text-on-surface">Checklist Prosedur Teknis</p>
                  <p className="text-[12px] text-on-surface-variant">Semua prosedur wajib harus selesai sebelum pekerjaan diserahkan.</p>
                </div>
                <span className="rounded-full bg-surface-container px-2.5 py-1 text-[11px] font-semibold text-on-surface-variant">
                  {activeJob.checklist.filter((c) => c.done).length}/{activeJob.checklist.length} selesai
                </span>
              </div>
              <div className="space-y-2">
                {activeJob.checklist.map((c) => (
                  <label key={c.id} className={`flex items-start gap-3 rounded-xl border p-3 text-body-sm transition-colors ${c.done ? "border-primary/20 bg-hijau-muda/40" : "border-outline-variant/60 bg-surface-low/30 hover:bg-surface-low/60"}`}>
                    <input type="checkbox" checked={c.done} disabled={Boolean(savingWork)} onChange={() => void toggleChecklist(activeJob.id, c.id)} className="mt-0.5 h-4 w-4 accent-primary disabled:cursor-not-allowed disabled:opacity-60" />
                    <span className={c.done ? "text-on-surface-variant line-through" : "text-on-surface"}>{c.label}</span>
                    <span className={`ml-auto shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${c.done ? "bg-primary/10 text-primary" : "bg-kuning-lembut text-warning"}`}>
                      {c.done ? "Selesai" : "Wajib"}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="border border-outline-variant/70 bg-surface-lowest p-4 shadow-sm">
              <p className="mb-1 text-[13px] font-semibold text-on-surface">Kirim Foto Nota</p>
              <p className="mb-3 text-body-sm text-on-surface-variant">Unggah foto nota atau bukti pembelian material yang berkaitan dengan pekerjaan ini.</p>
              <form onSubmit={submitNota} className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <label className="text-body-sm">
                  <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Nama Komponen</span>
                  <input value={nota.nama} onChange={(e) => setNota((p) => ({ ...p, nama: e.target.value }))} className="w-full border border-outline-variant/70 bg-surface-lowest px-3 py-2" placeholder="Contoh: Pipa PVC 1/2 inch" />
                </label>
                <label className="text-body-sm">
                  <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Harga (Rp)</span>
                  <input value={nota.harga} onChange={(e) => setNota((p) => ({ ...p, harga: e.target.value }))} className="w-full border border-outline-variant/70 bg-surface-lowest px-3 py-2" placeholder="Contoh: 45000" />
                </label>
                <label className="text-body-sm md:col-span-2">
                  <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Pilih foto nota</span>
                  <input
                    ref={notaFileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleNotaFileChange}
                    className="w-full border border-outline-variant/70 bg-surface-lowest px-3 py-2 text-body-sm"
                  />
                  <span className="mt-1 block text-label-sm text-on-surface-variant">Format JPG, PNG, atau WebP. Ukuran maksimal 5 MB.</span>
                  {notaFile ? <span className="mt-1 block text-label-sm text-on-surface-variant">File: {notaFile.name}</span> : null}
                  {notaPreview ? (
                    <Image src={notaPreview} alt="Preview foto nota" width={600} height={400} unoptimized className="mt-2 max-h-52 w-auto rounded-xl border border-outline-variant/60 object-contain" />
                  ) : null}
                </label>
                {notaFile ? (
                  <div className="md:col-span-2">
                    <button type="button" onClick={removeNotaFile} className="border border-outline-variant/70 px-3 py-2 text-label-sm font-semibold text-on-surface-variant">Hapus pilihan</button>
                  </div>
                ) : null}
                <div className="md:col-span-2 flex flex-wrap gap-2">
                  <button type="submit" disabled={Boolean(savingWork)} className="border border-outline-variant/70 bg-primary px-4 py-2 text-label-sm font-bold uppercase text-on-primary shadow-sm disabled:cursor-not-allowed disabled:opacity-60">{savingWork ? "Mengirim..." : "Kirim Nota ke Pelanggan"}</button>
                  {notaFile ? (
                    <button type="button" onClick={() => { if (notaFileInputRef.current) notaFileInputRef.current.click(); }} className="border border-outline-variant/70 px-4 py-2 text-label-sm font-bold uppercase text-on-surface-variant">Ganti file</button>
                  ) : null}
                  <span className="self-center text-label-sm text-on-surface-variant">Nota tersimpan pada pesanan dan dapat dilihat pelanggan.</span>
                </div>
              </form>
              {activeJob.notas.length > 0 ? (
                <div className="mt-3 border-t border-primary-strong/30 pt-2">
                  <p className="mb-1 text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Nota diajukan:</p>
                  <ul className="space-y-1 text-body-sm">
                    {activeJob.notas.map((n) => <li key={n.id} className="border border-primary-strong/20 bg-surface-low px-2 py-1">{n.nama} — {formatRp(n.harga)} {n.foto ? `(Struk: ${n.namaFile ?? n.foto})` : ""}</li>)}
                  </ul>
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap gap-2 rounded-2xl border border-outline-variant/60 bg-surface-low/40 p-5">
              <button type="button" onClick={() => void selesaiPekerjaan()} disabled={Boolean(submittingHandover || checkingCompletion || activeJob.submittedAt || activeJob.statusRaw === "SELESAI")} className="border border-outline-variant/70 bg-primary px-4 py-2.5 text-[13px] font-semibold text-on-primary rounded-xl shadow-sm disabled:cursor-not-allowed disabled:opacity-60">
                {checkingCompletion === activeJob.id ? "Memeriksa Status..." : submittingHandover === activeJob.id ? "Mengajukan..." : activeJob.statusRaw === "SELESAI" ? "Pekerjaan Selesai" : activeJob.submittedAt ? "Sudah Diajukan" : "Tandai Pekerjaan Selesai"}
              </button>
              <button type="button" onClick={() => setHandoverModalJob(activeJob)} className="border border-outline-variant/70 bg-kuning-utama px-4 py-2.5 text-[13px] font-semibold text-on-surface rounded-xl shadow-sm">Informasi Serah Terima</button>
              {activeJob.statusRaw === "MENUNGGU_SERAH_TERIMA" && activeJob.submittedAt ? (
                <p className="w-full text-[12px] text-warning">Diajukan pada {formatOrderDate(activeJob.submittedAt)}. Pelanggan akan transfer ke rekening platform; admin memverifikasi pembayaran sebelum pesanan selesai.</p>
              ) : activeJob.statusRaw === "SELESAI" ? (
                <p className="w-full text-[12px] text-primary">Pekerjaan telah dikonfirmasi selesai.</p>
              ) : (
                <p className="w-full text-[12px] text-on-surface-variant">Selesaikan seluruh prosedur wajib sebelum mengajukan serah terima. Status konfirmasi hanya muncul setelah pengajuan terkirim.</p>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="xl:col-span-8 border border-outline-variant/70 bg-surface-lowest p-4 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-primary-strong/30 pb-2">
              <div>
                <p className="text-[13px] font-semibold text-on-surface">Kalender Mingguan</p>
                <p className="text-label-sm text-on-surface-variant">{calendarWeekStartKey ? formatCalendarMonthYear(addDaysToDateKey(calendarWeekStartKey, 3)) : ""}</p>
              </div>
              <div className="flex flex-wrap justify-end gap-1">
                <button type="button" aria-label="Bulan sebelumnya" disabled={!calendarWeekStartKey} onClick={() => { if (!calendarWeekStartKey) return; setCalendarWeekStartKey(startOfWeekKey(shiftMonthDateKey(addDaysToDateKey(calendarWeekStartKey, 3), -1))); }} className="border border-outline-variant/70 px-2 py-1 text-label-sm text-on-surface-variant disabled:opacity-50">Bulan sebelumnya</button>
                <button type="button" aria-label="Minggu sebelumnya" disabled={!calendarWeekStartKey} onClick={() => { if (!calendarWeekStartKey) return; setCalendarWeekStartKey(addDaysToDateKey(calendarWeekStartKey, -7)); }} className="border border-outline-variant/70 px-2 py-1 text-label-sm text-on-surface-variant disabled:opacity-50">Minggu sebelumnya</button>
                <button type="button" onClick={() => { const today = getDateKeyInJakarta(); setCalendarTodayKey(today); setCalendarWeekStartKey(startOfWeekKey(today)); }} className="border border-outline-variant/70 px-2 py-1 text-label-sm font-semibold text-primary-strong">Hari ini</button>
                <button type="button" aria-label="Minggu berikutnya" disabled={!calendarWeekStartKey} onClick={() => { if (!calendarWeekStartKey) return; setCalendarWeekStartKey(addDaysToDateKey(calendarWeekStartKey, 7)); }} className="border border-outline-variant/70 px-2 py-1 text-label-sm text-on-surface-variant disabled:opacity-50">Minggu berikutnya</button>
                <button type="button" aria-label="Bulan berikutnya" disabled={!calendarWeekStartKey} onClick={() => { if (!calendarWeekStartKey) return; setCalendarWeekStartKey(startOfWeekKey(shiftMonthDateKey(addDaysToDateKey(calendarWeekStartKey, 3), 1))); }} className="border border-outline-variant/70 px-2 py-1 text-label-sm text-on-surface-variant disabled:opacity-50">Bulan berikutnya</button>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-label-sm">
              {["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"].map((d) => <div key={d} className="border border-primary-strong bg-surface-low py-1 font-bold text-primary-strong">{d}</div>)}
              {calendarWeekStartKey ? calendarWeekDays.map((dayKey) => {
                const dayEvents = calendarEventsForDay(dayKey);
                const isToday = dayKey === todayKey;
                return (
                  <div key={dayKey} aria-current={isToday ? "date" : undefined} className={`min-h-20 border border-primary-strong/40 p-1 text-left ${dayEvents.length ? "bg-hijau-muda" : "bg-surface-lowest"} ${isToday ? "ring-2 ring-primary" : ""}`}>
                    <span className="text-[12px] font-semibold text-primary">{Number(dayKey.slice(8, 10))}</span>
                    {isToday ? <span className="ml-1 text-[10px] font-semibold text-primary-strong">Hari ini</span> : null}
                    {dayEvents.map((event) => (
                      <div key={event.order.id} title={formatOrderSchedule(event.order.schedule)} className="mt-1 truncate border border-primary-strong bg-primary px-1 text-[10px] font-bold text-on-primary">
                        {event.timeKey ? `${event.timeKey.replace(":", ".")} ` : ""}{event.order.categoryLabel}
                      </div>
                    ))}
                  </div>
                );
              }) : <div className="col-span-7 py-8 text-center text-label-sm text-on-surface-variant">Memuat kalender...</div>}
            </div>
          </div>
          <div className="xl:col-span-4 space-y-4">
            <div className="border border-outline-variant/70 bg-surface-lowest p-4 shadow-sm">
              <p className="mb-2 text-[13px] font-semibold text-on-surface">Agenda Terdekat</p>
              <div className="space-y-2 text-body-sm">
                {upcomingAgenda.length === 0 ? (
                  <p className="border border-dashed border-primary-strong/50 bg-surface-low p-3 text-on-surface-variant">Belum ada jadwal pekerjaan.</p>
                ) : upcomingAgenda.map((agenda) => (
                  <div key={agenda.order.id} className="border border-primary-strong/30 bg-surface-low p-2">
                    <p className="text-[12px] font-semibold text-primary">{formatOrderSchedule(agenda.order.schedule)}</p>
                    <p>{agenda.order.categoryLabel}</p>
                    <span className="mt-1 inline-block border border-primary-strong bg-surface-lowest px-1 text-label-sm uppercase">{ORDER_STATUS_LABEL[agenda.order.status]}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="border border-outline-variant/70 bg-surface-lowest p-4 shadow-sm">
              <p className="mb-2 text-[13px] font-semibold text-on-surface">Jam Kerja Operasional</p>
              <div className="space-y-2 text-body-sm">
                <label className="flex items-center justify-between gap-2"><span>Senin - Jumat</span><span className="border border-primary-strong bg-surface-low px-2 py-0.5 text-label-sm font-bold">08:00 - 17:00</span></label>
                <label className="flex items-center justify-between gap-2"><span>Sabtu</span><span className="border border-primary-strong bg-surface-low px-2 py-0.5 text-label-sm font-bold">08:00 - 14:00</span></label>
                <label className="flex items-center justify-between gap-2"><span>Minggu</span><span className="border border-primary-strong bg-surface-low px-2 py-0.5 text-label-sm font-bold">Libur</span></label>
                <button type="button" onClick={() => alert("Pengaturan jam kerja tersimpan .")} className="mt-2 w-full border border-outline-variant/70 bg-surface px-2 py-1 text-label-sm font-bold uppercase hover:bg-surface-container">Simpan Jam Kerja</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {incompleteModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" role="dialog" aria-modal="true" aria-label="Prosedur belum selesai">
          <div className="w-full max-w-lg rounded-2xl border border-outline-variant/60 bg-surface-lowest p-6 shadow-xl animate-fade-in">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-kuning-lembut text-warning">
                <span className="material-symbols-outlined">warning</span>
              </div>
              <div>
                <h2 className="text-[1.2rem] font-semibold text-on-surface">Belum Bisa Menyelesaikan Pekerjaan</h2>
                <p className="mt-1 text-body-sm text-on-surface-variant">Masih ada prosedur teknis wajib yang belum diselesaikan. Selesaikan seluruh prosedur sebelum menandai pekerjaan selesai.</p>
              </div>
            </div>
            <div className="mt-4 rounded-xl border border-outline-variant/60 bg-surface-low/40 p-4">
              <p className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-on-surface-variant">Status Prosedur</p>
              <ul className="space-y-2">
                {incompleteModal.items.map((item) => (
                  <li key={item.id} className="flex items-center gap-2 text-[13px]">
                    <span className={`material-symbols-outlined text-[18px] ${item.done ? "text-primary" : "text-warning"}`}>
                      {item.done ? "check_circle" : "error"}
                    </span>
                    <span className={item.done ? "text-on-surface-variant line-through" : "font-medium text-on-surface"}>{item.label}</span>
                    {!item.done ? <span className="ml-auto rounded-full bg-kuning-lembut px-2 py-0.5 text-[11px] font-semibold text-warning">Belum selesai</span> : null}
                  </li>
                ))}
              </ul>
            </div>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setIncompleteModal(null)} className="rounded-xl border border-outline-variant/70 px-4 py-2.5 text-[13px] font-semibold text-on-surface hover:bg-surface-low">Tutup</button>
              <button type="button" onClick={() => { setIncompleteModal(null); setAktifTab("tindakan"); const el = document.getElementById("checklist-prosedur"); el?.scrollIntoView({ behavior: "smooth", block: "start" }); }} className="rounded-xl bg-primary px-4 py-2.5 text-[13px] font-semibold text-on-primary hover:bg-primary-strong">Kembali ke Prosedur</button>
            </div>
          </div>
        </div>
      ) : null}

      {confirmCompleteModal ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" role="dialog" aria-modal="true" aria-label="Konfirmasi penyelesaian">
          <div className="w-full max-w-lg rounded-2xl border border-outline-variant/60 bg-surface-lowest p-6 shadow-xl animate-fade-in">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-hijau-muda text-primary">
                <span className="material-symbols-outlined">verified</span>
              </div>
              <div>
                <h2 className="text-[1.2rem] font-semibold text-on-surface">Semua Prosedur Telah Diselesaikan</h2>
                <p className="mt-1 text-body-sm text-on-surface-variant">Pastikan pekerjaan sudah diperiksa dan siap diserahkan kepada pelanggan.</p>
              </div>
            </div>
            <div className="mt-4 rounded-xl bg-hijau-muda/50 p-4 text-[13px] text-primary-strong">
              <p className="font-semibold">{confirmCompleteModal.id} • {confirmCompleteModal.pelanggan}</p>
              <p className="mt-1 text-on-surface-variant">{confirmCompleteModal.checklist.length} prosedur wajib telah selesai.</p>
            </div>
            <label className="mt-4 block text-[13px]">
              <span className="mb-1 block font-semibold text-on-surface">Harga Jasa Final (Rp)</span>
              <input
                value={finalPrice}
                onChange={(event) => setFinalPrice(event.target.value)}
                inputMode="numeric"
                placeholder="Contoh: 100000"
                readOnly={typeof confirmCompleteModal.agreedServiceAmount === "number" && confirmCompleteModal.agreedServiceAmount > 0}
                className="w-full rounded-xl border border-outline-variant/70 bg-surface-lowest px-3 py-2"
              />
              {typeof confirmCompleteModal.agreedServiceAmount === "number" && confirmCompleteModal.agreedServiceAmount > 0 ? (
                <p className="mt-1 text-[11px] text-on-surface-variant">Nominal mengikuti harga yang telah disetujui pelanggan dan tidak dapat diubah.</p>
              ) : null}
            </label>
            {(() => {
              const service = Number(finalPrice.replace(/[^\d]/g, "")) || 0;
              return (
                <div className="mt-2 rounded-xl border border-dashed border-primary-strong/40 bg-surface-low p-3 text-[13px]">
                  <div className="flex justify-between"><span>Harga jasa</span><b>{formatRp(service)}</b></div>
                  <div className="flex justify-between"><span>Biaya layanan aplikasi</span><b>{formatRp(PLATFORM_FEE)}</b></div>
                  <div className="flex justify-between border-t border-primary-strong/30 pt-1 font-bold text-primary-strong"><span>Total tagihan pelanggan</span><b>{formatRp(service + PLATFORM_FEE)}</b></div>
                  <p className="mt-1 text-[11px] text-on-surface-variant">Pelanggan transfer total tagihan ke rekening platform; admin memverifikasi pembayaran.</p>
                </div>
              );
            })()}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setConfirmCompleteModal(null)} className="rounded-xl border border-outline-variant/70 px-4 py-2.5 text-[13px] font-semibold text-on-surface hover:bg-surface-low">Periksa Kembali</button>
              <button type="button" disabled={Boolean(submittingHandover)} onClick={() => void confirmSelesaiPekerjaan()} className="rounded-xl bg-primary px-4 py-2.5 text-[13px] font-semibold text-on-primary hover:bg-primary-strong disabled:opacity-60">
                {submittingHandover ? "Memproses..." : "Ya, Selesaikan Pekerjaan"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {handoverModalJob ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" role="dialog" aria-modal="true" aria-label="Serah Terima">
          <div className="w-full max-w-lg rounded-2xl border border-outline-variant/60 bg-surface-lowest p-6 shadow-xl animate-fade-in">
            <div className="flex items-center justify-between border-b border-outline-variant/60 pb-3">
              <h2 className="text-[1.15rem] font-semibold text-on-surface">Serah Terima Pekerjaan</h2>
              <button type="button" aria-label="Tutup serah terima" onClick={() => setHandoverModalJob(null)} className="rounded-lg p-1.5 text-on-surface-variant hover:bg-surface-low"><span className="material-symbols-outlined">close</span></button>
            </div>
            <div className="mt-4 space-y-2 text-[13px] text-on-surface">
              <p><span className="text-on-surface-variant">ID Pesanan:</span> <span className="font-semibold">{handoverModalJob.id}</span></p>
              <p><span className="text-on-surface-variant">Pelanggan:</span> <span className="font-semibold">{handoverModalJob.pelanggan}</span></p>
              <p><span className="text-on-surface-variant">Status:</span> <span className="font-semibold">{handoverModalJob.submittedAt ? "MENUNGGU SERAH TERIMA" : "Belum diajukan"}</span></p>
              {handoverModalJob.submittedAt ? <p><span className="text-on-surface-variant">Diajukan:</span> {formatOrderDate(handoverModalJob.submittedAt)}</p> : null}
              <div className="mt-3 rounded-xl border border-dashed border-outline-variant/70 bg-surface-low/40 p-5 text-center">
                <span className="material-symbols-outlined text-[36px] text-primary">payments</span>
                <p className="mt-2 font-semibold text-on-surface">Pembayaran Transfer</p>
                <p className="mt-1 text-body-sm text-on-surface-variant">Pelanggan transfer total tagihan (harga jasa final + biaya layanan) ke rekening platform. Admin memverifikasi bukti transfer sebelum pesanan selesai dan pendapatan jasa masuk ke saldo Anda.</p>
              </div>
              <p className="text-body-sm text-on-surface-variant">Anda tidak perlu mengonfirmasi pembayaran. Pantau status pesanan; pesanan selesai setelah admin menyetujui transfer pelanggan.</p>
            </div>
          </div>
        </div>
      ) : null}

      {priceProposalModalJob ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" role="dialog" aria-modal="true" aria-label="Ajukan Harga Jasa">
          <div className="w-full max-w-lg rounded-2xl border border-outline-variant/60 bg-surface-lowest p-6 shadow-xl animate-fade-in">
            <div className="flex items-center justify-between border-b border-outline-variant/60 pb-3">
              <h2 className="text-[1.15rem] font-semibold text-on-surface">Ajukan Harga Jasa</h2>
              <button type="button" aria-label="Tutup pengajuan harga" onClick={() => setPriceProposalModalJob(null)} className="rounded-lg p-1.5 text-on-surface-variant hover:bg-surface-low"><span className="material-symbols-outlined">close</span></button>
            </div>
            <div className="mt-4 space-y-2 text-[13px] text-on-surface">
              <p><span className="text-on-surface-variant">ID Pesanan:</span> <span className="font-semibold">{priceProposalModalJob.id}</span></p>
              <p><span className="text-on-surface-variant">Pelanggan:</span> <span className="font-semibold">{priceProposalModalJob.pelanggan}</span></p>
              <p className="text-body-sm text-on-surface-variant">Masukkan harga jasa akhir yang telah disepakati bersama pelanggan. Nominal ini akan diajukan untuk disetujui pelanggan sebelum serah terima dapat dilanjutkan.</p>
              <label className="mt-3 block text-[13px]">
                <span className="mb-1 block font-semibold text-on-surface">Nominal Harga Jasa (Rp)</span>
                <input
                  value={priceProposalAmount}
                  onChange={(event) => setPriceProposalAmount(event.target.value)}
                  inputMode="numeric"
                  placeholder="Contoh: 100000"
                  className="w-full rounded-xl border border-outline-variant/70 bg-surface-lowest px-3 py-2"
                  disabled={proposingPrice}
                />
              </label>
              {(() => {
                const amount = Number(priceProposalAmount.replace(/[^\d]/g, "")) || 0;
                return (
                  <div className="mt-2 rounded-xl border border-dashed border-primary-strong/40 bg-surface-low p-3 text-[13px]">
                    <div className="flex justify-between"><span>Harga jasa</span><b>{formatRp(amount)}</b></div>
                    <div className="flex justify-between"><span>Biaya layanan aplikasi</span><b>{formatRp(PLATFORM_FEE)}</b></div>
                    <div className="flex justify-between border-t border-primary-strong/30 pt-1 font-bold text-primary-strong"><span>Total tagihan pelanggan</span><b>{formatRp(amount + PLATFORM_FEE)}</b></div>
                  </div>
                );
              })()}
            </div>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setPriceProposalModalJob(null)} disabled={proposingPrice} className="rounded-xl border border-outline-variant/70 px-4 py-2.5 text-[13px] font-semibold text-on-surface hover:bg-surface-low disabled:opacity-60">Batal</button>
              <button type="button" disabled={proposingPrice} onClick={() => void handleProposePrice()} className={proposingPrice ? "rounded-xl bg-primary px-4 py-2.5 text-[13px] font-semibold text-on-primary hover:bg-primary-strong disabled:opacity-60 cursor-not-allowed" : "rounded-xl bg-primary px-4 py-2.5 text-[13px] font-semibold text-on-primary hover:bg-primary-strong disabled:opacity-60"}>
                {proposingPrice ? "Mengajukan..." : "Ajukan Harga"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
  const renderRiwayat = () => (
    <div className="mx-auto w-full max-w-[1400px] space-y-6 p-4 sm:p-6 lg:p-8 animate-fade-in">
      <PageHeader module="Riwayat" title="Riwayat Pekerjaan" subtitle="Pantau riwayat proyek, ulasan pelanggan, dan pengelolaan dompet." />
      <TabBar<RiwayatTab>
        tabs={[
          { id: "proyek", label: "Riwayat Proyek & Ulasan", icon: "fact_check" },
          { id: "dompet", label: "Dompet & Penarikan Saldo", icon: "account_balance_wallet" },
        ]}
        active={riwayatTab}
        onChange={(tab) => {
          setRiwayatTab(tab);
          onRiwayatTabChange(tab);
        }}
      />

      {riwayatTab === "proyek" ? (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-2xl border border-outline-variant/60 bg-surface-lowest shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-body-sm">
                <thead>
                  <tr className="border-b border-outline-variant/60 bg-surface-low/60 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                    <th className="border-r border-outline-variant/50 px-3 py-2">Pesanan</th>
                    <th className="border-r border-outline-variant/50 px-3 py-2">Tanggal</th>
                    <th className="border-r border-outline-variant/50 px-3 py-2">Pelanggan</th>
                    <th className="border-r border-outline-variant/50 px-3 py-2">Pekerjaan</th>
                    <th className="border-r border-outline-variant/50 px-3 py-2 text-right">Kotor</th>
                    <th className="border-r border-outline-variant/50 px-3 py-2 text-right">Komisi</th>
                    <th className="border-r border-outline-variant/50 px-3 py-2 text-right">Bersih</th>
                    <th className="px-3 py-2">Rating & Ulasan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/50">
                  {riwayatRows.map((r) => (
                    <tr key={r.id} className="hover:bg-surface-low">
                      <td className="border-r border-outline-variant/50 px-3 py-3 font-bold text-primary-strong">{r.id}</td>
                      <td className="border-r border-outline-variant/50 px-3 py-3">{r.tanggal}</td>
                      <td className="border-r border-outline-variant/50 px-3 py-3">{r.pelanggan}</td>
                      <td className="border-r border-outline-variant/50 px-3 py-3">{r.pekerjaan}</td>
                      <td className="border-r border-outline-variant/50 px-3 py-3 text-right">{formatRp(r.kotor)}</td>
                      <td className="border-r border-outline-variant/50 px-3 py-3 text-right text-error">-{formatRp(r.komisi)}</td>
                      <td className="border-r border-outline-variant/50 px-3 py-3 text-right font-bold text-primary-strong">{formatRp(r.bersih)}</td>
                      <td className="px-3 py-3">
                        <div className="text-[12px] font-semibold text-primary">{"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)}</div>
                        <p className="text-label-sm text-on-surface-variant">{r.ulasan}</p>
                        <button type="button" onClick={() => onOpenOrderDetail(r.id, "/tukang-riwayat", "proyek")} className="mt-1 border border-primary-strong px-2 py-0.5 text-label-sm uppercase hover:bg-surface-container">Detail Riwayat</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <p className="text-label-sm text-on-surface-variant">Data riwayat dan nominal dihitung dari pesanan tersimpan. Biaya layanan platform Rp2.000 per pekerjaan selesai.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="xl:col-span-5 space-y-4">
            <div className="border border-outline-variant/70 bg-surface-lowest p-4 shadow-sm">
              <p className="text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Saldo Siap Ditarik</p>
              <p className="text-headline-lg font-bold text-primary-strong">{formatRp(wallet.available)}</p>
              <p className="mt-1 text-body-sm text-on-surface-variant">Penarikan menunggu: <span className="font-bold text-primary-strong">{formatRp(wallet.held)}</span></p>
              <div className="mt-3 grid grid-cols-2 gap-2 text-body-sm">
                <div className="border border-primary-strong/30 bg-surface-low p-2">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Total Pendapatan</p>
                  <p className="font-bold text-primary-strong">{formatRp(wallet.earnings)}</p>
                </div>
                <div className="border border-primary-strong/30 bg-surface-low p-2">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Penarikan Berhasil</p>
                  <p className="font-bold text-primary-strong">{formatRp(wallet.withdrawn)}</p>
                </div>
              </div>
              <p className="mt-2 text-label-sm text-on-surface-variant">Saldo pendapatan berasal dari nilai jasa pesanan transfer yang telah diverifikasi admin. Biaya layanan Rp2.000 dipotong dari saldo deposit, bukan dari pendapatan. Pesanan tunai historis tidak dihitung ulang.</p>
            </div>
            <div className="border border-outline-variant/70 bg-surface-lowest p-4 shadow-sm">
              <p className="mb-2 text-[13px] font-semibold text-on-surface">Form Penarikan Dana</p>
              {withdrawError ? <div className="mb-2 border-2 border-error bg-red-50 px-3 py-2 text-body-sm font-bold text-error">{withdrawError}</div> : null}
              {withdrawSuccess ? <div className="mb-2 border-2 border-hijau-utama bg-hijau-muda px-3 py-2 text-body-sm font-bold text-hijau-tua">{withdrawSuccess}</div> : null}
              <form onSubmit={submitWithdraw} className="space-y-3">
                <label className="block text-body-sm">
                  <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Nominal Penarikan</span>
                  <input value={withdraw.nominal} onChange={(e) => setWithdraw((p) => ({ ...p, nominal: e.target.value }))} placeholder="Contoh: Rp 200.000" className="w-full border border-outline-variant/70 bg-surface-lowest px-3 py-2" />
                </label>
                <div className="rounded-xl border border-primary-strong/30 bg-surface-low px-3 py-2 text-body-sm text-on-surface-variant">
                  Isi rekening tujuan penarikan. Data rekening tidak disimpan sebagai pilihan palsu; admin memverifikasi nomor dan nama pemilik.
                </div>
                <div className="space-y-3 border border-primary-strong/30 bg-surface-low p-3">
                  <label className="block text-body-sm">
                    <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Bank</span>
                    <input value={withdraw.customBank} onChange={(e) => setWithdraw((p) => ({ ...p, customBank: e.target.value }))} placeholder="Contoh: BNI" className="w-full border border-outline-variant/70 bg-surface-lowest px-3 py-2" />
                  </label>
                  <label className="block text-body-sm">
                    <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Nomor Rekening</span>
                    <input value={withdraw.customNumber} onChange={(e) => setWithdraw((p) => ({ ...p, customNumber: e.target.value }))} placeholder="Contoh: 1234567890" className="w-full border border-outline-variant/70 bg-surface-lowest px-3 py-2" />
                  </label>
                  <label className="block text-body-sm">
                    <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Nama Pemilik</span>
                    <input value={withdraw.customName} onChange={(e) => setWithdraw((p) => ({ ...p, customName: e.target.value }))} placeholder="Contoh: Budi Santoso" className="w-full border border-outline-variant/70 bg-surface-lowest px-3 py-2" />
                  </label>
                </div>
                <button type="submit" disabled={withdrawing} className="w-full border border-outline-variant/70 bg-primary px-4 py-2.5 text-[13px] font-semibold text-on-primary rounded-xl shadow-sm disabled:cursor-not-allowed disabled:opacity-60">
                  {withdrawing ? "Mengajukan..." : "Ajukan Penarikan"}
                </button>
                <p className="text-label-sm text-on-surface-variant">Maksimal penarikan: {formatRp(wallet.available)}. Satu penarikan menunggu diproses dalam satu waktu.</p>
              </form>
            </div>
          </div>
          <div className="xl:col-span-7 space-y-4">
            <div className="border border-outline-variant/70 bg-surface-lowest p-4 shadow-sm">
              <p className="mb-2 text-[13px] font-semibold text-on-surface">Riwayat Mutasi Saldo</p>
              <div className="space-y-2">
                {mutasiRows.length ? (
                  mutasiRows.map((m) => (
                    <div key={m.id} className="flex items-center justify-between gap-2 border border-primary-strong/30 bg-surface-low p-2 text-body-sm">
                      <div>
                        <p className="font-semibold text-primary-strong">{m.ket}</p>
                        <p className="text-label-sm text-on-surface-variant">{m.tanggal}</p>
                      </div>
                      <span className={`text-label-md font-bold ${m.tipe === "keluar" ? "text-error" : m.tipe === "ditolak" ? "text-hijau-tua" : m.tipe === "escrow" ? "text-on-surface-variant" : "text-primary-strong"}`}>{m.nominal}</span>
                    </div>
                  ))
                ) : (
                  <p className="border border-dashed border-primary-strong/50 bg-surface-low p-3 text-body-sm text-on-surface-variant">Belum ada mutasi saldo.</p>
                )}
              </div>
            </div>
            <div className="border border-outline-variant/70 bg-surface-lowest p-4 shadow-sm">
              <p className="mb-2 text-[13px] font-semibold text-on-surface">Riwayat Pengajuan Penarikan</p>
              <div className="space-y-2">
                {withdrawals.filter((item) => item.tukangId === tukang.id).length ? (
                  withdrawals
                    .filter((item) => item.tukangId === tukang.id)
                    .map((item) => (
                      <div key={item.id} className="border border-primary-strong/30 bg-surface-low p-3 text-body-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-bold text-primary-strong">{item.id} — {formatRp(item.amount)}</p>
                            <p className="text-label-sm text-on-surface-variant">{item.account} • {formatOrderDate(item.updatedAt)}</p>
                          </div>
                          {withdrawalBadge(item.status)}
                        </div>
                        {item.status === "MENUNGGU" ? (
                          <p className="mt-2 text-[12px] text-on-surface-variant">Menunggu persetujuan admin.</p>
                        ) : null}
                        {item.status === "DISETUJUI" && !item.reviewedBy ? (
                          <p className="mt-2 text-[12px] text-warning">Histori lama: tidak mengurangi saldo pendapatan baru karena belum memiliki catatan ledger.</p>
                        ) : null}
                        {item.status === "DITOLAK" && item.rejectionReason ? (
                          <p className="mt-2 text-[12px] text-error">Alasan: {item.rejectionReason}</p>
                        ) : null}
                      </div>
                    ))
                ) : (
                  <p className="border border-dashed border-primary-strong/50 bg-surface-low p-3 text-body-sm text-on-surface-variant">Belum ada pengajuan penarikan.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
  const renderDetail = () => {
    const originLabel =
      returnPath === "/tukang-aktif"
        ? "Pekerjaan Aktif"
        : returnPath === "/tukang-riwayat"
          ? "Riwayat Pekerjaan"
          : "Pesanan Masuk";
    const originTab = returnTab ? ` · ${returnTab}` : "";

    if (!detailOrder || !detailVisible) {
      return (
        <div className="mx-auto w-full max-w-[1400px] space-y-6 p-4 sm:p-6 lg:p-8 animate-fade-in">
          <PageHeader
            module="Pekerjaan"
            title="Detail Pesanan"
            subtitle={`Dibuka dari ${originLabel}${originTab}. ID pesanan tidak ditemukan atau bukan milik Anda.`}
            right={
              <button type="button" onClick={onBackFromDetail} className="inline-flex items-center gap-2 border border-outline-variant/70 bg-surface px-4 py-2 text-[13px] font-semibold text-on-surface shadow-sm hover:bg-surface-container">
                <span className="material-symbols-outlined text-[18px]">arrow_back</span>
                Kembali
              </button>
            }
          />
          <div className="border-2 border-dashed border-primary-strong bg-surface-low p-8 text-center">
            <p className="text-[1.15rem] font-semibold text-on-surface">Pesanan tidak ditemukan</p>
            <p className="mt-1 text-body-md text-primary-strong">Klik detail dari daftar pesanan yang tersedia.</p>
            <button type="button" onClick={onBackFromDetail} className="mt-4 border border-outline-variant/70 bg-primary px-4 py-2.5 text-[13px] font-semibold text-on-primary rounded-xl shadow-sm">
              Kembali ke {originLabel}
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="mx-auto w-full max-w-[1400px] space-y-6 p-4 sm:p-6 lg:p-8 animate-fade-in">
        <PageHeader
          module="Pekerjaan"
          title="Detail Pesanan"
          subtitle={`Dibuka dari ${originLabel}${originTab}. Data diambil dari ID ${detailOrder.id}.`}
          right={
            <button type="button" onClick={onBackFromDetail} className="inline-flex items-center gap-2 border border-outline-variant/70 bg-surface px-4 py-2 text-[13px] font-semibold text-on-surface shadow-sm hover:bg-surface-container">
              <span className="material-symbols-outlined text-[18px]">arrow_back</span>
              Kembali
            </button>
          }
        />
        {acceptError ? (
          <div className="border-2 border-error bg-red-50 px-4 py-3 text-body-sm font-bold text-error">{acceptError}</div>
        ) : null}
        <div className="border border-outline-variant/70 bg-surface-lowest p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-primary-strong/30 pb-3">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">{detailOrder.id}</p>
              <h2 className="text-[1.5rem] font-semibold text-on-surface">{detailOrder.categoryLabel}</h2>
            </div>
            <span className="inline-block border border-outline-variant/70 bg-surface-low px-3 py-1 text-label-sm font-bold uppercase text-primary-strong">
              {ORDER_STATUS_LABEL[detailOrder.status]}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 text-body-sm">
            <div className="border border-primary-strong/30 bg-surface-low p-2"><p className="text-label-sm text-on-surface-variant">Pelanggan</p><p className="font-semibold text-primary-strong">{detailOrder.customerName}</p></div>
            <div className="border border-primary-strong/30 bg-surface-low p-2"><p className="text-label-sm text-on-surface-variant">Jadwal</p><p className="font-semibold text-primary-strong">{formatOrderSchedule(detailOrder.schedule)}</p></div>
            <div className="border border-primary-strong/30 bg-surface-low p-2 md:col-span-2"><p className="text-label-sm text-on-surface-variant">Alamat</p><p className="font-semibold text-primary-strong">{detailOrder.address}</p></div>
            <div className="border border-primary-strong/30 bg-surface-low p-2 md:col-span-2"><p className="text-label-sm text-on-surface-variant">Deskripsi</p><p className="font-semibold text-primary-strong">{detailOrder.description}</p></div>
            <div className="border border-primary-strong/30 bg-surface-low p-2"><p className="text-label-sm text-on-surface-variant">Tukang Ditugaskan</p><p className="font-semibold text-primary-strong">{detailOrder.tukangName ?? "Belum ditugaskan"}</p></div>
            <div className="border border-primary-strong/30 bg-surface-low p-2"><p className="text-label-sm text-on-surface-variant">Total Biaya</p><p className="font-bold text-primary-strong">{formatRp(detailOrder.bill ? detailOrder.bill.totalAmount : detailOrder.totalCost)}</p></div>
          </div>
          <div className="mt-4">
            <p className="mb-2 text-[13px] font-semibold text-on-surface">Rincian Biaya</p>
            <div className="space-y-1">
              {detailOrder.costBreakdown.map((item, index) => (
                <div key={`${item.label}-${index}`} className="flex items-center justify-between gap-2 border border-primary-strong/30 bg-surface-low px-3 py-2 text-body-sm">
                  <span>{item.label}</span>
                  <span className="font-bold text-primary-strong">{formatRp(item.amount)}</span>
                </div>
              ))}
            </div>
          </div>
          {detailOrder.review ? (
            <div className="mt-4 border border-primary-strong/30 bg-surface-low p-3 text-body-sm">
              <p className="text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Ulasan Pelanggan</p>
              <p className="font-bold text-primary-strong">{"★".repeat(detailOrder.review.rating)}{"☆".repeat(5 - detailOrder.review.rating)}</p>
              <p>{detailOrder.review.comment}</p>
            </div>
          ) : null}
          <div className="mt-4 flex flex-wrap gap-2">
            {detailOrder.status === "MENUNGGU_TUKANG" ? (
              <button type="button" onClick={() => handleAccept(detailOrder.id)} disabled={Boolean(acceptingId)} className="border border-outline-variant/70 bg-primary px-4 py-2.5 text-[13px] font-semibold text-on-primary rounded-xl shadow-sm disabled:cursor-not-allowed disabled:opacity-60">
                {acceptingId === detailOrder.id ? "Menerima..." : "Terima Pesanan"}
              </button>
            ) : null}
            {detailOrder.status === "SELESAI" ? (
              <button type="button" onClick={() => onSelectOrder(detailOrder.id, "/tukang-riwayat", "proyek")} className="border border-outline-variant/70 bg-surface-lowest px-4 py-2 text-[13px] font-semibold text-on-surface shadow-sm">
                Buka Riwayat
              </button>
            ) : detailOrder.status === "DITERIMA" || detailOrder.status === "DALAM_PENGERJAAN" || detailOrder.status === "MENUNGGU_SERAH_TERIMA" ? (
              <button type="button" onClick={() => onSelectOrder(detailOrder.id, "/tukang-aktif", "tindakan")} className="border border-outline-variant/70 bg-surface-lowest px-4 py-2 text-[13px] font-semibold text-on-surface shadow-sm">
                Buka Pekerjaan Aktif
              </button>
            ) : null}
            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(detailOrder.address)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 border border-outline-variant/70 bg-surface-lowest px-4 py-2 text-[13px] font-semibold text-on-surface shadow-sm">
              <span className="material-symbols-outlined text-[18px]">navigation</span>
              Navigasi ke Lokasi
            </a>
          </div>
        </div>
      </div>
    );
  };

  const saveProfil = async (event: React.FormEvent) => {
    event.preventDefault();
    if (profilBusy) return;
    const name = profilForm.name.trim();
    if (name.length < 3) {
      setProfilError("Nama lengkap minimal 3 karakter.");
      return;
    }
    setProfilBusy(true);
    setProfilError("");
    setProfilSuccess("");
    const supabase = createClient();
    const { error } = await supabase
      .from("profiles")
      .update({
        full_name: name,
        phone: profilForm.phone.trim() || null,
        address: profilForm.address.trim() || null,
      })
      .eq("id", user.id);
    setProfilBusy(false);
    if (error) {
      setProfilError(error.message);
      return;
    }
    setProfilSuccess("Profil tersimpan. Muat ulang halaman untuk memperbarui nama di seluruh panel.");
  };

  const renderProfil = () => {
    const myOrders = orders.filter((order) => order.tukangId === tukang.id);
    const completed = myOrders.filter((order) => order.status === "SELESAI");
    const ratings = completed
      .map((order) => order.review?.rating)
      .filter((rating): rating is number => typeof rating === "number");
    const avgRating = ratings.length
      ? (ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length).toFixed(1)
      : "-";
    const skills = [...new Set(myOrders.map((order) => order.categoryLabel))];
    const joined = user.createdAt ? formatOrderDate(user.createdAt) : "-";
    const verified = user.approval_status === "approved";

    return (
      <div className="mx-auto w-full max-w-[1400px] space-y-6 p-4 sm:p-6 lg:p-8 animate-fade-in">
        <PageHeader module="PROFIL" title="Profil & Portofolio Tukang" subtitle="Informasi mitra dan dokumentasi pekerjaan. Diakses via Topbar." />
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="xl:col-span-4 space-y-4">
            <div className="border border-outline-variant/70 bg-surface-lowest p-4 shadow-sm">
              <div className="mb-3 flex items-center gap-3">
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary text-on-primary"><span className="material-symbols-outlined text-[32px]">construction</span></div>
                <div>
                  <p className="text-headline-sm text-primary-strong">{user.name}</p>
                  <p className="text-label-sm text-on-surface-variant">ID: {user.id.slice(0, 8)} • {verified ? "Mitra Terverifikasi" : "Menunggu Verifikasi"}</p>
                </div>
              </div>
              <div className="space-y-2 text-body-sm">
                <div className="flex justify-between gap-3 border-b border-primary-strong/20 pb-1"><span className="text-on-surface-variant">Keahlian</span><span className="text-right font-semibold text-primary-strong">{skills.length ? skills.join(", ") : "Belum ada riwayat"}</span></div>
                <div className="flex justify-between gap-3 border-b border-primary-strong/20 pb-1"><span className="text-on-surface-variant">Area Layanan</span><span className="text-right font-semibold text-primary-strong">{user.address || "-"}</span></div>
                <div className="flex justify-between gap-3 border-b border-primary-strong/20 pb-1"><span className="text-on-surface-variant">Pekerjaan Selesai</span><span className="font-semibold text-primary-strong">{completed.length}</span></div>
                <div className="flex justify-between gap-3"><span className="text-on-surface-variant">Rating</span><span className="font-semibold text-primary-strong">{avgRating} / 5.0 ({ratings.length} ulasan)</span></div>
              </div>
            </div>
            <div className="border border-outline-variant/70 bg-surface-lowest p-4 shadow-sm">
              <p className="mb-2 text-[13px] font-semibold text-on-surface">Status Akun</p>
              <ul className="space-y-1 text-body-sm">
                <li className="flex items-center gap-2"><span className="material-symbols-outlined text-[18px] text-primary-strong">verified_user</span>{verified ? "Akun disetujui admin" : "Menunggu persetujuan admin"}</li>
                <li className="flex items-center gap-2"><span className="material-symbols-outlined text-[18px] text-primary-strong">toggle_on</span>{user.is_active ? "Akun aktif" : "Akun dinonaktifkan"}</li>
                <li className="flex items-center gap-2"><span className="material-symbols-outlined text-[18px] text-primary-strong">mail</span>{user.email}</li>
              </ul>
            </div>
          </div>
          <div className="xl:col-span-8 space-y-4">
            <form onSubmit={saveProfil} className="border border-outline-variant/70 bg-surface-lowest p-4 shadow-sm">
              <p className="mb-2 text-[13px] font-semibold text-on-surface">Kelola Profil</p>
              {profilError ? <p role="alert" className="mb-2 border border-red-200 bg-red-50 px-3 py-2 text-body-sm text-error">{profilError}</p> : null}
              {profilSuccess ? <p role="status" className="mb-2 border border-primary/20 bg-hijau-muda px-3 py-2 text-body-sm text-primary">{profilSuccess}</p> : null}
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2 text-body-sm">
                <label className="border border-primary-strong/30 bg-surface-low p-2">
                  <span className="block text-label-sm text-on-surface-variant">Nama Lengkap</span>
                  <input value={profilForm.name} onChange={(event) => setProfilForm((prev) => ({ ...prev, name: event.target.value }))} className="mt-1 w-full bg-transparent font-semibold outline-none" />
                </label>
                <label className="border border-primary-strong/30 bg-surface-low p-2">
                  <span className="block text-label-sm text-on-surface-variant">Email (tidak dapat diubah)</span>
                  <span className="font-semibold">{user.email}</span>
                </label>
                <label className="border border-primary-strong/30 bg-surface-low p-2">
                  <span className="block text-label-sm text-on-surface-variant">No. Telepon</span>
                  <input value={profilForm.phone} onChange={(event) => setProfilForm((prev) => ({ ...prev, phone: event.target.value }))} inputMode="tel" placeholder="0812..." className="mt-1 w-full bg-transparent font-semibold outline-none" />
                </label>
                <label className="border border-primary-strong/30 bg-surface-low p-2">
                  <span className="block text-label-sm text-on-surface-variant">Alamat Layanan</span>
                  <input value={profilForm.address} onChange={(event) => setProfilForm((prev) => ({ ...prev, address: event.target.value }))} placeholder="Kota / area layanan" className="mt-1 w-full bg-transparent font-semibold outline-none" />
                </label>
                <div className="border border-primary-strong/30 bg-surface-low p-2">
                  <span className="block text-label-sm text-on-surface-variant">Bergabung</span>
                  <span className="font-semibold">{joined}</span>
                </div>
                <div className="flex items-end justify-end p-2">
                  <button type="submit" disabled={profilBusy} className="rounded-lg bg-primary px-4 py-2 text-[13px] font-semibold text-on-primary disabled:opacity-60">
                    {profilBusy ? "Menyimpan..." : "Simpan Profil"}
                  </button>
                </div>
              </div>
            </form>
            <div className="border border-outline-variant/70 bg-surface-lowest p-4 shadow-sm">
              <p className="mb-2 text-[13px] font-semibold text-on-surface">Portofolio Pekerjaan Selesai</p>
              {completed.length === 0 ? (
                <p className="border border-dashed border-primary-strong/50 bg-surface-low p-4 text-body-sm text-on-surface-variant">
                  Belum ada pekerjaan selesai. Portofolio akan muncul otomatis dari riwayat pekerjaan Anda.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {completed.slice(0, 6).map((order) => (
                    <div key={order.id} className="border border-primary-strong/30 bg-surface-low p-3 text-body-sm">
                      <p className="font-semibold text-primary-strong">{order.categoryLabel}</p>
                      <p className="text-label-sm text-on-surface-variant">{order.id.slice(0, 8)} • {formatOrderDate(order.updatedAt || order.createdAt)}</p>
                      <p className="text-label-sm text-primary">{"★".repeat(order.review?.rating ?? 0)}{"☆".repeat(5 - (order.review?.rating ?? 0))}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const content = {
    dashboard: renderDashboard,
    pesanan: renderPesananMasuk,
    aktif: renderAktif,
    detail: renderDetail,
    riwayat: renderRiwayat,
    membership: () => (
      <MembershipPanel user={user} onNavigate={onNavigate} onChanged={() => setFinanceVersion((v) => v + 1)} />
    ),
    deposit: () => (
      <DepositPanel user={user} onNavigate={onNavigate} onChanged={() => setFinanceVersion((v) => v + 1)} />
    ),
    profil: renderProfil,
  }[view];

  const shellActiveId =
    view === "profil"
      ? "dashboard"
      : view === "detail"
        ? returnPath === "/tukang-aktif"
          ? "aktif"
          : returnPath === "/tukang-riwayat"
            ? "riwayat"
            : "pesanan"
        : view;

  return (
    <DashboardShell
      sections={SECTIONS}
      activeId={shellActiveId}
      user={{ name: user.name, id: `ID: ${user.id.slice(0, 8)}`, icon: "construction" }}
      onNavigate={onNavigate}
      onProfileClick={() => onNavigate("/tukang-profil")}
      profileActive={view === "profil"}
    >
      {content()}
    </DashboardShell>
  );
}
