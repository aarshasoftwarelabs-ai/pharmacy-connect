import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from './auth';
import { PharmacyService } from '../services/pharmacyService';

/**
 * Blocks write/creation operations once a pharmacy's trial or paid subscription
 * passes its 7-day grace period (status === 'EXPIRED'), enforcing Read-Only Mode.
 */
export const requireActiveLicense = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = req.user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }

    if ((user.role || '').toUpperCase() === 'ADMIN') {
      return next();
    }

    const pharmacyId = Number(user.pharmacyId);
    if (!Number.isInteger(pharmacyId) || pharmacyId <= 0) {
      return next();
    }

    const summary = await PharmacyService.getSubscriptionSummary(pharmacyId);
    if (summary && !summary.canBill) {
      return res.status(403).json({
        success: false,
        code: 'LICENSE_EXPIRED',
        message:
          `Store #${pharmacyId} license has expired (Read-Only Mode). Share Store ID #${pharmacyId} with DavaSetu Admin to renew, then tap Refresh License Status.`,
      });
    }

    return next();
  } catch (error) {
    return next(error);
  }
};
