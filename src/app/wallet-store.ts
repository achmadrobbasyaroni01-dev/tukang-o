"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { ServiceOrder } from "./order-store";
import { createClient } from "@/lib/supabase/client";

export const COMMISSION_RATE = 0.1;

export type WithdrawalStatus = "MENUNGGU" | "DISETUJUI" | "DITOLAK";

export type Withdrawal = {
  id: string;
  tukangId: string;
  amount: number;
  account: string;
  status: WithdrawalStatus;
  createdAt: string;
  updatedAt: string;
  idempotencyKey?: string;
};

export type WalletEarning = {
  orderId: string;
  gross: number;
  commission: number;
  net: number;
  createdAt: string;
};

export type WalletSummary = {
  earnings: number;
  withdrawn: number;
  held: number;
  available: number;
  earningsByOrder: WalletEarning[];
};

export type RequestWithdrawalInput = {
  tukangId: string;
  amount: number;
  account: string;
  earnings: number;
  idempotencyKey?: string;
};

export type WithdrawalResult =
  | { ok: true; withdrawal: Withdrawal }
  | { ok: false; reason: string };

type WithdrawalRow = {
  id: string;
  tukang_id: string;
  amount: number;
  account: string;
  status: string;
  idempotency_key?: string | null;
  created_at: string;
  updated_at: string;
};

const EMPTY_WITHDRAWALS: Withdrawal[] = [];
let cachedWithdrawals: Withdrawal[] = EMPTY_WITHDRAWALS;
let loadPromise: Promise<void> | null = null;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

function isWithdrawalStatus(value: unknown): value is WithdrawalStatus {
  return value === "MENUNGGU" || value === "DISETUJUI" || value === "DITOLAK";
}

function mapRowToWithdrawal(row: WithdrawalRow): Withdrawal | null {
  if (!row || typeof row.id !== "string" || !row.id) return null;
  if (typeof row.tukang_id !== "string" || !row.tukang_id) return null;
  if (typeof row.account !== "string" || !row.account) return null;
  if (typeof row.amount !== "number" || !Number.isFinite(row.amount) || row.amount <= 0) return null;
  if (!isWithdrawalStatus(row.status)) return null;
  const createdAt = typeof row.created_at === "string" ? row.created_at : "";
  if (!createdAt) return null;

  return {
    id: row.id,
    tukangId: row.tukang_id,
    amount: row.amount,
    account: row.account,
    status: row.status,
    createdAt,
    updatedAt: typeof row.updated_at === "string" && row.updated_at ? row.updated_at : createdAt,
    idempotencyKey: typeof row.idempotency_key === "string" && row.idempotency_key
      ? row.idempotency_key
      : undefined,
  };
}

async function fetchWithdrawals(): Promise<Withdrawal[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("withdrawals")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as WithdrawalRow[];
  const seen = new Set<string>();
  const result: Withdrawal[] = [];
  for (const row of rows) {
    const item = mapRowToWithdrawal(row);
    if (item && !seen.has(item.id)) {
      seen.add(item.id);
      result.push(item);
    }
  }
  return result;
}

async function loadWithdrawals(): Promise<void> {
  try {
    cachedWithdrawals = await fetchWithdrawals();
    notify();
  } catch {
    // Pertahankan cache terakhir jika jaringan gagal.
  }
}

function ensureLoaded(): Promise<void> {
  if (!loadPromise) {
    loadPromise = loadWithdrawals().finally(() => {
      loadPromise = null;
    });
  }
  return loadPromise;
}

function getSnapshot(): Withdrawal[] {
  return cachedWithdrawals;
}

function getServerSnapshot(): Withdrawal[] {
  return EMPTY_WITHDRAWALS;
}

function subscribeToWallet(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  void ensureLoaded();
  return () => {
    listeners.delete(onStoreChange);
  };
}

export function refreshWithdrawals() {
  void loadWithdrawals();
}

export function useWithdrawals(): Withdrawal[] {
  return useSyncExternalStore(subscribeToWallet, getSnapshot, getServerSnapshot);
}

export function calculateWallet(
  orders: ServiceOrder[],
  tukangId: string,
  withdrawals: Withdrawal[],
): WalletSummary {
  const earningsByOrder = orders
    .filter((order) => order.tukangId === tukangId && order.status === "SELESAI")
    .map((order) => {
      const gross = Math.max(0, Math.round(order.totalCost));
      const commission = Math.round(gross * COMMISSION_RATE);
      return {
        orderId: order.id,
        gross,
        commission,
        net: Math.max(0, gross - commission),
        createdAt: order.updatedAt || order.createdAt,
      };
    });

  const earnings = earningsByOrder.reduce((total, item) => total + item.net, 0);
  const scoped = withdrawals.filter((item) => item.tukangId === tukangId);
  const withdrawn = scoped
    .filter((item) => item.status === "DISETUJUI")
    .reduce((total, item) => total + item.amount, 0);
  const held = scoped
    .filter((item) => item.status === "MENUNGGU")
    .reduce((total, item) => total + item.amount, 0);
  const available = Math.max(0, earnings - withdrawn - held);

  return { earnings, withdrawn, held, available, earningsByOrder };
}

export function useWallet(orders: ServiceOrder[], tukangId: string): WalletSummary {
  const withdrawals = useWithdrawals();
  return useMemo(
    () => calculateWallet(orders, tukangId, withdrawals),
    [orders, tukangId, withdrawals],
  );
}

function randomUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function createWithdrawalId(): string {
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, "");
  return `WD-${stamp}-${randomUuid().slice(0, 6).toUpperCase()}`;
}

export async function requestWithdrawal(input: RequestWithdrawalInput): Promise<WithdrawalResult> {
  const account = input.account.trim();
  const idempotencyKey = input.idempotencyKey?.trim() || randomUuid();
  if (!Number.isFinite(input.amount) || input.amount <= 0 || !Number.isInteger(input.amount)) {
    return { ok: false, reason: "Nominal harus berupa angka bulat positif." };
  }
  if (!account) return { ok: false, reason: "Rekening tujuan wajib diisi." };

  const supabase = createClient();

  const existingRes = await supabase
    .from("withdrawals")
    .select("*")
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();
  if (existingRes.data) {
    const existing = mapRowToWithdrawal(existingRes.data as WithdrawalRow);
    if (existing) return { ok: true, withdrawal: existing };
  }

  const scoped = cachedWithdrawals.filter((item) => item.tukangId === input.tukangId);
  if (scoped.some((item) => item.status === "MENUNGGU")) {
    return { ok: false, reason: "Masih ada penarikan MENUNGGU. Tunggu proses sebelumnya selesai." };
  }

  const withdrawn = scoped
    .filter((item) => item.status === "DISETUJUI")
    .reduce((total, item) => total + item.amount, 0);
  const available = Math.max(0, Math.round(input.earnings) - withdrawn);
  if (input.amount > available) {
    return { ok: false, reason: `Nominal melebihi saldo tersedia (${available}).` };
  }

  const now = new Date().toISOString();
  const row: WithdrawalRow = {
    id: createWithdrawalId(),
    tukang_id: input.tukangId,
    amount: input.amount,
    account,
    status: "MENUNGGU",
    idempotency_key: idempotencyKey,
    created_at: now,
    updated_at: now,
  };

  const { data, error } = await supabase
    .from("withdrawals")
    .insert(row)
    .select("*")
    .single();
  if (error || !data) {
    return { ok: false, reason: error?.message || "Gagal menyimpan penarikan." };
  }

  const withdrawal = mapRowToWithdrawal(data as WithdrawalRow);
  if (!withdrawal) return { ok: false, reason: "Gagal memproses data penarikan." };

  await loadWithdrawals();
  return { ok: true, withdrawal };
}

export async function updateWithdrawalStatus(
  id: string,
  status: Extract<WithdrawalStatus, "DISETUJUI" | "DITOLAK">,
): Promise<WithdrawalResult> {
  const supabase = createClient();
  const now = new Date().toISOString();

  const { data, error } = await supabase
    .from("withdrawals")
    .update({ status, updated_at: now })
    .eq("id", id)
    .eq("status", "MENUNGGU")
    .select("*")
    .maybeSingle();
  if (error) return { ok: false, reason: error.message };
  if (!data) {
    const current = cachedWithdrawals.find((item) => item.id === id);
    if (!current) return { ok: false, reason: "Transaksi penarikan tidak ditemukan." };
    if (current.status !== "MENUNGGU") {
      return { ok: false, reason: "Status penarikan sudah diproses." };
    }
    return { ok: false, reason: "Gagal menyimpan status penarikan. Pastikan Anda login sebagai admin." };
  }

  const withdrawal = mapRowToWithdrawal(data as WithdrawalRow);
  if (!withdrawal) return { ok: false, reason: "Gagal memproses data penarikan." };

  await loadWithdrawals();
  return { ok: true, withdrawal };
}
