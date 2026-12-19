import pool from '../config/database';

export interface PharmacyProfile {
  id: number;
  ownerId?: number;
  name: string;
  address: string;
  phone: string;
  planType?: string;
  trialStartDate?: string;
  subscriptionEndDate?: string | null;
  createdAt: string;
  updatedAt: string;
  ownerName?: string;
  gstin?: string;
  gstRegistered?: boolean;
  state?: string;
  operationalHours?: {
    mondayToFriday: string;
    saturday: string;
    sunday: string;
  };
}

export const PLAN_NAMES: Record<string, string> = {
  MOBILE_YEARLY: 'Mobile-Only Pro (1-Year Pass)',
  MONTHLY: 'Monthly Pro',
  HALF_YEARLY: 'Half-Yearly Pro (6-Month Pass)',
  YEARLY: 'Yearly Pro',
  LIFETIME: 'Founder Lifetime',
};

export const PLAN_DURATIONS_MONTHS: Record<string, number> = {
  MONTHLY: 1,
  HALF_YEARLY: 6,
  MOBILE_YEARLY: 12,
  YEARLY: 12,
};

export const PLAN_AMOUNTS_INR: Record<string, number> = {
  MONTHLY: 799.00,
  HALF_YEARLY: 3499.00,
  MOBILE_YEARLY: 1499.00,
  YEARLY: 5999.00,
  LIFETIME: 24999.00,
};

export type LicenseStatus = 'ACTIVE' | 'TRIAL' | 'EXPIRING_SOON' | 'GRACE_PERIOD' | 'EXPIRED';

export interface SubscriptionSummary {
  pharmacyId: number;
  pharmacyName: string;
  planType: string;
  planName: string;
  trialStartDate?: string;
  subscriptionEndDate: string | null;
  daysRemaining: number;
  rawDaysRemaining: number;
  status: LicenseStatus;
  canBill: boolean;
  isMobileOnly: boolean;
  supportsPc: boolean;
  pricing: {
    mobileYearly: number;
    originalPrice: number;
    dailyPrice: string;
    discountPercent: number;
    currency: string;
  };
}

export class PharmacyService {
  static computeSubscriptionSummary(pharmacy: PharmacyProfile): SubscriptionSummary {
    const planType = pharmacy.planType || 'FREE_TRIAL';
    const now = new Date();
    let endDate = pharmacy.subscriptionEndDate ? new Date(pharmacy.subscriptionEndDate) : null;

    if (!endDate && planType === 'FREE_TRIAL') {
      const start = pharmacy.trialStartDate ? new Date(pharmacy.trialStartDate) : now;
      endDate = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);
    }

    let rawDaysRemaining = 0;
    let status: LicenseStatus = 'ACTIVE';

    if (planType === 'LIFETIME') {
      status = 'ACTIVE';
      rawDaysRemaining = 9999;
    } else if (endDate) {
      const diffMs = endDate.getTime() - now.getTime();
      rawDaysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      const expiringSoonThreshold = planType === 'FREE_TRIAL' ? 2 : 15;

      if (rawDaysRemaining > expiringSoonThreshold) {
        status = planType === 'FREE_TRIAL' ? 'TRIAL' : 'ACTIVE';
      } else if (rawDaysRemaining >= 0 && rawDaysRemaining <= expiringSoonThreshold) {
        status = 'EXPIRING_SOON';
      } else if (rawDaysRemaining >= -7 && rawDaysRemaining < 0) {
        status = 'GRACE_PERIOD';
      } else {
        status = 'EXPIRED';
      }
    } else {
      status = 'TRIAL';
      rawDaysRemaining = 7;
    }

    const daysRemaining =
      status === 'GRACE_PERIOD'
        ? Math.max(0, 7 + rawDaysRemaining)
        : Math.max(0, rawDaysRemaining);

    return {
      pharmacyId: pharmacy.id,
      pharmacyName: pharmacy.name,
      planType,
      planName: PLAN_NAMES[planType] || '7-Day Free Trial',
      trialStartDate: pharmacy.trialStartDate,
      subscriptionEndDate: endDate ? endDate.toISOString() : null,
      daysRemaining,
      rawDaysRemaining,
      status,
      canBill: status !== 'EXPIRED',
      isMobileOnly: planType === 'MOBILE_YEARLY',
      supportsPc: planType !== 'MOBILE_YEARLY',
      pricing: {
        mobileYearly: 1499,
        originalPrice: 2499,
        dailyPrice: '4.10',
        discountPercent: 40,
        currency: 'INR',
      },
    };
  }

  static async getSubscriptionSummary(pharmacyId: number): Promise<SubscriptionSummary | null> {
    const pharmacy = await PharmacyService.getPharmacyById(pharmacyId);
    if (!pharmacy) return null;
    return PharmacyService.computeSubscriptionSummary(pharmacy);
  }

  static async getPharmacyById(id: number): Promise<PharmacyProfile | null> {
    const query = `
      SELECT p.id, p.owner_id AS "ownerId", p.name, p.address, p.phone, p.email, p.reg_no AS "regNo",
             p.gstin, p.gst_registered AS "gstRegistered", p.state,
             p.plan_type AS "planType", p.trial_start_date AS "trialStartDate", p.subscription_end_date AS "subscriptionEndDate",
             p.created_at AS "createdAt", p.updated_at AS "updatedAt",
             p.operational_hours AS "operationalHours",
             u.name AS "ownerName"
      FROM pharmacies p
      LEFT JOIN users u ON p.owner_id = u.id
      WHERE p.id = $1
    `;
    const result = await pool.query(query, [id]);
    
    if (result.rows.length === 0) {
      return null;
    }
    const row = result.rows[0];
    row.isMobileOnly = row.planType === 'MOBILE_YEARLY';
    row.supportsPc = row.planType !== 'MOBILE_YEARLY';
    return row;
  }

  /**
   * Public-safe pharmacy summary (no owner PII, GSTIN, phone, or subscription internals)
   */
  static async getPublicPharmacyById(id: number): Promise<Partial<PharmacyProfile> | null> {
    const query = `
      SELECT id, name, address, state, gst_registered AS "gstRegistered",
             operational_hours AS "operationalHours"
      FROM pharmacies
      WHERE id = $1
    `;
    const result = await pool.query(query, [id]);
    return result.rows.length > 0 ? result.rows[0] : null;
  }

  static async getAllPharmacies(): Promise<Partial<PharmacyProfile>[]> {
    const query = `
      SELECT id, name, address, state, operational_hours AS "operationalHours"
      FROM pharmacies
      WHERE business_type = 'RETAIL' OR business_type IS NULL
      ORDER BY id ASC
    `;
    const result = await pool.query(query);
    return result.rows;
  }

  static async updateSubscriptionPlan(
    id: number,
    planType: string,
    subscriptionEndDate: string | null = null,
    paymentDetails?: {
      amount?: number;
      paymentMethod?: string;
      transactionId?: string;
      upiId?: string;
      agentNote?: string;
      durationMonths?: number;
    }
  ): Promise<{ pharmacy: PharmacyProfile; payment?: any } | null> {
    const query = `
      UPDATE pharmacies
      SET plan_type = $2,
          subscription_end_date = $3,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
      RETURNING id, owner_id AS "ownerId", name, address, phone, 
                plan_type AS "planType", trial_start_date AS "trialStartDate", subscription_end_date AS "subscriptionEndDate",
                operational_hours AS "operationalHours",
                created_at AS "createdAt", updated_at AS "updatedAt"
    `;
    const result = await pool.query(query, [id, planType, subscriptionEndDate]);
    
    if (result.rows.length === 0) {
      return null;
    }

    const pharmacy = result.rows[0];
    let paymentRecord: any = null;

    if (paymentDetails) {
      try {
        const receiptNo = `DS-SUB-${Date.now().toString().slice(-6)}`;
        const amount = paymentDetails.amount || 1499.00;
        const paymentMethod = (paymentDetails.paymentMethod || 'UPI').toUpperCase();
        const transactionId = paymentDetails.transactionId || (paymentMethod === 'UPI' ? `UPI-${Date.now()}` : `CASH-${Date.now().toString().slice(-4)}`);
        const upiId = paymentDetails.upiId || null;
        const agentNote = paymentDetails.agentNote || null;
        const durationMonths = paymentDetails.durationMonths || 12;

        const insertPaymentQuery = `
          INSERT INTO subscription_payments (
            pharmacy_id, amount, payment_method, payment_status, 
            transaction_id, receipt_number, upi_id, agent_note, 
            plan_type, duration_months, billing_end_date
          ) VALUES ($1, $2, $3, 'SUCCESS', $4, $5, $6, $7, $8, $9, $10)
          RETURNING *
        `;
        const paymentRes = await pool.query(insertPaymentQuery, [
          id, amount, paymentMethod, transactionId, receiptNo,
          upiId, agentNote, planType, durationMonths, subscriptionEndDate
        ]);
        paymentRecord = paymentRes.rows[0];
      } catch (payErr) {
        console.error('Error recording subscription payment transaction:', payErr);
      }
    }

    return { pharmacy, payment: paymentRecord };
  }

  /**
   * Extend or activate a store's subscription plan from current expiry (or now if expired).
   */
  static async activatePlanForStore(
    pharmacyId: number,
    options: {
      planType: string;
      durationMonths?: number;
      amount?: number;
      paymentMethod?: string;
      transactionId?: string;
      upiId?: string;
      agentNote?: string;
    }
  ): Promise<{ pharmacy: PharmacyProfile; payment?: any; summary: SubscriptionSummary } | null> {
    const { planType } = options;
    if (!(planType in PLAN_AMOUNTS_INR)) {
      throw new Error('Unsupported subscription plan type');
    }

    const current = await PharmacyService.getPharmacyById(pharmacyId);
    if (!current) return null;

    const monthsToAdd = options.durationMonths && options.durationMonths > 0
      ? options.durationMonths
      : (PLAN_DURATIONS_MONTHS[planType] ?? 1);

    let endDate: string | null = null;
    if (planType !== 'LIFETIME') {
      let baseDate = new Date();
      if (current.subscriptionEndDate) {
        const existingEnd = new Date(current.subscriptionEndDate);
        if (existingEnd > baseDate) {
          baseDate = existingEnd;
        }
      }
      baseDate.setMonth(baseDate.getMonth() + monthsToAdd);
      endDate = baseDate.toISOString();
    }

    const result = await PharmacyService.updateSubscriptionPlan(pharmacyId, planType, endDate, {
      amount: options.amount ?? PLAN_AMOUNTS_INR[planType],
      paymentMethod: options.paymentMethod || 'UPI',
      transactionId: options.transactionId,
      upiId: options.upiId,
      agentNote: options.agentNote || (planType === 'MOBILE_YEARLY' ? 'Mobile-Only 1-Year Pass (No PC/Laptop)' : undefined),
      durationMonths: monthsToAdd,
    });

    if (!result) return null;
    return {
      pharmacy: result.pharmacy,
      payment: result.payment,
      summary: PharmacyService.computeSubscriptionSummary(result.pharmacy),
    };
  }

  static async getSubscriptionPayments(pharmacyId: number): Promise<any[]> {
    try {
      const query = `
        SELECT id, pharmacy_id, amount, currency, payment_method, payment_status,
               transaction_id, receipt_number, upi_id, agent_note, plan_type,
               duration_months, billing_end_date, paid_at, created_at
        FROM subscription_payments
        WHERE pharmacy_id = $1
        ORDER BY id DESC
        LIMIT 20
      `;
      const result = await pool.query(query, [pharmacyId]);
      return result.rows;
    } catch (err) {
      console.error('Error fetching subscription payments:', err);
      return [];
    }
  }

  static async getPaidPharmaciesCount(): Promise<number> {
    const query = `
      SELECT COUNT(*) as count
      FROM pharmacies
      WHERE plan_type != 'FREE_TRIAL'
    `;
    const result = await pool.query(query);
    return parseInt(result.rows[0].count, 10);
  }

  static async updatePharmacyProfile(
    id: number,
    data: { name: string; address: string; phone: string; regNo?: string; gstin?: string; gstRegistered?: boolean; state?: string; ownerName?: string; email?: string; operationalHours?: any }
  ): Promise<PharmacyProfile | null> {
    
    // First, update the user name if ownerName is provided
    if (data.ownerName) {
      const getOwnerQuery = `SELECT owner_id FROM pharmacies WHERE id = $1`;
      const ownerRes = await pool.query(getOwnerQuery, [id]);
      if (ownerRes.rows.length > 0 && ownerRes.rows[0].owner_id) {
        const ownerId = ownerRes.rows[0].owner_id;
        await pool.query(`UPDATE users SET name = $1 WHERE id = $2`, [data.ownerName, ownerId]);
      }
    }

    const query = `
      UPDATE pharmacies
      SET name = COALESCE($2, name),
          address = COALESCE($3, address),
          phone = COALESCE($4, phone),
          reg_no = COALESCE($5, reg_no),
          gstin = COALESCE($6, gstin),
          email = COALESCE($7, email),
          gst_registered = COALESCE($8, gst_registered),
          state = COALESCE($9, state),
          operational_hours = COALESCE($10, operational_hours),
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
      RETURNING id, owner_id AS "ownerId", name, address, phone, email, reg_no AS "regNo", gstin, gst_registered AS "gstRegistered", state,
                plan_type AS "planType", trial_start_date AS "trialStartDate", subscription_end_date AS "subscriptionEndDate",
                operational_hours AS "operationalHours",
                created_at AS "createdAt", updated_at AS "updatedAt"
    `;
    const result = await pool.query(query, [
      id, data.name, data.address, data.phone, data.regNo, data.gstin, data.email, data.gstRegistered, data.state, data.operationalHours
    ]);
    
    if (result.rows.length === 0) {
      return null;
    }
    
    const pharmacy = result.rows[0];
    pharmacy.ownerName = data.ownerName;
    return pharmacy;
  }

  /**
   * Super-admin overview of all retail stores with computed license status & KPI counts.
   */
  static async getAdminStoresOverview() {
    const query = `
      SELECT p.id, p.owner_id AS "ownerId", p.name, p.address, p.phone, p.state,
             p.plan_type AS "planType", p.trial_start_date AS "trialStartDate",
             p.subscription_end_date AS "subscriptionEndDate",
             p.created_at AS "createdAt", p.updated_at AS "updatedAt",
             u.name AS "ownerName"
      FROM pharmacies p
      LEFT JOIN users u ON p.owner_id = u.id
      WHERE p.business_type = 'RETAIL' OR p.business_type IS NULL
      ORDER BY p.id DESC
    `;
    const result = await pool.query(query);
    let paidStores = 0;
    let trialStores = 0;
    let expiringOrGrace = 0;
    let expiredStores = 0;

    const stores = result.rows.map((row: PharmacyProfile) => {
      const summary = PharmacyService.computeSubscriptionSummary(row);
      if (row.planType && row.planType !== 'FREE_TRIAL') {
        paidStores += 1;
      } else {
        trialStores += 1;
      }
      if (summary.status === 'EXPIRING_SOON' || summary.status === 'GRACE_PERIOD') {
        expiringOrGrace += 1;
      }
      if (summary.status === 'EXPIRED') {
        expiredStores += 1;
      }
      return {
        id: row.id,
        name: row.name,
        ownerName: row.ownerName || '',
        phone: row.phone || '',
        address: row.address || '',
        state: row.state || '',
        planType: summary.planType,
        planName: summary.planName,
        status: summary.status,
        canBill: summary.canBill,
        daysRemaining: summary.daysRemaining,
        validTill: summary.subscriptionEndDate ? summary.subscriptionEndDate.split('T')[0] : (summary.planType === 'LIFETIME' ? 'Lifetime' : ''),
      };
    });

    return {
      stats: {
        totalStores: stores.length,
        paidStores,
        trialStores,
        expiringOrGrace,
        expiredStores,
      },
      stores,
    };
  }

  /**
   * Recent license activations / payment records across stores for the Super Admin portal.
   */
  static async getRecentSubscriptionPayments(limit = 12): Promise<any[]> {
    try {
      const query = `
        SELECT sp.id, sp.pharmacy_id AS "pharmacyId", p.name AS "pharmacyName",
               sp.amount, sp.currency, sp.payment_method AS "paymentMethod",
               sp.payment_status AS "paymentStatus", sp.transaction_id AS "transactionId",
               sp.receipt_number AS "receiptNumber", sp.agent_note AS "agentNote",
               sp.plan_type AS "planType", sp.duration_months AS "durationMonths",
               sp.billing_end_date AS "billingEndDate", sp.paid_at AS "paidAt",
               sp.created_at AS "createdAt"
        FROM subscription_payments sp
        LEFT JOIN pharmacies p ON sp.pharmacy_id = p.id
        ORDER BY sp.id DESC
        LIMIT $1
      `;
      const result = await pool.query(query, [limit]);
      return result.rows;
    } catch (err) {
      console.error('Error fetching recent subscription payments:', err);
      return [];
    }
  }

  /**
   * Immediately puts a store into EXPIRED (Read-Only) state if an activation needs to be paused/revoked.
   */
  static async lockStoreLicense(pharmacyId: number): Promise<{ pharmacy: PharmacyProfile; summary: SubscriptionSummary } | null> {
    const expiredEndDate = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    const result = await pool.query(
      `UPDATE pharmacies
       SET plan_type = 'FREE_TRIAL',
           subscription_end_date = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING id, owner_id AS "ownerId", name, address, phone,
                 plan_type AS "planType", trial_start_date AS "trialStartDate",
                 subscription_end_date AS "subscriptionEndDate",
                 created_at AS "createdAt", updated_at AS "updatedAt"`,
      [pharmacyId, expiredEndDate]
    );
    if (result.rows.length === 0) return null;
    const pharmacy = result.rows[0] as PharmacyProfile;
    return {
      pharmacy,
      summary: PharmacyService.computeSubscriptionSummary(pharmacy),
    };
  }

  /**
   * Grants a store +N fresh trial days (used by Admin Portal "+7d Free Extend").
   */
  static async extendTrialDaysForStore(
    pharmacyId: number,
    days = 7
  ): Promise<{ pharmacy: PharmacyProfile; summary: SubscriptionSummary } | null> {
    const safeDays = Math.max(1, Math.min(30, Math.floor(days)));
    const newEndDate = new Date(Date.now() + safeDays * 24 * 60 * 60 * 1000).toISOString();
    const result = await pool.query(
      `UPDATE pharmacies
       SET plan_type = CASE WHEN plan_type = 'MOBILE_YEARLY' OR plan_type IS NULL THEN 'FREE_TRIAL' ELSE plan_type END,
           subscription_end_date = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING id, owner_id AS "ownerId", name, address, phone,
                 plan_type AS "planType", trial_start_date AS "trialStartDate",
                 subscription_end_date AS "subscriptionEndDate",
                 created_at AS "createdAt", updated_at AS "updatedAt"`,
      [pharmacyId, newEndDate]
    );
    if (result.rows.length === 0) return null;
    const pharmacy = result.rows[0] as PharmacyProfile;
    return {
      pharmacy,
      summary: PharmacyService.computeSubscriptionSummary(pharmacy),
    };
  }
}
