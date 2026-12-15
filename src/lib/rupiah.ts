export function parseRupiahInteger(value: string): number | null {
  const cleaned = value.trim().replace(/^rp\.?\s*/i, "").replace(/\s/g, "");
  if (!cleaned) return null;

  // Handle k suffix (kilo = 1000), e.g., "50k" → 50000
  const kMatch = cleaned.match(/^([\d]{1,3})k$/i);
  if (kMatch) {
    const amount = parseInt(kMatch[1], 10);
    const result = amount * 1000;
    if (!Number.isSafeInteger(result)) return null;
    return result;
  }

  // Handle rb suffix (ribu = 1000), e.g., "50rb" → 50000
  const rbMatch = cleaned.match(/^([\d]{1,3})rb$/i);
  if (rbMatch) {
    const amount = parseInt(rbMatch[1], 10);
    const result = amount * 1000;
    if (!Number.isSafeInteger(result)) return null;
    return result;
  }

  // Handle Indonesian format with period separator (e.g., "50.000", "1.000.000")
  if (/^\d{1,3}([.,]\d{3})+$/.test(cleaned)) {
    const digits = cleaned.replace(/[.,]/g, "");
    if (!digits) return null;
    const amount = Number(digits);
    if (!Number.isSafeInteger(amount)) return null;
    return amount;
  }

  // Handle plain digits (e.g., "50000", "50")
  if (!/^\d+$/.test(cleaned)) return null;

  const amount = Number(cleaned);
  if (!Number.isSafeInteger(amount)) return null;
  return amount;
}

export function parsePercentInput(value: string): number | null {
  const normalized = value.trim().replace(/%/g, "").replace(",", ".");
  if (!normalized) return null;
  const amount = Number(normalized);
  if (!Number.isFinite(amount)) return null;
  return amount;
}

export function formatPercent(rate: number | null | undefined): string {
  const value = Number(rate ?? 0);
  if (!Number.isFinite(value)) return "0%";
  const percent = Number((value * 100).toFixed(2));
  return `${percent}%`;
}

export function toRupiahInput(value: number | null | undefined): string {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return "";
  return String(Math.round(amount));
}

export function toPercentInput(rate: number | null | undefined): string {
  const value = Number(rate ?? 0);
  if (!Number.isFinite(value)) return "";
  return String(Number((value * 100).toFixed(2)));
}
