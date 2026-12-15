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
  paymentConfirmedAt?: string;
  paymentConfirmedBy?: string;
  paymentConfirmedByName?: string;
  settlementSource?: string;
};

export type OrderBill = {
  serviceAmount: number;
  platformFee: number;
  totalAmount: number;
  paymentMethod: "CASH" | "TRANSFER";
  paymentStatus: "PENDING" | "CASH_CONFIRMED" | "PAID";
  cashConfirmedAt?: string;
  paidAt?: string;
};

export type PriceStatus = "BELUM_DIAJUKAN" | "DIAJUKAN" | "DITOLAK" | "DISEPAKATI";

export interface PriceHistoryItem {
  type: string;
  amount?: number;
  breakdown?: CostItem[];
  note?: string;
  reason?: string;
  by?: string;
  byName?: string;
  at?: string;
  recordedAt?: string;
}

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
  bill?: OrderBill;
  priceStatus: PriceStatus;
  proposedServiceAmount?: number;
  proposedBreakdown: CostItem[];
  proposedNote?: string;
  proposedAt?: string;
  agreedServiceAmount?: number;
  agreedBreakdown: CostItem[];
  agreedAt?: string;
  priceRejectedReason?: string;
  priceHistory: PriceHistoryItem[];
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

function toRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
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
    paymentConfirmedAt: asString(raw.paymentConfirmedAt) || undefined,
    paymentConfirmedBy: asString(raw.paymentConfirmedBy) || undefined,
    paymentConfirmedByName: asString(raw.paymentConfirmedByName) || undefined,
    settlementSource: asString(raw.settlementSource) || undefined,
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
  idempotency_key: string | null;
  customer_id: string;
  customer_name: string | null;
  tukang_id: string | null;
  tukang_name: string | null;
  category: string;
  category_label: string | null;
  description: string;
  address: string;
  schedule: string | null;
  cost_breakdown: unknown;
  total_cost: number | null;
  status: string;
  created_at: string;
  updated_at: string;
  checklist?: unknown;
  notas?: unknown;
  handover?: unknown;
  price_status?: string | null;
  proposed_service_amount?: number | null;
  proposed_breakdown?: unknown;
  proposed_note?: string | null;
  proposed_at?: string | null;
  proposed_by?: string | null;
  agreed_service_amount?: number | null;
  agreed_breakdown?: unknown;
  agreed_at?: string | null;
  agreed_by?: string | null;
  price_rejected_reason?: string | null;
  price_history?: unknown;
};

type BillRow = {
  order_id: string;
  service_amount: number;
  platform_fee: number;
  total_amount: number;
  payment_method: string;
  payment_status: string;
  cash_confirmed_at: string | null;
  paid_at: string | null;
};

function normalizeBill(row: BillRow | undefined): OrderBill | undefined {
  if (!row) return undefined;
  const paymentStatus =
    row.payment_status === "PAID"
      ? "PAID"
      : row.payment_status === "CASH_CONFIRMED"
        ? "CASH_CONFIRMED"
        : "PENDING";
  return {
    serviceAmount: asNumber(row.service_amount),
    platformFee: asNumber(row.platform_fee),
    totalAmount: asNumber(row.total_amount),
    paymentMethod: row.payment_method === "TRANSFER" ? "TRANSFER" : "CASH",
    paymentStatus,
    cashConfirmedAt: row.cash_confirmed_at ?? undefined,
    paidAt: row.paid_at ?? undefined,
  };
}

function normalizePriceHistory(raw: unknown): PriceHistoryItem[] {
  if (!Array.isArray(raw)) return [];
  const items: PriceHistoryItem[] = [];
  for (const item of raw) {
    const row = toRecord(item);
    if (!row) continue;
    const type = asString(row.type);
    if (!type) continue;
    items.push({
      type,
      amount: typeof row.amount === "number" ? row.amount : undefined,
      breakdown: normalizeCostBreakdown(row.breakdown),
      note: asString(row.note) || undefined,
      reason: asString(row.reason) || undefined,
      by: asString(row.by) || undefined,
      byName: asString(row.byName) || undefined,
      at: asString(row.at) || undefined,
      recordedAt: asString(row.recordedAt) || undefined,
    });
  }
  return items;
}

function normalizePriceStatus(raw: unknown): PriceStatus {
  const value = asString(raw);
  if (value === "DIAJUKAN" || value === "DITOLAK" || value === "DISEPAKATI") return value;
  return "BELUM_DIAJUKAN";
}

function mapRowToOrder(row: OrderRow, review?: ReviewRow, bill?: BillRow): ServiceOrder | null {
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
    bill: normalizeBill(bill),
    priceStatus: normalizePriceStatus(row.price_status),
    proposedServiceAmount:
      typeof row.proposed_service_amount === "number" ? row.proposed_service_amount : undefined,
    proposedBreakdown: normalizeCostBreakdown(row.proposed_breakdown),
    proposedNote: asString(row.proposed_note) || undefined,
    proposedAt: row.proposed_at ?? undefined,
    agreedServiceAmount:
      typeof row.agreed_service_amount === "number" ? row.agreed_service_amount : undefined,
    agreedBreakdown: normalizeCostBreakdown(row.agreed_breakdown),
    agreedAt: row.agreed_at ?? undefined,
    priceRejectedReason: asString(row.price_rejected_reason) || undefined,
    priceHistory: normalizePriceHistory(row.price_history),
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
  const [ordersRes, reviewsRes, billsRes] = await Promise.all([
    supabase.from("orders").select("*").order("created_at", { ascending: false }),
    supabase.from("reviews").select("order_id, customer_id, rating, comment, created_at"),
    supabase
      .from("finance_transactions")
      .select("order_id, service_amount, platform_fee, total_amount, payment_method, payment_status, cash_confirmed_at, paid_at"),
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

  const billByOrder = new Map<string, BillRow>();
  if (!billsRes.error && Array.isArray(billsRes.data)) {
    for (const bill of billsRes.data as BillRow[]) {
      if (bill && bill.order_id) billByOrder.set(bill.order_id, bill);
    }
  }

  const orders: ServiceOrder[] = [];
  for (const row of (ordersRes.data ?? []) as OrderRow[]) {
    const order = mapRowToOrder(row, reviewByOrder.get(row.id), billByOrder.get(row.id));
    if (order) orders.push(order);
  }
  return orders;
}

export async function fetchOrderById(orderId: string): Promise<ServiceOrder | null> {
  const supabase = createClient();
  const { data, error } = await supabase.from("orders").select("*").eq("id", orderId).maybeSingle();
  if (error || !data) return null;
  return mapRowToOrder(data as OrderRow);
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
    cost_breakdown: [],
    total_cost: 0,
    price_status: "BELUM_DIAJUKAN",
    proposed_breakdown: [],
    agreed_breakdown: [],
    price_history: [],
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

  // Validasi membership, deposit, status akun, dan ketersediaan pesanan
  // dilakukan di database (RPC atomic), bukan di browser.
  const { error } = await supabase.rpc("tukang_accept_order", { p_order_id: orderId });
  if (error) return { ok: false, reason: error.message };

  await loadOrders();
  const order = cachedOrders.find((item) => item.id === orderId) ?? (await fetchOrderById(orderId));
  if (!order) return { ok: false, reason: "Pesanan diterima tetapi gagal dimuat ulang. Muat ulang halaman." };
  if (order.tukangId && order.tukangId !== tukang.id) {
    return { ok: false, reason: "Pesanan ini sudah diterima tukang lain." };
  }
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
  serviceAmount?: number,
): Promise<HandoverResult> {
  if (serviceAmount !== undefined && (!Number.isInteger(serviceAmount) || serviceAmount <= 0)) {
    return { ok: false, reason: "Harga jasa final wajib diisi dengan angka bulat positif." };
  }

  const supabase = createClient();
  // Harga final dan tagihan transfer dicatat oleh RPC atomic. Tukang mengirim
  // harga final hasil kesepakatan offline; RPC memvalidasi nominal, kepemilikan
  // pesanan, status, dan checklist sebelum membuat tagihan PENDING.
  const { data, error } = await supabase.rpc("tukang_submit_handover", {
    p_order_id: orderId,
    p_service_amount: serviceAmount ?? null,
  });
  if (error) return { ok: false, reason: error.message };

  await loadOrders();
  const order = cachedOrders.find((item) => item.id === orderId) ?? (await fetchOrderById(orderId));
  if (!order) return { ok: false, reason: "Serah terima tersimpan tetapi pesanan gagal dimuat ulang." };

  const alreadySubmitted =
    !!data && typeof data === "object" && (data as Record<string, unknown>).already_submitted === true;
  return { ok: true, order, alreadySubmitted };
}

export type PriceActionResult = { ok: true } | { ok: false; reason: string };

export async function proposeOrderPrice(
  orderId: string,
  serviceAmount: number,
  breakdown: CostItem[],
  note?: string,
): Promise<PriceActionResult> {
  if (!Number.isInteger(serviceAmount) || serviceAmount <= 0) {
    return { ok: false, reason: "Nominal harga jasa harus angka bulat positif." };
  }
  const supabase = createClient();
  const { error } = await supabase.rpc("tukang_propose_price", {
    p_order_id: orderId,
    p_service_amount: serviceAmount,
    p_breakdown: breakdown,
    p_note: note?.trim() || null,
  });
  if (error) return { ok: false, reason: error.message };
  await loadOrders();
  return { ok: true };
}

export async function approveOrderPrice(orderId: string): Promise<PriceActionResult> {
  const supabase = createClient();
  const { error } = await supabase.rpc("client_approve_price", { p_order_id: orderId });
  if (error) return { ok: false, reason: error.message };
  await loadOrders();
  return { ok: true };
}

export async function rejectOrderPrice(orderId: string, reason?: string): Promise<PriceActionResult> {
  const supabase = createClient();
  const { error } = await supabase.rpc("client_reject_price", {
    p_order_id: orderId,
    p_reason: reason?.trim() || null,
  });
  if (error) return { ok: false, reason: error.message };
  await loadOrders();
  return { ok: true };
}

export type ConfirmHandoverResult =
  | { ok: true; order: ServiceOrder; alreadyConfirmed: boolean }
  | { ok: false; reason: string };

export type PaymentReportStatus = "PENDING" | "NEEDS_CLARIFICATION" | "APPROVED" | "REJECTED";

export type PaymentReport = {
  id: string;
  orderId: string;
  customerId: string;
  tukangId: string | null;
  amount: number;
  note: string | null;
  paymentMethod: "CASH" | "TRANSFER";
  paymentReference: string | null;
  paymentProof: string | null;
  status: PaymentReportStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  decisionReason: string | null;
  createdAt: string;
  updatedAt: string;
};

type PaymentReportRow = {
  id: string;
  order_id: string;
  customer_id: string;
  tukang_id: string | null;
  amount: number | null;
  note: string | null;
  payment_method: string;
  payment_reference: string | null;
  payment_proof: string | null;
  status: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  decision_reason: string | null;
  created_at: string;
  updated_at: string;
};

function normalizeReportStatus(value: string): PaymentReportStatus {
  if (value === "NEEDS_CLARIFICATION" || value === "APPROVED" || value === "REJECTED") return value;
  return "PENDING";
}

export async function fetchPaymentReports(): Promise<PaymentReport[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("cash_payment_reports")
    .select(
      "id, order_id, customer_id, tukang_id, amount, note, payment_method, payment_reference, payment_proof, status, reviewed_by, reviewed_at, decision_reason, created_at, updated_at",
    )
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as PaymentReportRow[])
    .filter((row) => row && typeof row.id === "string")
    .map((row) => ({
      id: row.id,
      orderId: row.order_id,
      customerId: row.customer_id,
      tukangId: row.tukang_id,
      amount: asNumber(row.amount),
      note: row.note,
      paymentMethod: row.payment_method === "CASH" ? "CASH" : "TRANSFER",
      paymentReference: row.payment_reference,
      paymentProof: row.payment_proof,
      status: normalizeReportStatus(row.status),
      reviewedBy: row.reviewed_by,
      reviewedAt: row.reviewed_at,
      decisionReason: row.decision_reason,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
}

export async function reportTransferPayment(
  orderId: string,
  reference: string,
  proof: string,
  note?: string,
): Promise<PriceActionResult> {
  if (!reference.trim() && !proof.trim()) {
    return { ok: false, reason: "Isi referensi atau bukti transfer terlebih dahulu." };
  }
  const supabase = createClient();
  const { error } = await supabase.rpc("customer_report_transfer_payment", {
    p_order_id: orderId,
    p_reference: reference.trim() || null,
    p_proof: proof.trim() || null,
    p_note: note?.trim() || null,
  });
  if (error) return { ok: false, reason: error.message };
  return { ok: true };
}

export async function clarifyPaymentReport(reportId: string, note: string): Promise<PriceActionResult> {
  const supabase = createClient();
  const { error } = await supabase.rpc("customer_clarify_payment_report", {
    p_report_id: reportId,
    p_note: note.trim(),
  });
  if (error) return { ok: false, reason: error.message };
  return { ok: true };
}

export async function reviewTransferPayment(
  reportId: string,
  decision: "APPROVE" | "REJECT" | "CLARIFY",
  reason?: string,
): Promise<PriceActionResult> {
  const supabase = createClient();
  const { error } = await supabase.rpc("admin_review_transfer_payment", {
    p_report_id: reportId,
    p_decision: decision,
    p_reason: reason?.trim() || null,
  });
  if (error) return { ok: false, reason: error.message };
  await loadOrders();
  return { ok: true };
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
