"use client";

import { useState } from "react";
import type { AppRoute } from "./navigation";
import { DashboardShell, type NavSection } from "./components/shell";
import {
  ORDER_STATUS_LABEL,
  formatOrderDate,
  useOrders,
  type OrderStatus,
} from "./order-store";
import type { AuthSession } from "./auth";

interface Order {
  id: string;
  kategori: string;
  kode: string;
  tukang: string;
  tanggal: string;
  status: "menunggu" | "proses" | "serah-terima" | "selesai" | "dibatalkan";
  statusLabel: string;
}

function toViewStatus(status: OrderStatus): Order["status"] {
  if (status === "MENUNGGU_TUKANG") return "menunggu";
  if (status === "MENUNGGU_SERAH_TERIMA") return "serah-terima";
  if (status === "SELESAI") return "selesai";
  if (status === "DIBATALKAN") return "dibatalkan";
  return "proses";
}

const SECTIONS: NavSection[] = [
  {
    title: "Menu Pelanggan",
    items: [
      { id: "dashboard", path: "/pelanggan", label: "Dashboard", icon: "grid_view" },
      { id: "buat-pesanan", path: "/formulir", label: "Buat Pesanan", icon: "add_circle" },
      { id: "pesanan-saya", path: "/pesanan-saya", label: "Pesanan Saya", icon: "construction" },
      { id: "riwayat", path: "/riwayat", label: "Riwayat Transaksi", icon: "receipt_long" },
      { id: "profil", path: "/pelanggan-profil", label: "Profil Saya", icon: "person" },
    ],
  },
];

function StatusBadge({ status, label }: { status: Order["status"]; label: string }) {
  const map: Record<Order["status"], string> = {
    proses: "bg-hijau-muda text-primary-strong",
    "serah-terima": "bg-kuning-lembut text-warning",
    menunggu: "bg-kuning-lembut text-warning",
    selesai: "bg-primary/10 text-primary",
    dibatalkan: "bg-red-50 text-error",
  };
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${map[status]}`}>{label}</span>;
}

export default function PelangganDashboard({
  onNavigate,
  user,
}: {
  onNavigate: (path: AppRoute) => void;
  user: AuthSession;
}) {
  const [filter, setFilter] = useState<"semua" | "proses" | "menunggu">("semua");
  const { orders: sharedOrders } = useOrders();

  const orders: Order[] = sharedOrders
    .filter((order) => order.customerId === user.id)
    .map((order) => ({
      id: order.id,
      kategori: order.categoryLabel,
      kode: order.id,
      tukang: order.tukangName ? `Tukang: ${order.tukangName}` : "Mitra: Menunggu Penunjukan",
      tanggal: formatOrderDate(order.createdAt),
      status: toViewStatus(order.status),
      statusLabel: ORDER_STATUS_LABEL[order.status],
    }));

  const filtered = orders.filter((order) => order.status !== "dibatalkan" && (filter === "semua" || order.status === filter));
  const countProses = orders.filter((order) => order.status === "proses").length;
  const countMenunggu = orders.filter((order) => order.status === "menunggu").length;
  const countSelesai = orders.filter((order) => order.status === "selesai").length;

  return (
    <DashboardShell
      sections={SECTIONS}
      activeId="dashboard"
      user={{ name: user.name, id: `ID: ${user.id.slice(0, 8)}`, icon: "person" }}
      onNavigate={onNavigate}
      onProfileClick={() => onNavigate("/pelanggan-profil")}
    >
      <div className="mx-auto flex min-h-[calc(100vh-4rem)] w-full max-w-[1400px] flex-col gap-6 p-4 sm:p-6 lg:p-8 animate-fade-in">
        <div className="flex flex-col justify-between gap-4 rounded-2xl bg-gradient-to-br from-primary-strong to-primary p-6 text-on-primary shadow-[0_12px_30px_rgba(6,78,59,0.22)] md:flex-row md:items-end">
          <div>
            <p className="mb-2 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[12px] font-semibold">
              <span className="h-1.5 w-1.5 rounded-full bg-kuning-utama" />
              Panel Pelanggan
            </p>
            <h1 className="text-[clamp(1.8rem,3vw,2.6rem)] font-bold tracking-tight">Dashboard Pelanggan</h1>
            <p className="mt-2 max-w-2xl text-[0.95rem] text-white/85">
              Pantau pesanan, cek status pengerjaan, dan buat permintaan perbaikan baru dengan mudah.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("/formulir")}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-kuning-utama px-5 py-3 text-[0.9rem] font-semibold text-on-surface shadow-sm transition-transform hover:-translate-y-0.5"
          >
            <span className="material-symbols-outlined text-[20px]">add_circle</span>
            Buat Pesanan Baru
          </button>
        </div>

        <section aria-label="Ringkasan Statistik" className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {[
            { icon: "engineering", label: "Pesanan Berjalan", value: countProses, note: "Sedang ditangani tukang", tone: "bg-hijau-muda text-primary", chip: "Aktif" },
            { icon: "pending_actions", label: "Menunggu Konfirmasi", value: countMenunggu, note: "Menunggu respons mitra", tone: "bg-kuning-lembut text-warning", chip: "Menunggu" },
            { icon: "task_alt", label: "Riwayat Selesai", value: countSelesai, note: "Pekerjaan telah selesai", tone: "bg-surface-low text-primary-strong", chip: "Selesai" },
          ].map((card) => (
            <div key={card.label} className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${card.tone}`}>
                  <span className="material-symbols-outlined text-[22px]">{card.icon}</span>
                </div>
                <span className="rounded-full bg-surface-container px-2.5 py-1 text-[11px] font-semibold text-on-surface-variant">{card.chip}</span>
              </div>
              <p className="mt-4 text-[13px] font-medium text-on-surface-variant">{card.label}</p>
              <p className="mt-1 text-[2rem] font-bold leading-none tracking-tight text-on-surface">{String(card.value).padStart(2, "0")}</p>
              <p className="mt-2 text-[12px] text-on-surface-variant">{card.note}</p>
            </div>
          ))}
        </section>

        <section aria-label="Daftar Pesanan" className="rounded-2xl border border-outline-variant/60 bg-surface-lowest shadow-sm">
          <div className="flex flex-col justify-between gap-3 border-b border-outline-variant/60 p-5 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-[1.25rem] font-semibold text-on-surface">Pesanan Aktif</h2>
              <p className="text-body-sm text-on-surface-variant">Daftar permintaan layanan yang sedang berjalan atau menunggu konfirmasi.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {[{id:"semua",label:`Semua (${orders.length})`},{id:"proses",label:"Proses"},{id:"menunggu",label:"Menunggu"}].map((f) => (
                <button key={f.id} type="button" onClick={() => setFilter(f.id as "semua" | "proses" | "menunggu")}
                  className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-colors ${filter===f.id ? "bg-primary text-on-primary" : "bg-surface-container text-on-surface-variant hover:bg-hijau-muda hover:text-primary"}`}>
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <thead>
                <tr className="border-b border-outline-variant/60 bg-surface-low/60 text-[11px] font-semibold uppercase tracking-wider text-on-surface-variant">
                  <th className="px-5 py-3">Pesanan</th>
                  <th className="px-5 py-3">Kategori & Mitra</th>
                  <th className="px-5 py-3">Tanggal</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/50">
                {filtered.map((order) => (
                  <tr key={order.id} className="hover:bg-surface-low/40">
                    <td className="px-5 py-4 font-mono text-[13px] font-semibold text-primary">{order.kode}</td>
                    <td className="px-5 py-4">
                      <p className="font-semibold text-on-surface">{order.kategori}</p>
                      <p className="text-[12px] text-on-surface-variant">{order.tukang}</p>
                    </td>
                    <td className="px-5 py-4 text-[13px] text-on-surface-variant">{order.tanggal}</td>
                    <td className="px-5 py-4"><StatusBadge status={order.status} label={order.statusLabel} /></td>
                    <td className="px-5 py-4 text-right">
                      <button type="button" onClick={() => onNavigate("/pesanan-saya")} className="rounded-lg border border-outline-variant/70 px-3 py-1.5 text-[12px] font-semibold text-primary hover:bg-hijau-muda">
                        Lihat Detail
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-outline-variant/60 px-5 py-3 text-[12px] text-on-surface-variant">
            <span>Menampilkan {filtered.length} dari {orders.length} pesanan</span>
            <button type="button" onClick={() => onNavigate("/pesanan-saya")} className="font-semibold text-primary hover:underline">Lihat semua pesanan</button>
          </div>
        </section>

        <div className="rounded-2xl border border-kuning-utama/25 bg-kuning-lembut/35 p-4 sm:p-5">
          <div className="flex gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-kuning-utama/20 text-warning">
              <span className="material-symbols-outlined">support_agent</span>
            </div>
            <div>
              <p className="font-semibold text-on-surface">Butuh bantuan memilih layanan?</p>
              <p className="mt-1 text-[13px] text-on-surface-variant">Gunakan tombol &quot;Buat Pesanan Baru&quot; dan jelaskan kondisi kerusakan. Tim dan mitra Tukang O akan membantu menemukan solusi yang sesuai.</p>
            </div>
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}
