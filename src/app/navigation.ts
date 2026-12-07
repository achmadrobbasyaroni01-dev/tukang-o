export type AppRoute =
  | "/"
  | "/auth"
  | "/pelanggan"
  | "/pesanan-saya"
  | "/pelanggan-profil"
  | "/formulir"
  | "/dashboard"
  | "/riwayat"
  | "/admin"
  | "/admin-pengguna"
  | "/admin-verifikasi"
  | "/admin-pesanan"
  | "/admin-laporan"
  | "/admin-pengaturan"
  | "/tukang-pesanan"
  | "/tukang-aktif"
  | "/tukang-detail"
  | "/tukang-riwayat"
  | "/tukang-profil"
  | "/tukang-pending"
  | "/tukang-rejected";

export const APP_NAV: { path: AppRoute; label: string; icon: string }[] = [
  { path: "/", label: "Beranda", icon: "home" },
  { path: "/auth", label: "Autentikasi", icon: "login" },
  { path: "/pelanggan", label: "Dashboard Pelanggan", icon: "grid_view" },
  { path: "/formulir", label: "Formulir Pemesanan", icon: "add_circle" },
  { path: "/dashboard", label: "Dashboard Tukang", icon: "handyman" },
  { path: "/tukang-pesanan", label: "Pesanan Masuk", icon: "inbox" },
  { path: "/tukang-aktif", label: "Pekerjaan Aktif", icon: "construction" },
  { path: "/tukang-riwayat", label: "Riwayat Pekerjaan", icon: "history" },
  { path: "/tukang-profil", label: "Profil Tukang", icon: "badge" },
  { path: "/riwayat", label: "Riwayat Transaksi", icon: "receipt_long" },
  { path: "/admin", label: "Dashboard Admin", icon: "dashboard" },
  { path: "/admin-pengguna", label: "Data Pengguna", icon: "group" },
  { path: "/admin-verifikasi", label: "Verifikasi Tukang", icon: "verified_user" },
  { path: "/admin-pesanan", label: "Data Pesanan", icon: "assignment" },
  { path: "/admin-laporan", label: "Laporan", icon: "summarize" },
];
