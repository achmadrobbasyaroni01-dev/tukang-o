"use client";

import { useEffect, useRef, useState } from "react";
import type { AppRoute } from "./navigation";
import { DashboardShell, type NavSection } from "./components/shell";
import { createOrder } from "./order-store";
import type { AuthSession } from "./auth";
import { createClient } from "@/lib/supabase/client";

const SECTIONS: NavSection[] = [
  {
    title: "Menu Pelanggan",
    items: [
      { id: "dashboard", path: "/pelanggan", label: "Dashboard", icon: "grid_view" },
      { id: "buat-pesanan", path: "/formulir", label: "Buat Pesanan", icon: "add_circle" },
      { id: "pesanan-saya", path: "/pesanan-saya", label: "Pesanan Saya", icon: "assignment" },
      { id: "riwayat", path: "/riwayat", label: "Riwayat Transaksi", icon: "receipt_long" },
      { id: "profil", path: "/pelanggan-profil", label: "Profil Saya", icon: "account_circle" },
    ],
  },
];

function createIdempotencyKey() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `key-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const FALLBACK_CATEGORIES = [
  { value: "", label: "Pilih Kategori (Kelistrikan, Pipa & Saluran Air, Atap & Bangunan, Cat & Dinding, Kayu/Furnitur)", disabled: true },
  { value: "listrik", label: "Kelistrikan (Korsleting, Saklar, Panel, Instalasi Titik Baru)" },
  { value: "pipa", label: "Pipa & Saluran Air (Kebocoran, Pompa, Wastafel Mampet, Toren)" },
  { value: "atap", label: "Atap & Bangunan (Bocor Genteng, Plafon Jebol, Plester Dinding)" },
  { value: "cat", label: "Cat & Dinding (Pengecatan Ulang, Dempul, Jamur & Lembap)" },
  { value: "kayu", label: "Kayu & Furnitur (Kusen Pintu, Rangka Atap, Rak Fabrikasi, Engsel)" },
  { value: "umum", label: "Lainnya (Perbaikan Umum Terpadu)" },
];

type CategoryOption = { value: string; label: string; disabled?: boolean };

export default function FormulirPemesanan({
  onNavigate,
  user,
}: {
  onNavigate: (path: AppRoute) => void;
  user: AuthSession;
}) {
  const [form, setForm] = useState({
    kategori: "",
    kerusakan: "",
    alamat: "",
    targetTanggal: "",
  });
  const [categories, setCategories] = useState<CategoryOption[]>(FALLBACK_CATEGORIES);
  const [photoName, setPhotoName] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    void (async () => {
      try {
        const { data } = await supabase
          .from("categories")
          .select("name, label, description, is_active")
          .eq("is_active", true)
          .order("name");
        if (cancelled || !data || !data.length) return;
        const mapped: CategoryOption[] = [
          { value: "", label: FALLBACK_CATEGORIES[0].label, disabled: true },
          ...data.map((row: { name: string; label: string; description?: string | null }) => ({
            value: row.name,
            label: row.description
              ? `${row.label} (${row.description})`
              : row.label,
          })),
        ];
        setCategories(mapped);
      } catch {
        // fallback kategori tetap berlaku
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>,
  ) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    setError("");
  };

  const activeStep =
    form.kategori && form.kerusakan.trim().length >= 15
      ? form.alamat.trim().length >= 10
        ? 3
        : 2
      : 1;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError("");
    if (!form.kategori) {
      setError("Silakan pilih kategori jasa terlebih dahulu.");
      return;
    }
    if (form.kerusakan.trim().length < 15) {
      setError("Mohon berikan rincian deskripsi kerusakan minimal 15 karakter agar mudah dipahami.");
      return;
    }
    if (form.alamat.trim().length < 10) {
      setError("Mohon masukkan alamat lengkap perbaikan secara jelas.");
      return;
    }

    const category = categories.find((item) => item.value === form.kategori);
    if (!idempotencyKeyRef.current) idempotencyKeyRef.current = createIdempotencyKey();
    setSubmitting(true);
    try {
      const result = await createOrder({
        idempotencyKey: idempotencyKeyRef.current,
        customerId: user.id,
        customerName: user.name,
        category: form.kategori,
        categoryLabel: category?.label ?? form.kategori,
        description: form.kerusakan,
        address: form.alamat,
        schedule: form.targetTanggal,
        costBreakdown: [
          { label: "Jasa survei & penanganan awal", amount: 50000 },
          { label: "Estimasi perbaikan", amount: 175000 },
        ],
        totalCost: 225000,
      });
      if (!result.ok) {
        setError(result.reason);
        return;
      }
      onNavigate("/pelanggan");
    } catch {
      setError("Terjadi kesalahan saat menyimpan pesanan. Silakan coba lagi.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DashboardShell
      sections={SECTIONS}
      activeId="buat-pesanan"
      user={{ name: user.name, id: `ID: ${user.id.slice(0, 8)}`, icon: "person" }}
      onNavigate={onNavigate}
      onProfileClick={() => onNavigate("/pelanggan-profil")}
    >
      <div className="border-b border-outline-variant/50 bg-surface-lowest/80 px-6 py-3">
        <div className="mx-auto flex max-w-5xl items-center gap-2 text-[13px] text-on-surface-variant">
          <button type="button" onClick={() => onNavigate("/pelanggan")} className="hover:text-primary">Dashboard</button>
          <span className="material-symbols-outlined text-[14px]">chevron_right</span>
          <span className="font-medium text-on-surface">Buat Pesanan</span>
        </div>
      </div>

      <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-6">
        <div className="mb-8">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-kuning-lembut px-3 py-1 text-[12px] font-semibold text-on-surface">
            <span className="material-symbols-outlined text-[16px] text-primary">home_repair_service</span>
            Layanan Perbaikan Rumah
          </div>
          <h1 className="text-[clamp(1.75rem,3vw,2.5rem)] font-bold tracking-tight text-on-surface">
            Buat Pesanan Perbaikan
          </h1>
          <p className="mt-2 max-w-2xl text-body-md text-on-surface-variant">
            Ceritakan kebutuhan Anda dengan jelas. Kami akan membantu mencarikan tukang yang tepat untuk pekerjaan ini.
          </p>
        </div>

        {error ? (
          <div className="mb-6 border-2 border-error bg-red-50 px-4 py-3 text-body-sm font-semibold text-error">
            {error}
          </div>
        ) : null}

        {/* Stepper */}
        <div className="mb-8 rounded-2xl border border-outline-variant/60 bg-surface-lowest p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            {[
              { n: 1, label: "Detail Kebutuhan", icon: "edit_note" },
              { n: 2, label: "Lokasi & Jadwal", icon: "location_on" },
              { n: 3, label: "Kirim Pesanan", icon: "send" },
            ].map((s, i) => {
              const done = activeStep > s.n;
              const active = activeStep === s.n;
              return (
                <div key={s.n} className="flex flex-1 items-center gap-2">
                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${done ? "border-primary bg-primary text-on-primary" : active ? "border-primary bg-hijau-muda text-primary" : "border-outline-variant bg-surface text-on-surface-variant"}`}>
                    <span className="material-symbols-outlined text-[20px]">{done ? "check" : s.icon}</span>
                  </div>
                  <div className="hidden min-w-0 sm:block">
                    <p className={`text-[11px] font-semibold uppercase tracking-wider ${active || done ? "text-primary" : "text-on-surface-variant"}`}>Langkah {s.n}</p>
                    <p className={`truncate text-[13px] font-medium ${active ? "text-on-surface" : "text-on-surface-variant"}`}>{s.label}</p>
                  </div>
                  {i < 2 ? <div className={`mx-1 hidden h-0.5 flex-1 rounded-full sm:block ${done ? "bg-primary" : "bg-outline-variant/60"}`} /> : null}
                </div>
              );
            })}
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <form onSubmit={handleSubmit} className="space-y-6" id="order-form">
            <section className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm sm:p-6">
              <div className="mb-4 flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-hijau-muda text-primary">
                  <span className="material-symbols-outlined text-[20px]">category</span>
                </div>
                <div>
                  <h2 className="text-[1.05rem] font-semibold text-on-surface">Kategori Layanan</h2>
                  <p className="text-body-sm text-on-surface-variant">Pilih jenis perbaikan yang paling sesuai dengan kebutuhan Anda.</p>
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {categories.filter((c) => c.value).map((c) => {
                  const icons: Record<string, string> = { listrik: "bolt", pipa: "plumbing", atap: "roofing", cat: "format_paint", kayu: "carpenter", umum: "handyman" };
                  const selected = form.kategori === c.value;
                  return (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => { setForm((p) => ({ ...p, kategori: c.value })); setError(""); }}
                      className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-all ${selected ? "border-primary bg-hijau-muda ring-1 ring-primary/20" : "border-outline-variant/60 bg-surface hover:border-primary/30 hover:bg-surface-low"}`}
                    >
                      <span className={`material-symbols-outlined mt-0.5 text-[20px] ${selected ? "text-primary" : "text-on-surface-variant"}`}>{icons[c.value] || "build"}</span>
                      <span className="min-w-0 flex-1">
                        <span className={`block text-[0.9rem] font-semibold ${selected ? "text-primary-strong" : "text-on-surface"}`}>{c.label.split(" (")[0]}</span>
                        <span className="block text-[12px] leading-snug text-on-surface-variant">{(c.label.split(" (")[1] || "").replace(")", "")}</span>
                      </span>
                      {selected ? <span className="material-symbols-outlined text-[18px] text-primary">check_circle</span> : null}
                    </button>
                  );
                })}
              </div>
              <input type="hidden" id="service-category" name="kategori" value={form.kategori} />
            </section>

            <section className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm sm:p-6">
              <div className="mb-4 flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-hijau-muda text-primary">
                  <span className="material-symbols-outlined text-[20px]">description</span>
                </div>
                <div>
                  <h2 className="text-[1.05rem] font-semibold text-on-surface">Ceritakan Kebutuhan Perbaikan <span className="text-error">*</span></h2>
                  <p className="text-body-sm text-on-surface-variant">Jelaskan masalahnya agar tukang bisa memperkirakan kebutuhan dengan lebih tepat.</p>
                </div>
              </div>
              <textarea
                id="damage-description"
                name="kerusakan"
                rows={6}
                value={form.kerusakan}
                onChange={handleChange}
                placeholder="Contoh: Kran wastafel bocor dan air merembes ke bawah lemari. Sudah dicoba dikencangkan tapi masih menetes."
                className="w-full resize-y rounded-xl border border-outline-variant/70 bg-surface px-4 py-3 text-body-md text-on-surface placeholder:text-on-surface-variant/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px] text-on-surface-variant">
                <span>Minimal 15 karakter agar informasi cukup jelas.</span>
                <span className={form.kerusakan.length >= 15 ? "text-primary font-medium" : ""}>{form.kerusakan.length} karakter</span>
              </div>
            </section>

            <section className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm sm:p-6">
              <div className="mb-4 flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-hijau-muda text-primary">
                  <span className="material-symbols-outlined text-[20px]">location_on</span>
                </div>
                <div>
                  <h2 className="text-[1.05rem] font-semibold text-on-surface">Lokasi Pekerjaan <span className="text-error">*</span></h2>
                  <p className="text-body-sm text-on-surface-variant">Berikan alamat lengkap dan patokan agar tukang mudah menemukan lokasi.</p>
                </div>
              </div>
              <textarea
                id="service-address"
                name="alamat"
                rows={4}
                value={form.alamat}
                onChange={handleChange}
                placeholder="Contoh: Jl. Palem Hijau No. 14, RT 04/RW 09, Ciputat Timur. Patokan: pagar hitam, depan lapangan."
                className="w-full resize-y rounded-xl border border-outline-variant/70 bg-surface px-4 py-3 text-body-md text-on-surface placeholder:text-on-surface-variant/60 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <span className="text-on-surface-variant">Sertakan patokan yang mudah dikenali.</span>
                <button
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      alamat:
                        "Jl. Palem Hijau No. 14, RT 04/RW 09, Kel. Pondok Ranji, Kec. Ciputat Timur (Patokan: Pagar besi hitam, depan lapangan bulutangkis)",
                    }))
                  }
                  className="font-medium text-primary hover:underline"
                >
                  Gunakan alamat tersimpan
                </button>
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-[13px] font-medium text-on-surface">Jadwal Kunjungan <span className="font-normal text-on-surface-variant">(opsional)</span></span>
                  <input
                    id="target-date"
                    type="date"
                    name="targetTanggal"
                    value={form.targetTanggal}
                    onChange={handleChange}
                    className="w-full rounded-xl border border-outline-variant/70 bg-surface px-4 py-2.5 text-body-md text-on-surface focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15"
                  />
                </label>
                <div>
                  <span className="mb-1.5 block text-[13px] font-medium text-on-surface">Foto Kerusakan <span className="font-normal text-on-surface-variant">(opsional)</span></span>
                  <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-outline-variant/80 bg-surface px-4 py-2.5 text-body-sm text-on-surface-variant hover:border-primary/40 hover:bg-hijau-muda/30">
                    <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => setPhotoName(e.target.files?.[0]?.name ?? "")} />
                    <span className="material-symbols-outlined text-[20px] text-primary">add_a_photo</span>
                    <span className="truncate">{photoName || "Unggah foto (JPG/PNG)"}</span>
                  </label>
                </div>
              </div>
            </section>

            <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex items-center gap-1.5 text-[12px] text-on-surface-variant">
                <span className="material-symbols-outlined text-[16px] text-primary">verified_user</span>
                Data pesanan Anda ditangani dengan aman.
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate("/pelanggan")}
                  className="inline-flex items-center justify-center rounded-xl border border-outline-variant/80 bg-surface-lowest px-5 py-2.5 text-[0.9rem] font-semibold text-on-surface transition-colors hover:bg-surface"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-[0.9rem] font-semibold text-on-primary shadow-[0_8px_20px_rgba(5,150,105,0.25)] transition-all hover:bg-primary-strong disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span>{submitting ? "Mengirim..." : "Kirim Pesanan"}</span>
                  {!submitting ? <span className="material-symbols-outlined text-[18px]">arrow_forward</span> : null}
                </button>
              </div>
            </div>
          </form>

          <aside className="space-y-4">
            <div className="rounded-2xl border border-outline-variant/60 bg-surface-lowest p-5 shadow-sm">
              <p className="mb-3 text-[13px] font-semibold uppercase tracking-wider text-primary">Ringkasan Pesanan</p>
              <dl className="space-y-3 text-[13px]">
                <div className="flex justify-between gap-3"><dt className="text-on-surface-variant">Kategori</dt><dd className="text-right font-medium text-on-surface">{categories.find(c=>c.value===form.kategori)?.label.split(" (")[0] || "Belum dipilih"}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-on-surface-variant">Jadwal</dt><dd className="text-right font-medium text-on-surface">{form.targetTanggal || "Fleksibel"}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-on-surface-variant">Foto</dt><dd className="text-right font-medium text-on-surface">{photoName ? "1 lampiran" : "Tidak ada"}</dd></div>
              </dl>
              <div className="mt-4 rounded-xl bg-hijau-muda/60 p-3 text-[12px] text-primary-strong">
                <p className="font-semibold">Biaya survei awal: Rp 0</p>
                <p className="mt-0.5 text-on-surface-variant">Estimasi biaya akhir dikonfirmasi setelah pengecekan di lokasi.</p>
              </div>
            </div>
            <div className="rounded-2xl border border-kuning-utama/30 bg-kuning-lembut/40 p-4">
              <div className="flex gap-3">
                <span className="material-symbols-outlined text-[20px] text-warning">tips_and_updates</span>
                <div className="text-[12px] text-on-surface">
                  <p className="font-semibold">Tips agar cepat ditangani</p>
                  <p className="mt-1 text-on-surface-variant">Sertakan foto dan deskripsi yang jelas. Tukang akan lebih mudah menyiapkan alat dan material.</p>
                </div>
              </div>
            </div>
          </aside>
        </div>
        <p className="mt-8 text-center text-[12px] text-on-surface-variant">
          Butuh bantuan? Hubungi tim dukungan Tukang O melalui menu Profil.
        </p>
      </div>
    </DashboardShell>
  );
}
