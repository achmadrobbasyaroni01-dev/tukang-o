"use client";

import { useEffect, useState } from "react";
import { APP_NAV, type AppRoute } from "./navigation";
import AuthPage, { clearAuthSession, readAuthSession, type AuthRole, type AuthSession } from "./auth";
import PelangganDashboard from "./pelanggan-dashboard";
import ProfilPelanggan from "./profil-pelanggan";
import PesananSaya from "./pesanan-saya";
import FormulirPemesanan from "./formulir-pemesanan";
import DashboardTukang from "./dashboard-tukang";
import RiwayatTransaksi from "./riwayat-transaksi";
import DashboardAdmin from "./dashboard-admin";

const ROUTE_STORAGE_KEY = "tukang-o.route.v1";

const ROLE_ROUTES: Record<AuthRole, AppRoute[]> = {
  PELANGGAN: [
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
    "/tukang-profil",
  ],
  ADMIN: [
    "/admin",
    "/admin-pengguna",
    "/admin-verifikasi",
    "/admin-pesanan",
    "/admin-laporan",
    "/admin-pengaturan",
  ],
};

const TUKANG_RETURN_ROUTES: AppRoute[] = [
  "/tukang-pesanan",
  "/tukang-aktif",
  "/tukang-riwayat",
];

type StoredRoute = {
  role: AuthRole;
  path: AppRoute;
  orderId?: string;
  returnPath?: AppRoute;
  tab?: string;
};

type RouteExtra = {
  orderId?: string | null;
  returnPath?: AppRoute | null;
  tab?: string | null;
};

function readStoredRoute(session: AuthSession): StoredRoute | null {
  try {
    const raw = window.localStorage.getItem(ROUTE_STORAGE_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as Partial<StoredRoute>;
    if (!stored.role || !stored.path || stored.role !== session.role) return null;
    if (!ROLE_ROUTES[session.role].includes(stored.path)) return null;
    const orderId = typeof stored.orderId === "string" && stored.orderId.trim() ? stored.orderId.trim() : undefined;
    const returnPath =
      stored.returnPath && TUKANG_RETURN_ROUTES.includes(stored.returnPath) ? stored.returnPath : undefined;
    const tab = typeof stored.tab === "string" && stored.tab ? stored.tab : undefined;
    return { role: stored.role, path: stored.path, orderId, returnPath, tab };
  } catch {
    return null;
  }
}

function saveStoredRoute(session: AuthSession, path: AppRoute, extra: RouteExtra = {}) {
  try {
    const payload: StoredRoute = { role: session.role, path };
    if (extra.orderId) payload.orderId = extra.orderId;
    if (extra.returnPath) payload.returnPath = extra.returnPath;
    if (extra.tab) payload.tab = extra.tab;
    window.localStorage.setItem(ROUTE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    return;
  }
}

function resolveRouteForSession(session: AuthSession, path: AppRoute): AppRoute {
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
    const timer = window.setTimeout(() => {
      const stored = readAuthSession();
      if (!stored) {
        setSession(null);
        setPage("/auth");
        setSelectedOrderId(null);
        setDetailReturn(null);
        setTukangTab(null);
        setSessionReady(true);
        return;
      }

      const storedRoute = readStoredRoute(stored);
      const nextPage = storedRoute?.path ?? stored.target;
      saveStoredRoute(stored, nextPage, restoreExtras(storedRoute));
      setSession(stored);
      setPage(nextPage);
      setSelectedOrderId(storedRoute?.orderId ?? null);
      setDetailReturn(storedRoute?.returnPath ? { path: storedRoute.returnPath, tab: storedRoute.tab } : null);
      setTukangTab(storedRoute?.tab ?? null);
      setSessionReady(true);
    }, 0);

    return () => window.clearTimeout(timer);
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
    setDetailReturn(effectiveExtra.returnPath ? { path: effectiveExtra.returnPath, tab: effectiveExtra.tab ?? undefined } : null);
    setTukangTab(effectiveExtra.tab ?? null);
    resetScroll();
  };

  const navigate = (path: AppRoute) => {
    if (path === "/auth") {
      clearAuthSession();
      setSession(null);
      setPage("/auth");
      setSelectedOrderId(null);
      setDetailReturn(null);
      setTukangTab(null);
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
    const storedRoute = readStoredRoute(next);
    const nextPage = storedRoute?.path ?? next.target;
    saveStoredRoute(next, nextPage, restoreExtras(storedRoute));
    setSession(next);
    setPage(nextPage);
    setSelectedOrderId(storedRoute?.orderId ?? null);
    setDetailReturn(storedRoute?.returnPath ? { path: storedRoute.returnPath, tab: storedRoute.tab } : null);
    setTukangTab(storedRoute?.tab ?? null);
    resetScroll();
  };

  const requestedPage: AppRoute = !session ? "/auth" : page === "/" ? session.target : page;
  const currentPage: AppRoute = !session ? "/auth" : resolveRouteForSession(session, requestedPage);

  const tukangProps = {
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

  return (
    <div className="min-h-screen">
      {currentPage === "/" && <DashboardTukang {...tukangProps} view="dashboard" />}
      {currentPage === "/auth" && <AuthPage onAuthenticated={handleAuthenticated} />}
      {currentPage === "/pelanggan" && <PelangganDashboard onNavigate={navigate} />}
      {currentPage === "/pesanan-saya" && (
        <PesananSaya
          onNavigate={navigate}
          name={session?.name ?? ""}
          email={session?.email ?? ""}
        />
      )}
      {currentPage === "/pelanggan-profil" && (
        <ProfilPelanggan
          onNavigate={navigate}
          name={session?.name ?? ""}
          email={session?.email ?? ""}
        />
      )}
      {currentPage === "/formulir" && <FormulirPemesanan onNavigate={navigate} />}
      {currentPage === "/dashboard" && <DashboardTukang {...tukangProps} view="dashboard" />}
      {currentPage === "/tukang-pesanan" && <DashboardTukang {...tukangProps} view="pesanan" />}
      {currentPage === "/tukang-aktif" && <DashboardTukang {...tukangProps} view="aktif" />}
      {currentPage === "/tukang-detail" && <DashboardTukang {...tukangProps} view="detail" />}
      {currentPage === "/tukang-riwayat" && <DashboardTukang {...tukangProps} view="riwayat" />}
      {currentPage === "/tukang-profil" && <DashboardTukang {...tukangProps} view="profil" />}
      {currentPage === "/riwayat" && <RiwayatTransaksi onNavigate={navigate} />}
      {currentPage === "/admin" && <DashboardAdmin onNavigate={navigate} view="dashboard" />}
      {currentPage === "/admin-pengguna" && <DashboardAdmin onNavigate={navigate} view="pengguna" />}
      {currentPage === "/admin-verifikasi" && <DashboardAdmin onNavigate={navigate} view="verifikasi" />}
      {currentPage === "/admin-pesanan" && <DashboardAdmin onNavigate={navigate} view="pesanan" />}
      {currentPage === "/admin-laporan" && <DashboardAdmin onNavigate={navigate} view="laporan" />}
      {currentPage === "/admin-pengaturan" && <DashboardAdmin onNavigate={navigate} view="pengaturan" />}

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
