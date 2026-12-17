export const ALLOWED_GST_RATES = [5, 12, 18] as const;

export const DEFAULT_GST_RATE = 5;

/**
 * Normalizes any GST rate input to the store's supported slabs (5%, 12%, or 18%).
 */
export function normalizeGstRate(raw?: number | string | null): number {
  const num = Number(raw);
  if (num === 18 || num === 28) return 18;
  if (num === 12) return 12;
  return DEFAULT_GST_RATE;
}
