"use client";

import { createClient } from "@/lib/supabase/client";

export const MEMBERSHIP_PRICE = 30000;
export const MEMBERSHIP_PLAN_NAME = "Membership Bulanan";
export const PLATFORM_FEE = 2000;
export const MIN_DEPOSIT_TO_ACCEPT = 2000;

export type MembershipStatus = "ACTIVE" | "EXPIRED" | "INACTIVE";
export type PaymentStatus = "PENDING" | "APPROVED" | "REJECTED";
export type PaymentMethod = "TRANSFER";

export type Membership = {
  id: string;
  tukangId: string;
  planName: string;
  amount: number;
  status: MembershipStatus;
  startedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type MembershipPayment = {
  id: string;
  membershipId: string;
  tukangId: string;
  amount: number;
  paymentMethod: string;
  note: string | null;
  status: PaymentStatus;
  rejectionReason: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  createdAt: string;
};

export type TukangWallet = {
  id: string;
  tukangId: string;
  balance: number;
  earningsBalance: number;
  updatedAt: string;
};

export type WalletTransactionType = "DEPOSIT" | "SERVICE_FEE" | "ADJUSTMENT" | "REFUND" | "EARNING" | "WITHDRAWAL";

export type WalletTransaction = {
  id: string;
  walletId: string;
  tukangId: string;
  transactionType: WalletTransactionType;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  balanceKind: "DEPOSIT" | "EARNINGS";
  referenceId: string | null;
  description: string | null;
  status: string;
  createdAt: string;
};

export type DepositTopup = {
  id: string;
  tukangId: string;
  amount: number;
  paymentMethod: string;
  paymentProof: string | null;
  status: PaymentStatus;
  rejectionReason: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  createdAt: string;
};

export type FinancePaymentStatus = "PENDING" | "CASH_CONFIRMED" | "PAID";

export type FinanceTransaction = {
  id: string;
  orderId: string;
  tukangId: string;
  customerId: string;
  serviceAmount: number;
  platformFee: number;
  totalAmount: number;
  paymentMethod: string;
  paymentStatus: FinancePaymentStatus;
  cashConfirmedAt: string | null;
  paidAt: string | null;
  paymentReference: string | null;
  paymentProof: string | null;
  reportedAt: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
};

export type AdminActivityLog = {
  id: string;
  adminId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  description: string | null;
  createdAt: string;
};

export function isMembershipActive(membership: Membership | null | undefined): boolean {
  if (!membership?.expiresAt) return false;
  const expires = new Date(membership.expiresAt).getTime();
  return Number.isFinite(expires) && expires > Date.now();
}

export function membershipStatusLabel(membership: Membership | null | undefined): string {
  if (!membership) return "Belum pernah membership";
  if (isMembershipActive(membership)) return "Aktif";
  if (membership.expiresAt) return "Kedaluwarsa";
  return "Belum aktif";
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "-";
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }).format(new Date(value));
  } catch {
    return "-";
  }
}

// ---------------------------------------------------------------------------
// Row types & mappers
// ---------------------------------------------------------------------------
type MembershipRow = {
  id: string;
  tukang_id: string;
  plan_name: string;
  amount: number;
  status: string;
  started_at: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
};

type MembershipPaymentRow = {
  id: string;
  membership_id: string;
  tukang_id: string;
  amount: number;
  payment_method: string;
  note: string | null;
  status: string;
  rejection_reason: string | null;
  verified_by: string | null;
  verified_at: string | null;
  created_at: string;
};

type WalletRow = {
  id: string;
  tukang_id: string;
  balance: number;
  earnings_balance: number;
  updated_at: string;
};

type WalletTransactionRow = {
  id: string;
  wallet_id: string;
  tukang_id: string;
  transaction_type: string;
  amount: number;
  balance_before: number;
  balance_after: number;
  balance_kind: string;
  reference_id: string | null;
  description: string | null;
  status: string;
  created_at: string;
};

type TopupRow = {
  id: string;
  tukang_id: string;
  amount: number;
  payment_method: string;
  payment_proof: string | null;
  status: string;
  rejection_reason: string | null;
  verified_by: string | null;
  verified_at: string | null;
  created_at: string;
};

type FinanceRow = {
  id: string;
  order_id: string;
  tukang_id: string;
  customer_id: string;
  service_amount: number;
  platform_fee: number;
  total_amount: number;
  payment_method: string;
  payment_status: string;
  cash_confirmed_at: string | null;
  paid_at: string | null;
  payment_reference: string | null;
  payment_proof: string | null;
  reported_at: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  rejection_reason: string | null;
  created_at: string;
};

type ActivityLogRow = {
  id: string;
  admin_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  description: string | null;
  created_at: string;
};

function toNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function isPaymentStatus(value: string): value is PaymentStatus {
  return value === "PENDING" || value === "APPROVED" || value === "REJECTED";
}

function isMembershipStatus(value: string): value is MembershipStatus {
  return value === "ACTIVE" || value === "EXPIRED" || value === "INACTIVE";
}

function isWalletTransactionType(value: string): value is WalletTransactionType {
  return value === "DEPOSIT" || value === "SERVICE_FEE" || value === "ADJUSTMENT" || value === "REFUND" || value === "EARNING" || value === "WITHDRAWAL";
}

function isFinancePaymentStatus(value: string): value is FinancePaymentStatus {
  return value === "PENDING" || value === "CASH_CONFIRMED" || value === "PAID";
}

// ---------------------------------------------------------------------------
// Fetch helpers (RLS membatasi baris sesuai role)
// ---------------------------------------------------------------------------
export async function fetchMemberships(): Promise<Membership[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("memberships")
    .select("id, tukang_id, plan_name, amount, status, started_at, expires_at, created_at, updated_at")
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as MembershipRow[])
    .filter((row) => row && typeof row.id === "string" && typeof row.tukang_id === "string")
    .map((row) => ({
      id: row.id,
      tukangId: row.tukang_id,
      planName: row.plan_name || MEMBERSHIP_PLAN_NAME,
      amount: toNumber(row.amount),
      status: isMembershipStatus(row.status) ? row.status : "INACTIVE",
      startedAt: row.started_at,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
}

export async function fetchMembershipPayments(): Promise<MembershipPayment[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("membership_payments")
    .select(
      "id, membership_id, tukang_id, amount, payment_method, note, status, rejection_reason, verified_by, verified_at, created_at",
    )
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as MembershipPaymentRow[])
    .filter((row) => row && typeof row.id === "string")
    .map((row) => ({
      id: row.id,
      membershipId: row.membership_id,
      tukangId: row.tukang_id,
      amount: toNumber(row.amount),
      paymentMethod: row.payment_method || "TRANSFER",
      note: row.note,
      status: isPaymentStatus(row.status) ? row.status : "PENDING",
      rejectionReason: row.rejection_reason,
      verifiedBy: row.verified_by,
      verifiedAt: row.verified_at,
      createdAt: row.created_at,
    }));
}

export async function fetchWallets(): Promise<TukangWallet[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("tukang_wallets")
    .select("id, tukang_id, balance, earnings_balance, updated_at")
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as WalletRow[])
    .filter((row) => row && typeof row.id === "string")
    .map((row) => ({
      id: row.id,
      tukangId: row.tukang_id,
      balance: toNumber(row.balance),
      earningsBalance: toNumber(row.earnings_balance),
      updatedAt: row.updated_at,
    }));
}

export async function fetchWalletTransactions(limit = 200): Promise<WalletTransaction[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("wallet_transactions")
    .select(
      "id, wallet_id, tukang_id, transaction_type, amount, balance_before, balance_after, balance_kind, reference_id, description, status, created_at",
    )
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return ((data ?? []) as WalletTransactionRow[])
    .filter((row) => row && typeof row.id === "string")
    .map((row) => ({
      id: row.id,
      walletId: row.wallet_id,
      tukangId: row.tukang_id,
      transactionType: isWalletTransactionType(row.transaction_type)
        ? row.transaction_type
        : "ADJUSTMENT",
      amount: toNumber(row.amount),
      balanceBefore: toNumber(row.balance_before),
      balanceAfter: toNumber(row.balance_after),
      balanceKind: row.balance_kind === "EARNINGS" ? "EARNINGS" : "DEPOSIT",
      referenceId: row.reference_id,
      description: row.description,
      status: row.status || "POSTED",
      createdAt: row.created_at,
    }));
}

export async function fetchDepositTopups(): Promise<DepositTopup[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("deposit_topups")
    .select(
      "id, tukang_id, amount, payment_method, payment_proof, status, rejection_reason, verified_by, verified_at, created_at",
    )
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as TopupRow[])
    .filter((row) => row && typeof row.id === "string")
    .map((row) => ({
      id: row.id,
      tukangId: row.tukang_id,
      amount: toNumber(row.amount),
      paymentMethod: row.payment_method || "TRANSFER",
      paymentProof: row.payment_proof,
      status: isPaymentStatus(row.status) ? row.status : "PENDING",
      rejectionReason: row.rejection_reason,
      verifiedBy: row.verified_by,
      verifiedAt: row.verified_at,
      createdAt: row.created_at,
    }));
}

export async function fetchFinanceTransactions(): Promise<FinanceTransaction[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("finance_transactions")
    .select(
      "id, order_id, tukang_id, customer_id, service_amount, platform_fee, total_amount, payment_method, payment_status, cash_confirmed_at, paid_at, payment_reference, payment_proof, reported_at, reviewed_by, reviewed_at, rejection_reason, created_at",
    )
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as FinanceRow[])
    .filter((row) => row && typeof row.id === "string")
    .map((row) => ({
      id: row.id,
      orderId: row.order_id,
      tukangId: row.tukang_id,
      customerId: row.customer_id,
      serviceAmount: toNumber(row.service_amount),
      platformFee: toNumber(row.platform_fee),
      totalAmount: toNumber(row.total_amount),
      paymentMethod: row.payment_method || "CASH",
      paymentStatus: isFinancePaymentStatus(row.payment_status) ? row.payment_status : "PENDING",
      cashConfirmedAt: row.cash_confirmed_at,
      paidAt: row.paid_at,
      paymentReference: row.payment_reference,
      paymentProof: row.payment_proof,
      reportedAt: row.reported_at,
      reviewedBy: row.reviewed_by,
      reviewedAt: row.reviewed_at,
      rejectionReason: row.rejection_reason,
      createdAt: row.created_at,
    }));
}

export async function fetchActivityLogs(limit = 200): Promise<AdminActivityLog[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("admin_activity_logs")
    .select("id, admin_id, action, target_type, target_id, description, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return ((data ?? []) as ActivityLogRow[])
    .filter((row) => row && typeof row.id === "string")
    .map((row) => ({
      id: row.id,
      adminId: row.admin_id,
      action: row.action,
      targetType: row.target_type,
      targetId: row.target_id,
      description: row.description,
      createdAt: row.created_at,
    }));
}

// ---------------------------------------------------------------------------
// RPC wrappers
// ---------------------------------------------------------------------------
export type RpcResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; reason: string };

async function callRpc(name: string, args: Record<string, unknown>): Promise<RpcResult> {
  try {
    const supabase = createClient();
    const { data, error } = await supabase.rpc(name, args);
    if (error) return { ok: false, reason: error.message };
    const payload =
      data && typeof data === "object" && !Array.isArray(data)
        ? (data as Record<string, unknown>)
        : {};
    return { ok: true, data: payload };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? error.message : "Gagal memproses permintaan.",
    };
  }
}

export function requestMembershipPayment(paymentMethod: PaymentMethod, note?: string) {
  return callRpc("tukang_request_membership_payment", {
    p_payment_method: paymentMethod,
    p_note: note?.trim() || null,
  });
}

export function reviewMembershipPayment(paymentId: string, approve: boolean, reason?: string) {
  return callRpc("admin_review_membership_payment", {
    p_payment_id: paymentId,
    p_approve: approve,
    p_reason: reason?.trim() || null,
  });
}

export function requestDepositTopup(amount: number, paymentMethod: PaymentMethod, proof?: string) {
  return callRpc("tukang_request_deposit_topup", {
    p_amount: amount,
    p_payment_method: paymentMethod,
    p_payment_proof: proof?.trim() || null,
  });
}

export function reviewDepositTopup(topupId: string, approve: boolean, reason?: string) {
  return callRpc("admin_review_deposit_topup", {
    p_topup_id: topupId,
    p_approve: approve,
    p_reason: reason?.trim() || null,
  });
}

export function adminAdjustWallet(tukangId: string, amount: number, description: string) {
  return callRpc("admin_adjust_wallet", {
    p_tukang_id: tukangId,
    p_amount: amount,
    p_description: description,
  });
}

export function adminSetUserActive(userId: string, active: boolean) {
  return callRpc("admin_set_user_active", {
    p_user_id: userId,
    p_active: active,
  });
}

