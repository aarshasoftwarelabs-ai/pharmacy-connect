import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import pool from '../config/database';
import { env } from '../config/env';
import { AuthUser } from '../middleware/auth';
import { PharmacyService, PLAN_AMOUNTS_INR, PLAN_DURATIONS_MONTHS } from '../services/pharmacyService';
import { verifyRazorpayOrderPayment } from './paymentController';

export class PharmacyController {
  private static isAuthorizedForPharmacy(req: Request, pharmacyId: number): boolean {
    const user = (req as any).user;
    if (!user) return false;
    const role = (user.role || '').toUpperCase();
    return role === 'ADMIN' || Number(user.pharmacyId) === pharmacyId;
  }

  static async getPharmacyProfile(req: Request, res: Response) {
    try {
      const pharmacyId = parseInt(req.params.id, 10);
      if (isNaN(pharmacyId)) {
        return res.status(400).json({ error: 'Invalid pharmacy ID' });
      }

      // Check optional bearer token: only return full owner/GSTIN/plan profile to store owner/staff or Admin
      let isStoreAuthorized = false;
      const token = req.headers.authorization?.split(' ')[1];
      if (token) {
        try {
          const decoded = jwt.verify(token, env.JWT_SECRET as string) as AuthUser;
          const role = (decoded.role || '').toUpperCase();
          if (role === 'ADMIN' || (role !== 'USER' && Number(decoded.pharmacyId) === pharmacyId)) {
            isStoreAuthorized = true;
          }
        } catch {
          isStoreAuthorized = false;
        }
      }

      const pharmacy = isStoreAuthorized
        ? await PharmacyService.getPharmacyById(pharmacyId)
        : await PharmacyService.getPublicPharmacyById(pharmacyId);

      if (!pharmacy) {
        return res.status(404).json({ error: 'Pharmacy not found' });
      }

      res.status(200).json(pharmacy);
    } catch (error: any) {
      console.error('Error fetching pharmacy profile:', error);
      res.status(500).json({ error: 'Failed to fetch pharmacy profile' });
    }
  }

  static async getAllPharmacies(_req: Request, res: Response) {
    try {
      const pharmacies = await PharmacyService.getAllPharmacies();
      res.status(200).json({
        success: true,
        data: pharmacies
      });
    } catch (error: any) {
      console.error('Error fetching all pharmacies:', error);
      res.status(500).json({ error: 'Failed to fetch pharmacies' });
    }
  }

  static async updatePharmacyProfile(req: Request, res: Response) {
    try {
      const pharmacyId = (req as any).user!.pharmacyId;

      const { name, address, phone, regNo, gstin, gstRegistered, state, ownerName, email, operationalHours } = req.body;

      const updatedPharmacy = await PharmacyService.updatePharmacyProfile(pharmacyId, {
        name, address, phone, regNo, gstin, gstRegistered, state, ownerName, email, operationalHours
      });

      if (!updatedPharmacy) {
        return res.status(404).json({ error: 'Pharmacy not found' });
      }

      res.status(200).json(updatedPharmacy);
    } catch (error: any) {
      console.error('Error updating pharmacy profile:', error);
      res.status(500).json({ error: 'Failed to update pharmacy profile' });
    }
  }

  static async getSubscriptionStatus(req: Request, res: Response) {
    try {
      const pharmacyId = parseInt(req.params.id, 10);
      if (isNaN(pharmacyId)) {
        return res.status(400).json({ success: false, message: 'Invalid pharmacy ID' });
      }
      if (!PharmacyController.isAuthorizedForPharmacy(req, pharmacyId)) {
        return res.status(403).json({ success: false, message: 'Forbidden: Store access denied' });
      }

      const summary = await PharmacyService.getSubscriptionSummary(pharmacyId);
      if (!summary) {
        return res.status(404).json({ success: false, message: 'Pharmacy not found' });
      }

      res.status(200).json({
        success: true,
        data: summary,
      });
    } catch (error: any) {
      console.error('Error getting subscription status:', error);
      res.status(500).json({ success: false, message: 'Failed to fetch subscription status' });
    }
  }

  static async updateSubscription(req: Request, res: Response) {
    try {
      const pharmacyId = parseInt(req.params.id, 10);
      const {
        planType,
        durationMonths,
        amount,
        paymentMethod,
        transactionId,
        razorpayOrderId,
        razorpayPaymentId,
        razorpaySignature,
        upiId,
        agentNote
      } = req.body;

      if (isNaN(pharmacyId) || !planType) {
        return res.status(400).json({ success: false, message: 'Invalid parameters' });
      }
      if (!PharmacyController.isAuthorizedForPharmacy(req, pharmacyId)) {
        return res.status(403).json({ success: false, message: 'Forbidden: Store access denied' });
      }

      if (!(planType in PLAN_AMOUNTS_INR)) {
        return res.status(400).json({ success: false, message: 'Unsupported subscription plan type' });
      }

      const role = ((req as any).user?.role || '').toUpperCase();
      const canonicalAmount = PLAN_AMOUNTS_INR[planType];
      const paymentRef = String(razorpayPaymentId || transactionId || '').trim();
      let verifiedAmount = canonicalAmount;

      if (role !== 'ADMIN') {
        if (paymentRef) {
          const replayCheck = await pool.query(
            `SELECT id FROM subscription_payments WHERE transaction_id = $1 LIMIT 1`,
            [paymentRef]
          );
          if (replayCheck.rows.length > 0) {
            return res.status(409).json({
              success: false,
              message: 'This payment transaction has already been applied to a subscription'
            });
          }
        }

        const verification = await verifyRazorpayOrderPayment(
          String(razorpayOrderId || ''),
          paymentRef,
          String(razorpaySignature || ''),
          canonicalAmount
        );
        if (!verification.valid) {
          return res.status(402).json({
            success: false,
            message: verification.reason || 'Verified Razorpay payment signature is required to activate or upgrade subscription'
          });
        }
        if (verification.paidAmountInr) {
          verifiedAmount = verification.paidAmountInr;
        }
      } else if (typeof amount === 'number' || !isNaN(parseFloat(amount))) {
        verifiedAmount = parseFloat(amount) || canonicalAmount;
      }

      const parsedDuration = role === 'ADMIN' && durationMonths
        ? parseInt(durationMonths, 10)
        : (PLAN_DURATIONS_MONTHS[planType] ?? 1);

      const result = await PharmacyService.activatePlanForStore(pharmacyId, {
        planType,
        durationMonths: parsedDuration,
        amount: verifiedAmount,
        paymentMethod: paymentMethod || 'RAZORPAY',
        transactionId: paymentRef || undefined,
        upiId: upiId || undefined,
        agentNote,
      });

      if (!result) {
        return res.status(404).json({ success: false, message: 'Pharmacy not found' });
      }

      res.status(200).json({
        success: true,
        message: 'Subscription successfully activated!',
        data: result.pharmacy,
        payment: result.payment,
      });
    } catch (error: any) {
      console.error('Error updating subscription:', error);
      res.status(500).json({ success: false, message: 'Failed to update subscription', error: error.message });
    }
  }

  static async getSubscriptionPayments(req: Request, res: Response) {
    try {
      const pharmacyId = parseInt(req.params.id, 10);
      if (isNaN(pharmacyId)) {
        return res.status(400).json({ success: false, message: 'Invalid pharmacy ID' });
      }
      if (!PharmacyController.isAuthorizedForPharmacy(req, pharmacyId)) {
        return res.status(403).json({ success: false, message: 'Forbidden: Store access denied' });
      }
      const payments = await PharmacyService.getSubscriptionPayments(pharmacyId);
      res.status(200).json({ success: true, data: payments });
    } catch (error: any) {
      console.error('Error fetching subscription payments:', error);
      res.status(500).json({ success: false, message: 'Failed to fetch payments' });
    }
  }

  static async getSubscriptionStats(_req: Request, res: Response) {
    try {
      const paidCount = await PharmacyService.getPaidPharmaciesCount();
      res.status(200).json({
        success: true,
        data: {
          paidCount
        }
      });
    } catch (error: any) {
      console.error('Error fetching subscription stats:', error);
      res.status(500).json({ error: 'Failed to fetch subscription stats' });
    }
  }

  static async exportBackup(req: Request, res: Response) {
    try {
      const pharmacyId = parseInt(req.params.id, 10);
      if (isNaN(pharmacyId)) {
        return res.status(400).json({ success: false, message: 'Invalid pharmacy ID' });
      }
      if (!PharmacyController.isAuthorizedForPharmacy(req, pharmacyId)) {
        return res.status(403).json({ success: false, message: 'Forbidden: Store access denied' });
      }
      const user = (req as any).user;
      const role = (user?.role || '').toUpperCase();
      if (role !== 'ADMIN' && role !== 'OWNER' && user?.isStaff) {
        return res.status(403).json({ success: false, message: 'Only store owner can export full database backup' });
      }

      const safeSelect = async (sql: string, params: any[]) => {
        try {
          const r = await pool.query(sql, params);
          return r.rows || [];
        } catch (err: any) {
          if (err?.code === '42P01') return [];
          throw err;
        }
      };

      const [
        pharmacyRows,
        medicines,
        batches,
        suppliers,
        distributors,
        customers,
        bills,
        billItems,
        purchaseInvoices,
        distributorReturns,
        scheduleH1Register,
      ] = await Promise.all([
        safeSelect(
          `SELECT id, name, address, phone, email, reg_no, gstin, gst_registered, state, plan_type, trial_start_date, subscription_end_date, created_at FROM pharmacies WHERE id = $1`,
          [pharmacyId]
        ),
        safeSelect(
          `SELECT id, name, generic_name, category, strength, dosage_form, pack_size, sku, barcode, mrp, selling_price, purchase_price, current_stock, minimum_stock, hsn_code, gst_rate, manufacturer, expiry_date, mfg_date, rack_location, is_schedule_h1, preferred_distributor_id, preferred_supplier_id FROM medicines WHERE pharmacy_id = $1 ORDER BY id ASC`,
          [pharmacyId]
        ),
        safeSelect(
          `SELECT id, medicine_id, batch_number, expiry_date, manufacturing_date, available_quantity, purchase_price, selling_price, mrp, barcode FROM medicine_batches WHERE pharmacy_id = $1 ORDER BY id ASC`,
          [pharmacyId]
        ),
        safeSelect(`SELECT * FROM suppliers WHERE pharmacy_id = $1 ORDER BY id ASC`, [pharmacyId]),
        safeSelect(`SELECT * FROM distributors WHERE pharmacy_id = $1 ORDER BY id ASC`, [pharmacyId]),
        safeSelect(`SELECT * FROM customer_profiles WHERE pharmacy_id = $1 ORDER BY id ASC`, [pharmacyId]),
        safeSelect(
          `SELECT id, bill_number, customer_profile_id, customer_name, customer_phone, doctor_name, bill_date, bill_type, payment_mode, payment_status, subtotal, discount, total, total_taxable_amount, total_cgst, total_sgst, total_gst, delivery_notes FROM bills WHERE pharmacy_id = $1 ORDER BY bill_date DESC`,
          [pharmacyId]
        ),
        safeSelect(
          `SELECT bi.* FROM bill_items bi JOIN bills b ON b.id = bi.bill_id WHERE b.pharmacy_id = $1 ORDER BY bi.id ASC`,
          [pharmacyId]
        ),
        safeSelect(`SELECT * FROM purchase_invoices WHERE pharmacy_id = $1 ORDER BY invoice_date DESC`, [pharmacyId]),
        safeSelect(`SELECT * FROM distributor_returns WHERE pharmacy_id = $1 ORDER BY created_at DESC`, [pharmacyId]),
        safeSelect(`SELECT * FROM schedule_h1_register WHERE pharmacy_id = $1 ORDER BY supply_date DESC`, [pharmacyId]),
      ]);

      return res.status(200).json({
        success: true,
        data: {
          exportedAt: new Date().toISOString(),
          pharmacyId,
          pharmacy: pharmacyRows[0] || null,
          medicines,
          batches,
          suppliers,
          distributors,
          customers,
          bills,
          billItems,
          purchaseInvoices,
          distributorReturns,
          scheduleH1Register,
        },
      });
    } catch (error: any) {
      console.error('Error exporting store backup:', error);
      return res.status(500).json({ success: false, message: 'Failed to export store backup' });
    }
  }
}
