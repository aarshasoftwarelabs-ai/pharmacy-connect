import { API_BASE_URL, apiFetch } from '../config/api';

export interface PharmacyProfile {
  id: number;
  ownerId?: number;
  name: string;
  address: string;
  phone: string;
  email?: string;
  regNo?: string;
  gstin?: string;
  gstRegistered?: boolean;
  state?: string;
  ownerName?: string;
  planType?: string;
  isMobileOnly?: boolean;
  supportsPc?: boolean;
  trialStartDate?: string;
  subscriptionEndDate?: string | null;
  createdAt: string;
  updatedAt: string;
  operationalHours?: {
    mondayToFriday: string;
    saturday: string;
    sunday: string;
  };
}

export interface SubscriptionSummary {
  pharmacyId: number;
  pharmacyName: string;
  planType: string;
  planName: string;
  trialStartDate?: string;
  subscriptionEndDate: string | null;
  daysRemaining: number;
  rawDaysRemaining: number;
  status: 'ACTIVE' | 'EXPIRING_SOON' | 'GRACE_PERIOD' | 'EXPIRED' | string;
  canBill: boolean;
  isMobileOnly: boolean;
  supportsPc: boolean;
}

export interface DashboardOutletContext {
  profile: PharmacyProfile | null;
  subscriptionStatus: SubscriptionSummary | null;
  isTrialExpired: () => boolean;
  isLicenseExpired: boolean;
  canBill: boolean;
  requestUpgrade: (featureName?: string) => void;
}

export class PharmacyService {
  static async getPharmacyProfile(pharmacyId: number): Promise<PharmacyProfile> {
    const response = await apiFetch(`${API_BASE_URL}/pharmacies/${pharmacyId}`);
    
    if (!response.ok) {
      if (response.status === 404) {
        throw new Error('Pharmacy not found');
      }
      throw new Error(`Failed to fetch pharmacy profile: ${response.statusText}`);
    }
    
    return await response.json();
  }

  static async updatePharmacyProfile(pharmacyId: number, data: Partial<PharmacyProfile>): Promise<PharmacyProfile> {
    const response = await apiFetch(`${API_BASE_URL}/pharmacies/${pharmacyId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      if (response.status === 403) throw new Error('Forbidden: Insufficient permissions');
      throw new Error('Failed to update pharmacy profile');
    }

    return await response.json();
  }

  static async updateSubscription(
    pharmacyId: number,
    planType: string,
    durationMonths?: number,
    paymentDetails?: {
      amount?: number;
      paymentMethod?: string;
      transactionId?: string;
      razorpayOrderId?: string;
      razorpayPaymentId?: string;
      razorpaySignature?: string;
    }
  ): Promise<PharmacyProfile> {
    const response = await apiFetch(`${API_BASE_URL}/pharmacies/${pharmacyId}/subscription`, {
      method: 'POST',
      body: JSON.stringify({ planType, durationMonths, ...paymentDetails }),
    });

    if (!response.ok) {
      if (response.status === 403) throw new Error('Forbidden: Insufficient permissions');
      throw new Error('Failed to update subscription');
    }

    return await response.json();
  }

  static async getSubscriptionStats(): Promise<{ paidCount: number }> {
    const response = await apiFetch(`${API_BASE_URL}/pharmacies/stats/subscription`);
    
    if (!response.ok) {
      if (response.status === 403) throw new Error('Forbidden: Insufficient permissions');
      throw new Error('Failed to fetch subscription stats');
    }
    
    const result = await response.json();
    return result.data;
  }

  static async getSubscriptionStatus(pharmacyId: number): Promise<SubscriptionSummary | null> {
    try {
      const response = await apiFetch(`${API_BASE_URL}/pharmacies/${pharmacyId}/subscription-status`);
      if (!response.ok) return null;
      const result = await response.json();
      return (result?.data ?? result) as SubscriptionSummary;
    } catch {
      return null;
    }
  }

  static async exportStoreBackup(pharmacyId: number): Promise<{
    exportedAt: string;
    pharmacyId: number;
    pharmacy: Record<string, any> | null;
    medicines: Record<string, any>[];
    batches: Record<string, any>[];
    suppliers: Record<string, any>[];
    distributors: Record<string, any>[];
    customers: Record<string, any>[];
    bills: Record<string, any>[];
    billItems: Record<string, any>[];
    purchaseInvoices: Record<string, any>[];
    distributorReturns: Record<string, any>[];
    scheduleH1Register: Record<string, any>[];
  }> {
    const response = await apiFetch(`${API_BASE_URL}/pharmacies/${pharmacyId}/export-backup`);
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(result?.message || result?.error || 'Failed to export store backup');
    }
    return result.data;
  }
}
