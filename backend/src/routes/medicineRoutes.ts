import { Router } from 'express';
import { MedicineController } from '../controllers/medicineController';
import { DistributorController } from '../controllers/distributorController';
import { authenticate } from '../middleware/auth';
import { requireActiveLicense } from '../middleware/requireActiveLicense';
import { requirePermission } from '../middleware/requirePermission';

const router = Router();

import multer from 'multer';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }
});

// AI Medicine Box OCR Text Scanner (Batch No, Exp Date, MRP, Pack Size)
router.post('/scan-box', authenticate, requireActiveLicense, upload.single('image'), MedicineController.scanBox);
router.post('/smart-autofill', authenticate, requirePermission('MEDICINES_VIEW'), MedicineController.smartAutofill);

router.get('/', authenticate, requirePermission('MEDICINES_VIEW'), MedicineController.getMedicines);
router.get('/lookup-barcode/:barcode', authenticate, MedicineController.lookupBarcode);
router.get('/substitutes', authenticate, MedicineController.getSubstitutes);
router.get('/near-expiry', authenticate, DistributorController.getExpiringMedicines);
router.get('/public-po/:token/pdf', MedicineController.downloadPublicPurchaseOrderPdf);
router.post('/purchase-orders', authenticate, requirePermission('MEDICINES_EDIT'), requireActiveLicense, MedicineController.createPurchaseOrder);
router.get('/shortage', authenticate, MedicineController.getShortageMedicines);
router.get('/dead-stock', authenticate, requirePermission('MEDICINES_VIEW'), MedicineController.getDeadStock);
router.post('/', authenticate, requirePermission('MEDICINES_CREATE'), requireActiveLicense, MedicineController.createMedicine);
router.post('/bulk-import', authenticate, requirePermission('MEDICINES_CREATE'), requireActiveLicense, MedicineController.bulkImport);
router.post('/generate-barcodes', authenticate, requirePermission('MEDICINES_EDIT'), requireActiveLicense, MedicineController.generateBarcodes);
router.patch('/assign-distributor', authenticate, requirePermission('MEDICINES_EDIT'), requireActiveLicense, MedicineController.assignDistributor);
router.patch('/:id/order', authenticate, requirePermission('MEDICINES_EDIT'), requireActiveLicense, MedicineController.placeOrder);
router.patch('/:id/receive', authenticate, requirePermission('MEDICINES_EDIT'), requireActiveLicense, MedicineController.receiveOrder);
router.put('/:id', authenticate, requirePermission('MEDICINES_EDIT'), requireActiveLicense, MedicineController.updateMedicine);
router.delete('/:id', authenticate, requirePermission('MEDICINES_DELETE'), requireActiveLicense, MedicineController.deleteMedicine);

export default router;
