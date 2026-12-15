"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import type { AppRoute } from "./navigation";
import { createClient } from "@/lib/supabase/client";

type AuthMode = "login" | "register";
type Role = "TUKANG" | "CLIENT" | "ADMIN";

export type AuthRole = Role;

export type AuthSession = {
  id: string;
  name: string;
  email: string;
  role: AuthRole;
  approval_status: "pending" | "approved" | "rejected";
  is_active: boolean;
  target: AppRoute;
  phone?: string | null;
  address?: string | null;
  avatarUrl?: string | null;
  createdAt?: string | null;
};

const LEGACY_SESSION_STORAGE_KEY = "tukang-o.session.v1";

const roleLabel: Record<Role, string> = {
  TUKANG: "Tukang",
  CLIENT: "Pelanggan/Client",
  ADMIN: "Admin",
};

export const ROLE_TARGET: Record<AuthRole, AppRoute> = {
  CLIENT: "/pelanggan",
  TUKANG: "/dashboard",
  ADMIN: "/admin",
};

export function clearLegacyAuthSession() {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LEGACY_SESSION_STORAGE_KEY);
  } catch {
    return;
  }
}

function mapAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("invalid login credentials")) return "Email atau password tidak sesuai.";
  if (lower.includes("email not confirmed")) {
    return "Email belum dikonfirmasi. Silakan buka link konfirmasi di email Anda terlebih dahulu.";
  }
  if (lower.includes("already registered") || lower.includes("already been registered")) {
    return "Email sudah terdaftar. Silakan masuk menggunakan akun tersebut.";
  }
  if (lower.includes("password should be at least")) return "Password minimal 6 karakter.";
  if (lower.includes("unable to validate email")) return "Format email tidak valid.";
  return message || "Terjadi kesalahan. Silakan coba lagi.";
}

export async function fetchUserProfile(userId: string): Promise<AuthSession | null> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, full_name, role, approval_status, is_active, phone, address, avatar_url, created_at")
    .eq("id", userId)
    .single();

  if (error || !data) return null;

  // Normalisasi role: database bisa menyimpan lowercase/uppercase,
  // aplikasi selalu menggunakan uppercase (CLIENT / TUKANG / ADMIN).
  const rawRole = String(data.role ?? "").toUpperCase();
  let role: AuthRole = "CLIENT";
  if (rawRole === "TUKANG") role = "TUKANG";
  else if (rawRole === "ADMIN") role = "ADMIN";
  // role tidak dikenal tetap diarahkan ke CLIENT (hak akses paling terbatas)

  const approvalStatus = (data.approval_status ?? "approved") as
    | "pending"
    | "approved"
    | "rejected";

  const isActive = data.is_active !== false;

  // Hitung target route berdasarkan role dan approval_status
  let target: AppRoute;
  if (!isActive) {
    target = "/akun-nonaktif";
  } else if (role === "CLIENT") {
    target = "/pelanggan";
  } else if (role === "ADMIN") {
    target = "/admin";
  } else if (role === "TUKANG") {
    if (approvalStatus === "pending") target = "/tukang-pending";
    else if (approvalStatus === "rejected") target = "/tukang-rejected";
    else target = "/dashboard";
  } else {
    target = "/pelanggan";
  }

  return {
    id: data.id,
    name: data.full_name || data.email || "Pengguna",
    email: data.email || "",
    role,
    approval_status: approvalStatus,
    is_active: isActive,
    target,
    phone: data.phone ?? null,
    address: data.address ?? null,
    avatarUrl: data.avatar_url ?? null,
    createdAt: data.created_at ?? null,
  };
}

interface AuthPageProps {
  onAuthenticated: (session: AuthSession) => void;
}

export default function AuthPage({ onAuthenticated }: AuthPageProps) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [form, setForm] = useState({ name: "", email: "", password: "", confirmPassword: "" });
  const [registerRole, setRegisterRole] = useState<"CLIENT" | "TUKANG">("CLIENT");
  const [terms, setTerms] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);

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

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError("");
    setSuccess("");
    const email = form.email.trim().toLowerCase();
    const password = form.password;

    if (!email) return setError("Email wajib diisi.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError("Format email tidak valid.");
    if (!password) return setError("Password wajib diisi.");

    setBusy(true);
    try {
      const supabase = createClient();
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (signInError) {
        setError(mapAuthError(signInError.message));
        return;
      }
      if (!data.user) {
        setError("Login gagal. Silakan coba lagi.");
        return;
      }

      const profile = await fetchUserProfile(data.user.id);
      if (!profile) {
        setError("Profil pengguna tidak ditemukan. Hubungi administrator.");
        return;
      }
      if (!profile.is_active) {
        setError("Akun Anda dinonaktifkan oleh Admin. Hubungi admin Tukang O untuk mengaktifkan kembali.");
        return;
      }

      clearLegacyAuthSession();
      setSuccess(`Login berhasil sebagai ${profile.name} (${roleLabel[profile.role]}). Mengarahkan ke panel...`);
      setTimeout(() => onAuthenticated(profile), 350);
    } catch {
      setError("Gagal terhubung ke server. Silakan coba lagi.");
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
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
    if (registerRole !== "CLIENT" && registerRole !== "TUKANG") {
      return setError("Pilih jenis akun Pelanggan atau Tukang.");
    }

    setBusy(true);
    try {
      const supabase = createClient();
      const { data, error: signUpError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: name,
            role: registerRole,
          },
        },
      });

      if (signUpError) {
        setError(mapAuthError(signUpError.message));
        return;
      }

      if (data.user && !data.session) {
        setSuccess(
          "Pendaftaran berhasil! Konfirmasi email Anda terlebih dahulu — " +
            "kami telah mengirim link konfirmasi ke " +
            email +
            ". Setelah dikonfirmasi, silakan masuk menggunakan akun Anda.",
        );
        setForm((prev) => ({ ...prev, password: "", confirmPassword: "" }));
        return;
      }

      if (data.session && data.user) {
        const profile = await fetchUserProfile(data.user.id);
        if (!profile) {
          setError("Pendaftaran berhasil tetapi profil gagal dibuat. Silakan masuk terlebih dahulu.");
          setMode("login");
          return;
        }
        clearLegacyAuthSession();
        setSuccess("Pendaftaran berhasil. Mengarahkan ke panel...");
        setTimeout(() => onAuthenticated(profile), 350);
        return;
      }

      setError("Pendaftaran gagal diproses. Silakan coba lagi.");
    } catch {
      setError("Gagal terhubung ke server. Silakan coba lagi.");
    } finally {
      setBusy(false);
    }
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
                autoComplete="current-password"
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="h-12 w-full rounded-xl bg-primary text-label-md font-semibold text-on-primary transition-colors hover:bg-primary-strong disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? "Memproses..." : "MASUK"}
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
            <fieldset className="block">
              <legend className="mb-2 block text-label-md text-on-surface">Jenis Akun</legend>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => { setRegisterRole("CLIENT"); setError(""); }}
                  aria-pressed={registerRole === "CLIENT"}
                  className={`rounded-xl border px-3 py-3 text-left transition-colors ${
                    registerRole === "CLIENT"
                      ? "border-primary bg-hijau-muda ring-1 ring-primary/20"
                      : "border-outline-variant bg-surface hover:border-primary/30"
                  }`}
                >
                  <span className="block text-[0.9rem] font-semibold text-on-surface">Pelanggan</span>
                  <span className="block text-[12px] text-on-surface-variant">Cari & pesan jasa tukang</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setRegisterRole("TUKANG"); setError(""); }}
                  aria-pressed={registerRole === "TUKANG"}
                  className={`rounded-xl border px-3 py-3 text-left transition-colors ${
                    registerRole === "TUKANG"
                      ? "border-primary bg-hijau-muda ring-1 ring-primary/20"
                      : "border-outline-variant bg-surface hover:border-primary/30"
                  }`}
                >
                  <span className="block text-[0.9rem] font-semibold text-on-surface">Tukang</span>
                  <span className="block text-[12px] text-on-surface-variant">Terima & kerjakan pesanan</span>
                </button>
              </div>
            </fieldset>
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
              disabled={busy}
              className="h-12 w-full rounded-xl bg-accent text-label-md font-semibold text-on-surface transition-colors hover:bg-kuning-utama disabled:cursor-not-allowed disabled:opacity-60"
            >
              {busy ? "Memproses..." : "DAFTAR"}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
