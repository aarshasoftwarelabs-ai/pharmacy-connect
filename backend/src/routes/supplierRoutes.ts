import { Router } from 'express';
import { SupplierController } from '../controllers/supplierController';
import { authenticate } from '../middleware/auth';
import { requireActiveLicense } from '../middleware/requireActiveLicense';
import { requirePermission } from '../middleware/requirePermission';

const router = Router();

router.use(authenticate);

router.get('/', requirePermission('SUPPLIERS_VIEW'), SupplierController.getSuppliers);
router.get('/:id', requirePermission('SUPPLIERS_VIEW'), SupplierController.getSupplierById);
router.post('/', requirePermission('SUPPLIERS_CREATE'), requireActiveLicense, SupplierController.createSupplier);
router.put('/:id', requirePermission('SUPPLIERS_EDIT'), requireActiveLicense, SupplierController.updateSupplier);
router.delete('/:id', requirePermission('SUPPLIERS_DEACTIVATE'), requireActiveLicense, SupplierController.deleteSupplier);

export default router;
