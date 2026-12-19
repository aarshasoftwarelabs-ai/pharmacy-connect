import { Router } from 'express';
import { BillingController } from '../controllers/billingController';
import { authenticate } from '../middleware/auth';
import { requireActiveLicense } from '../middleware/requireActiveLicense';
import { requirePermission } from '../middleware/requirePermission';

const router = Router();

// Public token-verified PDF invoice endpoint for customer WhatsApp links
router.get('/public/:token/pdf', BillingController.downloadPublicBillPdf);

router.use(authenticate);

// Live Mobile-to-PC Wireless Scanner Sync (strictly authenticated & isolated per store)
router.post('/live-scan', requirePermission('BILLING_CREATE'), requireActiveLicense, BillingController.pushLiveScan);
router.get('/pending-scans/:pharmacyId', requirePermission('BILLING_VIEW'), BillingController.getPendingScans);
router.delete('/pending-scans/:pharmacyId/:scanId', requirePermission('BILLING_CREATE'), BillingController.acknowledgeScan);
router.delete('/pending-scans/:pharmacyId', requirePermission('BILLING_CREATE'), BillingController.clearPendingScans);

// Get billing queue for a pharmacy
router.get('/pharmacy/:pharmacyId/queue', requirePermission('BILLING_VIEW'), BillingController.getBillingQueue);

// Get all bills for a pharmacy
router.get('/pharmacy/:pharmacyId', requirePermission('BILLING_VIEW'), BillingController.getPharmacyBills);
router.get('/', requirePermission('BILLING_VIEW'), BillingController.getPharmacyBills);

// Get signed PDF share URL for WhatsApp invoice
router.get('/:billId/pdf-link', requirePermission('BILLING_VIEW'), BillingController.getBillPdfShareLink);

// Get a single bill by ID
router.get('/:billId', requirePermission('BILLING_VIEW'), BillingController.getBillById);

import multer from 'multer';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

// Create a new bill
router.post('/', requirePermission('BILLING_CREATE'), requireActiveLicense, BillingController.createBill);

// Scan Prescription AI
router.post('/scan-prescription', requirePermission('BILLING_CREATE'), requireActiveLicense, upload.single('prescriptionImage'), BillingController.scanPrescription);

// Update delivery assignment & cash collection
router.patch('/:billId/delivery', requirePermission('BILLING_CREATE'), BillingController.updateDelivery);

// Cancel/return bill and restore inventory stock
router.post('/:billId/cancel', requirePermission('BILLING_CREATE'), BillingController.cancelBill);

// Partial item-level return: restore returned qty to stock and recalculate bill selling/GST/profit
router.post('/:billId/return', requirePermission('BILLING_CREATE'), BillingController.partialReturnBill);

// Settle unpaid / udhar bill as PAID
router.patch('/:billId/mark-paid', requirePermission('BILLING_CREATE'), BillingController.markBillPaid);

// Resend automated bill invoice via WhatsApp/SMS gateway
router.post('/:billId/send-message', requirePermission('BILLING_CREATE'), requireActiveLicense, BillingController.resendBillMessage);

export default router;
