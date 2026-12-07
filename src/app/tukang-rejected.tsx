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

export default function TukangRejected({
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
        <div className="rounded-2xl border border-red-200 bg-red-50 p-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-error">
            <span className="material-symbols-outlined text-[32px]">block</span>
          </div>
          <h2 className="text-headline-md font-semibold text-on-surface">Permohonan Tukang Ditolak</h2>
          <p className="mt-2 text-body-sm text-on-surface-variant">
            Pendaftaran Anda sebagai mitra tukang tidak disetujui oleh administrator.
          </p>
          <p className="mt-1 text-body-sm text-on-surface-variant">
            Anda tidak dapat mengakses fitur tukang. Hubungi administrator untuk informasi lebih lanjut.
          </p>
          <div className="mt-6 flex w-full justify-center">
            <button
              type="button"
              disabled={busy}
              onClick={handleLogout}
              className="w-full max-w-xs rounded-xl border border-outline-variant bg-surface-lowest px-5 py-2.5 text-[13px] font-semibold text-on-surface disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {busy ? "Memproses..." : "Keluar"}
            </button>
          </div>
        </div>
      </div>
    </DashboardShell>
  );
}