"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import type { AppRoute } from "./navigation";

type AuthMode = "login" | "register";
type Role = "TUKANG" | "PELANGGAN" | "ADMIN";

export type AuthRole = Role;

type DemoAccount = {
  name: string;
  email: string;
  password: string;
  role: Role;
  target: AppRoute;
};

export type AuthSession = {
  name: string;
  email: string;
  role: AuthRole;
  target: AppRoute;
};

const SESSION_STORAGE_KEY = "tukang-o.session.v1";

const DEMO_ACCOUNTS: DemoAccount[] = [
  { name: "Amba", email: "tukang@tukango.demo", password: "demo123", role: "TUKANG", target: "/dashboard" },
  { name: "Rusdi", email: "client@tukango.demo", password: "demo123", role: "PELANGGAN", target: "/pelanggan" },
  { name: "Asep", email: "admin@tukango.demo", password: "demo123", role: "ADMIN", target: "/admin" },
];

const roleLabel: Record<Role, string> = {
  TUKANG: "Tukang",
  PELANGGAN: "Pelanggan/Client",
  ADMIN: "Admin",
};

export function clearAuthSession() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    return;
  }
}

export function readAuthSession(): AuthSession | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;

    const stored = JSON.parse(raw) as Partial<AuthSession>;
    if (
      typeof stored.email !== "string" ||
      typeof stored.role !== "string" ||
      typeof stored.target !== "string"
    ) {
      clearAuthSession();
      return null;
    }

    const account = DEMO_ACCOUNTS.find(
      (item) => item.email === stored.email && item.role === stored.role && item.target === stored.target,
    );

    if (!account) {
      clearAuthSession();
      return null;
    }

    return {
      name: account.name,
      email: account.email,
      role: account.role,
      target: account.target,
    };
  } catch {
    clearAuthSession();
    return null;
  }
}

function saveAuthSession(account: DemoAccount): AuthSession {
  const session: AuthSession = {
    name: account.name,
    email: account.email,
    role: account.role,
    target: account.target,
  };

  try {
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    return session;
  }

  return session;
}

interface AuthPageProps {
  onAuthenticated: (session: AuthSession) => void;
}

export default function AuthPage({ onAuthenticated }: AuthPageProps) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [form, setForm] = useState({ name: "", email: "", password: "", confirmPassword: "" });
  const [terms, setTerms] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    setError("");
    setSuccess("");
  };

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError("");
    setSuccess("");
  };

  const handleLogin = (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    const email = form.email.trim().toLowerCase();
    const password = form.password;

    if (!email) return setError("Email wajib diisi.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError("Format email tidak valid.");
    if (!password) return setError("Password wajib diisi.");

    const account = DEMO_ACCOUNTS.find((item) => item.email === email);
    if (!account || account.password !== password) {
      return setError("Email atau password tidak sesuai.");
    }

    const session = saveAuthSession(account);
    setSuccess(`Login berhasil sebagai ${account.name} (${roleLabel[account.role]}). Mengarahkan ke panel...`);
    setTimeout(() => onAuthenticated(session), 450);
  };

  const handleRegister = (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setSuccess("");
    const name = form.name.trim();
    const email = form.email.trim().toLowerCase();
    const password = form.password;
    const confirmPassword = form.confirmPassword;

    if (!name) return setError("Nama lengkap wajib diisi.");
    if (name.length < 3) return setError("Nama lengkap minimal 3 karakter.");
    if (!email) return setError("Email wajib diisi.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError("Format email tidak valid.");
    if (!password) return setError("Password wajib diisi.");
    if (password.length < 6) return setError("Password minimal 6 karakter.");
    if (!confirmPassword) return setError("Konfirmasi password wajib diisi.");
    if (password !== confirmPassword) return setError("Konfirmasi password tidak sama.");
    if (!terms) return setError("Anda perlu menyetujui Syarat Layanan dan Kebijakan Privasi.");

    setSuccess("Pendaftaran berhasil. Silakan masuk menggunakan akun Anda.");
    setMode("login");
    setForm((prev) => ({ ...prev, password: "", confirmPassword: "" }));
  };

  const inputClass =
    "h-12 w-full rounded-xl border border-outline-variant bg-surface px-4 text-body-md text-on-surface placeholder:text-on-surface-variant/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";

  return (
    <main className="flex min-h-screen items-center justify-center bg-surface px-4 py-8 sm:px-6">
      <div className="w-full max-w-[460px] rounded-2xl border border-outline-variant bg-surface-lowest p-6 shadow-[0_10px_30px_rgba(15,23,42,0.06)] sm:p-8">
        <div className="mb-6">
          <h1 className="text-headline-md text-on-surface sm:text-headline-lg">
            {mode === "login" ? "Selamat datang kembali" : "Buat akun baru"}
          </h1>
          <p className="mt-2 text-body-sm text-on-surface-variant">
            {mode === "login"
              ? "Masuk untuk melanjutkan ke akun Anda."
              : "Daftar untuk mulai menggunakan layanan Tukang O."}
          </p>
        </div>

        <div className="mb-6 grid grid-cols-2 gap-1 rounded-xl bg-surface-container p-1" role="tablist" aria-label="Mode autentikasi">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            onClick={() => switchMode("login")}
            className={`h-10 rounded-lg text-label-md font-semibold transition-colors ${
              mode === "login"
                ? "bg-primary text-on-primary shadow-sm"
                : "text-on-surface-variant hover:bg-hijau-muda hover:text-primary"
            }`}
          >
            MASUK
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            onClick={() => switchMode("register")}
            className={`h-10 rounded-lg text-label-md font-semibold transition-colors ${
              mode === "register"
                ? "bg-accent text-on-surface shadow-sm"
                : "text-on-surface-variant hover:bg-kuning-lembut hover:text-on-surface"
            }`}
          >
            DAFTAR
          </button>
        </div>

        {error ? (
          <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-body-sm text-error">
            {error}
          </div>
        ) : null}
        {success ? (
          <div role="status" className="mb-4 rounded-xl border border-primary/20 bg-hijau-muda px-4 py-3 text-body-sm text-primary">
            {success}
          </div>
        ) : null}

        {mode === "login" ? (
          <form onSubmit={handleLogin} className="space-y-4" noValidate autoComplete="off">
            <label className="block">
              <span className="mb-2 block text-label-md text-on-surface">Email</span>
              <input
                name="email"
                type="email"
                value={form.email}
                onChange={handleChange}
                placeholder="nama@email.com"
                className={inputClass}
                autoComplete="off"
              />
            </label>
            <label className="block">
              <span className="mb-2 block text-label-md text-on-surface">Password</span>
              <input
                name="password"
                type="password"
                value={form.password}
                onChange={handleChange}
                placeholder="Masukkan password"
                className={inputClass}
                autoComplete="off"
              />
            </label>
            <button
              type="submit"
              className="h-12 w-full rounded-xl bg-primary text-label-md font-semibold text-on-primary transition-colors hover:bg-primary-strong"
            >
              MASUK
            </button>
          </form>
        ) : (
          <form onSubmit={handleRegister} className="space-y-4" noValidate autoComplete="off">
            <label className="block">
              <span className="mb-2 block text-label-md text-on-surface">Nama Lengkap</span>
              <input
                name="name"
                type="text"
                value={form.name}
                onChange={handleChange}
                placeholder="Nama lengkap"
                className={inputClass}
                autoComplete="off"
              />
            </label>
            <label className="block">
              <span className="mb-2 block text-label-md text-on-surface">Email</span>
              <input
                name="email"
                type="email"
                value={form.email}
                onChange={handleChange}
                placeholder="alamat@email.com"
                className={inputClass}
                autoComplete="off"
              />
            </label>
            <label className="block">
              <span className="mb-2 block text-label-md text-on-surface">Password</span>
              <input
                name="password"
                type="password"
                value={form.password}
                onChange={handleChange}
                placeholder="Minimal 6 karakter"
                className={inputClass}
                autoComplete="new-password"
              />
            </label>
            <label className="block">
              <span className="mb-2 block text-label-md text-on-surface">Konfirmasi Password</span>
              <input
                name="confirmPassword"
                type="password"
                value={form.confirmPassword}
                onChange={handleChange}
                placeholder="Ulangi password"
                className={inputClass}
                autoComplete="new-password"
              />
            </label>
            <label className="flex items-start gap-2 text-body-sm text-on-surface-variant">
              <input
                type="checkbox"
                checked={terms}
                onChange={(e) => setTerms(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-outline-variant accent-primary"
              />
              <span>
                Saya menyetujui <span className="font-medium text-primary">Syarat Layanan</span> dan{" "}
                <span className="font-medium text-primary">Kebijakan Privasi</span>.
              </span>
            </label>
            <button
              type="submit"
              className="h-12 w-full rounded-xl bg-accent text-label-md font-semibold text-on-surface transition-colors hover:bg-kuning-utama"
            >
              DAFTAR
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
