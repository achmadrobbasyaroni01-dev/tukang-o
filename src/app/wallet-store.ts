"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { ServiceOrder } from "./order-store";

export const WALLET_STORAGE_KEY = "tukang-o.wallet.v1";
export const WALLET_CHANGED_EVENT = "tukang-o:wallet-changed";
export const COMMISSION_RATE = 0.1;

const WALLET_LOCK_NAME = "tukang-o-wallet-write";
const WALLET_LOCK_PREFIX = "tukang-o.wallet.lock.v1:";
const WALLET_LOCK_TTL = 5000;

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

const EMPTY_WITHDRAWALS: Withdrawal[] = [];
let withdrawalsSnapshot: Withdrawal[] | null = null;

function isWithdrawalStatus(value: unknown): value is WithdrawalStatus {
  return value === "MENUNGGU" || value === "DISETUJUI" || value === "DITOLAK";
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function normalizeWithdrawal(value: unknown): Withdrawal | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const id = asString(raw.id).trim();
  const tukangId = asString(raw.tukangId).trim();
  const account = asString(raw.account).trim();
  const amount = asNumber(raw.amount);
  const status = raw.status;
  const createdAt = asString(raw.createdAt);
  const updatedAt = asString(raw.updatedAt, createdAt);

  if (!id || !tukangId || !account || !Number.isFinite(amount) || amount <= 0 || !isWithdrawalStatus(status) || !createdAt) {
    return null;
  }

  return {
    id,
    tukangId,
    amount,
    account,
    status,
    createdAt,
    updatedAt,
    idempotencyKey: asString(raw.idempotencyKey) || undefined,
  };
}

function readWithdrawals(): Withdrawal[] {
  if (typeof window === "undefined") return EMPTY_WITHDRAWALS;
  try {
    const raw = window.localStorage.getItem(WALLET_STORAGE_KEY);
    if (!raw) return EMPTY_WITHDRAWALS;
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return EMPTY_WITHDRAWALS;
    const seen = new Set<string>();
    return value
      .map(normalizeWithdrawal)
      .filter((item): item is Withdrawal => {
        if (!item || seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      });
  } catch {
    return EMPTY_WITHDRAWALS;
  }
}

function persistWithdrawals(withdrawals: Withdrawal[]): boolean {
  try {
    window.localStorage.setItem(WALLET_STORAGE_KEY, JSON.stringify(withdrawals));
    window.dispatchEvent(new Event(WALLET_CHANGED_EVENT));
    return true;
  } catch {
    return false;
  }
}

function randomUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function createWithdrawalId(): string {
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, "");
  return `WD-${stamp}-${randomUuid().slice(0, 6).toUpperCase()}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function withWalletLock<T>(operation: () => T | Promise<T>): Promise<T> {
  if (typeof window === "undefined") return operation();

  const locks = navigator.locks;
  if (locks && typeof locks.request === "function") {
    return locks.request(WALLET_LOCK_NAME, async () => operation());
  }

  const contender = `${WALLET_LOCK_PREFIX}${randomUuid()}`;
  const startedAt = Date.now();
  while (Date.now() - startedAt < 2500) {
    const claims = Object.keys(window.localStorage)
      .filter((key) => key.startsWith(WALLET_LOCK_PREFIX))
      .map((key) => ({ key, time: Number(window.localStorage.getItem(key) || 0) }))
      .filter((claim) => Number.isFinite(claim.time));

    for (const claim of claims) {
      if (Date.now() - claim.time > WALLET_LOCK_TTL) window.localStorage.removeItem(claim.key);
    }

    const active = claims
      .filter((claim) => claim.key !== contender && Date.now() - claim.time <= WALLET_LOCK_TTL)
      .sort((left, right) => left.time - right.time || left.key.localeCompare(right.key));

    if (active.length === 0 || active[0].key === contender) {
      window.localStorage.setItem(contender, String(Date.now()));
      try {
        return await operation();
      } finally {
        window.localStorage.removeItem(contender);
      }
    }
    await sleep(25);
  }
  throw new Error("Gagal memperoleh kunci penulisan dompet.");
}

export function calculateWallet(orders: ServiceOrder[], tukangId: string, withdrawals: Withdrawal[]): WalletSummary {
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

function subscribeToWallet(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const notify = () => {
    invalidateWithdrawalsSnapshot();
    onStoreChange();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === WALLET_STORAGE_KEY) notify();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(WALLET_CHANGED_EVENT, notify);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(WALLET_CHANGED_EVENT, notify);
  };
}

function getWalletServerSnapshot(): Withdrawal[] {
  return EMPTY_WITHDRAWALS;
}

function getWithdrawalsSnapshot(): Withdrawal[] {
  if (withdrawalsSnapshot === null) withdrawalsSnapshot = readWithdrawals();
  return withdrawalsSnapshot;
}

function invalidateWithdrawalsSnapshot() {
  withdrawalsSnapshot = null;
}

export function useWithdrawals(): Withdrawal[] {
  return useSyncExternalStore(subscribeToWallet, getWithdrawalsSnapshot, getWalletServerSnapshot);
}

export function useWallet(orders: ServiceOrder[], tukangId: string): WalletSummary {
  const withdrawals = useWithdrawals();
  return useMemo(
    () => calculateWallet(orders, tukangId, withdrawals),
    [orders, tukangId, withdrawals],
  );
}

export function requestWithdrawal(input: RequestWithdrawalInput): Promise<WithdrawalResult> {
  if (typeof window === "undefined") {
    return Promise.resolve({ ok: false, reason: "Penyimpanan tidak tersedia." });
  }

  const account = input.account.trim();
  const idempotencyKey = input.idempotencyKey?.trim() || randomUuid();
  if (!Number.isFinite(input.amount) || input.amount <= 0 || !Number.isInteger(input.amount)) {
    return Promise.resolve({ ok: false, reason: "Nominal harus berupa angka bulat positif." });
  }
  if (!account) {
    return Promise.resolve({ ok: false, reason: "Rekening tujuan wajib diisi." });
  }

  return withWalletLock(() => {
    const all = readWithdrawals();
    const existing = all.find((item) => item.idempotencyKey === idempotencyKey);
    if (existing) return { ok: true as const, withdrawal: existing };

    const scoped = all.filter((item) => item.tukangId === input.tukangId);
    if (scoped.some((item) => item.status === "MENUNGGU")) {
      return { ok: false as const, reason: "Masih ada penarikan MENUNGGU. Tunggu proses sebelumnya selesai." };
    }

    const withdrawn = scoped
      .filter((item) => item.status === "DISETUJUI")
      .reduce((total, item) => total + item.amount, 0);
    const available = Math.max(0, Math.round(input.earnings) - withdrawn);
    if (input.amount > available) {
      return { ok: false as const, reason: `Nominal melebihi saldo tersedia (${available}).` };
    }

    const now = new Date().toISOString();
    const withdrawal: Withdrawal = {
      id: createWithdrawalId(),
      tukangId: input.tukangId,
      amount: input.amount,
      account,
      status: "MENUNGGU",
      createdAt: now,
      updatedAt: now,
      idempotencyKey,
    };

    if (!persistWithdrawals([...all, withdrawal])) {
      return { ok: false as const, reason: "Gagal menyimpan penarikan. Periksa penyimpanan browser." };
    }
    return { ok: true as const, withdrawal };
  });
}

export function updateWithdrawalStatus(
  id: string,
  status: Extract<WithdrawalStatus, "DISETUJUI" | "DITOLAK">,
  tukangId?: string,
): Promise<WithdrawalResult> {
  if (typeof window === "undefined") {
    return Promise.resolve({ ok: false, reason: "Penyimpanan tidak tersedia." });
  }

  return withWalletLock(() => {
    const all = readWithdrawals();
    const index = all.findIndex((item) => item.id === id && (!tukangId || item.tukangId === tukangId));
    if (index < 0) return { ok: false as const, reason: "Transaksi penarikan tidak ditemukan." };
    if (all[index].status !== "MENUNGGU") {
      return { ok: false as const, reason: "Status penarikan sudah diproses." };
    }

    const updated: Withdrawal = {
      ...all[index],
      status,
      updatedAt: new Date().toISOString(),
    };
    const next = [...all];
    next[index] = updated;
    if (!persistWithdrawals(next)) {
      return { ok: false as const, reason: "Gagal menyimpan status penarikan." };
    }
    return { ok: true as const, withdrawal: updated };
  });
}
