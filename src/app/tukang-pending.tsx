"use client";

import { useState } from "react";
import type { AppRoute } from "./navigation";
import { DashboardShell, type NavSection } from "./components/shell";
import type { AuthSession } from "./auth";
import { createClient } from "@/lib/supabase/client";

const SECTIONS: NavSection[] = [
  {
    title: "Menu Akun",
    items: [],
  },
];

export default function TukangPending({
  onNavigate,
  user,
}: {
  onNavigate: (path: AppRoute) => void;
  user: AuthSession;
}) {
  const [busy, setBusy] = useState(false);

  const handleLogout = async () => {
    setBusy(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
    } catch {
      // abaikan error signOut, tetap arahkan ke login
    } finally {
      setBusy(false);
    }
    onNavigate("/auth");
  };

  return (
    <DashboardShell
      sections={SECTIONS}
      activeId="dashboard"
      user={{
        name: user.name,
        id: `ID: ${user.id.slice(0, 8)}`,
        icon: "person",
      }}
      onNavigate={onNavigate}
    >
      <div className="mx-auto flex min-h-[calc(100vh-4rem)] w-full max-w-[480px] flex-col items-center justify-center p-4 sm:p-6 lg:p-8 animate-fade-in">
        <div className="rounded-2xl border border-kuning-lembut bg-kuning-lembut/20 p-8 sm:p-10 text-center w-full">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-kuning-utama text-on-surface">
            <span className="material-symbols-outlined text-[32px]">hourglass_empty</span>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-kuning-lembut px-3 py-1 text-[11px] font-semibold text-warning uppercase tracking-wider mb-3 block">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" />
            Menunggu Verifikasi ADMIN
          </span>
          <h2 className="text-headline-md font-semibold text-on-surface mb-2">
            Akun Sedang Menunggu Persetujuan
          </h2>
          <p className="mt-2 text-body-sm text-on-surface-variant leading-relaxed">
            Pendaftaran akun TUKANG berhasil. Namun, akun kamu belum disetujui oleh ADMIN.
            Silakan tunggu proses verifikasi sebelum menggunakan layanan Tukang O.
          </p>
          <div className="mt-5 rounded-xl border border-outline-variant/60 bg-surface-low p-4 text-left">
            <div className="flex items-center gap-2 mb-2">
              <span className="material-symbols-outlined text-[16px] text-on-surface-variant">info</span>
              <span className="text-label-sm font-semibold text-on-surface">Status Akun</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-kuning-lembut/50 bg-kuning-lembut/20 px-2.5 py-0.5 text-[11px] font-semibold text-warning">
                Pending
              </span>
              <span className="text-label-sm text-on-surface-variant">
                Dashboard TUKANG akan tersedia setelah akun disetujui ADMIN.
              </span>
            </div>
          </div>
          <div className="mt-8 flex w-full justify-center">
            <button
              type="button"
              disabled={busy}
              onClick={handleLogout}
              className="w-full max-w-xs rounded-xl border border-outline-variant bg-surface-lowest px-5 py-2.5 text-[13px] font-semibold text-on-surface disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {busy ? "Memproses..." : "Keluar dari Akun"}
            </button>
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}