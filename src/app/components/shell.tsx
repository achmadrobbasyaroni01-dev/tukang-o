"use client";

import type { ReactNode } from "react";
import type { AppRoute } from "../navigation";

export interface NavItem {
  id: string;
  path: AppRoute;
  label: string;
  icon: string;
}

export interface NavSection {
  title?: string;
  items: NavItem[];
}

export interface SidebarUser {
  name: string;
  id: string;
  icon: string;
}

interface SidebarProps {
  sections: NavSection[];
  activeId: string;
  user: SidebarUser;
  onNavigate: (path: AppRoute) => void;
  onProfileClick?: () => void;
}

function Sidebar({ sections, activeId, user, onNavigate, onProfileClick }: SidebarProps) {
  return (
    <aside className="fixed left-0 top-0 z-50 flex h-full w-[260px] flex-col border-r border-outline-variant/60 bg-surface-lowest max-lg:static max-lg:h-auto max-lg:w-full max-lg:border-b max-lg:border-r-0">
      <div className="flex h-16 items-center justify-between border-b border-outline-variant/60 px-5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-on-primary shadow-sm">
            <span className="material-symbols-outlined text-[20px]">handyman</span>
          </div>
          <div>
            <p className="text-[1.05rem] font-bold tracking-tight text-primary-strong">Tukang O</p>
            <p className="text-[11px] font-medium text-on-surface-variant">Layanan Perbaikan Terpercaya</p>
          </div>
        </div>
      </div>

      <div className="px-5 pt-4 pb-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-on-surface-variant/80">
          Menu Utama
        </p>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-3">
        {sections.map((section, index) => (
          <div key={section.title ?? index}>
            {section.title ? (
              <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-on-surface-variant/70">
                {section.title}
              </p>
            ) : null}
            <div className="space-y-1">
              {section.items.map((item) => {
                const active = item.id === activeId;
                return (
                  <button
                    key={item.path + item.label}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => onNavigate(item.path)}
                    className={`group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-[0.92rem] font-medium transition-all duration-150 ${
                      active
                        ? "bg-primary text-on-primary shadow-[0_6px_18px_rgba(5,150,105,0.25)]"
                        : "text-on-surface-variant hover:bg-hijau-muda hover:text-primary-strong"
                    }`}
                  >
                    <span className={`material-symbols-outlined text-[20px] ${active ? "text-kuning-utama" : "text-on-surface-variant group-hover:text-primary"}`}>
                      {item.icon}
                    </span>
                    <span className="truncate">{item.label}</span>
                    {active ? <span className="ml-auto h-1.5 w-1.5 rounded-full bg-kuning-utama" /> : null}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-outline-variant/60 p-4">
        <div className="flex items-center gap-3 rounded-xl bg-surface-low/80 p-3">
          <button
            type="button"
            onClick={onProfileClick}
            className={`flex min-w-0 flex-1 items-center gap-3 text-left ${onProfileClick ? "cursor-pointer" : "cursor-default"}`}
            aria-label={onProfileClick ? "Buka profil" : undefined}
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-on-primary ring-2 ring-kuning-utama/40">
              <span className="material-symbols-outlined text-[18px]">{user.icon}</span>
            </div>
            <div className="min-w-0">
              <p className="truncate text-[0.85rem] font-semibold text-on-surface">{user.name}</p>
              <p className="truncate text-[11px] text-on-surface-variant">{user.id}</p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => onNavigate("/auth")}
            aria-label="Keluar"
            className="rounded-lg p-1.5 text-on-surface-variant transition-colors hover:bg-red-50 hover:text-error"
            title="Keluar"
          >
            <span className="material-symbols-outlined text-[20px]">logout</span>
          </button>
        </div>
      </div>
    </aside>
  );
}

function AppHeader({
  onProfileClick,
  profileActive,
  onSettingsClick,
  settingsActive,
}: {
  onProfileClick?: () => void;
  profileActive?: boolean;
  onSettingsClick?: () => void;
  settingsActive?: boolean;
}) {
  return (
    <header className="fixed top-0 right-0 left-[260px] z-40 flex h-16 items-center justify-between border-b border-outline-variant/60 bg-surface-lowest/90 px-6 backdrop-blur-md max-lg:static max-lg:left-0">
      <div className="flex items-center gap-3">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-hijau-muda px-3 py-1 text-[11px] font-semibold text-primary-strong">
          <span className="h-1.5 w-1.5 rounded-full bg-primary" />
          Sistem Aktif
        </span>
      </div>
      <div className="flex items-center gap-2 sm:gap-3">
        <div className="hidden items-center gap-2 rounded-xl border border-outline-variant/70 bg-surface px-3 py-2 md:flex">
          <span className="material-symbols-outlined text-[18px] text-on-surface-variant">search</span>
          <span className="text-[13px] text-on-surface-variant">Cari layanan, pesanan, atau pengguna...</span>
        </div>
        {onSettingsClick ? (
          <button
            type="button"
            onClick={onSettingsClick}
            aria-label="Pengaturan Sistem"
            className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-colors ${
              settingsActive
                ? "border-primary/30 bg-hijau-muda text-primary"
                : "border-outline-variant/70 text-on-surface-variant hover:bg-surface-low hover:text-on-surface"
            }`}
          >
            <span className="material-symbols-outlined text-[20px]">settings</span>
          </button>
        ) : null}
        <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-outline-variant/70 text-on-surface-variant">
          <span className="material-symbols-outlined text-[20px]">notifications</span>
        </div>
        <button
          type="button"
          onClick={onProfileClick}
          aria-label={onProfileClick ? "Buka profil" : "Profil"}
          className={`flex h-9 w-9 items-center justify-center rounded-full bg-primary text-on-primary transition-shadow ${
            profileActive ? "ring-2 ring-kuning-utama ring-offset-2 ring-offset-surface-lowest" : "hover:ring-2 hover:ring-primary/20"
          } ${onProfileClick ? "cursor-pointer" : "cursor-default"}`}
        >
          <span className="material-symbols-outlined text-[18px]">person</span>
        </button>
      </div>
    </header>
  );
}

interface DashboardShellProps {
  sections: NavSection[];
  activeId: string;
  user: SidebarUser;
  onNavigate: (path: AppRoute) => void;
  onProfileClick?: () => void;
  profileActive?: boolean;
  onSettingsClick?: () => void;
  settingsActive?: boolean;
  children: ReactNode;
}

export function DashboardShell({
  sections,
  activeId,
  user,
  onNavigate,
  onProfileClick,
  profileActive,
  onSettingsClick,
  settingsActive,
  children,
}: DashboardShellProps) {
  return (
    <div className="min-h-screen">
      <Sidebar
        sections={sections}
        activeId={activeId}
        user={user}
        onNavigate={onNavigate}
        onProfileClick={onProfileClick}
      />
      <div className="pl-[260px] max-lg:pl-0">
        <AppHeader
          onProfileClick={onProfileClick}
          profileActive={profileActive}
          onSettingsClick={onSettingsClick}
          settingsActive={settingsActive}
        />
        <main className="min-h-[calc(100vh-4rem)] bg-surface lg:pt-16">
          {children}
        </main>
      </div>
    </div>
  );
}
