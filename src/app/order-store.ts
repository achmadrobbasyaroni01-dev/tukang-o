"use client";

import { useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";

export type OrderStatus =
  | "MENUNGGU_TUKANG"
  | "DITERIMA"
  | "DALAM_PENGERJAAN"
  | "MENUNGGU_SERAH_TERIMA"
  | "SELESAI"
  | "DIBATALKAN";

export type CostItem = {
  label: string;
  amount: number;
};

export type OrderReview = {
  customerId: string;
  rating: number;
  comment: string;
  createdAt: string;
};

export type OrderChecklistItem = {
  id: string;
  label: string;
  done: boolean;
  updatedAt?: string;
};

export type OrderMaterialNota = {
  id: string;
  nama: string;
  harga: number;
  foto?: string;
  namaFile?: string;
  createdAt: string;
};

export type OrderHandover = {
  submittedAt: string;
  submittedBy: string;
  submittedByName: string;
  confirmedAt?: string;
  confirmedBy?: string;
  confirmedByName?: string;
};

export type ServiceOrder = {
  id: string;
  idempotencyKey?: string;
  customerId: string;
  customerName: string;
  tukangId: string | null;
  tukangName: string | null;
  category: string;
  categoryLabel: string;
  description: string;
  address: string;
  schedule: string;
  costBreakdown: CostItem[];
  totalCost: number;
  status: OrderStatus;
  createdAt: string;
  updatedAt: string;
  review?: OrderReview;
  checklist?: OrderChecklistItem[];
  notas?: OrderMaterialNota[];
  handover?: OrderHandover;
};

export type CreateOrderInput = {
  idempotencyKey?: string;
  customerId: string;
  customerName: string;
  category: string;
  categoryLabel?: string;
  description: string;
  address: string;
  schedule?: string;
  costBreakdown?: CostItem[];
  totalCost?: number;
};

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  MENUNGGU_TUKANG: "MENUNGGU_TUKANG",
  DITERIMA: "DITERIMA",
  DALAM_PENGERJAAN: "DALAM_PENGERJAAN",
  MENUNGGU_SERAH_TERIMA: "MENUNGGU SERAH TERIMA",
  SELESAI: "SELESAI",
  DIBATALKAN: "DIBATALKAN",
};

const ORDER_STATUSES: OrderStatus[] = [
  "MENUNGGU_TUKANG",
  "DITERIMA",
  "DALAM_PENGERJAAN",
  "MENUNGGU_SERAH_TERIMA",
  "SELESAI",
  "DIBATALKAN",
];

function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === "string" && ORDER_STATUSES.includes(value as OrderStatus);
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asStringOrNull(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

function normalizeChecklist(value: unknown): OrderChecklistItem[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((item) => ({
      id: asString(item.id).trim(),
      label: asString(item.label).trim(),
      done: item.done === true,
      updatedAt: asString(item.updatedAt) || undefined,
    }))
    .filter((item) => item.id && item.label);
  return items.length ? items : undefined;
}

function normalizeNotas(value: unknown): OrderMaterialNota[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((item) => ({
      id: asString(item.id).trim(),
      nama: asString(item.nama).trim(),
      harga: asNumber(item.harga),
      foto: asString(item.foto) || undefined,
      namaFile: asString(item.namaFile) || undefined,
      createdAt: asString(item.createdAt),
    }))
    .filter((item) => item.id && item.nama && item.createdAt);
  return items.length ? items : undefined;
}

function normalizeHandover(value: unknown): OrderHandover | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const submittedAt = asString(raw.submittedAt);
  const submittedBy = asString(raw.submittedBy).trim();
  const submittedByName = asString(raw.submittedByName).trim();
  if (!submittedAt || !submittedBy || !submittedByName) return undefined;
  return {
    submittedAt,
    submittedBy,
    submittedByName,
    confirmedAt: asString(raw.confirmedAt) || undefined,
    confirmedBy: asString(raw.confirmedBy) || undefined,
    confirmedByName: asString(raw.confirmedByName) || undefined,
  };
}

function normalizeCostBreakdown(value: unknown): CostItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((item) => ({ label: asString(item.label, "Biaya"), amount: asNumber(item.amount) }));
}

type ReviewRow = {
  order_id: string;
  customer_id: string;
  rating: number;
  comment: string;
  created_at: string;
};

type OrderRow = {
  id: string;
  idempotency_key?: string | null;
  customer_id: string;
  customer_name?: string | null;
  tukang_id?: string | null;
  tukang_name?: string | null;
  category: string;
  category_label?: string | null;
  description: string;
  address: string;
  schedule?: string | null;
  cost_breakdown?: unknown;
  total_cost: number;
  status: string;
  created_at: string;
  updated_at: string;
  checklist?: unknown;
  notas?: unknown;
  handover?: unknown;
};

function mapRowToOrder(row: OrderRow, review?: ReviewRow): ServiceOrder | null {
  const id = asString(row.id).trim();
  const customerId = asString(row.customer_id).trim();
  const category = asString(row.category).trim();
  const description = asString(row.description).trim();
  const address = asString(row.address).trim();
  const createdAt = asString(row.created_at);
  const updatedAt = asString(row.updated_at);

  if (!id || !customerId || !category || !description || !address || !createdAt || !updatedAt) {
    return null;
  }
  if (!isOrderStatus(row.status)) return null;

  const rawReview =
    review && typeof review.rating === "number" && asString(review.comment) && asString(review.created_at)
      ? review
      : undefined;

  const orderReview: OrderReview | undefined = rawReview
    ? {
        customerId: asString(rawReview.customer_id, customerId) || customerId,
        rating: Math.round(rawReview.rating),
        comment: asString(rawReview.comment),
        createdAt: asString(rawReview.created_at),
      }
    : undefined;

  return {
    id,
    idempotencyKey: asString(row.idempotency_key) || undefined,
    customerId,
    customerName: asString(row.customer_name, "Pelanggan") || "Pelanggan",
    tukangId: asStringOrNull(row.tukang_id),
    tukangName: asStringOrNull(row.tukang_name),
    category,
    categoryLabel: asString(row.category_label, category) || category,
    description,
    address,
    schedule: asString(row.schedule, "Jadwal akan disepakati"),
    costBreakdown: normalizeCostBreakdown(row.cost_breakdown),
    totalCost: asNumber(row.total_cost),
    status: row.status as OrderStatus,
    createdAt,
    updatedAt,
    review: orderReview,
    checklist: normalizeChecklist(row.checklist),
    notas: normalizeNotas(row.notas),
    handover: normalizeHandover(row.handover),
  };
}

const EMPTY_ORDERS: ServiceOrder[] = [];
let cachedOrders: ServiceOrder[] = EMPTY_ORDERS;
let loadPromise: Promise<void> | null = null;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

async function fetchAllOrders(): Promise<ServiceOrder[]> {
  const supabase = createClient();
  const [ordersRes, reviewsRes] = await Promise.all([
    supabase.from("orders").select("*").order("created_at", { ascending: false }),
    supabase.from("reviews").select("order_id, customer_id, rating, comment, created_at"),
  ]);

  if (ordersRes.error) {
    throw new Error(ordersRes.error.message);
  }

  const reviewByOrder = new Map<string, ReviewRow>();
  if (!reviewsRes.error && Array.isArray(reviewsRes.data)) {
    for (const review of reviewsRes.data as ReviewRow[]) {
      if (review && review.order_id && !reviewByOrder.has(review.order_id)) {
        reviewByOrder.set(review.order_id, review);
      }
    }
  }

  const orders: ServiceOrder[] = [];
  for (const row of (ordersRes.data ?? []) as OrderRow[]) {
    const order = mapRowToOrder(row, reviewByOrder.get(row.id));
    if (order) orders.push(order);
  }
  return orders;
}

async function loadOrders(): Promise<void> {
  try {
    const next = await fetchAllOrders();
    cachedOrders = next;
    notify();
  } catch {
    // Biarkan cache terakhir tetap berlaku jika jaringan gagal.
  }
}

function ensureLoaded(): Promise<void> {
  if (!loadPromise) {
    loadPromise = loadOrders().finally(() => {
      loadPromise = null;
    });
  }
  return loadPromise;
}

function getSnapshot(): ServiceOrder[] {
  return cachedOrders;
}

function getServerSnapshot(): ServiceOrder[] {
  return EMPTY_ORDERS;
}

function subscribeToOrders(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  void ensureLoaded();
  return () => {
    listeners.delete(onStoreChange);
  };
}

export function refreshOrders() {
  void loadOrders();
}

export function useOrders() {
  const orders = useSyncExternalStore(subscribeToOrders, getSnapshot, getServerSnapshot);
  return { orders, refresh: refreshOrders };
}

function randomUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export type CreateOrderResult =
  | { ok: true; order: ServiceOrder }
  | { ok: false; reason: string };

export async function createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
  const customerId = input.customerId.trim();
  const customerName = input.customerName.trim();
  if (!customerId) return { ok: false, reason: "Identitas pelanggan tidak ditemukan." };
  if (!input.category) return { ok: false, reason: "Kategori pesanan wajib dipilih." };
  if (!input.description.trim()) return { ok: false, reason: "Deskripsi kerusakan wajib diisi." };
  if (!input.address.trim()) return { ok: false, reason: "Alamat pengerjaan wajib diisi." };

  const supabase = createClient();
  const idempotencyKey = input.idempotencyKey?.trim() || randomUuid();

  const existingRes = await supabase
    .from("orders")
    .select("*")
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();
  if (existingRes.data) {
    const existing = mapRowToOrder(existingRes.data as OrderRow);
    if (existing) return { ok: true, order: existing };
  }

  const costBreakdown = input.costBreakdown ?? [
    { label: "Jasa survei & penanganan awal", amount: 50000 },
    { label: "Estimasi perbaikan", amount: 150000 },
  ];
  const totalCost = input.totalCost ?? costBreakdown.reduce((sum, item) => sum + item.amount, 0);
  const now = new Date().toISOString();

  const row = {
    id: randomUuid(),
    idempotency_key: idempotencyKey,
    customer_id: customerId,
    customer_name: customerName || "Pelanggan",
    tukang_id: null,
    tukang_name: null,
    category: input.category,
    category_label: input.categoryLabel ?? input.category,
    description: input.description.trim(),
    address: input.address.trim(),
    schedule: input.schedule?.trim() || "Jadwal akan disepakati",
    cost_breakdown: costBreakdown,
    total_cost: totalCost,
    status: "MENUNGGU_TUKANG",
    created_at: now,
    updated_at: now,
  };

  const { data, error } = await supabase.from("orders").insert(row).select("*").single();
  if (error || !data) {
    return { ok: false, reason: error?.message || "Gagal menyimpan pesanan." };
  }

  const order = mapRowToOrder(data as OrderRow);
  if (!order) return { ok: false, reason: "Gagal memproses data pesanan." };

  await loadOrders();
  return { ok: true, order };
}

export type AcceptOrderResult =
  | { ok: true; order: ServiceOrder }
  | { ok: false; reason: string };

export async function acceptOrder(
  orderId: string,
  tukang: { id: string; name: string },
): Promise<AcceptOrderResult> {
  const supabase = createClient();
  const now = new Date().toISOString();

  const { data, error } = await supabase
    .from("orders")
    .update({
      tukang_id: tukang.id,
      tukang_name: tukang.name,
      status: "DITERIMA",
      updated_at: now,
    })
    .eq("id", orderId)
    .eq("status", "MENUNGGU_TUKANG")
    .is("tukang_id", null)
    .select("*")
    .maybeSingle();

  if (error) return { ok: false, reason: error.message };
  if (!data) {
    const current = cachedOrders.find((order) => order.id === orderId);
    if (!current) return { ok: false, reason: "Pesanan tidak ditemukan." };
    if (current.tukangId && current.tukangId !== tukang.id) {
      return { ok: false, reason: "Pesanan ini sudah diterima tukang lain." };
    }
    if (current.status !== "MENUNGGU_TUKANG") {
      return { ok: false, reason: "Status pesanan tidak memungkinkan penerimaan." };
    }
    return { ok: false, reason: "Pesanan tidak dapat diterima. Muat ulang dan coba lagi." };
  }

  const order = mapRowToOrder(data as OrderRow);
  if (!order) return { ok: false, reason: "Gagal memproses data pesanan." };

  await loadOrders();
  return { ok: true, order };
}

export const ORDER_NOTA_STORAGE_BUCKET = "order-notas";
export const ORDER_NOTA_MAX_FILE_SIZE = 5 * 1024 * 1024;
export const ORDER_NOTA_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"];

export type OrderNotaUploadResult =
  | { ok: true; path: string }
  | { ok: false; reason: string };

function notaFileExtension(contentType: string): string {
  if (contentType === "image/png") return "png";
  if (contentType === "image/webp") return "webp";
  return "jpg";
}

export async function uploadOrderNotaPhoto(
  orderId: string,
  notaId: string,
  file: File,
): Promise<OrderNotaUploadResult> {
  try {
    const supabase = createClient();
    const objectPath = `${orderId}/${notaId}.${notaFileExtension(file.type)}`;
    const { error } = await supabase.storage.from(ORDER_NOTA_STORAGE_BUCKET).upload(objectPath, file, {
      contentType: file.type,
      upsert: false,
    });
    if (error) return { ok: false, reason: error.message };
    return { ok: true, path: objectPath };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Gagal mengunggah foto nota." };
  }
}

export async function getOrderNotaPhotoUrl(foto: string): Promise<string | null> {
  if (/^https?:\/\//i.test(foto)) return foto;
  const supabase = createClient();
  const { data, error } = await supabase.storage.from(ORDER_NOTA_STORAGE_BUCKET).createSignedUrl(foto, 60 * 60);
  if (error) throw new Error(error.message);
  return data?.signedUrl ?? null;
}

export type WorkUpdateResult =
  | { ok: true; order: ServiceOrder; alreadyCompleted: boolean }
  | { ok: false; reason: string };

export async function updateOrderWork(
  orderId: string,
  tukang: { id: string; name: string },
  work: { checklist: OrderChecklistItem[]; notas: OrderMaterialNota[] },
): Promise<WorkUpdateResult> {
  const supabase = createClient();
  const current = cachedOrders.find((order) => order.id === orderId);
  if (!current) return { ok: false, reason: "Pesanan tidak ditemukan." };
  if (current.tukangId !== tukang.id) {
    return { ok: false, reason: "Pekerjaan ini bukan milik tukang yang sedang login." };
  }
  if (current.status === "MENUNGGU_SERAH_TERIMA" || current.status === "SELESAI") {
    return { ok: false, reason: "Pekerjaan sudah diajukan untuk serah terima." };
  }
  if (current.status !== "DITERIMA" && current.status !== "DALAM_PENGERJAAN") {
    return { ok: false, reason: "Status pekerjaan tidak memungkinkan pembaruan." };
  }

  const updatedAt = new Date().toISOString();
  const checklist = work.checklist.map((item) => ({
    ...item,
    updatedAt: item.done ? item.updatedAt ?? updatedAt : undefined,
  }));

  const { data, error } = await supabase
    .from("orders")
    .update({
      status: "DALAM_PENGERJAAN",
      checklist,
      notas: work.notas.map((item) => ({ ...item })),
      updated_at: updatedAt,
    })
    .eq("id", orderId)
    .eq("tukang_id", tukang.id)
    .select("*")
    .maybeSingle();

  if (error) return { ok: false, reason: error.message };
  if (!data) return { ok: false, reason: "Gagal menyimpan progres pekerjaan." };

  const order = mapRowToOrder(data as OrderRow);
  if (!order) return { ok: false, reason: "Gagal memproses data pekerjaan." };

  await loadOrders();
  return { ok: true, order, alreadyCompleted: false };
}

export type HandoverResult =
  | { ok: true; order: ServiceOrder; alreadySubmitted: boolean }
  | { ok: false; reason: string };

export async function submitHandover(
  orderId: string,
  tukang: { id: string; name: string },
  work: { checklist: OrderChecklistItem[]; notas: OrderMaterialNota[] },
): Promise<HandoverResult> {
  const checklist = work.checklist.filter((item) => item.id && item.label);
  if (!checklist.length || checklist.some((item) => !item.done)) {
    return { ok: false, reason: "Lengkapi seluruh checklist prosedur teknis terlebih dahulu." };
  }

  const supabase = createClient();
  const current = cachedOrders.find((order) => order.id === orderId);
  if (!current) return { ok: false, reason: "Pesanan tidak ditemukan." };
  if (current.tukangId !== tukang.id) {
    return { ok: false, reason: "Pekerjaan ini bukan milik tukang yang sedang login." };
  }
  if (current.status === "MENUNGGU_SERAH_TERIMA" || current.status === "SELESAI") {
    return { ok: true, order: current, alreadySubmitted: true };
  }
  if (current.status !== "DITERIMA" && current.status !== "DALAM_PENGERJAAN") {
    return { ok: false, reason: "Status pekerjaan tidak memungkinkan penyelesaian." };
  }

  const submittedAt = new Date().toISOString();
  const finalChecklist = checklist.map((item) => ({
    ...item,
    updatedAt: item.updatedAt ?? submittedAt,
  }));
  const handover: OrderHandover = {
    submittedAt,
    submittedBy: tukang.id,
    submittedByName: tukang.name,
  };

  const { data, error } = await supabase
    .from("orders")
    .update({
      status: "MENUNGGU_SERAH_TERIMA",
      checklist: finalChecklist,
      notas: work.notas.map((item) => ({ ...item })),
      handover,
      updated_at: submittedAt,
    })
    .eq("id", orderId)
    .eq("tukang_id", tukang.id)
    .select("*")
    .maybeSingle();

  if (error) return { ok: false, reason: error.message };
  if (!data) return { ok: false, reason: "Gagal menyimpan pengajuan serah terima." };

  const order = mapRowToOrder(data as OrderRow);
  if (!order) return { ok: false, reason: "Gagal memproses data pesanan." };

  await loadOrders();
  return { ok: true, order, alreadySubmitted: false };
}

export type ConfirmHandoverResult =
  | { ok: true; order: ServiceOrder; alreadyConfirmed: boolean }
  | { ok: false; reason: string };

export async function confirmHandover(
  orderId: string,
  customer: { id: string; name: string },
): Promise<ConfirmHandoverResult> {
  const supabase = createClient();
  const current = cachedOrders.find((order) => order.id === orderId);
  if (!current) return { ok: false, reason: "Pesanan tidak ditemukan." };
  if (current.customerId !== customer.id) {
    return { ok: false, reason: "Hanya pemilik pesanan yang dapat mengonfirmasi serah terima." };
  }
  if (current.status === "SELESAI" && current.handover?.confirmedAt) {
    return { ok: true, order: current, alreadyConfirmed: true };
  }
  if (current.status !== "MENUNGGU_SERAH_TERIMA") {
    return { ok: false, reason: "Pesanan belum menunggu serah terima." };
  }

  const confirmedAt = new Date().toISOString();
  const handover: OrderHandover = current.handover
    ? {
        ...current.handover,
        confirmedAt,
        confirmedBy: customer.id,
        confirmedByName: customer.name,
      }
    : {
        submittedAt: confirmedAt,
        submittedBy: current.tukangId ?? "",
        submittedByName: current.tukangName ?? "Tukang",
        confirmedAt,
        confirmedBy: customer.id,
        confirmedByName: customer.name,
      };

  const { data, error } = await supabase
    .from("orders")
    .update({
      status: "SELESAI",
      handover,
      updated_at: confirmedAt,
    })
    .eq("id", orderId)
    .eq("customer_id", customer.id)
    .eq("status", "MENUNGGU_SERAH_TERIMA")
    .select("*")
    .maybeSingle();

  if (error) return { ok: false, reason: error.message };
  if (!data) {
    const fresh = cachedOrders.find((order) => order.id === orderId);
    if (fresh?.status === "SELESAI" && fresh.handover?.confirmedAt) {
      return { ok: true, order: fresh, alreadyConfirmed: true };
    }
    return { ok: false, reason: "Gagal menyimpan konfirmasi serah terima." };
  }

  const order = mapRowToOrder(data as OrderRow);
  if (!order) return { ok: false, reason: "Gagal memproses data pesanan." };

  await loadOrders();
  return { ok: true, order, alreadyConfirmed: false };
}

export type CancelOrderResult =
  | { ok: true; order: ServiceOrder }
  | { ok: false; reason: string };

export function canCancelOrder(
  order: Pick<ServiceOrder, "customerId" | "status" | "tukangId">,
  customerId: string,
): boolean {
  return order.customerId === customerId && order.status === "MENUNGGU_TUKANG" && order.tukangId === null;
}

export async function cancelOrder(orderId: string, customerId: string): Promise<CancelOrderResult> {
  const trimmedOrderId = orderId.trim();
  const trimmedCustomerId = customerId.trim();
  if (!trimmedOrderId) return { ok: false, reason: "ID pesanan tidak ditemukan." };
  if (!trimmedCustomerId) return { ok: false, reason: "Identitas pelanggan tidak ditemukan." };

  const supabase = createClient();
  const updatedAt = new Date().toISOString();

  try {
    const { data, error } = await supabase
      .from("orders")
      .update({ status: "DIBATALKAN", updated_at: updatedAt })
      .eq("id", trimmedOrderId)
      .eq("customer_id", trimmedCustomerId)
      .eq("status", "MENUNGGU_TUKANG")
      .is("tukang_id", null)
      .select("*")
      .maybeSingle();

    if (error) return { ok: false, reason: error.message };

    if (!data) {
      const currentRes = await supabase
        .from("orders")
        .select("customer_id, status, tukang_id")
        .eq("id", trimmedOrderId)
        .maybeSingle();

      if (currentRes.error) return { ok: false, reason: currentRes.error.message };
      if (!currentRes.data) return { ok: false, reason: "Pesanan tidak ditemukan." };
      if (currentRes.data.customer_id !== trimmedCustomerId) {
        return { ok: false, reason: "Pesanan ini bukan milik pelanggan yang sedang login." };
      }
      if (currentRes.data.status === "SELESAI") {
        return { ok: false, reason: "Pesanan yang sudah SELESAI tidak dapat dibatalkan." };
      }
      if (currentRes.data.status === "DIBATALKAN") {
        return { ok: false, reason: "Pesanan sudah DIBATALKAN dan tidak dapat dibatalkan ulang." };
      }
      if (currentRes.data.tukang_id) {
        return { ok: false, reason: "Pesanan tidak dapat dibatalkan karena tukang sudah ditugaskan." };
      }
      if (currentRes.data.status !== "MENUNGGU_TUKANG") {
        return { ok: false, reason: `Pesanan tidak dapat dibatalkan pada status ${currentRes.data.status}.` };
      }
      return { ok: false, reason: "Pesanan tidak dapat dibatalkan. Muat ulang dan coba lagi." };
    }

    const order = mapRowToOrder(data as OrderRow);
    if (!order) return { ok: false, reason: "Gagal memproses pembatalan pesanan." };

    await loadOrders();
    return { ok: true, order };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "Gagal membatalkan pesanan." };
  }
}

export type ReviewOrderResult =
  | { ok: true; order: ServiceOrder; alreadyReviewed: boolean }
  | { ok: false; reason: string };

export async function submitOrderReview(
  orderId: string,
  customerId: string,
  input: { rating: number; comment: string },
): Promise<ReviewOrderResult> {
  const rating = input.rating;
  const comment = input.comment.trim();
  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { ok: false, reason: "Rating harus antara 1 sampai 5 bintang." };
  }
  if (!comment) return { ok: false, reason: "Komentar ulasan wajib diisi." };

  const supabase = createClient();
  const current = cachedOrders.find((order) => order.id === orderId);
  if (!current) return { ok: false, reason: "Pesanan tidak ditemukan." };
  if (current.customerId !== customerId) {
    return { ok: false, reason: "Ulasan hanya dapat dibuat oleh pemilik pesanan." };
  }
  if (current.status !== "SELESAI") {
    return { ok: false, reason: "Ulasan tersedia setelah pekerjaan selesai." };
  }
  if (current.review) {
    return { ok: true, order: current, alreadyReviewed: true };
  }

  const existingRes = await supabase
    .from("reviews")
    .select("order_id")
    .eq("order_id", orderId)
    .maybeSingle();
  if (existingRes.data) {
    await loadOrders();
    const fresh = cachedOrders.find((order) => order.id === orderId);
    if (fresh) return { ok: true, order: fresh, alreadyReviewed: true };
  }

  const createdAt = new Date().toISOString();
  const { error } = await supabase.from("reviews").insert({
    id: randomUuid(),
    order_id: orderId,
    customer_id: customerId,
    tukang_id: current.tukangId,
    rating,
    comment,
    created_at: createdAt,
  });

  if (error) return { ok: false, reason: error.message };

  await supabase
    .from("orders")
    .update({ updated_at: createdAt })
    .eq("id", orderId);

  await loadOrders();
  const order = cachedOrders.find((item) => item.id === orderId);
  if (!order) return { ok: false, reason: "Gagal menyimpan ulasan." };
  return { ok: true, order, alreadyReviewed: false };
}

export function formatRupiah(value: number): string {
  return "Rp " + value.toLocaleString("id-ID");
}

const JAKARTA_TIME_ZONE = "Asia/Jakarta";
const INDONESIAN_WEEKDAYS = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const INDONESIAN_MONTHS = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

const jakartaPartsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: JAKARTA_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function getJakartaParts(date: Date): { dateKey: string; timeKey: string } {
  const parts = jakartaPartsFormatter.formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? "";
  const year = part("year");
  const month = part("month");
  const day = part("day");
  let hour = part("hour");
  if (hour === "24") hour = "00";
  const minute = part("minute");
  return { dateKey: `${year}-${month}-${day}`, timeKey: `${hour}:${minute}` };
}

function isValidDateKey(dateKey: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day, 12));
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
}

function formatDateKeyAsIndonesian(dateKey: string, timeKey?: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return dateKey;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const weekday = new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay();
  const dateText = `${INDONESIAN_WEEKDAYS[weekday]}, ${day} ${INDONESIAN_MONTHS[month - 1]} ${year}`;
  if (!timeKey) return dateText;
  return `${dateText} ${timeKey.replace(":", ".")} WIB`;
}

export type OrderScheduleInfo = { dateKey: string; timeKey?: string };

export function parseOrderSchedule(schedule: string): OrderScheduleInfo | null {
  const value = schedule.trim();
  if (!value) return null;

  if (isValidDateKey(value)) return { dateKey: value };

  const hasClock = /[T ]\d{1,2}:\d{2}/.test(value);
  const utcMidnight =
    /^\d{4}-\d{2}-\d{2}T00:00(?::00(?:\.000)?)?(?:Z|\+00:00|\+0000)$/.test(value);
  if (utcMidnight) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return { dateKey: getJakartaParts(date).dateKey };
  }

  let parsedDate: Date;
  const naiveMatch = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/.exec(value);
  if (naiveMatch) {
    const seconds = naiveMatch[4] ?? "00";
    parsedDate = new Date(`${naiveMatch[1]}T${naiveMatch[2]}:${naiveMatch[3]}:${seconds}+07:00`);
  } else {
    parsedDate = new Date(value);
  }

  if (Number.isNaN(parsedDate.getTime())) return null;
  const jakarta = getJakartaParts(parsedDate);
  return { dateKey: jakarta.dateKey, timeKey: hasClock ? jakarta.timeKey : undefined };
}

export function formatOrderSchedule(schedule: string): string {
  const value = schedule.trim();
  if (!value) return "Jadwal akan disepakati";
  const parsed = parseOrderSchedule(value);
  if (!parsed) return value;
  return formatDateKeyAsIndonesian(parsed.dateKey, parsed.timeKey);
}

export function getDateKeyInJakarta(date = new Date()): string {
  return getJakartaParts(date).dateKey;
}

export function formatOrderDate(isoDate: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      timeZone: "Asia/Jakarta",
    }).format(new Date(isoDate));
  } catch {
    return "-";
  }
}
