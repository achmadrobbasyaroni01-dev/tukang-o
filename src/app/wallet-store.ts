"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { ServiceOrder } from "./order-store";
import { createClient } from "@/lib/supabase/client";

// Biaya layanan platform bersifat tetap per transaksi selesai (sesuai proposal),
// bukan persentase dari nilai jasa tukang.
export const PLATFORM_FEE_PER_ORDER = 2000;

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
  reviewedBy?: string;
  reviewedAt?: string;
  rejectionReason?: string;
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

export type WalletBalance = {
  tukangId: string;
  depositBalance: number;
  earningsBalance: number;
  updatedAt: string;
};

export type RequestWithdrawalInput = {
  amount: number;
  account: string;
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
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  rejection_reason?: string | null;
  created_at: string;
  updated_at: string;
};

type WalletBalanceRow = {
  id: string;
  tukang_id: string;
  balance: number;
  earnings_balance: number;
  updated_at: string;
};

const EMPTY_WITHDRAWALS: Withdrawal[] = [];
let cachedWithdrawals: Withdrawal[] = EMPTY_WITHDRAWALS;
let withdrawalsLoadPromise: Promise<void> | null = null;

const EMPTY_WALLET_BALANCES: WalletBalance[] = [];
let cachedWalletBalances: WalletBalance[] = EMPTY_WALLET_BALANCES;
let walletBalancesLoadPromise: Promise<void> | null = null;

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
    reviewedBy: typeof row.reviewed_by === "string" ? row.reviewed_by : undefined,
    reviewedAt: typeof row.reviewed_at === "string" ? row.reviewed_at : undefined,
    rejectionReason: typeof row.rejection_reason === "string" ? row.rejection_reason : undefined,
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

async function fetchWalletBalances(): Promise<WalletBalance[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("tukang_wallets")
    .select("id, tukang_id, balance, earnings_balance, updated_at")
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as WalletBalanceRow[];
  return rows
    .filter((row) => row && typeof row.id === "string" && typeof row.tukang_id === "string")
    .map((row) => ({
      tukangId: row.tukang_id,
      depositBalance: typeof row.balance === "number" && Number.isFinite(row.balance) ? row.balance : 0,
      earningsBalance:
        typeof row.earnings_balance === "number" && Number.isFinite(row.earnings_balance)
          ? row.earnings_balance
          : 0,
      updatedAt: typeof row.updated_at === "string" ? row.updated_at : "",
    }));
}

async function loadWithdrawals(): Promise<void> {
  try {
    cachedWithdrawals = await fetchWithdrawals();
    notify();
  } catch {
    // Pertahankan cache terakhir jika jaringan gagal.
  }
}

async function loadWalletBalances(): Promise<void> {
  try {
    cachedWalletBalances = await fetchWalletBalances();
    notify();
  } catch {
    // Pertahankan cache terakhir jika jaringan gagal.
  }
}

function ensureWithdrawalsLoaded(): Promise<void> {
  if (!withdrawalsLoadPromise) {
    withdrawalsLoadPromise = loadWithdrawals().finally(() => {
      withdrawalsLoadPromise = null;
    });
  }
  return withdrawalsLoadPromise;
}

function ensureWalletBalancesLoaded(): Promise<void> {
  if (!walletBalancesLoadPromise) {
    walletBalancesLoadPromise = loadWalletBalances().finally(() => {
      walletBalancesLoadPromise = null;
    });
  }
  return walletBalancesLoadPromise;
}

function getWithdrawalsSnapshot(): Withdrawal[] {
  return cachedWithdrawals;
}

function getWalletBalancesSnapshot(): WalletBalance[] {
  return cachedWalletBalances;
}

function getServerSnapshot<T>(empty: T): () => T {
  return () => empty;
}

function subscribeToWallet(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  void ensureWithdrawalsLoaded();
  void ensureWalletBalancesLoaded();
  return () => {
    listeners.delete(onStoreChange);
  };
}

export function refreshWithdrawals() {
  void loadWithdrawals();
  void loadWalletBalances();
}

export function refreshWallets() {
  void loadWalletBalances();
}

export function useWithdrawals(): Withdrawal[] {
  return useSyncExternalStore(
    subscribeToWallet,
    getWithdrawalsSnapshot,
    getServerSnapshot(EMPTY_WITHDRAWALS),
  );
}

export function useWalletBalances(): WalletBalance[] {
  return useSyncExternalStore(
    subscribeToWallet,
    getWalletBalancesSnapshot,
    getServerSnapshot(EMPTY_WALLET_BALANCES),
  );
}

export function calculateWallet(
  orders: ServiceOrder[],
  tukangId: string,
  withdrawals: Withdrawal[],
  walletBalance?: WalletBalance,
): WalletSummary {
  // Hanya pesanan transfer yang sudah selesai yang menghasilkan saldo
  // pendapatan di ledger server. Pesanan tunai historis tidak dihitung ulang.
  const earningsByOrder = orders
    .filter(
      (order) =>
        order.tukangId === tukangId &&
        order.status === "SELESAI" &&
        order.bill?.paymentMethod === "TRANSFER",
    )
    .map((order) => {
      const gross = order.bill
        ? Math.max(0, Math.round(order.bill.totalAmount - order.bill.platformFee))
        : Math.max(0, Math.round(order.totalCost));
      const commission = order.bill ? Math.max(0, Math.round(order.bill.platformFee)) : PLATFORM_FEE_PER_ORDER;
      return {
        orderId: order.id,
        gross,
        commission,
        net: Math.max(0, gross),
        createdAt: order.updatedAt || order.createdAt,
      };
    });

  const scoped = withdrawals.filter((item) => item.tukangId === tukangId);
  // Penarikan lama (sebelum ledger earnings) bisa berstatus DISETUJUI tanpa
  // reviewed_by dan tanpa mutasi WITHDRAWAL. Jangan menghitungnya sebagai
  // pengurang saldo baru; hanya penarikan yang diproses RPC baru yang masuk.
  const withdrawn = scoped
    .filter((item) => item.status === "DISETUJUI" && Boolean(item.reviewedBy))
    .reduce((total, item) => total + item.amount, 0);
  const held = scoped
    .filter((item) => item.status === "MENUNGGU")
    .reduce((total, item) => total + item.amount, 0);

  // earnings_balance adalah saldo setelah penarikan DISETUJUI. Penarikan
  // MENUNGGU belum mengurangi saldo, jadi dihitung sebagai dana tertahan.
  const currentEarnings = Math.max(0, walletBalance?.earningsBalance ?? 0);
  const earnings = currentEarnings + withdrawn;
  const available = Math.max(0, currentEarnings - held);

  return { earnings, withdrawn, held, available, earningsByOrder };
}

export function useWallet(orders: ServiceOrder[], tukangId: string): WalletSummary {
  const withdrawals = useWithdrawals();
  const walletBalances = useWalletBalances();
  const walletBalance = useMemo(
    () => walletBalances.find((item) => item.tukangId === tukangId),
    [walletBalances, tukangId],
  );
  return useMemo(
    () => calculateWallet(orders, tukangId, withdrawals, walletBalance),
    [orders, tukangId, withdrawals, walletBalance],
  );
}

function randomUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export async function requestWithdrawal(input: RequestWithdrawalInput): Promise<WithdrawalResult> {
  const account = input.account.trim();
  const idempotencyKey = input.idempotencyKey?.trim() || randomUuid();
  if (!Number.isFinite(input.amount) || input.amount <= 0 || !Number.isInteger(input.amount)) {
    return { ok: false, reason: "Nominal harus berupa angka bulat positif." };
  }
  if (!account) return { ok: false, reason: "Rekening tujuan wajib diisi." };

  const supabase = createClient();
  const { data, error } = await supabase.rpc("tukang_request_withdrawal", {
    p_amount: input.amount,
    p_account: account,
    p_idempotency_key: idempotencyKey,
  });
  if (error) return { ok: false, reason: error.message };

  const payload =
    data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  const withdrawalId =
    typeof payload.withdrawal_id === "string"
      ? payload.withdrawal_id
      : typeof payload.id === "string"
        ? payload.id
        : "";

  await Promise.all([loadWithdrawals(), loadWalletBalances()]);
  const found = withdrawalId ? cachedWithdrawals.find((item) => item.id === withdrawalId) : undefined;
  if (found) return { ok: true, withdrawal: found };

  if (!withdrawalId) {
    return { ok: false, reason: "Gagal memproses data penarikan." };
  }

  return {
    ok: true,
    withdrawal: {
      id: withdrawalId,
      tukangId: typeof payload.tukang_id === "string" ? payload.tukang_id : "",
      amount: typeof payload.amount === "number" ? payload.amount : input.amount,
      account: typeof payload.account === "string" ? payload.account : account,
      status: "MENUNGGU",
      createdAt: typeof payload.created_at === "string" ? payload.created_at : new Date().toISOString(),
      updatedAt: typeof payload.created_at === "string" ? payload.created_at : new Date().toISOString(),
    },
  };
}

export async function updateWithdrawalStatus(
  id: string,
  status: Extract<WithdrawalStatus, "DISETUJUI" | "DITOLAK">,
  reason?: string,
): Promise<WithdrawalResult> {
  const trimmedReason = reason?.trim() || "";
  if (status === "DITOLAK" && !trimmedReason) {
    return { ok: false, reason: "Alasan penolakan wajib diisi." };
  }

  const supabase = createClient();
  const { data, error } = await supabase.rpc("admin_review_withdrawal", {
    p_withdrawal_id: id,
    p_approve: status === "DISETUJUI",
    p_reason: trimmedReason || null,
  });
  if (error) return { ok: false, reason: error.message };

  await Promise.all([loadWithdrawals(), loadWalletBalances()]);
  const found = cachedWithdrawals.find((item) => item.id === id);
  if (found) return { ok: true, withdrawal: found };

  const payload =
    data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  return {
    ok: true,
    withdrawal: {
      id,
      tukangId: "",
      amount: 0,
      account: "",
      status,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      rejectionReason: typeof payload.reason === "string" ? payload.reason : trimmedReason || undefined,
    },
  };
}
