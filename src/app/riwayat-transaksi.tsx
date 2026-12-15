"use client";

import { useState } from "react";
import type { AppRoute } from "./navigation";
import { DashboardShell, type NavSection } from "./components/shell";
import { formatOrderDate, formatRupiah, useOrders } from "./order-store";
import type { AuthSession } from "./auth";

interface Transaction {
  id: number;
  kode: string;
  tanggal: string;
  pekerjaan: string;
  kategori: string;
  harga: string;
  hargaJasa: string;
  biayaLayanan: string;
  totalTagihan: string;
  statusBayar: string;
  status: "selesai" | "dibatalkan";
}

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

export default function RiwayatTransaksi({
  onNavigate,
  user,
}: {
  onNavigate: (path: AppRoute) => void;
  user: AuthSession;
}) {
  const [filter, setFilter] = useState<"semua" | "selesai" | "dibatalkan">("semua");
  const [search, setSearch] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  const pageSize = 10;
  const { orders } = useOrders();
  const transactions: Transaction[] = orders
    .filter(
      (order) =>
        order.customerId === user.id &&
        (order.status === "SELESAI" || order.status === "DIBATALKAN"),
    )
    .map((order, index) => ({
      id: index + 1,
      kode: order.id,
      tanggal: formatOrderDate(order.createdAt),
      pekerjaan: order.description,
      kategori: order.categoryLabel,
      harga: formatRupiah(order.totalCost),
      hargaJasa: order.bill ? formatRupiah(order.bill.serviceAmount) : "-",
      biayaLayanan: order.bill ? formatRupiah(order.bill.platformFee) : "-",
      totalTagihan: order.bill ? formatRupiah(order.bill.totalAmount) : formatRupiah(order.totalCost),
      statusBayar: order.bill
        ? order.bill.paymentStatus === "PAID"
          ? "LUNAS"
          : order.bill.paymentStatus === "CASH_CONFIRMED"
            ? "DIKONFIRMASI"
            : "BELUM DIBAYAR"
        : order.status === "SELESAI"
          ? "TANPA TAGIHAN"
          : "-",
      status: order.status === "SELESAI" ? "selesai" : "dibatalkan",
    }));
  const completedCount = transactions.filter((transaction) => transaction.status === "selesai").length;
  const cancelledCount = transactions.filter((transaction) => transaction.status === "dibatalkan").length;
  const totalAmount = orders
    .filter((order) => order.customerId === user.id && order.status === "SELESAI")
    .reduce((sum, order) => sum + (order.bill?.totalAmount ?? order.totalCost), 0);

  const downloadCsv = () => {
    const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
    const lines = [
      ["Nomor", "ID Pesanan", "Tanggal", "Kategori", "Pekerjaan", "Harga Jasa", "Biaya Layanan", "Total Tagihan", "Status Bayar", "Status Pesanan"],
      ...filtered.map((t) => [
        String(t.id),
        t.kode,
        t.tanggal,
        t.kategori,
        t.pekerjaan,
        t.hargaJasa,
        t.biayaLayanan,
        t.totalTagihan,
        t.statusBayar,
        t.status === "selesai" ? "SELESAI" : "DIBATALKAN",
      ]),
    ];
    const content = "\uFEFF" + lines.map((line) => line.map(escape).join(",")).join("\r\n");
    const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `riwayat-transaksi-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  };

  const filtered = transactions.filter((transaction) => {
    const matchStatus = filter === "semua" || transaction.status === filter;
    const query = search.trim().toLowerCase();
    const matchQuery =
      !query ||
      transaction.kode.toLowerCase().includes(query) ||
      transaction.pekerjaan.toLowerCase().includes(query) ||
      transaction.kategori.toLowerCase().includes(query);
    return matchStatus && matchQuery;
  });
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(pageIndex, pageCount - 1);
  const paged = filtered.slice(safePage * pageSize, safePage * pageSize + pageSize);

  return (
    <DashboardShell
      sections={SECTIONS}
      activeId="riwayat"
      user={{ name: user.name, id: `ID: ${user.id.slice(0, 8)}`, icon: "person" }}
      onNavigate={onNavigate}
      onProfileClick={() => onNavigate("/pelanggan-profil")}
    >
      <div className="flex min-h-[calc(100vh-4rem)] flex-col gap-6 bg-surface-lowest p-6 md:p-8">
        {/* Top Action / Context Header */}
        <div className="flex flex-col justify-between gap-4 border-b border-outline-variant/60 pb-4 md:flex-row md:items-end">
          <div>
            <div className="mb-1 inline-flex items-center gap-1 border border-primary-strong px-2 py-0.5">
              <span className="material-symbols-outlined text-[14px]">receipt_long</span>
              <span className="text-label-sm font-bold uppercase tracking-widest text-primary-strong">
                Riwayat Transaksi
              </span>
            </div>
            <h1 className="text-headline-lg tracking-tight text-primary-strong">
              Riwayat Transaksi
            </h1>
            <p className="mt-0.5 text-body-md text-on-surface-variant">
              Rekam jejak seluruh pesanan dan transaksi pembayaran jasa
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center border border-outline-variant/70 bg-surface-lowest px-2 py-1 shadow-sm">
              <span className="material-symbols-outlined mr-1 text-[18px] text-primary-strong">
                search
              </span>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari ID transaksi, tukang..."
                className="w-44 bg-transparent text-body-sm outline-none placeholder:text-outline md:w-56"
              />
            </div>
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value as typeof filter)}
              className="cursor-pointer border border-outline-variant/70 bg-surface-lowest px-2 py-1 text-label-md text-primary-strong shadow-sm focus:outline-none"
            >
              <option value="semua">Filter: Semua</option>
              <option value="selesai">Filter: Selesai</option>
              <option value="dibatalkan">Filter: Dibatalkan</option>
            </select>
            <button
              type="button"
              onClick={downloadCsv}
              className="flex items-center gap-1 border border-outline-variant/70 bg-primary px-4 py-1 text-label-md text-on-primary shadow-sm active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
            >
              <span className="material-symbols-outlined text-[18px]">download</span>
              <span>Unduh CSV</span>
            </button>
          </div>
        </div>

        {/* Metric Overview */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {[
            {
              label: "Total Akumulasi",
              icon: "account_balance_wallet",
              value: formatRupiah(totalAmount),
              note: `[ ${transactions.length} Transaksi Ditampilkan ]`,
            },
            {
              label: "Pekerjaan Rampung",
              icon: "check_circle",
              value: `${completedCount} Pesanan`,
              note: `[ Rasio Sukses: ${transactions.length ? Math.round((completedCount / transactions.length) * 100) : 0}% ]`,
            },
            {
              label: "Dibatalkan / Void",
              icon: "cancel",
              value: `${cancelledCount} Pesanan`,
              note: "[ Tidak dihitung sebagai pendapatan ]",
            },
          ].map((card) => (
            <div
              key={card.label}
              className="flex flex-col justify-between border border-outline-variant/70 bg-surface-lowest p-4 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <span className="text-label-sm uppercase tracking-wider text-outline">
                  {card.label}
                </span>
                <span className="material-symbols-outlined text-[20px] text-primary-strong">
                  {card.icon}
                </span>
              </div>
              <div className="mt-2">
                <div className="text-headline-md font-bold text-primary-strong">{card.value}</div>
                <span className="mt-1 inline-block text-label-sm text-outline">{card.note}</span>
              </div>
            </div>
          ))}
        </div>

        {/* Main Data Table */}
        <div className="flex flex-col overflow-hidden border border-outline-variant/70 bg-surface-lowest shadow-[4px_4px_0px_#000000]">
          <div className="flex items-center justify-between border-b border-outline-variant/60 bg-surface-low px-4 py-2">
            <div className="flex items-center gap-2">
              <span className="text-label-md font-bold uppercase tracking-wide text-primary-strong">
                Tabel Master Transaksi
              </span>
              <span className="border border-primary-strong bg-surface-lowest px-2 text-label-sm">
                GRID: KISI TUNGGAL
              </span>
            </div>
            <span className="text-label-sm text-outline">Sumber: Supabase</span>
          </div>

          <div className="w-full overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-outline-variant/60 bg-surface-lowest">
                  <th className="w-16 border-r border-outline-variant/50 px-4 py-4 text-center text-[13px] font-semibold text-on-surface">
                    Nomor
                  </th>
                  <th className="w-36 border-r border-outline-variant/50 px-4 py-4 text-[13px] font-semibold text-on-surface">
                    Tanggal
                  </th>
                  <th className="min-w-[280px] border-r border-outline-variant/50 px-4 py-4 text-[13px] font-semibold text-on-surface">
                    Pekerjaan
                  </th>
                  <th className="w-52 border-r border-outline-variant/50 px-4 py-4 text-right text-[13px] font-semibold text-on-surface">
                    Rincian Tagihan
                  </th>
                  <th className="w-40 border-r border-outline-variant/50 px-4 py-4 text-center text-[13px] font-semibold text-on-surface">
                    Status Bayar
                  </th>
                  <th className="w-32 px-4 py-4 text-center text-[13px] font-semibold text-on-surface">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/50">
                {paged.map((transaction) => (
                  <tr key={transaction.kode} className="transition-colors hover:bg-surface-low">
                    <td className="border-r border-outline-variant/50 px-4 py-4 text-center font-bold text-body-md">
                      {transaction.id}
                    </td>
                    <td className="border-r border-outline-variant/50 px-4 py-4 font-mono text-body-sm text-primary-strong">
                      {transaction.tanggal}
                    </td>
                    <td className="border-r border-outline-variant/50 px-4 py-4">
                      <div className="flex flex-col">
                        <span className="text-body-md font-semibold text-primary-strong">
                          {transaction.pekerjaan}
                        </span>
                        <span className="mt-0.5 text-label-sm text-outline">
                          Kategori: {transaction.kategori}{" // "}ID: {transaction.kode}
                        </span>
                      </div>
                    </td>
                    <td className="border-r border-outline-variant/50 px-4 py-4 text-right text-body-sm text-primary-strong">
                      <p>Jasa: <span className="font-semibold">{transaction.hargaJasa}</span></p>
                      <p>Layanan: <span className="font-semibold">{transaction.biayaLayanan}</span></p>
                      <p className="font-bold">Total: {transaction.totalTagihan}</p>
                    </td>
                    <td className="border-r border-outline-variant/50 px-4 py-4 text-center">
                      <span className={`inline-block border px-2 py-0.5 text-label-sm font-bold uppercase ${
                        transaction.statusBayar === "LUNAS"
                          ? "border-primary/30 bg-hijau-muda text-primary"
                          : transaction.statusBayar === "DIKONFIRMASI"
                            ? "border-accent/50 bg-kuning-lembut text-warning"
                            : transaction.statusBayar === "-"
                              ? "border-outline-variant bg-surface-low text-on-surface-variant"
                              : "border-red-200 bg-red-50 text-error"
                      }`}>
                        {transaction.statusBayar}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-center">
                      <span
                        className={`inline-block border-2 px-2 py-0.5 text-label-sm font-bold uppercase ${
                          transaction.status === "dibatalkan"
                            ? "border-dashed border-error bg-surface-lowest text-error"
                            : "border-primary-strong bg-surface-lowest text-primary-strong"
                        }`}
                      >
                        {transaction.status === "dibatalkan" ? "Dibatalkan" : "Selesai"}
                      </span>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-body-sm text-outline">
                      Tidak ada transaksi yang cocok dengan filter.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col items-center justify-between gap-4 border-t-2 border-primary-strong bg-surface-lowest px-4 py-4 sm:flex-row">
            <div className="flex items-center gap-1">
              <span className="text-body-sm font-medium text-primary-strong">
                Menampilkan {filtered.length} dari {transactions.length} transaksi
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage === 0}
                onClick={() => setPageIndex(Math.max(0, safePage - 1))}
                className="flex h-8 w-8 items-center justify-center border border-outline-variant/70 bg-surface-lowest text-primary-strong hover:bg-surface-low disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span className="material-symbols-outlined text-[18px]">chevron_left</span>
              </button>
              <span className="border border-outline-variant/70 bg-surface-lowest px-3 py-1 text-label-md font-bold text-primary-strong">
                Halaman {safePage + 1} / {pageCount}
              </span>
              <button
                type="button"
                disabled={safePage >= pageCount - 1}
                onClick={() => setPageIndex(Math.min(pageCount - 1, safePage + 1))}
                className="flex h-8 items-center gap-0.5 border border-outline-variant/70 bg-surface-lowest px-2 font-label-md text-primary-strong shadow-sm hover:bg-surface-low active:translate-x-[1px] active:translate-y-[1px] active:shadow-none disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span>Next</span>
                <span className="material-symbols-outlined text-[16px]">chevron_right</span>
              </button>
            </div>
          </div>
        </div>

        {/* Info */}
        <div className="flex items-start gap-2 border-2 border-dashed border-primary-strong bg-surface-lowest p-4">
          <span className="material-symbols-outlined mt-0.5 shrink-0 text-[20px] text-primary-strong">
            info
          </span>
          <div className="flex-1">
            <p className="text-label-md font-bold uppercase tracking-wide text-primary-strong">
              Informasi Transaksi
            </p>
            <p className="mt-0.5 text-body-sm text-on-surface-variant">
              Riwayat ini menampilkan transaksi yang telah selesai atau dibatalkan untuk memudahkan pelacakan layanan.
              
              
            </p>
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
