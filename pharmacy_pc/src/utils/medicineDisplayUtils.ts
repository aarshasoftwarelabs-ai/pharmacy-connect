import { Medicine } from '../types/medicine';

export type ExpiryStatus = 'EXPIRED' | 'SOON' | 'OK' | 'NONE';

export interface MedicineBillingMeta {
  sellingPrice: number;
  mrp: number;
  expiryDateRaw: string | null;
  expiryLabel: string | null;
  expiryStatus: ExpiryStatus;
}

export const toSafeNum = (val: unknown, fallback = 0): number => {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
};

export const getMedicineBillingMeta = (med?: Medicine | null): MedicineBillingMeta => {
  if (!med) {
    return {
      sellingPrice: 0,
      mrp: 0,
      expiryDateRaw: null,
      expiryLabel: null,
      expiryStatus: 'NONE',
    };
  }

  const batches = Array.isArray(med.batches) ? med.batches : [];
  const activeBatch =
    batches.find(b => Number(b.availableQuantity || 0) > 0 && b.expiryDate && !String(b.expiryDate).startsWith('2099')) ||
    batches.find(b => b.expiryDate && !String(b.expiryDate).startsWith('2099')) ||
    batches[0];

  const sellingPrice = toSafeNum(med.sellingPrice || activeBatch?.sellingPrice || med.mrp, 0);
  const mrp = toSafeNum(activeBatch?.mrp || med.mrp || sellingPrice, 0);

  const rawExpiry = activeBatch?.expiryDate || med.expiryDate || null;
  let expiryLabel: string | null = null;
  let expiryStatus: ExpiryStatus = 'NONE';

  if (rawExpiry && !String(rawExpiry).startsWith('2099')) {
    const parsed = new Date(rawExpiry);
    if (!Number.isNaN(parsed.getTime())) {
      expiryLabel = parsed.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
      const now = new Date();
      now.setHours(0, 0, 0, 0);
      const thirtyDays = new Date(now);
      thirtyDays.setDate(thirtyDays.getDate() + 30);

      if (parsed < now) {
        expiryStatus = 'EXPIRED';
      } else if (parsed <= thirtyDays) {
        expiryStatus = 'SOON';
      } else {
        expiryStatus = 'OK';
      }
    }
  }

  return {
    sellingPrice,
    mrp,
    expiryDateRaw: rawExpiry,
    expiryLabel,
    expiryStatus,
  };
};
