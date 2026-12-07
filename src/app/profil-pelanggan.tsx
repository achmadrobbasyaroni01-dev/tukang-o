"use client";

import type { AppRoute } from "./navigation";
import { DashboardShell, type NavSection } from "./components/shell";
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

interface ProfilPelangganProps {
  onNavigate: (path: AppRoute) => void;
  user: AuthSession;
}

export default function ProfilPelanggan({ onNavigate, user }: ProfilPelangganProps) {
  return (
    <DashboardShell
      sections={SECTIONS}
      activeId="profil"
      user={{ name: user.name, id: `ID: ${user.id.slice(0, 8)}`, icon: "person" }}
      onNavigate={onNavigate}
      onProfileClick={() => onNavigate("/pelanggan-profil")}
      profileActive
    >
      <div className="flex min-h-[calc(100vh-4rem)] flex-col gap-6 bg-surface-lowest p-6 md:p-8">
        <div className="flex flex-col justify-between gap-4 border-b border-outline-variant/60 pb-4 md:flex-row md:items-end">
          <div>
            <div className="mb-1 inline-block bg-kuning-utama/20 px-3 py-1 text-[12px] font-semibold text-primary-strong font-semibold text-on-primary">
              Modul Pelanggan
            </div>
            <h1 className="mt-1 text-[clamp(1.6rem,2.6vw,2.2rem)] font-bold tracking-tight text-on-surface">
              Profil Pelanggan
            </h1>
            <p className="mt-1 max-w-2xl text-body-md text-primary-strong">
              Data akun yang digunakan pada sesi login aktif.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("/pelanggan")}
            className="inline-flex items-center gap-2 border border-outline-variant/70 bg-primary px-4 py-2 text-label-md font-bold uppercase text-on-primary shadow-sm hover:bg-surface-lowest hover:text-primary-strong"
          >
            <span className="material-symbols-outlined text-[18px]">arrow_back</span>
            <span>Kembali ke Dashboard</span>
          </button>
        </div>

        <section className="grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between border-b border-primary-strong pb-2">
              <span className="text-label-sm font-bold uppercase tracking-wider text-primary-strong">
                Identitas Akun
              </span>
              <span className="material-symbols-outlined text-[20px] text-primary-strong">badge</span>
            </div>
            <div className="space-y-3 text-body-md text-primary-strong">
              <div>
                <p className="text-label-sm uppercase tracking-wider text-outline">Nama</p>
                <p className="font-bold">{user.name}</p>
              </div>
              <div>
                <p className="text-label-sm uppercase tracking-wider text-outline">Email</p>
                <p className="font-bold">{user.email}</p>
              </div>
              <div>
                <p className="text-label-sm uppercase tracking-wider text-outline">ID Pelanggan</p>
                <p className="font-bold">{user.id}</p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between border-b border-primary-strong pb-2">
              <span className="text-label-sm font-bold uppercase tracking-wider text-primary-strong">
                Status Sesi
              </span>
              <span className="material-symbols-outlined text-[20px] text-primary-strong">lock</span>
            </div>
            <div className="space-y-3 text-body-md text-primary-strong">
              <div>
                <p className="text-label-sm uppercase tracking-wider text-outline">Peran</p>
                <p className="font-bold">{user.role}</p>
              </div>
              <div>
                <p className="text-label-sm uppercase tracking-wider text-outline">Status</p>
                <span className="inline-block border-2 border-primary bg-hijau-muda px-2 py-0.5 text-label-sm font-bold uppercase text-primary-strong">
                  Aktif
                </span>
              </div>
              <div>
                <p className="text-label-sm uppercase tracking-wider text-outline">Akses</p>
                <p className="font-bold">Dashboard, Pesanan, Riwayat</p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between border-b border-primary-strong pb-2">
              <span className="text-label-sm font-bold uppercase tracking-wider text-primary-strong">
                Aksi Cepat
              </span>
              <span className="material-symbols-outlined text-[20px] text-primary-strong">bolt</span>
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => onNavigate("/formulir")}
                className="border border-outline-variant/70 bg-surface-lowest px-3 py-2 text-[13px] font-semibold text-on-surface hover:bg-hijau-muda"
              >
                Buat Pesanan
              </button>
              <button
                type="button"
                onClick={() => onNavigate("/riwayat")}
                className="border border-outline-variant/70 bg-surface-lowest px-3 py-2 text-[13px] font-semibold text-on-surface hover:bg-hijau-muda"
              >
                Riwayat Transaksi
              </button>
            </div>
          </div>
        </section>

        <div className="border-2 border-dashed border-primary-strong bg-surface-low p-4 text-body-sm text-primary-strong">
          Profil ini menampilkan data dari sesi login yang masih berlaku. Membuka profil tidak mengakhiri sesi
          dan tidak meminta login ulang.
        </div>
      </div>
    </DashboardShell>
  );
}
