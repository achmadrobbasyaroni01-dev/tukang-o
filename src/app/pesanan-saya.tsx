"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { AppRoute } from "./navigation";
import { DashboardShell, type NavSection } from "./components/shell";
import {
  ORDER_STATUS_LABEL,
  approveOrderPrice,
  canCancelOrder,
  cancelOrder,
  clarifyPaymentReport,
  fetchPaymentReports,
  formatOrderDate,
  formatOrderSchedule,
  formatRupiah,
  getOrderNotaPhotoUrl,
  rejectOrderPrice,
  reportTransferPayment,
  submitOrderReview,
  useOrders,
  type PaymentReport,
  type OrderStatus,
} from "./order-store";
import type { AuthSession } from "./auth";

const SECTIONS: NavSection[] = [
  {
    title: "Menu Pelanggan",
    items: [
      { id: "dashboard", path: "/pelanggan", label: "Dashboard", icon: "grid_view" },
      { id: "buat-pesanan", path: "/formulir", label: "Buat Pesanan", icon: "add_circle" },
      { id: "pesanan-saya", path: "/pesanan-saya", label: "Pesanan Saya", icon: "assignment" },
      { id: "riwayat", path: "/riwayat", label: "Riwayat Transaksi", icon: "receipt_long" },
      { id: "profil", path: "/pelanggan-profil", label: "Profil Saya", icon: "person" },
    ],
  },
];

const PLATFORM_BANK_ACCOUNT_RAW = process.env.NEXT_PUBLIC_PLATFORM_BANK_ACCOUNT?.trim() ?? "";
const PLATFORM_BANK_ACCOUNT = PLATFORM_BANK_ACCOUNT_RAW || "Rekening platform belum diatur oleh admin.";
const PLATFORM_BANK_CONFIGURED = PLATFORM_BANK_ACCOUNT_RAW.length > 0;

const STATUS_CLASS: Record<OrderStatus, string> = {
  MENUNGGU_TUKANG: "bg-kuning-lembut text-warning",
  DITERIMA: "bg-blue-50 text-info",
  DALAM_PENGERJAAN: "bg-hijau-muda text-primary-strong",
  MENUNGGU_SERAH_TERIMA: "bg-kuning-lembut text-warning",
  SELESAI: "bg-primary/10 text-primary",
  DIBATALKAN: "bg-red-50 text-error",
};

function StatusBadge({ status }: { status: OrderStatus }) {
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${STATUS_CLASS[status]}`}>{ORDER_STATUS_LABEL[status]}</span>;
}

function NotaAttachment({ foto, label }: { foto: string; label: string }) {
  const [url, setUrl] = useState("");
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let active = true;
    void getOrderNotaPhotoUrl(foto)
      .then((signedUrl) => {
        if (!active) return;
        if (signedUrl) setUrl(signedUrl);
        else setLoadError("File nota tidak dapat dibuka.");
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLoadError(error instanceof Error ? error.message : "Gagal memuat nota.");
      });
    return () => {
      active = false;
    };
  }, [foto]);

  if (loadError) return <span role="alert" className="mt-1 block text-error">{loadError}</span>;
  if (!url) return <span className="mt-1 block text-on-surface-variant">Memuat nota...</span>;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="mt-1 inline-block font-semibold text-primary underline">
      {label}
    </a>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-primary-strong py-2 last:border-0">
      <span className="text-label-sm uppercase tracking-wider text-outline">{label}</span>
      <span className="text-body-md font-semibold text-primary-strong">{value}</span>
    </div>
  );
}

interface PesananSayaProps {
  onNavigate: (path: AppRoute) => void;
  user: AuthSession;
}

export default function PesananSaya({ onNavigate, user }: PesananSayaProps) {
  const { orders, refresh } = useOrders();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmingHandover, setConfirmingHandover] = useState(false);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [priceBusy, setPriceBusy] = useState(false);
  const [reports, setReports] = useState<PaymentReport[]>([]);
  const [reportVersion, setReportVersion] = useState(0);
  const [clarificationNote, setClarificationNote] = useState("");
  const [transferForm, setTransferForm] = useState({ reference: "", proof: "", note: "" });

  useEffect(() => {
    let active = true;
    fetchPaymentReports()
      .then((items) => {
        if (active) setReports(items);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [reportVersion, selectedId]);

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

  const customerId = user.id;
  const myOrders = orders
    .filter((order) => order.customerId === customerId)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  const selected = selectedId
    ? myOrders.find((order) => order.id === selectedId) ?? null
    : null;
  const selectedReport = selected
    ? reports.find((item) => item.orderId === selected.id)
    : undefined;

  const openDetail = (id: string) => {
    setSelectedId(id);
    setRating(0);
    setComment("");
    setError("");
    setSuccess("");
    setCancelDialogOpen(false);
  };

  const backToList = () => {
    setSelectedId(null);
    setRating(0);
    setComment("");
    setError("");
    setSuccess("");
    setCancelDialogOpen(false);
  };

  const submitReview = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected || submitting) return;
    setError("");
    setSuccess("");

    if (rating < 1 || rating > 5) {
      setError("Pilih rating 1 sampai 5 bintang.");
      return;
    }
    if (comment.trim().length < 3) {
      setError("Komentar ulasan minimal 3 karakter.");
      return;
    }

    setSubmitting(true);
    try {
      const result = await submitOrderReview(selected.id, customerId, {
        rating,
        comment: comment.trim(),
      });
      if (!result.ok) {
        setError(result.reason);
        return;
      }
      setSuccess(result.alreadyReviewed ? "Ulasan sudah tersimpan sebelumnya." : "Ulasan berhasil disimpan.");
      setRating(0);
      setComment("");
    } catch {
      setError("Gagal menyimpan ulasan. Silakan coba lagi.");
    } finally {
      setSubmitting(false);
    }
  };

  const batalkanPesanan = async () => {
    if (!selected || cancelling || !canCancelOrder(selected, customerId)) return;
    setCancelling(true);
    setError("");
    setSuccess("");
    try {
      const result = await cancelOrder(selected.id, customerId);
      if (!result.ok) {
        setError(result.reason);
        return;
      }
      refresh();
      setCancelDialogOpen(false);
      setSuccess("Pesanan berhasil dibatalkan.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Gagal membatalkan pesanan. Silakan coba lagi.");
    } finally {
      setCancelling(false);
    }
  };

  const handleApprovePrice = async () => {
    if (!selected || priceBusy) return;
    if (!window.confirm(`Setujui harga jasa ${formatRupiah(selected.proposedServiceAmount ?? 0)} untuk pesanan ${selected.id}?`)) return;
    setPriceBusy(true);
    setError("");
    setSuccess("");
    const result = await approveOrderPrice(selected.id);
    setPriceBusy(false);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setSuccess("Harga jasa disetujui. Tukang dapat melanjutkan pekerjaan.");
  };

  const handleRejectPrice = async () => {
    if (!selected || priceBusy) return;
    const reason = window.prompt("Alasan penolakan harga (opsional):");
    if (reason === null) return;
    setPriceBusy(true);
    setError("");
    setSuccess("");
    const result = await rejectOrderPrice(selected.id, reason);
    setPriceBusy(false);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setSuccess("Pengajuan harga ditolak. Tukang dapat mengajukan ulang nominal.");
  };

  const kirimKlarifikasi = async (report: PaymentReport) => {
    if (confirmingHandover || !clarificationNote.trim()) return;
    setError("");
    setSuccess("");
    setConfirmingHandover(true);
    try {
      const result = await clarifyPaymentReport(report.id, clarificationNote);
      if (!result.ok) {
        setError(result.reason);
        return;
      }
      setClarificationNote("");
      setReportVersion((value) => value + 1);
      setSuccess("Klarifikasi terkirim. Admin akan meninjau kembali laporan Anda.");
    } catch {
      setError("Gagal mengirim klarifikasi. Silakan coba lagi.");
    } finally {
      setConfirmingHandover(false);
    }
  };

  const laporkanTransfer = async () => {
    if (!selected || confirmingHandover) return;
    if (selected.status !== "MENUNGGU_SERAH_TERIMA") return;
    if (!PLATFORM_BANK_CONFIGURED) {
      setError("Rekening platform belum diatur oleh admin. Jangan melakukan transfer sebelum rekening tujuan resmi diinformasikan admin.");
      return;
    }
    if (!transferForm.reference.trim() && !transferForm.proof.trim()) {
      setError("Isi referensi atau bukti transfer terlebih dahulu.");
      return;
    }
    setError("");
    setSuccess("");
    setConfirmingHandover(true);
    try {
      const result = await reportTransferPayment(
        selected.id,
        transferForm.reference,
        transferForm.proof,
        transferForm.note,
      );
      if (!result.ok) {
        setError(result.reason);
        return;
      }
      setTransferForm({ reference: "", proof: "", note: "" });
      setReportVersion((value) => value + 1);
      setSuccess("Laporan transfer terkirim. Admin akan memverifikasi; pesanan selesai setelah pembayaran disetujui.");
    } catch {
      setError("Gagal mengirim laporan transfer. Silakan coba lagi.");
    } finally {
      setConfirmingHandover(false);
    }
  };

  return (
    <DashboardShell
      sections={SECTIONS}
      activeId="pesanan-saya"
      user={{ name: user.name, id: `ID: ${user.id.slice(0, 8)}`, icon: "person" }}
      onNavigate={onNavigate}
      onProfileClick={() => onNavigate("/pelanggan-profil")}
    >
      <div className="flex min-h-[calc(100vh-4rem)] flex-col gap-6 bg-surface-lowest p-6 md:p-8">
        <div className="flex flex-col justify-between gap-4 border-b border-outline-variant/60 pb-4 md:flex-row md:items-end">
          <div>
            <div className="mb-1 inline-block bg-kuning-utama/20 px-3 py-1 text-[12px] font-semibold text-primary-strong font-semibold text-on-primary">
              Modul Pelanggan
            </div>
            <h1 className="mt-1 text-[clamp(1.6rem,2.6vw,2.2rem)] font-bold tracking-tight text-on-surface">
              {selected ? `Detail Pesanan ${selected.id}` : "Pesanan Saya"}
            </h1>
            <p className="mt-1 max-w-2xl text-body-md text-primary-strong">
              {selected
                ? "Informasi lengkap pesanan dan ulasan berdasarkan data order-store."
                : "Seluruh pesanan yang dibuat oleh akun pelanggan ini."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {selected ? (
              <button
                type="button"
                onClick={backToList}
                className="inline-flex items-center gap-2 border border-outline-variant/70 bg-primary px-4 py-2 text-label-md font-bold uppercase text-on-primary shadow-sm hover:bg-surface-lowest hover:text-primary-strong"
              >
                <span className="material-symbols-outlined text-[18px]">arrow_back</span>
                <span>Kembali ke Pesanan Saya</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate("/pelanggan")}
                className="inline-flex items-center gap-2 border border-outline-variant/70 bg-surface-lowest px-4 py-2 text-[13px] font-semibold text-on-surface shadow-sm hover:bg-hijau-muda"
              >
                <span className="material-symbols-outlined text-[18px]">dashboard</span>
                <span>Dashboard</span>
              </button>
            )}
          </div>
        </div>

        {selected ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between border-b border-outline-variant/60 pb-2">
                <h2 className="text-[1.1rem] font-semibold text-on-surface">Informasi Pesanan</h2>
                <StatusBadge status={selected.status} />
              </div>
              <InfoRow label="ID Pesanan" value={selected.id} />
              <InfoRow label="Kategori" value={selected.categoryLabel} />
              <InfoRow label="Deskripsi Pekerjaan" value={selected.description} />
              <InfoRow label="Alamat Pengerjaan" value={selected.address} />
              <InfoRow label="Jadwal Pengerjaan" value={formatOrderSchedule(selected.schedule)} />
              <InfoRow label="Tanggal Pemesanan" value={formatOrderDate(selected.createdAt)} />
              {canCancelOrder(selected, customerId) ? (
                <div className="mt-4">
                  <button
                    type="button"
                    onClick={() => setCancelDialogOpen(true)}
                    disabled={cancelling}
                    className="border border-error bg-red-50 px-4 py-2 text-label-sm font-bold uppercase text-error hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Batalkan Pesanan
                  </button>
                </div>
              ) : null}
            </section>

            <section className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between border-b border-outline-variant/60 pb-2">
                <h2 className="text-[1.1rem] font-semibold text-on-surface">Penugasan & Biaya</h2>
                <span className="material-symbols-outlined text-[20px] text-primary-strong">engineering</span>
              </div>
              <InfoRow label="Tukang" value={selected.tukangName ?? "Belum ditugaskan"} />
              <InfoRow label="Pembaruan Terakhir" value={formatOrderDate(selected.updatedAt)} />
              <div className="mt-3 rounded-xl border border-outline-variant/60 bg-surface-low p-3 text-body-sm">
                <p className="text-label-sm font-bold uppercase tracking-wide text-on-surface">Harga Jasa Final</p>
                {selected.bill ? (
                  <div className="mt-2 space-y-1 text-primary-strong">
                    <p>Status: <b>HARGA FINAL</b></p>
                    <p>Harga jasa final: <b>{formatRupiah(selected.bill.serviceAmount)}</b></p>
                  </div>
                ) : selected.priceStatus === "DISEPAKATI" ? (
                  <div className="mt-2 space-y-1 text-primary-strong">
                    <p>Status: <b>DISEPAKATI</b>{selected.agreedAt ? ` • ${formatOrderDate(selected.agreedAt)}` : ""}</p>
                    <p>Harga jasa disepakati: <b>{formatRupiah(selected.agreedServiceAmount ?? 0)}</b></p>
                    {(selected.agreedBreakdown.length ? selected.agreedBreakdown : selected.costBreakdown).length ? (
                      <ul className="mt-1 space-y-1">
                        {(selected.agreedBreakdown.length ? selected.agreedBreakdown : selected.costBreakdown).map((item, index) => (
                          <li key={`${item.label}-${index}`} className="flex justify-between gap-3 border-b border-dashed border-primary-strong/40 pb-1">
                            <span>{item.label}</span><span className="font-semibold">{formatRupiah(item.amount)}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : selected.priceStatus === "DIAJUKAN" ? (
                  <div className="mt-2 space-y-2 text-primary-strong">
                    <p>Status: <b>DIAJUKAN TUKANG</b>{selected.proposedAt ? ` • ${formatOrderDate(selected.proposedAt)}` : ""}</p>
                    <p>Nominal jasa diajukan: <b>{formatRupiah(selected.proposedServiceAmount ?? 0)}</b></p>
                    {selected.proposedNote ? <p className="text-on-surface-variant">Catatan tukang: {selected.proposedNote}</p> : null}
                    {selected.proposedBreakdown.length ? (
                      <ul className="space-y-1">
                        {selected.proposedBreakdown.map((item, index) => (
                          <li key={`${item.label}-${index}`} className="flex justify-between gap-3 border-b border-dashed border-primary-strong/40 pb-1">
                            <span>{item.label}</span><span className="font-semibold">{formatRupiah(item.amount)}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button type="button" disabled={priceBusy} onClick={() => void handleApprovePrice()} className="rounded-lg bg-primary px-3 py-2 text-[12px] font-semibold text-on-primary disabled:opacity-60">Setujui Harga</button>
                      <button type="button" disabled={priceBusy} onClick={() => void handleRejectPrice()} className="rounded-lg border border-outline-variant bg-surface-lowest px-3 py-2 text-[12px] font-semibold text-on-surface disabled:opacity-60">Tolak Harga</button>
                    </div>
                  </div>
                ) : selected.priceStatus === "DITOLAK" ? (
                  <div className="mt-2 space-y-1 text-primary-strong">
                    <p>Status: <b>DITOLAK</b></p>
                    <p>Nominal terakhir diajukan: <b>{formatRupiah(selected.proposedServiceAmount ?? 0)}</b></p>
                    {selected.priceRejectedReason ? <p className="text-on-surface-variant">Alasan: {selected.priceRejectedReason}</p> : null}
                    <p className="text-on-surface-variant">Tunggu tukang mengajukan ulang harga.</p>
                  </div>
                ) : (
                  <div className="mt-2 text-on-surface-variant">
                    <p><b>Harga jasa final belum dicatat.</b> Tukang akan mengisi nominal setelah pekerjaan selesai; tagihan final muncul di bawah.</p>
                    {selected.priceHistory.some((h) => h.type === "LEGACY_ESTIMATE") ? (
                      <p className="mt-2 text-[12px]">Catatan data lama: estimasi awal bukan harga final. Harga final diisi tukang setelah pekerjaan selesai.</p>
                    ) : null}
                  </div>
                )}
              </div>
              {selected.bill ? (
                <div className="mt-3 rounded-xl border border-primary/20 bg-hijau-muda/40 p-3 text-body-sm text-primary-strong">
                  <div className="mb-1 flex items-center justify-between">
                    <p className="font-bold uppercase tracking-wide">Tagihan Final</p>
                    <span className="rounded border border-primary/30 bg-surface-lowest px-2 py-0.5 text-label-sm font-semibold">
                      {selected.bill.paymentStatus === "PAID"
                        ? selected.bill.paymentMethod === "CASH"
                          ? "LUNAS (TUNAI HISTORIS)"
                          : "LUNAS"
                        : selected.bill.paymentStatus === "CASH_CONFIRMED"
                          ? "DIKONFIRMASI TUKANG (HISTORIS)"
                          : "MENUNGGU VERIFIKASI TRANSFER"}
                    </span>
                  </div>
                  <div className="flex justify-between border-b border-dashed border-primary-strong/40 py-1"><span>Harga jasa final</span><b>{formatRupiah(selected.bill.serviceAmount)}</b></div>
                  <div className="flex justify-between border-b border-dashed border-primary-strong/40 py-1"><span>Biaya layanan aplikasi</span><b>{formatRupiah(selected.bill.platformFee)}</b></div>
                  <div className="flex justify-between py-1 font-bold"><span>{selected.bill.paymentMethod === "CASH" && selected.bill.paymentStatus === "PAID" ? "Total tagihan (tunai historis)" : "Total tagihan (transfer)"}</span><b>{formatRupiah(selected.bill.totalAmount)}</b></div>
                  {selected.bill.paymentStatus !== "PAID" ? (
                    <p className="text-label-sm text-on-surface-variant">Transfer ke: {PLATFORM_BANK_ACCOUNT}</p>
                  ) : selected.bill.paymentMethod === "CASH" ? (
                    <p className="text-label-sm text-on-surface-variant">Pembayaran tunai historis sudah lunas; data lama tidak diubah.</p>
                  ) : null}
                  {selected.bill.paidAt ? <p className="text-label-sm text-on-surface-variant">Pembayaran terverifikasi {formatOrderDate(selected.bill.paidAt)}</p> : null}
                </div>
              ) : (
                <p className="mt-2 rounded-lg border border-dashed border-outline-variant bg-surface-low p-2 text-body-sm text-on-surface-variant">
                  Tagihan final akan muncul setelah tukang menyelesaikan pekerjaan dan mencatat harga jasa final.
                </p>
              )}
              <div className="mt-3 border border-dashed border-primary-strong bg-surface-low p-3 text-body-sm text-primary-strong">
                Riwayat status lengkap tidak tersedia pada struktur data saat ini. Status terkini:{" "}
                <strong>{ORDER_STATUS_LABEL[selected.status]}</strong>.
              </div>
            </section>

            <section className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm lg:col-span-2">
              <div className="mb-3 flex items-center justify-between border-b border-outline-variant/60 pb-2">
                <h2 className="text-[1.1rem] font-semibold text-on-surface">Serah Terima & Bukti Pekerjaan</h2>
                <span className="material-symbols-outlined text-[20px] text-primary-strong">fact_check</span>
              </div>
              <InfoRow
                label="Status Serah Terima"
                value={
                  selected.handover?.paymentConfirmedAt || selected.handover?.confirmedAt
                    ? "DIKONFIRMASI"
                    : selected.status === "MENUNGGU_SERAH_TERIMA"
                      ? "MENUNGGU SERAH TERIMA"
                      : "BELUM DIAJUKAN"
                }
              />
              {selected.handover?.submittedAt ? (
                <InfoRow label="Diajukan Tukang" value={`${selected.handover.submittedByName} · ${formatOrderDate(selected.handover.submittedAt)}`} />
              ) : null}
              {selected.handover?.paymentConfirmedAt ? (
                <InfoRow
                  label="Pembayaran Dikonfirmasi"
                  value={`${selected.handover.paymentConfirmedByName ?? "-"} · ${formatOrderDate(selected.handover.paymentConfirmedAt)}`}
                />
              ) : selected.handover?.confirmedAt ? (
                <InfoRow label="Dikonfirmasi Pelanggan (data lama)" value={`${selected.handover.confirmedByName ?? user.name} · ${formatOrderDate(selected.handover.confirmedAt)}`} />
              ) : null}
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <div>
                  <p className="mb-1 text-label-sm uppercase tracking-wider text-outline">Checklist Prosedur Teknis</p>
                  {selected.checklist?.length ? (
                    <ul className="space-y-1 text-body-sm text-primary-strong">
                      {selected.checklist.map((item) => (
                        <li key={item.id} className="flex justify-between gap-2 border-b border-dashed border-primary-strong/40 py-1">
                          <span>{item.label}</span>
                          <span className="font-bold">{item.done ? "SELESAI" : "BELUM"}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-body-sm text-on-surface-variant">Checklist belum tersedia.</p>
                  )}
                </div>
                <div>
                  <p className="mb-1 text-label-sm uppercase tracking-wider text-outline">Nota Material</p>
                  {selected.notas?.length ? (
                    <ul className="space-y-1 text-body-sm text-primary-strong">
                      {selected.notas.map((item) => (
                        <li key={item.id} className="border-b border-dashed border-primary-strong/40 py-1">
                          <p>{item.nama} — <span className="font-bold">{formatRupiah(item.harga)}</span></p>
                          {item.foto ? <NotaAttachment foto={item.foto} label={item.namaFile ?? item.nama} /> : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-body-sm text-on-surface-variant">Tidak ada nota material.</p>
                  )}
                </div>
              </div>
              {selected.status === "MENUNGGU_SERAH_TERIMA" ? (
                <div className="mt-4 border-t border-primary-strong/40 pt-3">
                  <p className="mb-2 text-body-sm text-primary-strong">
                    Periksa tagihan final di atas. Transfer total tagihan ke rekening platform
                    (harga jasa + biaya layanan aplikasi), lalu isi referensi atau bukti transfer.
                    Admin akan memverifikasi pembayaran sebelum pesanan diselesaikan.
                  </p>
                  {!selected.bill ? (
                    <p className="mb-2 border border-dashed border-outline-variant bg-surface-low px-3 py-2 text-body-sm text-on-surface-variant">
                      Tukang belum membuat tagihan final. Tunggu hingga tukang menyelesaikan pekerjaan.
                    </p>
                  ) : selected.bill.paymentStatus === "PAID" ? (
                    <p className="mb-2 border border-dashed border-primary/30 bg-hijau-muda px-3 py-2 text-body-sm text-primary-strong">
                      Pembayaran sudah terverifikasi admin. Pesanan selesai.
                    </p>
                  ) : (
                    <>
                      {PLATFORM_BANK_CONFIGURED ? (
                        <div className="mb-2 border border-dashed border-accent/50 bg-kuning-lembut px-3 py-2 text-body-sm text-on-surface">
                          <p>Transfer ke: <b>{PLATFORM_BANK_ACCOUNT}</b></p>
                          <p>Nominal: <b>{formatRupiah(selected.bill.totalAmount)}</b></p>
                        </div>
                      ) : (
                        <div role="alert" className="mb-2 border border-red-200 bg-red-50 px-3 py-2 text-body-sm text-error">
                          Rekening platform belum diatur oleh admin. Jangan melakukan transfer sebelum rekening tujuan resmi diinformasikan.
                        </div>
                      )}
                      {selectedReport ? (
                        <div className="mb-2 border border-dashed border-primary-strong/50 bg-surface-low px-3 py-2 text-body-sm text-primary-strong">
                          <p>
                            {selectedReport.status === "PENDING"
                              ? "Laporan transfer sedang diperiksa admin."
                              : selectedReport.status === "NEEDS_CLARIFICATION"
                                ? `Admin meminta klarifikasi${selectedReport.decisionReason ? `: ${selectedReport.decisionReason}` : "."}`
                                : selectedReport.status === "APPROVED"
                                  ? "Pembayaran transfer disetujui admin."
                                  : `Laporan ditolak${selectedReport.decisionReason ? `: ${selectedReport.decisionReason}` : "."}`}
                          </p>
                          {selectedReport.paymentReference ? <p className="mt-1 text-on-surface-variant">Referensi: {selectedReport.paymentReference}</p> : null}
                          {selectedReport.status === "NEEDS_CLARIFICATION" ? (
                            <div className="mt-2 space-y-2">
                              <textarea
                                value={clarificationNote}
                                onChange={(event) => setClarificationNote(event.target.value)}
                                rows={2}
                                placeholder="Tambahkan bukti atau keterangan klarifikasi"
                                className="w-full border border-outline-variant/70 bg-surface-lowest px-3 py-2 text-body-sm"
                              />
                              <button
                                type="button"
                                onClick={() => void kirimKlarifikasi(selectedReport)}
                                disabled={confirmingHandover || !clarificationNote.trim()}
                                className="border border-outline-variant/70 bg-primary px-3 py-1.5 text-label-sm font-bold uppercase text-on-primary disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {confirmingHandover ? "Mengirim..." : "Kirim Klarifikasi"}
                              </button>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                      {!selectedReport || selectedReport.status === "REJECTED" ? (
                        <div className="space-y-2">
                          <label className="block text-body-sm">
                            <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Referensi Transfer</span>
                            <input
                              value={transferForm.reference}
                              onChange={(event) => setTransferForm((prev) => ({ ...prev, reference: event.target.value }))}
                              placeholder="Masukkan nomor referensi / berita transfer"
                              className="w-full border border-outline-variant/70 bg-surface-lowest px-3 py-2 text-body-sm"
                            />
                          </label>
                          <label className="block text-body-sm">
                            <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Bukti Transfer</span>
                            <input
                              value={transferForm.proof}
                              onChange={(event) => setTransferForm((prev) => ({ ...prev, proof: event.target.value }))}
                              placeholder="Isi nama pengirim, bank, dan waktu transfer"
                              className="w-full border border-outline-variant/70 bg-surface-lowest px-3 py-2 text-body-sm"
                            />
                          </label>
                          <label className="block text-body-sm">
                            <span className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-on-surface-variant">Catatan (opsional)</span>
                            <textarea
                              value={transferForm.note}
                              onChange={(event) => setTransferForm((prev) => ({ ...prev, note: event.target.value }))}
                              rows={2}
                              className="w-full border border-outline-variant/70 bg-surface-lowest px-3 py-2 text-body-sm"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => void laporkanTransfer()}
                            disabled={confirmingHandover || !PLATFORM_BANK_CONFIGURED || (!transferForm.reference.trim() && !transferForm.proof.trim())}
                            className="border border-outline-variant/70 bg-kuning-utama px-4 py-2 text-label-md font-bold uppercase text-on-surface shadow-sm disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {confirmingHandover ? "Mengirim..." : "Kirim Laporan Transfer"}
                          </button>
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              ) : null}
            </section>

            {cancelDialogOpen && selected && canCancelOrder(selected, customerId) ? (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" role="dialog" aria-modal="true" aria-labelledby="cancel-order-title">
                <div className="w-full max-w-lg rounded-2xl border border-outline-variant/60 bg-surface-lowest p-6 shadow-xl animate-fade-in">
                  <h2 id="cancel-order-title" className="text-[1.2rem] font-semibold text-on-surface">Batalkan pesanan ini?</h2>
                  <p className="mt-2 text-body-sm text-on-surface-variant">Apakah kamu yakin ingin membatalkan pesanan ini? Tindakan ini tidak dapat dilakukan kembali.</p>
                  {error ? <div role="alert" className="mt-4 border-2 border-error bg-red-50 px-3 py-2 text-body-sm text-error">{error}</div> : null}
                  <div className="mt-5 flex flex-wrap justify-end gap-2">
                    <button type="button" onClick={() => setCancelDialogOpen(false)} disabled={cancelling} className="rounded-xl border border-outline-variant/70 px-4 py-2.5 text-[13px] font-semibold text-on-surface hover:bg-surface-low disabled:opacity-60">Kembali</button>
                    <button type="button" onClick={() => void batalkanPesanan()} disabled={cancelling} className="rounded-xl bg-error px-4 py-2.5 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60">Ya, Batalkan Pesanan</button>{cancelling ? <span role="status" className="self-center text-body-sm text-on-surface-variant">Memproses...</span> : null}
                  </div>
                </div>
              </div>
            ) : null}

            {error || success ? (
              <div className="lg:col-span-2">
                {error ? <div role="alert" className="border-2 border-error bg-red-50 px-3 py-2 text-body-sm text-error">{error}</div> : null}
                {success ? <div role="status" className="border-2 border-primary bg-hijau-muda px-3 py-2 text-body-sm text-primary-strong">{success}</div> : null}
              </div>
            ) : null}

            <section id="ulasan" className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm lg:col-span-2">
              <div className="mb-4 flex items-center justify-between border-b border-outline-variant/60 pb-2">
                <h2 className="text-[1.1rem] font-semibold text-on-surface">Ulasan Pelanggan</h2>
                <span className="material-symbols-outlined text-[20px] text-primary-strong">star</span>
              </div>

              {selected.review ? (
                <div className="border-2 border-primary bg-hijau-muda p-4">
                  <p className="text-label-sm font-bold uppercase text-primary-strong">Ulasan Anda</p>
                  <p className="mt-1 text-body-lg font-bold text-kuning-utama">
                    {"★".repeat(selected.review.rating)}
                    {"☆".repeat(5 - selected.review.rating)}
                  </p>
                  <p className="mt-2 text-body-md text-primary-strong">{selected.review.comment}</p>
                  <p className="mt-2 text-label-sm text-outline">
                    Dikirim pada {formatOrderDate(selected.review.createdAt)} · Tidak dapat dikirim ulang.
                  </p>
                </div>
              ) : selected.status !== "SELESAI" ? (
                <div className="border-2 border-dashed border-primary-strong bg-surface-low p-4 text-body-md text-primary-strong">
                  Ulasan tersedia setelah pekerjaan selesai. Status saat ini:{" "}
                  <strong>{ORDER_STATUS_LABEL[selected.status]}</strong>.
                </div>
              ) : (
                <form onSubmit={submitReview} className="space-y-4" noValidate>
                  {error ? (
                    <div role="alert" className="border-2 border-error bg-red-50 px-3 py-2 text-body-sm text-error">
                      {error}
                    </div>
                  ) : null}
                  {success ? (
                    <div role="status" className="border-2 border-primary bg-hijau-muda px-3 py-2 text-body-sm text-primary-strong">
                      {success}
                    </div>
                  ) : null}
                  <div>
                    <p className="mb-2 text-label-md font-bold text-primary-strong">Rating</p>
                    <div className="flex flex-wrap gap-1">
                      {[1, 2, 3, 4, 5].map((value) => (
                        <button
                          key={value}
                          type="button"
                          aria-label={`Bintang ${value}`}
                          aria-pressed={rating === value}
                          onClick={() => setRating(value)}
                          className={`flex h-10 w-10 items-center justify-center border border-outline-variant/70 text-[20px] ${
                            value <= rating ? "bg-kuning-utama text-on-surface" : "bg-surface-lowest text-outline"
                          }`}
                        >
                          ★
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="block">
                    <span className="mb-2 block text-label-md font-bold text-primary-strong">Komentar</span>
                    <textarea
                      name="comment"
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder="Ceritakan pengalaman Anda terhadap pekerjaan ini"
                      rows={3}
                      className="w-full border border-outline-variant/70 bg-surface-lowest px-3 py-2 text-body-md text-on-surface placeholder:text-outline focus:outline-none focus:ring-2 focus:ring-primary/20"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="border border-outline-variant/70 bg-primary px-4 py-2 text-label-md font-bold uppercase text-on-primary shadow-sm disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {submitting ? "Menyimpan..." : "Kirim Ulasan"}
                  </button>
                </form>
              )}
            </section>
          </div>
        ) : myOrders.length === 0 ? (
          <div className="border-2 border-dashed border-primary-strong bg-surface-low p-8 text-center">
            <span className="material-symbols-outlined text-[40px] text-primary-strong">inbox</span>
            <h2 className="mt-2 text-[1.1rem] font-semibold text-on-surface">Belum ada pesanan</h2>
            <p className="mt-1 text-body-md text-primary-strong">
              Pesanan yang Anda buat akan muncul di halaman ini setelah tersimpan.
            </p>
            <button
              type="button"
              onClick={() => onNavigate("/formulir")}
              className="mt-4 border border-outline-variant/70 bg-primary px-4 py-2 text-label-md font-bold uppercase text-on-primary shadow-sm"
            >
              Buat Pesanan Baru
            </button>
          </div>
        ) : (
          <section className="rounded-2xl border border-outline-variant/60 bg-surface-lowest shadow-sm">
            <div className="flex items-center justify-between border-b border-outline-variant/60 bg-surface-low px-4 py-2">
              <h2 className="text-[1.1rem] font-semibold text-on-surface">Daftar Pesanan</h2>
              <span className="border border-primary-strong bg-surface-lowest px-2 text-label-sm text-primary-strong">
                {myOrders.length} Data
              </span>
            </div>
            <div className="w-full overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-outline-variant/60 bg-surface-lowest">
                    <th className="border-r border-outline-variant/50 px-4 py-3 text-[13px] font-semibold text-on-surface">ID</th>
                    <th className="border-r border-outline-variant/50 px-4 py-3 text-[13px] font-semibold text-on-surface">Kategori</th>
                    <th className="min-w-[280px] border-r border-outline-variant/50 px-4 py-3 text-[13px] font-semibold text-on-surface">Deskripsi</th>
                    <th className="border-r border-outline-variant/50 px-4 py-3 text-[13px] font-semibold text-on-surface">Tanggal</th>
                    <th className="border-r border-outline-variant/50 px-4 py-3 text-[13px] font-semibold text-on-surface">Jadwal</th>
                    <th className="border-r border-outline-variant/50 px-4 py-3 text-[13px] font-semibold text-on-surface">Status</th>
                    <th className="border-r border-outline-variant/50 px-4 py-3 text-[13px] font-semibold text-on-surface">Tukang</th>
                    <th className="px-4 py-3 text-center text-[13px] font-semibold text-on-surface">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/50">
                  {myOrders.map((order) => (
                    <tr key={order.id} className="hover:bg-surface-low">
                      <td className="whitespace-nowrap border-r border-outline-variant/50 px-4 py-3 font-mono text-body-sm font-bold text-primary-strong">
                        {order.id}
                      </td>
                      <td className="border-r border-outline-variant/50 px-4 py-3 text-body-sm font-semibold text-primary-strong">
                        {order.categoryLabel}
                      </td>
                      <td className="border-r border-outline-variant/50 px-4 py-3 text-body-sm text-primary-strong">
                        {order.description}
                      </td>
                      <td className="whitespace-nowrap border-r border-outline-variant/50 px-4 py-3 text-body-sm text-primary-strong">
                        {formatOrderDate(order.createdAt)}
                      </td>
                      <td className="whitespace-nowrap border-r border-outline-variant/50 px-4 py-3 text-body-sm text-primary-strong">
                        {formatOrderSchedule(order.schedule)}
                      </td>
                      <td className="border-r border-outline-variant/50 px-4 py-3 text-center">
                        <StatusBadge status={order.status} />
                      </td>
                      <td className="border-r border-outline-variant/50 px-4 py-3 text-body-sm text-primary-strong">
                        {order.tukangName ?? "Belum ditugaskan"}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-2">
                          <button
                            type="button"
                            onClick={() => openDetail(order.id)}
                            className="border border-outline-variant/70 bg-surface-lowest px-3 py-1 text-label-sm font-bold uppercase text-primary-strong hover:bg-hijau-muda"
                          >
                            Detail
                          </button>
                          {order.status === "MENUNGGU_SERAH_TERIMA" ? (
                            <button
                              type="button"
                              onClick={() => openDetail(order.id)}
                              className="border border-outline-variant/70 bg-kuning-utama px-3 py-1 text-label-sm font-bold uppercase text-on-surface hover:bg-kuning-lembut"
                            >
                              Konfirmasi
                            </button>
                          ) : order.status === "SELESAI" ? (
                            <button
                              type="button"
                              onClick={() => openDetail(order.id)}
                              className="border border-outline-variant/70 bg-kuning-utama px-3 py-1 text-label-sm font-bold uppercase text-on-surface hover:bg-kuning-lembut"
                            >
                              Ulasan
                            </button>
                          ) : (
                            <span className="text-center text-label-sm text-outline">Menunggu selesai</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </DashboardShell>
  );
}
