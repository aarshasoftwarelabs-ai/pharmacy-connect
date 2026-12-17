import { Request, Response, NextFunction } from 'express';
import { ReportService, ReportDateRange } from '../services/reportService';

const extractDateRange = (req: Request): ReportDateRange => {
  return {
    startDate: req.query.from as string | undefined,
    endDate: req.query.to as string | undefined,
  };
};

export class ReportController {
  
  static async getSalesReport(req: Request, res: Response, next: NextFunction) {
    try {
      const pharmacyId = (req as any).user!.pharmacyId;
      
      const params = extractDateRange(req);
      const data = await ReportService.getSalesReport(pharmacyId, params);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async getBillingReport(req: Request, res: Response, next: NextFunction) {
    try {
      const pharmacyId = (req as any).user!.pharmacyId;
      
      const params = {
        ...extractDateRange(req),
        search: req.query.search as string | undefined,
      };
      
      const data = await ReportService.getBillingReport(pharmacyId, params);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async getMedicineSalesReport(req: Request, res: Response, next: NextFunction) {
    try {
      const pharmacyId = (req as any).user!.pharmacyId;
      
      const params = {
        ...extractDateRange(req),
        search: req.query.search as string | undefined,
        sortBy: (req.query.sortBy as 'quantity' | 'sales') || 'quantity',
      };
      
      const data = await ReportService.getMedicineSalesReport(pharmacyId, params);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async getMedicineRequestReport(req: Request, res: Response, next: NextFunction) {
    try {
      const pharmacyId = (req as any).user!.pharmacyId;
      
      const params = extractDateRange(req);
      const data = await ReportService.getMedicineRequestReport(pharmacyId, params);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async getCustomerReport(req: Request, res: Response, next: NextFunction) {
    try {
      const pharmacyId = (req as any).user!.pharmacyId;
      
      const params = {
        ...extractDateRange(req),
        search: req.query.search as string | undefined,
      };
      
      const data = await ReportService.getCustomerReport(pharmacyId, params);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async getGstReport(req: Request, res: Response, next: NextFunction) {
    try {
      const pharmacyId = (req as any).user!.pharmacyId;
      
      const params = extractDateRange(req);
      const data = await ReportService.getGstReport(pharmacyId, params);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async getCaTaxFilingReport(req: Request, res: Response, next: NextFunction) {
    try {
      const pharmacyId = (req as any).user!.pharmacyId;
      const params = extractDateRange(req);
      const data = await ReportService.getCaTaxFilingReport(pharmacyId, params);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async getGstFilingHistory(req: Request, res: Response, next: NextFunction) {
    try {
      const pharmacyId = (req as any).user!.pharmacyId;
      const gstin = typeof req.query.gstin === 'string' ? req.query.gstin : undefined;
      const data = await ReportService.getGstFilingHistory(pharmacyId, gstin);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async importGstPortalJson(req: Request, res: Response, next: NextFunction) {
    try {
      const pharmacyId = (req as any).user!.pharmacyId;
      const { files, payload } = req.body;
      const inputs = Array.isArray(files) ? files : payload ? [payload] : Array.isArray(req.body) ? req.body : [req.body];
      const data = await ReportService.importGstPortalJson(pharmacyId, inputs);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async upsertGstFilingRecord(req: Request, res: Response, next: NextFunction) {
    try {
      const pharmacyId = (req as any).user!.pharmacyId;
      const data = await ReportService.upsertGstFilingRecord(pharmacyId, req.body);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async syncGstHistoryFromGsp(req: Request, res: Response, next: NextFunction) {
    try {
      const pharmacyId = (req as any).user!.pharmacyId;
      const gstin = typeof req.body?.gstin === 'string' ? req.body.gstin : undefined;
      const data = await ReportService.syncGstHistoryFromGsp(pharmacyId, gstin);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  static async getDeadStockReport(req: Request, res: Response, next: NextFunction) {
    try {
      const pharmacyId = (req as any).user!.pharmacyId || parseInt(req.params.pharmacyId);
      const minDays = req.query.minDays ? parseInt(req.query.minDays as string, 10) : 30;
      const data = await ReportService.getDeadStockReport(pharmacyId, minDays);
      res.json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }
}
