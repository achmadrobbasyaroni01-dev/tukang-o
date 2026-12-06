"use client";

import { useSyncExternalStore } from "react";

export const ORDERS_STORAGE_KEY = "tukang-o.orders.v1";
const ORDERS_PENDING_KEY = "tukang-o.orders.pending.v1";
const ORDERS_INVALID_BACKUP_KEY = "tukang-o.orders.invalid.v1";
const ORDERS_FALLBACK_LOCK_PREFIX = "tukang-o.orders.lock.v1:";
const ORDERS_FALLBACK_LOCK_TTL_MS = 5000;
const ORDERS_CHANGED_EVENT = "tukang-o:orders-changed";
const ORDERS_LOCK_NAME = "tukang-o.orders";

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
  customerId?: string;
  customerName?: string;
  category: string;
  categoryLabel?: string;
  description: string;
  address: string;
  schedule?: string;
  costBreakdown?: CostItem[];
  totalCost?: number;
};

export const CUSTOMER_AMBA = { id: "CUST-AMBA-001", name: "Amba" };
export const TUKANG_RUSDI = { id: "TUKANG-RUSDI-001", name: "Rusdi" };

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

const iso = (value: string) => new Date(value).toISOString();

const SEED_ORDERS: ServiceOrder[] = [
  {
    id: "ORD-SEED-LST-089",
    customerId: CUSTOMER_AMBA.id,
    customerName: CUSTOMER_AMBA.name,
    tukangId: TUKANG_RUSDI.id,
    tukangName: TUKANG_RUSDI.name,
    category: "listrik",
    categoryLabel: "Perbaikan Instalasi Listrik",
    description: "Korsleting pada instalasi listrik ruang keluarga",
    address: "Jl. Palem Hijau No. 14, RT 04/RW 09, Ciputat Timur",
    schedule: "24/10/2023",
    costBreakdown: [
      { label: "Jasa survei", amount: 50000 },
      { label: "Perbaikan instalasi", amount: 300000 },
    ],
    totalCost: 350000,
    status: "DALAM_PENGERJAAN",
    createdAt: iso("2023-10-24T02:00:00.000Z"),
    updatedAt: iso("2023-10-25T04:00:00.000Z"),
  },
  {
    id: "ORD-SEED-AIR-014",
    customerId: CUSTOMER_AMBA.id,
    customerName: CUSTOMER_AMBA.name,
    tukangId: null,
    tukangName: null,
    category: "pipa",
    categoryLabel: "Pipa & Saluran Air Bocor",
    description: "Kebocoran pipa saluran air di kamar mandi utama",
    address: "Jl. Palem Hijau No. 14, RT 04/RW 09, Ciputat Timur",
    schedule: "25/10/2023",
    costBreakdown: [
      { label: "Jasa survei", amount: 50000 },
      { label: "Estimasi perbaikan pipa", amount: 250000 },
    ],
    totalCost: 300000,
    status: "MENUNGGU_TUKANG",
    createdAt: iso("2023-10-25T01:30:00.000Z"),
    updatedAt: iso("2023-10-25T01:30:00.000Z"),
  },
  {
    id: "ORD-SEED-ATP-002",
    customerId: CUSTOMER_AMBA.id,
    customerName: CUSTOMER_AMBA.name,
    tukangId: TUKANG_RUSDI.id,
    tukangName: TUKANG_RUSDI.name,
    category: "atap",
    categoryLabel: "Renovasi Atap Genteng",
    description: "Perbaikan genteng bocor dan plafon lembap",
    address: "Jl. Palem Hijau No. 14, RT 04/RW 09, Ciputat Timur",
    schedule: "20/10/2023",
    costBreakdown: [
      { label: "Jasa atap", amount: 420000 },
      { label: "Material genteng", amount: 180000 },
    ],
    totalCost: 600000,
    status: "SELESAI",
    createdAt: iso("2023-10-20T02:00:00.000Z"),
    updatedAt: iso("2023-10-22T06:00:00.000Z"),
  },
  {
    id: "ORD-SEED-MAS-001",
    customerId: "CUST-HENDRA-001",
    customerName: "Bpk. Hendra Gunawan",
    tukangId: null,
    tukangName: null,
    category: "pipa",
    categoryLabel: "Pipa & Saluran Air",
    description: "Kebocoran pipa di dapur dan halaman belakang",
    address: "Jl. Tebet Barat Dalam No. 14, Jakarta Selatan",
    schedule: "25/10/2023 09:30 WIB",
    costBreakdown: [{ label: "Estimasi perbaikan", amount: 275000 }],
    totalCost: 275000,
    status: "MENUNGGU_TUKANG",
    createdAt: iso("2023-10-25T00:30:00.000Z"),
    updatedAt: iso("2023-10-25T00:30:00.000Z"),
  },
  {
    id: "ORD-SEED-MAS-002",
    customerId: "CUST-RATNA-001",
    customerName: "Ibu Ratna Sari",
    tukangId: null,
    tukangName: null,
    category: "listrik",
    categoryLabel: "Perbaikan Instalasi Listrik",
    description: "Saklar konslet dan stop kontak tidak berfungsi",
    address: "Komplek Melati Indah Blok C-08, Depok",
    schedule: "25/10/2023 10:15 WIB",
    costBreakdown: [{ label: "Estimasi perbaikan", amount: 225000 }],
    totalCost: 225000,
    status: "MENUNGGU_TUKANG",
    createdAt: iso("2023-10-25T01:15:00.000Z"),
    updatedAt: iso("2023-10-25T01:15:00.000Z"),
  },
  {
    id: "ORD-SEED-MAS-003",
    customerId: "CUST-AGUS-001",
    customerName: "Bpk. Agus Santoso",
    tukangId: null,
    tukangName: null,
    category: "atap",
    categoryLabel: "Perbaikan Atap Bocor",
    description: "Atap bocor setelah hujan deras",
    address: "Jl. Margonda Raya No. 45, Beji, Depok",
    schedule: "25/10/2023 11:00 WIB",
    costBreakdown: [{ label: "Estimasi perbaikan", amount: 325000 }],
    totalCost: 325000,
    status: "MENUNGGU_TUKANG",
    createdAt: iso("2023-10-25T02:00:00.000Z"),
    updatedAt: iso("2023-10-25T02:00:00.000Z"),
  },
  {
    id: "ORD-SEED-MAS-004",
    customerId: "CUST-SITI-001",
    customerName: "Ibu Siti Rahma",
    tukangId: null,
    tukangName: null,
    category: "cat",
    categoryLabel: "Pengecatan & Plester Dinding",
    description: "Dinding ruang tamu mengelupas dan berjamur",
    address: "Jl. Pinang Ranti No. 22, Jakarta Timur",
    schedule: "25/10/2023 11:45 WIB",
    costBreakdown: [{ label: "Estimasi pengecatan", amount: 450000 }],
    totalCost: 450000,
    status: "MENUNGGU_TUKANG",
    createdAt: iso("2023-10-25T02:45:00.000Z"),
    updatedAt: iso("2023-10-25T02:45:00.000Z"),
  },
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

function normalizeReview(value: unknown, customerId: string): OrderReview | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const rating = raw.rating;
  const comment = asString(raw.comment).trim();
  const createdAt = asString(raw.createdAt);

  if (
    typeof rating !== "number" ||
    !Number.isInteger(rating) ||
    rating < 1 ||
    rating > 5 ||
    !comment ||
    !createdAt
  ) {
    return undefined;
  }

  return {
    customerId: asString(raw.customerId, customerId) || customerId,
    rating,
    comment,
    createdAt,
  };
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

function normalizeOrder(value: unknown): ServiceOrder | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const id = asString(raw.id).trim();
  const customerId = asString(raw.customerId).trim();
  const customerName = asString(raw.customerName).trim();
  const category = asString(raw.category).trim();
  const description = asString(raw.description).trim();
  const address = asString(raw.address).trim();
  const createdAt = asString(raw.createdAt);
  const updatedAt = asString(raw.updatedAt);

  if (!id || !customerId || !customerName || !category || !description || !address || !createdAt || !updatedAt) {
    return null;
  }
  if (!isOrderStatus(raw.status)) return null;

  const costBreakdown = Array.isArray(raw.costBreakdown)
    ? raw.costBreakdown
        .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
        .map((item) => ({ label: asString(item.label, "Biaya"), amount: asNumber(item.amount) }))
    : [];

  return {
    id,
    idempotencyKey: asString(raw.idempotencyKey) || undefined,
    customerId,
    customerName,
    tukangId: typeof raw.tukangId === "string" ? raw.tukangId : null,
    tukangName: typeof raw.tukangName === "string" ? raw.tukangName : null,
    category,
    categoryLabel: asString(raw.categoryLabel, category),
    description,
    address,
    schedule: asString(raw.schedule, "Jadwal akan disepakati"),
    costBreakdown,
    totalCost: asNumber(raw.totalCost),
    status: raw.status,
    createdAt,
    updatedAt,
    review: normalizeReview(raw.review, customerId),
    checklist: normalizeChecklist(raw.checklist),
    notas: normalizeNotas(raw.notas),
    handover: normalizeHandover(raw.handover),
  };
}

const EMPTY_ORDERS: ServiceOrder[] = [];
let cachedRaw: string | null = null;
let cachedOrders: ServiceOrder[] = EMPTY_ORDERS;

type PendingOperation =
  | { kind: "create"; operationId: string; order: ServiceOrder }
  | {
    kind: "accept";
    operationId: string;
    orderId: string;
    tukangId: string;
    tukangName: string;
    updatedAt: string;
  }
  | {
      kind: "review";
      operationId: string;
      orderId: string;
      customerId: string;
      rating: number;
      comment: string;
      createdAt: string;
    }
  | {
      kind: "work";
      operationId: string;
      orderId: string;
      tukangId: string;
      checklist: OrderChecklistItem[];
      notas: OrderMaterialNota[];
      updatedAt: string;
    }
  | {
      kind: "handover";
      operationId: string;
      orderId: string;
      tukangId: string;
      tukangName: string;
      checklist: OrderChecklistItem[];
      notas: OrderMaterialNota[];
      submittedAt: string;
    }
  | {
      kind: "confirm";
      operationId: string;
      orderId: string;
      customerId: string;
      customerName: string;
      confirmedAt: string;
    };

function safeGet(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeRemove(key: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    return;
  }
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

type LockClaim = {
  key: string;
  token: string;
  sequence: number;
  expiresAt: number;
};

function readLockClaims(): LockClaim[] {
  if (typeof window === "undefined") return [];
  const claims: LockClaim[] = [];
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (!key.startsWith(ORDERS_FALLBACK_LOCK_PREFIX)) continue;
      const raw = safeGet(key);
      try {
        const value = JSON.parse(raw || "") as {
          token?: unknown;
          sequence?: unknown;
          expiresAt?: unknown;
        };
        if (
          typeof value.token === "string" &&
          typeof value.sequence === "number" &&
          typeof value.expiresAt === "number"
        ) {
          claims.push({
            key,
            token: value.token,
            sequence: value.sequence,
            expiresAt: value.expiresAt,
          });
        } else {
          safeRemove(key);
        }
      } catch {
        safeRemove(key);
      }
    }
  } catch {
    return [];
  }
  return claims;
}

async function acquireFallbackLock(): Promise<() => void> {
  const token = randomUuid();
  const key = ORDERS_FALLBACK_LOCK_PREFIX + token;
  const sequence = Date.now();
  const maxWait = Date.now() + ORDERS_FALLBACK_LOCK_TTL_MS;
  const writeClaim = () =>
    safeSet(
      key,
      JSON.stringify({
        token,
        sequence,
        expiresAt: Date.now() + ORDERS_FALLBACK_LOCK_TTL_MS,
      }),
    );

  if (!writeClaim()) throw new Error("Gagal memperoleh kunci penyimpanan pesanan.");
  await sleep(60);

  while (Date.now() < maxWait) {
    const claims = readLockClaims();
    for (const claim of claims) {
      if (claim.expiresAt <= Date.now()) safeRemove(claim.key);
    }
    const active = claims.filter((claim) => claim.expiresAt > Date.now());
    const winner = [...active].sort(
      (left, right) => left.sequence - right.sequence || left.token.localeCompare(right.token),
    )[0];
    if (winner?.token === token) return () => safeRemove(key);
    if (!writeClaim()) {
      safeRemove(key);
      throw new Error("Gagal memperoleh kunci penyimpanan pesanan.");
    }
    await sleep(15 + Math.floor(Math.random() * 20));
  }

  safeRemove(key);
  throw new Error("Gagal memperoleh kunci penyimpanan pesanan.");
}

function backupInvalid(raw: string) {
  if (safeGet(ORDERS_INVALID_BACKUP_KEY) !== raw) safeSet(ORDERS_INVALID_BACKUP_KEY, raw);
}

function setSnapshot(orders: ServiceOrder[], serialized = JSON.stringify(orders)) {
  cachedRaw = serialized;
  cachedOrders = orders;
}

function persistOrders(orders: ServiceOrder[], notify = true): boolean {
  if (typeof window === "undefined") return false;
  const serialized = JSON.stringify(orders);
  if (!safeSet(ORDERS_STORAGE_KEY, serialized)) return false;
  setSnapshot(orders, serialized);
  if (notify) window.dispatchEvent(new Event(ORDERS_CHANGED_EVENT));
  return true;
}

function normalizeOrders(value: unknown): { orders: ServiceOrder[]; repaired: boolean } {
  if (!Array.isArray(value)) return { orders: EMPTY_ORDERS, repaired: true };
  const seen = new Set<string>();
  const orders: ServiceOrder[] = [];
  for (const item of value) {
    const order = normalizeOrder(item);
    if (!order || seen.has(order.id)) continue;
    seen.add(order.id);
    orders.push(order);
  }
  return { orders, repaired: orders.length !== value.length };
}

function parseOrders(raw: string | null, backup = true): { orders: ServiceOrder[]; repaired: boolean } {
  if (raw === null) return { orders: EMPTY_ORDERS, repaired: false };
  try {
    const result = normalizeOrders(JSON.parse(raw));
    if (result.repaired && backup) backupInvalid(raw);
    return result;
  } catch {
    if (backup) backupInvalid(raw);
    return { orders: EMPTY_ORDERS, repaired: true };
  }
}

function parsePending(raw: string | null): PendingOperation | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    const item = value as Record<string, unknown>;
    const operationId = asString(item.operationId).trim();
    if (!operationId) return null;
    if (item.kind === "create") {
      const order = normalizeOrder(item.order);
      return order ? { kind: "create", operationId, order } : null;
    }
    if (item.kind === "accept") {
      const orderId = asString(item.orderId).trim();
      const tukangId = asString(item.tukangId).trim();
      const tukangName = asString(item.tukangName).trim();
      const updatedAt = asString(item.updatedAt);
      if (!orderId || !tukangId || !tukangName || !updatedAt) return null;
      return { kind: "accept", operationId, orderId, tukangId, tukangName, updatedAt };
    }
    if (item.kind === "review") {
      const orderId = asString(item.orderId).trim();
      const customerId = asString(item.customerId).trim();
      const rating = item.rating;
      const comment = asString(item.comment).trim();
      const createdAt = asString(item.createdAt);
      if (
        !orderId ||
        !customerId ||
        typeof rating !== "number" ||
        !Number.isInteger(rating) ||
        rating < 1 ||
        rating > 5 ||
        !comment ||
        !createdAt
      ) {
        return null;
      }
      return { kind: "review", operationId, orderId, customerId, rating, comment, createdAt };
    }
    if (item.kind === "work") {
      const orderId = asString(item.orderId).trim();
      const tukangId = asString(item.tukangId).trim();
      const checklist = normalizeChecklist(item.checklist);
      const notas = normalizeNotas(item.notas);
      const updatedAt = asString(item.updatedAt);
      if (!orderId || !tukangId || !checklist || !updatedAt) return null;
      return { kind: "work", operationId, orderId, tukangId, checklist, notas: notas ?? [], updatedAt };
    }
    if (item.kind === "handover") {
      const orderId = asString(item.orderId).trim();
      const tukangId = asString(item.tukangId).trim();
      const tukangName = asString(item.tukangName).trim();
      const checklist = normalizeChecklist(item.checklist);
      const notas = normalizeNotas(item.notas);
      const submittedAt = asString(item.submittedAt);
      if (!orderId || !tukangId || !tukangName || !checklist || !submittedAt) return null;
      return { kind: "handover", operationId, orderId, tukangId, tukangName, checklist, notas: notas ?? [], submittedAt };
    }
    if (item.kind === "confirm") {
      const orderId = asString(item.orderId).trim();
      const customerId = asString(item.customerId).trim();
      const customerName = asString(item.customerName).trim();
      const confirmedAt = asString(item.confirmedAt);
      if (!orderId || !customerId || !customerName || !confirmedAt) return null;
      return { kind: "confirm", operationId, orderId, customerId, customerName, confirmedAt };
    }
    return null;
  } catch {
    return null;
  }
}

function applyOperation(orders: ServiceOrder[], operation: PendingOperation): ServiceOrder[] {
  if (operation.kind === "create") {
    const key = operation.order.idempotencyKey;
    const exists = orders.some(
      (order) =>
        order.id === operation.order.id ||
        (!!key && order.idempotencyKey === key),
    );
    return exists ? orders : [...orders, operation.order];
  }

  if (operation.kind === "review") {
    return applyReviewOperation(orders, operation);
  }
  if (operation.kind === "work") {
    return applyWorkOperation(orders, operation);
  }
  if (operation.kind === "handover") {
    return applyHandoverOperation(orders, operation);
  }
  if (operation.kind === "confirm") {
    return applyConfirmOperation(orders, operation);
  }

  const index = orders.findIndex((order) => order.id === operation.orderId);
  if (index < 0) return orders;
  const current = orders[index];
  if (current.status !== "MENUNGGU_TUKANG" || current.tukangId) return orders;
  const updated: ServiceOrder = {
    ...current,
    tukangId: operation.tukangId,
    tukangName: operation.tukangName,
    status: "DITERIMA",
    updatedAt: operation.updatedAt,
  };
  const next = [...orders];
  next[index] = updated;
  return next;
}

function applyReviewOperation(orders: ServiceOrder[], operation: Extract<PendingOperation, { kind: "review" }>): ServiceOrder[] {
  const index = orders.findIndex((order) => order.id === operation.orderId);
  if (index < 0) return orders;
  const current = orders[index];
  if (current.customerId !== operation.customerId) return orders;
  if (current.status !== "SELESAI" || current.review) return orders;
  const updated: ServiceOrder = {
    ...current,
    review: {
      customerId: operation.customerId,
      rating: operation.rating,
      comment: operation.comment,
      createdAt: operation.createdAt,
    },
    updatedAt: operation.createdAt,
  };
  const next = [...orders];
  next[index] = updated;
  return next;
}

function applyWorkOperation(orders: ServiceOrder[], operation: Extract<PendingOperation, { kind: "work" }>): ServiceOrder[] {
  const index = orders.findIndex((order) => order.id === operation.orderId);
  if (index < 0) return orders;
  const current = orders[index];
  if (current.tukangId !== operation.tukangId) return orders;
  if (current.status !== "DITERIMA" && current.status !== "DALAM_PENGERJAAN") return orders;
  const updated: ServiceOrder = {
    ...current,
    status: "DALAM_PENGERJAAN",
    checklist: operation.checklist.map((item) => ({ ...item })),
    notas: operation.notas.map((item) => ({ ...item })),
    updatedAt: operation.updatedAt,
  };
  const next = [...orders];
  next[index] = updated;
  return next;
}

function applyHandoverOperation(orders: ServiceOrder[], operation: Extract<PendingOperation, { kind: "handover" }>): ServiceOrder[] {
  const index = orders.findIndex((order) => order.id === operation.orderId);
  if (index < 0) return orders;
  const current = orders[index];
  if (current.tukangId !== operation.tukangId) return orders;
  if (current.status !== "DITERIMA" && current.status !== "DALAM_PENGERJAAN") return orders;
  if (!operation.checklist.length || operation.checklist.some((item) => !item.done)) return orders;
  const updated: ServiceOrder = {
    ...current,
    status: "MENUNGGU_SERAH_TERIMA",
    checklist: operation.checklist.map((item) => ({ ...item })),
    notas: operation.notas.map((item) => ({ ...item })),
    handover: {
      submittedAt: operation.submittedAt,
      submittedBy: operation.tukangId,
      submittedByName: operation.tukangName,
    },
    updatedAt: operation.submittedAt,
  };
  const next = [...orders];
  next[index] = updated;
  return next;
}

function applyConfirmOperation(orders: ServiceOrder[], operation: Extract<PendingOperation, { kind: "confirm" }>): ServiceOrder[] {
  const index = orders.findIndex((order) => order.id === operation.orderId);
  if (index < 0) return orders;
  const current = orders[index];
  if (current.customerId !== operation.customerId) return orders;
  if (current.status !== "MENUNGGU_SERAH_TERIMA" || current.handover?.confirmedAt) return orders;
  const updated: ServiceOrder = {
    ...current,
    status: "SELESAI",
    handover: current.handover
      ? {
          ...current.handover,
          confirmedAt: operation.confirmedAt,
          confirmedBy: operation.customerId,
          confirmedByName: operation.customerName,
        }
      : {
          submittedAt: operation.confirmedAt,
          submittedBy: current.tukangId ?? "",
          submittedByName: current.tukangName ?? "Tukang",
          confirmedAt: operation.confirmedAt,
          confirmedBy: operation.customerId,
          confirmedByName: operation.customerName,
        },
    updatedAt: operation.confirmedAt,
  };
  const next = [...orders];
  next[index] = updated;
  return next;
}

function writePending(operation: PendingOperation): boolean {
  return safeSet(ORDERS_PENDING_KEY, JSON.stringify(operation));
}

function applyStoredPending(orders: ServiceOrder[]): ServiceOrder[] {
  const operation = parsePending(safeGet(ORDERS_PENDING_KEY));
  if (!operation) return orders;
  const next = applyOperation(orders, operation);
  if (!persistOrders(next, false)) return orders;
  safeRemove(ORDERS_PENDING_KEY);
  return next;
}

function getSnapshot(): ServiceOrder[] {
  const raw = safeGet(ORDERS_STORAGE_KEY);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedOrders = parseOrders(raw, false).orders;
  }
  return cachedOrders;
}

function getServerSnapshot(): ServiceOrder[] {
  return EMPTY_ORDERS;
}

function seedOrders(): ServiceOrder[] {
  return SEED_ORDERS.map((order) => ({ ...order, costBreakdown: [...order.costBreakdown] }));
}

function loadFromStorage(applyPending: boolean): ServiceOrder[] {
  if (typeof window === "undefined") return EMPTY_ORDERS;

  let raw = safeGet(ORDERS_STORAGE_KEY);
  if (raw === null) {
    const seeded = seedOrders();
    const serialized = JSON.stringify(seeded);
    if (!safeSet(ORDERS_STORAGE_KEY, serialized)) {
      setSnapshot(EMPTY_ORDERS, serialized);
      return EMPTY_ORDERS;
    }
    raw = serialized;
  }

  const parsed = parseOrders(raw);
  let orders = parsed.orders;
  if (parsed.repaired) {
    orders = orders.length > 0 ? orders : seedOrders();
    persistOrders(orders, false);
  }
  if (applyPending) orders = applyStoredPending(orders);
  setSnapshot(orders);
  return orders;
}

export function readOrders(): ServiceOrder[] {
  return loadFromStorage(true);
}

function randomUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function createOrderId(orders: ServiceOrder[]): string {
  let id = "";
  do {
    id = `ORD-${randomUuid().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
  } while (orders.some((order) => order.id === id));
  return id;
}

function withOrdersLock<T>(operation: () => Promise<T> | T): Promise<T> {
  const run = async (): Promise<T> => operation();
  const locks = typeof navigator === "undefined"
    ? undefined
    : (navigator as Navigator & {
        locks?: {
          request: <R>(name: string, callback: () => Promise<R> | R) => Promise<R>;
        };
      }).locks;
  if (locks && typeof locks.request === "function") {
    return locks.request<T>(ORDERS_LOCK_NAME, run);
  }
  return (async () => {
    const release = await acquireFallbackLock();
    try {
      return await run();
    } finally {
      release();
    }
  })();
}

export type CreateOrderResult =
  | { ok: true; order: ServiceOrder }
  | { ok: false; reason: string };

export async function createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
  if (typeof window === "undefined") {
    return { ok: false, reason: "Penyimpanan tidak tersedia." };
  }

  return withOrdersLock(async () => {
    const orders = readOrders();
    const idempotencyKey = input.idempotencyKey?.trim() || randomUuid();
    const existing = orders.find((order) => order.idempotencyKey === idempotencyKey);
    if (existing) return { ok: true, order: existing };

    const now = new Date().toISOString();
    const costBreakdown = input.costBreakdown ?? [
      { label: "Jasa survei & penanganan awal", amount: 50000 },
      { label: "Estimasi perbaikan", amount: 150000 },
    ];
    const order: ServiceOrder = {
      id: createOrderId(orders),
      idempotencyKey,
      customerId: input.customerId ?? CUSTOMER_AMBA.id,
      customerName: input.customerName ?? CUSTOMER_AMBA.name,
      tukangId: null,
      tukangName: null,
      category: input.category,
      categoryLabel: input.categoryLabel ?? input.category,
      description: input.description.trim(),
      address: input.address.trim(),
      schedule: input.schedule?.trim() || "Jadwal akan disepakati",
      costBreakdown: costBreakdown.map((item) => ({ ...item })),
      totalCost: input.totalCost ?? costBreakdown.reduce((sum, item) => sum + item.amount, 0),
      status: "MENUNGGU_TUKANG",
      createdAt: now,
      updatedAt: now,
    };
    const operation: PendingOperation = { kind: "create", operationId: randomUuid(), order };
    if (!writePending(operation)) {
      return { ok: false, reason: "Gagal menulis penanda pesanan. Periksa penyimpanan browser." };
    }
    if (!persistOrders(applyOperation(orders, operation))) {
      return { ok: false, reason: "Gagal menyimpan pesanan. Periksa penyimpanan browser." };
    }
    safeRemove(ORDERS_PENDING_KEY);
    return { ok: true, order };
  });
}

export type AcceptOrderResult =
  | { ok: true; order: ServiceOrder }
  | { ok: false; reason: string };

export function acceptOrder(
  orderId: string,
  tukang: { id: string; name: string } = TUKANG_RUSDI,
): Promise<AcceptOrderResult> {
  if (typeof window === "undefined") {
    return Promise.resolve({ ok: false, reason: "Penyimpanan tidak tersedia." });
  }

  return withOrdersLock(async () => {
    const orders = readOrders();
    const current = orders.find((order) => order.id === orderId);
    if (!current) return { ok: false, reason: "Pesanan tidak ditemukan." };
    if (current.status !== "MENUNGGU_TUKANG" || current.tukangId) {
      return { ok: false, reason: "Pesanan ini sudah diterima tukang lain." };
    }

    const operation: PendingOperation = {
      kind: "accept",
      operationId: randomUuid(),
      orderId,
      tukangId: tukang.id,
      tukangName: tukang.name,
      updatedAt: new Date().toISOString(),
    };
    if (!writePending(operation)) {
      return { ok: false, reason: "Gagal menulis penanda penerimaan. Periksa penyimpanan browser." };
    }
    const next = applyOperation(orders, operation);
    if (!persistOrders(next)) {
      return { ok: false, reason: "Gagal menyimpan penerimaan. Periksa penyimpanan browser." };
    }
    safeRemove(ORDERS_PENDING_KEY);
    const updated = next.find((order) => order.id === orderId && order.status === "DITERIMA");
    return updated
      ? { ok: true, order: updated }
      : {
          ok: false,
          reason: "Pesanan ini sudah diterima tukang lain.",
        };
  });
}

export type WorkUpdateResult =
  | { ok: true; order: ServiceOrder; alreadyCompleted: boolean }
  | { ok: false; reason: string };

export async function updateOrderWork(
  orderId: string,
  tukang: { id: string; name: string },
  work: { checklist: OrderChecklistItem[]; notas: OrderMaterialNota[] },
): Promise<WorkUpdateResult> {
  if (typeof window === "undefined") {
    return { ok: false, reason: "Penyimpanan tidak tersedia." };
  }
  return withOrdersLock(async () => {
    const orders = readOrders();
    const current = orders.find((order) => order.id === orderId);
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
    const operation: PendingOperation = {
      kind: "work",
      operationId: randomUuid(),
      orderId,
      tukangId: tukang.id,
      checklist: work.checklist.map((item) => ({ ...item, updatedAt: item.done ? item.updatedAt ?? updatedAt : undefined })),
      notas: work.notas.map((item) => ({ ...item })),
      updatedAt,
    };
    if (!writePending(operation)) {
      return { ok: false, reason: "Gagal menulis penanda progres pekerjaan." };
    }
    const next = applyOperation(orders, operation);
    if (!persistOrders(next)) {
      return { ok: false, reason: "Gagal menyimpan progres pekerjaan." };
    }
    safeRemove(ORDERS_PENDING_KEY);
    const updated = next.find((order) => order.id === orderId);
    return updated ? { ok: true, order: updated, alreadyCompleted: false } : { ok: false, reason: "Gagal menyimpan progres pekerjaan." };
  });
}

export type HandoverResult =
  | { ok: true; order: ServiceOrder; alreadySubmitted: boolean }
  | { ok: false; reason: string };

export function submitHandover(
  orderId: string,
  tukang: { id: string; name: string },
  work: { checklist: OrderChecklistItem[]; notas: OrderMaterialNota[] },
): Promise<HandoverResult> {
  if (typeof window === "undefined") {
    return Promise.resolve({ ok: false, reason: "Penyimpanan tidak tersedia." });
  }

  const checklist = work.checklist.filter((item) => item.id && item.label);
  if (!checklist.length || checklist.some((item) => !item.done)) {
    return Promise.resolve({ ok: false, reason: "Lengkapi seluruh checklist prosedur teknis terlebih dahulu." });
  }

  return withOrdersLock(async () => {
    const orders = readOrders();
    const current = orders.find((order) => order.id === orderId);
    if (!current) return { ok: false, reason: "Pesanan tidak ditemukan." };
    if (current.tukangId !== tukang.id) {
      return { ok: false, reason: "Pekerjaan ini bukan milik tukang yang sedang login." };
    }
    if (current.status === "MENUNGGU_SERAH_TERIMA" || current.status === "SELESAI") {
      const already = nextOrderWithStatus(orders, orderId, current.status);
      return already ? { ok: true, order: already, alreadySubmitted: true } : { ok: false, reason: "Pesanan tidak ditemukan." };
    }
    if (current.status !== "DITERIMA" && current.status !== "DALAM_PENGERJAAN") {
      return { ok: false, reason: "Status pekerjaan tidak memungkinkan penyelesaian." };
    }

    const submittedAt = new Date().toISOString();
    const operation: PendingOperation = {
      kind: "handover",
      operationId: randomUuid(),
      orderId,
      tukangId: tukang.id,
      tukangName: tukang.name,
      checklist: checklist.map((item) => ({ ...item, updatedAt: item.updatedAt ?? submittedAt })),
      notas: work.notas.map((item) => ({ ...item })),
      submittedAt,
    };
    if (!writePending(operation)) {
      return { ok: false, reason: "Gagal menulis penanda penyelesaian." };
    }
    const next = applyOperation(orders, operation);
    if (!persistOrders(next)) {
      return { ok: false, reason: "Gagal menyimpan pengajuan serah terima." };
    }
    safeRemove(ORDERS_PENDING_KEY);
    const updated = next.find((order) => order.id === orderId && order.status === "MENUNGGU_SERAH_TERIMA");
    return updated
      ? { ok: true, order: updated, alreadySubmitted: false }
      : { ok: false, reason: "Gagal menyimpan pengajuan serah terima." };
  });
}

export type ConfirmHandoverResult =
  | { ok: true; order: ServiceOrder; alreadyConfirmed: boolean }
  | { ok: false; reason: string };

export function confirmHandover(
  orderId: string,
  customer: { id: string; name: string },
): Promise<ConfirmHandoverResult> {
  if (typeof window === "undefined") {
    return Promise.resolve({ ok: false, reason: "Penyimpanan tidak tersedia." });
  }
  return withOrdersLock(async () => {
    const orders = readOrders();
    const current = orders.find((order) => order.id === orderId);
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
    const operation: PendingOperation = {
      kind: "confirm",
      operationId: randomUuid(),
      orderId,
      customerId: customer.id,
      customerName: customer.name,
      confirmedAt,
    };
    if (!writePending(operation)) {
      return { ok: false, reason: "Gagal menulis penanda konfirmasi serah terima." };
    }
    const next = applyOperation(orders, operation);
    if (!persistOrders(next)) {
      return { ok: false, reason: "Gagal menyimpan konfirmasi serah terima." };
    }
    safeRemove(ORDERS_PENDING_KEY);
    const updated = next.find((order) => order.id === orderId && order.status === "SELESAI");
    return updated
      ? { ok: true, order: updated, alreadyConfirmed: false }
      : { ok: false, reason: "Gagal menyimpan konfirmasi serah terima." };
  });
}

function nextOrderWithStatus(orders: ServiceOrder[], orderId: string, status: OrderStatus): ServiceOrder | undefined {
  return orders.find((order) => order.id === orderId && order.status === status);
}

export type ReviewOrderResult =
  | { ok: true; order: ServiceOrder; alreadyReviewed: boolean }
  | { ok: false; reason: string };

export function submitOrderReview(
  orderId: string,
  customerId: string,
  input: { rating: number; comment: string },
): Promise<ReviewOrderResult> {
  if (typeof window === "undefined") {
    return Promise.resolve({ ok: false, reason: "Penyimpanan tidak tersedia." });
  }

  const rating = input.rating;
  const comment = input.comment.trim();
  if (
    typeof rating !== "number" ||
    !Number.isInteger(rating) ||
    rating < 1 ||
    rating > 5
  ) {
    return Promise.resolve({ ok: false, reason: "Rating harus antara 1 sampai 5 bintang." });
  }
  if (!comment) {
    return Promise.resolve({ ok: false, reason: "Komentar ulasan wajib diisi." });
  }

  return withOrdersLock(async () => {
    const orders = readOrders();
    const current = orders.find((order) => order.id === orderId);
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

    const createdAt = new Date().toISOString();
    const operation: PendingOperation = {
      kind: "review",
      operationId: randomUuid(),
      orderId,
      customerId,
      rating,
      comment,
      createdAt,
    };
    if (!writePending(operation)) {
      return { ok: false, reason: "Gagal menulis penanda ulasan. Periksa penyimpanan browser." };
    }
    const next = applyOperation(orders, operation);
    if (!persistOrders(next)) {
      return { ok: false, reason: "Gagal menyimpan ulasan. Periksa penyimpanan browser." };
    }
    safeRemove(ORDERS_PENDING_KEY);
    const updated = next.find((order) => order.id === orderId);
    return updated
      ? { ok: true, order: updated, alreadyReviewed: false }
      : { ok: false, reason: "Gagal menyimpan ulasan." };
  });
}

export function subscribeToOrders(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const update = () => {
    readOrders();
    onStoreChange();
  };
  const onStorage = (event: StorageEvent) => {
    if (
      event.key === ORDERS_STORAGE_KEY ||
      event.key === ORDERS_PENDING_KEY ||
      event.key === null
    ) {
      update();
    }
  };
  const onChanged = () => update();

  window.addEventListener("storage", onStorage);
  window.addEventListener(ORDERS_CHANGED_EVENT, onChanged);
  if (safeGet(ORDERS_STORAGE_KEY) === null || safeGet(ORDERS_PENDING_KEY) !== null) update();
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(ORDERS_CHANGED_EVENT, onChanged);
  };
}

export function refreshOrders() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(ORDERS_CHANGED_EVENT));
}

export function useOrders() {
  const orders = useSyncExternalStore(subscribeToOrders, getSnapshot, getServerSnapshot);
  return { orders, refresh: refreshOrders };
}

export function formatRupiah(value: number): string {
  return "Rp " + value.toLocaleString("id-ID");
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
