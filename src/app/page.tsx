"use client";

import { useEffect, useState } from "react";
import { APP_NAV, type AppRoute } from "./navigation";
import AuthPage, {
  clearLegacyAuthSession,
  fetchUserProfile,
  type AuthRole,
  type AuthSession,
} from "./auth";
import { createClient } from "@/lib/supabase/client";
import PelangganDashboard from "./pelanggan-dashboard";
import ProfilPelanggan from "./profil-pelanggan";
import PesananSaya from "./pesanan-saya";
import FormulirPemesanan from "./formulir-pemesanan";
import DashboardTukang from "./dashboard-tukang";
import TukangPending from "./tukang-pending";
import TukangRejected from "./tukang-rejected";
import RiwayatTransaksi from "./riwayat-transaksi";
import DashboardAdmin from "./dashboard-admin";

const ROUTE_STORAGE_KEY = "tukang-o.route.v1";

const ROLE_ROUTES: Record<AuthRole, AppRoute[]> = {
  CLIENT: [
    "/pelanggan",
    "/pesanan-saya",
    "/pelanggan-profil",
    "/formulir",
    "/riwayat",
  ],
  TUKANG: [
    "/dashboard",
    "/tukang-pesanan",
    "/tukang-aktif",
    "/tukang-detail",
    "/tukang-riwayat",
    "/tukang-membership",
    "/tukang-deposit",
    "/tukang-profil",
    "/tukang-pending",
    "/tukang-rejected",
  ],
  ADMIN: [
    "/admin",
    "/admin-pengguna",
    "/admin-verifikasi",
    "/admin-pesanan",
    "/admin-membership",
    "/admin-deposit",
    "/admin-laporan",
    "/admin-audit",
    "/admin-pengaturan",
  ],
};

const TUKANG_RETURN_ROUTES: AppRoute[] = [
  "/tukang-pesanan",
  "/tukang-aktif",
  "/tukang-riwayat",
];

type StoredRoute = {
  userId: string;
  role: AuthRole;
  path: AppRoute;
  orderId?: string;
  returnPath?: AppRoute;
  tab?: string;
};

type RouteExtra = {
  orderId?: string | null;
  returnPath?: string | null;
  tab?: string | null;
};

function readStoredRoute(session: AuthSession): StoredRoute | null {
  try {
    const raw = window.localStorage.getItem(ROUTE_STORAGE_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as Partial<StoredRoute>;
    if (!stored.userId || stored.userId !== session.id) return null;
    if (!stored.role || !stored.path || stored.role !== session.role) return null;
    if (!ROLE_ROUTES[session.role].includes(stored.path)) return null;
    // Route tersimpan harus konsisten dengan status approval akun saat ini.
    // Tanpa ini, route lama (mis. /tukang-pending) bisa terbawa setelah akun
    // diganti atau setelah status approval berubah.
    if (session.role === "TUKANG") {
      if (session.approval_status === "pending" && stored.path !== "/tukang-pending") return null;
      if (session.approval_status === "rejected" && stored.path !== "/tukang-rejected") return null;
      if (
        session.approval_status === "approved" &&
        (stored.path === "/tukang-pending" || stored.path === "/tukang-rejected")
      ) {
        return null;
      }
    }
    const orderId = typeof stored.orderId === "string" && stored.orderId.trim() ? stored.orderId.trim() : undefined;
    const returnPath =
      stored.returnPath && TUKANG_RETURN_ROUTES.includes(stored.returnPath) ? stored.returnPath : undefined;
    const tab = typeof stored.tab === "string" && stored.tab ? stored.tab : undefined;
    return { userId: stored.userId, role: stored.role, path: stored.path, orderId, returnPath, tab };
  } catch {
    return null;
  }
}

function clearStoredRoute() {
  try {
    window.localStorage.removeItem(ROUTE_STORAGE_KEY);
  } catch {
    return;
  }
}

function saveStoredRoute(session: AuthSession, path: AppRoute, extra: RouteExtra = {}) {
  try {
    const payload: StoredRoute = { userId: session.id, role: session.role, path };
    if (extra.orderId) payload.orderId = extra.orderId;
    if (extra.returnPath) payload.returnPath = extra.returnPath as AppRoute;
    if (extra.tab) payload.tab = extra.tab;
    window.localStorage.setItem(ROUTE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    return;
  }
}

function resolveRouteForSession(session: AuthSession, path: AppRoute): AppRoute {
  if (!session.is_active) return "/akun-nonaktif";
  if (path === "/" || !ROLE_ROUTES[session.role].includes(path)) {
    return session.target;
  }
  return path;
}

function restoreExtras(stored: StoredRoute | null): RouteExtra {
  if (!stored) return {};
  return {
    orderId: stored.orderId ?? null,
    returnPath: stored.returnPath ?? null,
    tab: stored.tab ?? null,
  };
}

export default function Home() {
  const [page, setPage] = useState<AppRoute>("/auth");
  const [session, setSession] = useState<AuthSession | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [detailReturn, setDetailReturn] = useState<{ path: AppRoute; tab?: string } | null>(null);
  const [tukangTab, setTukangTab] = useState<string | null>(null);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;

    (async () => {
      const {
        data: { session: activeSession },
      } = await supabase.auth.getSession();
      if (cancelled) return;

      if (!activeSession) {
        clearLegacyAuthSession();
        clearStoredRoute();
        setSession(null);
        setPage("/auth");
        setSelectedOrderId(null);
        setDetailReturn(null);
        setTukangTab(null);
        setSessionReady(true);
        return;
      }

      const profile = await fetchUserProfile(activeSession.user.id);
      if (cancelled) return;

      if (!profile) {
        setSession(null);
        setPage("/auth");
        setSelectedOrderId(null);
        setDetailReturn(null);
        setTukangTab(null);
        setSessionReady(true);
        return;
      }

      clearLegacyAuthSession();
      const storedRoute = readStoredRoute(profile);
      const nextPage = storedRoute?.path ?? profile.target;
      saveStoredRoute(profile, nextPage, restoreExtras(storedRoute));
      setSession(profile);
      setPage(nextPage);
      setSelectedOrderId(storedRoute?.orderId ?? null);
      setDetailReturn(
        storedRoute?.returnPath ? { path: storedRoute.returnPath, tab: storedRoute.tab } : null,
      );
      setTukangTab(storedRoute?.tab ?? null);
      setSessionReady(true);
    })();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        clearLegacyAuthSession();
        clearStoredRoute();
        setSession(null);
        setPage("/auth");
        setSelectedOrderId(null);
        setDetailReturn(null);
        setTukangTab(null);
        setSessionReady(true);
      }
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, []);

  const resetScroll = () => {
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0 });
    }
  };

  const go = (path: AppRoute, extra: RouteExtra = {}) => {
    if (!session) {
      setPage("/auth");
      resetScroll();
      return;
    }

    const next = resolveRouteForSession(session, path);
    const effectiveExtra = next === path ? extra : {};
    saveStoredRoute(session, next, effectiveExtra);
    setPage(next);
    setSelectedOrderId("orderId" in effectiveExtra ? effectiveExtra.orderId ?? null : null);
    setDetailReturn(
      effectiveExtra.returnPath
        ? { path: effectiveExtra.returnPath as AppRoute, tab: effectiveExtra.tab ?? undefined }
        : null,
    );
    setTukangTab(effectiveExtra.tab ?? null);
    resetScroll();
  };

  const navigate = async (path: AppRoute) => {
    if (path === "/auth") {
      const supabase = createClient();
      try {
        // Tunggu signOut benar-benar selesai sebelum menampilkan form login,
        // supaya sesi akun lama tidak menimpa sesi akun berikutnya.
        const { error } = await supabase.auth.signOut();
        if (error) {
          // Sesi lokal tetap dibersihkan meskipun server menolak signOut.
          clearLegacyAuthSession();
        }
      } catch {
        clearLegacyAuthSession();
      }
      clearLegacyAuthSession();
      clearStoredRoute();
      setSession(null);
      setPage("/auth");
      setSelectedOrderId(null);
      setDetailReturn(null);
      setTukangTab(null);
      setSessionReady(true);
      resetScroll();
      return;
    }
    go(path);
  };

  const openOrderDetail = (orderId: string, returnPath: AppRoute, tab?: string) => {
    go("/tukang-detail", { orderId, returnPath, tab });
  };

  const selectTukangOrder = (orderId: string, path: AppRoute, tab?: string) => {
    go(path, { orderId, tab });
  };

  const openWallet = () => {
    go("/tukang-riwayat", { tab: "dompet" });
  };

  const backFromDetail = () => {
    go(detailReturn?.path ?? "/tukang-pesanan", { tab: detailReturn?.tab });
  };

  const handleAuthenticated = (next: AuthSession) => {
    clearLegacyAuthSession();
    const storedRoute = readStoredRoute(next);
    const nextPage = storedRoute?.path ?? next.target;
    saveStoredRoute(next, nextPage, restoreExtras(storedRoute));
    setSession(next);
    setPage(nextPage);
    setSelectedOrderId(storedRoute?.orderId ?? null);
    setDetailReturn(
      storedRoute?.returnPath ? { path: storedRoute.returnPath, tab: storedRoute.tab } : null,
    );
    setTukangTab(storedRoute?.tab ?? null);
    resetScroll();
  };

  const requestedPage: AppRoute = !session ? "/auth" : page === "/" ? session.target : page;
  const currentPage: AppRoute = !session ? "/auth" : resolveRouteForSession(session, requestedPage);

  if (!sessionReady) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-surface px-4">
        <div className="rounded-2xl border border-outline-variant/60 bg-surface-lowest px-8 py-6 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-hijau-muda text-primary">
            <span className="material-symbols-outlined text-[22px] animate-pulse">handyman</span>
          </div>
          <p className="text-[0.95rem] font-semibold text-on-surface">Memeriksa sesi Anda</p>
          <p className="mt-1 text-body-sm text-on-surface-variant">Menyiapkan ruang kerja Tukang O...</p>
        </div>
      </main>
    );
  }

  if (sessionReady && !session) {
    return <AuthPage onAuthenticated={handleAuthenticated} />;
  }

  if (!session) {
    return null;
  }

  // Guard sisi klien: TUKANG pending/rejected hanya boleh akses halaman masing-masing.
  // Server-side protection di proxy.ts juga menerapkan aturan ini.
  let effectivePage: AppRoute = currentPage;
  if (!session.is_active) {
    effectivePage = "/akun-nonaktif";
  } else if (session.role === "TUKANG") {
    if (session.approval_status === "pending" && currentPage !== "/tukang-pending") {
      effectivePage = "/tukang-pending";
    } else if (
      session.approval_status === "rejected" &&
      currentPage !== "/tukang-rejected"
    ) {
      effectivePage = "/tukang-rejected";
    }
  }

  const tukangProps = {
    user: session,
    onNavigate: navigate,
    selectedOrderId,
    returnPath: detailReturn?.path ?? null,
    returnTab: detailReturn?.tab ?? null,
    initialTab: tukangTab,
    onOpenOrderDetail: openOrderDetail,
    onSelectOrder: selectTukangOrder,
    onOpenWallet: openWallet,
    onRiwayatTabChange: (tab: "proyek" | "dompet") => go("/tukang-riwayat", { tab }),
    onBackFromDetail: backFromDetail,
  };

  return (
    <div className="min-h-screen">
      {effectivePage === "/akun-nonaktif" && (
        <main className="flex min-h-screen items-center justify-center bg-surface px-4">
          <div className="w-full max-w-md rounded-2xl border border-outline-variant bg-surface-lowest p-6 text-center shadow-sm">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-red-50 text-error">
              <span className="material-symbols-outlined text-[24px]">block</span>
            </div>
            <h1 className="text-headline-sm text-on-surface">Akun Dinonaktifkan</h1>
            <p className="mt-2 text-body-sm text-on-surface-variant">
              Akun Anda sedang dinonaktifkan oleh Admin Tukang O. Hubungi admin untuk mengaktifkan kembali.
            </p>
            <button
              type="button"
              onClick={() => void navigate("/auth")}
              className="mt-5 w-full rounded-xl bg-primary px-4 py-2.5 text-label-md font-semibold text-on-primary"
            >
              Keluar
            </button>
          </div>
        </main>
      )}
      {effectivePage === "/" && <DashboardTukang {...tukangProps} view="dashboard" />}
      {effectivePage === "/auth" && <AuthPage onAuthenticated={handleAuthenticated} />}
      {effectivePage === "/pelanggan" && session && (
        <PelangganDashboard onNavigate={navigate} user={session} />
      )}
      {effectivePage === "/pesanan-saya" && session && (
        <PesananSaya
          onNavigate={navigate}
          user={session}
        />
      )}
      {effectivePage === "/pelanggan-profil" && session && (
        <ProfilPelanggan
          onNavigate={navigate}
          user={session}
        />
      )}
      {effectivePage === "/formulir" && session && (
        <FormulirPemesanan onNavigate={navigate} user={session} />
      )}
      {effectivePage === "/dashboard" && <DashboardTukang {...tukangProps} view="dashboard" />}
      {effectivePage === "/tukang-pesanan" && <DashboardTukang {...tukangProps} view="pesanan" />}
      {effectivePage === "/tukang-aktif" && <DashboardTukang {...tukangProps} view="aktif" />}
      {effectivePage === "/tukang-detail" && <DashboardTukang {...tukangProps} view="detail" />}
      {effectivePage === "/tukang-riwayat" && <DashboardTukang {...tukangProps} view="riwayat" />}
      {effectivePage === "/tukang-membership" && <DashboardTukang {...tukangProps} view="membership" />}
      {effectivePage === "/tukang-deposit" && <DashboardTukang {...tukangProps} view="deposit" />}
      {effectivePage === "/tukang-profil" && <DashboardTukang {...tukangProps} view="profil" />}
      {effectivePage === "/tukang-pending" && session && (
        <TukangPending onNavigate={navigate} user={session} />
      )}
      {effectivePage === "/tukang-rejected" && session && (
        <TukangRejected onNavigate={navigate} user={session} />
      )}
      {effectivePage === "/riwayat" && session && (
        <RiwayatTransaksi onNavigate={navigate} user={session} />
      )}
      {effectivePage === "/admin" && <DashboardAdmin onNavigate={navigate} view="dashboard" user={session} />}
      {effectivePage === "/admin-pengguna" && <DashboardAdmin onNavigate={navigate} view="pengguna" user={session} />}
      {effectivePage === "/admin-verifikasi" && <DashboardAdmin onNavigate={navigate} view="verifikasi" user={session} />}
      {effectivePage === "/admin-pesanan" && <DashboardAdmin onNavigate={navigate} view="pesanan" user={session} />}
      {effectivePage === "/admin-membership" && <DashboardAdmin onNavigate={navigate} view="membership" user={session} />}
      {effectivePage === "/admin-deposit" && <DashboardAdmin onNavigate={navigate} view="deposit" user={session} />}
      {effectivePage === "/admin-laporan" && <DashboardAdmin onNavigate={navigate} view="laporan" user={session} />}
      {effectivePage === "/admin-audit" && <DashboardAdmin onNavigate={navigate} view="audit" user={session} />}
      {effectivePage === "/admin-pengaturan" && <DashboardAdmin onNavigate={navigate} view="pengaturan" user={session} />}

      {sessionReady && session ? (
        <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex flex-col items-end gap-2 opacity-0 transition-opacity focus-within:pointer-events-auto focus-within:opacity-100 hover:pointer-events-auto hover:opacity-100">
          <div className="flex flex-col gap-1 border-2 border-primary-strong bg-surface-lowest p-2 shadow-[4px_4px_0px_#000000]">
            <span className="px-2 pb-1 text-label-sm uppercase tracking-widest text-outline">
              Navigasi Demo
            </span>
            {APP_NAV.map((item) => (
              <button
                key={item.path}
                type="button"
                onClick={() => navigate(item.path)}
                className={`flex items-center gap-2 border px-2 py-1 text-label-md ${
                  currentPage === item.path
                    ? "border-primary-strong bg-primary font-bold text-on-primary"
                    : "border-transparent text-on-surface-variant hover:border-outline-variant hover:bg-surface-low hover:text-on-surface"
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">{item.icon}</span>
                <span>{item.label}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-label="Buka navigasi demo"
            className="flex h-10 w-10 items-center justify-center border-2 border-primary-strong bg-primary text-on-primary shadow-[2px_2px_0px_#000000]"
          >
            <span className="material-symbols-outlined text-[20px]">menu</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
