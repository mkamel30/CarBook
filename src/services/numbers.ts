/**
 * Shared display rounding policy. Lists and cards must not show raw float noise
 * (37.303 liters, 1.4700000001 per-km): money and rates round to 2 decimals,
 * volumes to 2, and trailing zeros are dropped so 830 stays "830".
 */
function trim(n: number, digits: number): string {
  if (!Number.isFinite(n)) return '0';
  return String(Number(n.toFixed(digits)));
}

export function fmtMoney(n: number | string | null | undefined): string {
  return trim(Number(n) || 0, 2);
}

export function fmtLiters(n: number | string | null | undefined): string {
  return trim(Number(n) || 0, 2);
}

export function fmtConsumption(n: number | string | null | undefined): string {
  return trim(Number(n) || 0, 2);
}

export function fmtInt(n: number | string | null | undefined): string {
  return (Number(n) || 0).toLocaleString();
}