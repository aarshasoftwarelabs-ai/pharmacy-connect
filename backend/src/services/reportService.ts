import pool from '../config/database';

function createHttpError(message: string, statusCode = 400): Error {
  const err: any = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export interface ReportDateRange {
  startDate?: string;
  endDate?: string;
}

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const MONTH_NAMES_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function getFyFromMonthYear(month: number, year: number): string {
  const startYear = month >= 4 ? year : year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, '0');
  return `FY ${startYear}-${endShort}`;
}

function getLast3FinancialYears(istNow: Date) {
  const curYear = istNow.getUTCFullYear();
  const curMonth = istNow.getUTCMonth() + 1;
  const curFyStartYear = curMonth >= 4 ? curYear : curYear - 1;

  const fyList: Array<{ label: string; startYear: number; months: Array<{ month: number; year: number; returnPeriod: string; label: string }> }> = [];
  for (let offset = 0; offset < 3; offset++) {
    const startYear = curFyStartYear - offset;
    const endShort = String((startYear + 1) % 100).padStart(2, '0');
    const label = `FY ${startYear}-${endShort}`;
    const months: Array<{ month: number; year: number; returnPeriod: string; label: string }> = [];
    // Apr (4)..Dec (12) of startYear, then Jan (1)..Mar (3) of startYear + 1
    for (let i = 0; i < 12; i++) {
      const m = ((3 + i) % 12) + 1;
      const y = m >= 4 ? startYear : startYear + 1;
      const returnPeriod = `${String(m).padStart(2, '0')}${y}`;
      months.push({ month: m, year: y, returnPeriod, label: `${MONTH_NAMES_SHORT[m - 1]} ${y}` });
    }
    fyList.push({ label, startYear, months });
  }

  const windowStart = `${curFyStartYear - 2}-04-01`;
  const windowEnd = `${curFyStartYear + 1}-03-31`;
  return { curYear, curMonth, curFyStartYear, fyList, windowStart, windowEnd };
}

let gstHistoryTableReady: Promise<void> | null = null;
async function ensureGstHistoryTable() {
  if (!gstHistoryTableReady) {
    gstHistoryTableReady = pool
      .query(`
        CREATE TABLE IF NOT EXISTS gst_filing_history (
          id SERIAL PRIMARY KEY,
          pharmacy_id INTEGER NOT NULL REFERENCES pharmacies(id) ON DELETE CASCADE,
          gstin VARCHAR(20) NOT NULL,
          financial_year VARCHAR(16) NOT NULL,
          return_period VARCHAR(6) NOT NULL,
          period_month INTEGER NOT NULL,
          period_year INTEGER NOT NULL,
          gstr1_status VARCHAR(20) DEFAULT 'PENDING',
          gstr1_filed_date DATE,
          gstr1_arn VARCHAR(64),
          gstr1_taxable NUMERIC(14,2) DEFAULT 0,
          gstr1_tax NUMERIC(14,2) DEFAULT 0,
          gstr3b_status VARCHAR(20) DEFAULT 'PENDING',
          gstr3b_filed_date DATE,
          gstr3b_arn VARCHAR(64),
          gstr3b_outward_taxable NUMERIC(14,2) DEFAULT 0,
          gstr3b_outward_tax NUMERIC(14,2) DEFAULT 0,
          gstr3b_itc NUMERIC(14,2) DEFAULT 0,
          gstr3b_tax_paid NUMERIC(14,2) DEFAULT 0,
          source VARCHAR(40) DEFAULT 'PORTAL_MANUAL',
          notes TEXT,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(pharmacy_id, gstin, return_period)
        );
      `)
      .then(() => undefined)
      .catch(err => {
        gstHistoryTableReady = null;
        throw err;
      });
  }
  return gstHistoryTableReady;
}

function parsePortalDateToIso(raw?: any): string | null {
  if (!raw) return null;
  const clean = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  const dmy = clean.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  return null;
}

function parseGstPortalJsonObject(rawObj: any) {
  if (!rawObj || typeof rawObj !== 'object') {
    throw createHttpError('Invalid GST JSON payload', 400);
  }
  const gstin = String(rawObj.gstin || rawObj.GSTIN || '').trim().toUpperCase();
  if (!GSTIN_REGEX.test(gstin)) {
    throw createHttpError('GST JSON is missing a valid 15-character GSTIN', 400);
  }

  const rawPeriod = String(rawObj.ret_period || rawObj.fp || '').trim();
  if (!/^\d{6}$/.test(rawPeriod)) {
    throw createHttpError(`Invalid return period "${rawPeriod}" in GST JSON (expected MMYYYY e.g. 112026)`, 400);
  }
  const periodMonth = parseInt(rawPeriod.slice(0, 2), 10);
  const periodYear = parseInt(rawPeriod.slice(2, 6), 10);
  if (periodMonth < 1 || periodMonth > 12 || periodYear < 2017 || periodYear > 2099) {
    throw createHttpError(`Invalid return period "${rawPeriod}"`, 400);
  }
  const financialYear = getFyFromMonthYear(periodMonth, periodYear);
  const filedDate = parsePortalDateToIso(rawObj.fil_dt || rawObj.filedDate || rawObj.dof);
  const arn = rawObj.arn ? String(rawObj.arn).trim() : null;

  const isGstr3b = Boolean(rawObj.sup_details || rawObj.itc_elg || rawObj.tx_pmt);
  const isGstr1 = !isGstr3b && Boolean(rawObj.b2b || rawObj.b2cs || rawObj.b2cl || rawObj.hsn || rawObj.doc_issue || rawObj.fp);

  if (!isGstr3b && !isGstr1) {
    throw createHttpError('Unrecognized GST JSON format. Upload official GSTR-1 or GSTR-3B JSON from gst.gov.in.', 400);
  }

  if (isGstr3b) {
    const osup = rawObj.sup_details?.osup_det || {};
    const osupZero = rawObj.sup_details?.osup_zero || {};
    const osupNil = rawObj.sup_details?.osup_nil_exmp || {};
    const osupNonGst = rawObj.sup_details?.osup_nongst || {};
    const outwardTaxable =
      (Number(osup.txval) || 0) +
      (Number(osupZero.txval) || 0) +
      (Number(osupNil.txval) || 0) +
      (Number(osupNonGst.txval) || 0);
    const outwardTax =
      (Number(osup.iamt) || 0) +
      (Number(osup.camt) || 0) +
      (Number(osup.samt) || 0) +
      (Number(osup.csamt) || 0) +
      (Number(osupZero.iamt) || 0);

    const itcNet = rawObj.itc_elg?.itc_net || {};
    const itcAmount =
      (Number(itcNet.iamt) || 0) +
      (Number(itcNet.camt) || 0) +
      (Number(itcNet.samt) || 0) +
      (Number(itcNet.csamt) || 0);

    let taxPaid = 0;
    const cashList = Array.isArray(rawObj.tx_pmt?.pdcash) ? rawObj.tx_pmt.pdcash : [];
    for (const c of cashList) {
      taxPaid += (Number(c.ipd) || 0) + (Number(c.cpd) || 0) + (Number(c.spd) || 0) + (Number(c.cspd) || 0);
    }
    if (taxPaid === 0 && rawObj.tx_pmt?.tx_py && Array.isArray(rawObj.tx_pmt.tx_py)) {
      for (const row of rawObj.tx_pmt.tx_py) {
        taxPaid += (Number(row.igst?.tx) || 0) + (Number(row.cgst?.tx) || 0) + (Number(row.sgst?.tx) || 0);
      }
    }
    if (taxPaid === 0 && outwardTax > 0) {
      taxPaid = Math.max(0, Number((outwardTax - itcAmount).toFixed(2)));
    }

    return {
      formType: 'GSTR3B' as const,
      gstin,
      returnPeriod: rawPeriod,
      periodMonth,
      periodYear,
      financialYear,
      filedDate,
      arn,
      outwardTaxable: Number(outwardTaxable.toFixed(2)),
      outwardTax: Number(outwardTax.toFixed(2)),
      itcAmount: Number(itcAmount.toFixed(2)),
      taxPaid: Number(taxPaid.toFixed(2)),
    };
  }

  // GSTR-1 JSON parsing
  let taxable = 0;
  let tax = 0;
  if (Array.isArray(rawObj.b2b)) {
    for (const party of rawObj.b2b) {
      for (const inv of party.inv || []) {
        for (const it of inv.itms || []) {
          const d = it.itm_det || it;
          taxable += Number(d.txval) || 0;
          tax += (Number(d.iamt) || 0) + (Number(d.camt) || 0) + (Number(d.samt) || 0) + (Number(d.csamt) || 0);
        }
      }
    }
  }
  if (Array.isArray(rawObj.b2cs)) {
    for (const row of rawObj.b2cs) {
      taxable += Number(row.txval) || 0;
      tax += (Number(row.iamt) || 0) + (Number(row.camt) || 0) + (Number(row.samt) || 0) + (Number(row.csamt) || 0);
    }
  }
  if (Array.isArray(rawObj.b2cl)) {
    for (const st of rawObj.b2cl) {
      for (const inv of st.inv || []) {
        for (const it of inv.itms || []) {
          const d = it.itm_det || it;
          taxable += Number(d.txval) || 0;
          tax += (Number(d.iamt) || 0) + (Number(d.camt) || 0) + (Number(d.samt) || 0);
        }
      }
    }
  }

  return {
    formType: 'GSTR1' as const,
    gstin,
    returnPeriod: rawPeriod,
    periodMonth,
    periodYear,
    financialYear,
    filedDate,
    arn,
    outwardTaxable: Number(taxable.toFixed(2)),
    outwardTax: Number(tax.toFixed(2)),
    itcAmount: 0,
    taxPaid: 0,
  };
}

const buildDateFilter = (pharmacyId: number, dateColumn: string, params: ReportDateRange, values: any[], pharmacyColumn = 'pharmacy_id') => {
  let query = ` ${pharmacyColumn} = $1 `;
  values.push(pharmacyId);
  
  if (params.startDate) {
    query += ` AND ${dateColumn} >= $${values.length + 1} `;
    // Set to start of day in IST (UTC+5:30)
    values.push(`${params.startDate}T00:00:00+05:30`);
  }
  
  if (params.endDate) {
    query += ` AND ${dateColumn} <= $${values.length + 1} `;
    // Set to end of day in IST (UTC+5:30)
    values.push(`${params.endDate}T23:59:59.999+05:30`);
  }
  
  return query;
};

export class ReportService {
  /**
   * 1. SALES REPORT
   */
  static async getSalesReport(pharmacyId: number, params: ReportDateRange) {
    const values: any[] = [];
    const dateFilter = buildDateFilter(pharmacyId, 'bill_date', params, values);
    
    const query = `
      SELECT 
        COUNT(id) as "totalBills",
        COALESCE(SUM(total), 0) as "netSales",
        COALESCE(SUM(discount), 0) as "totalDiscount",
        COALESCE(SUM(subtotal), 0) as "totalSales",
        COALESCE(SUM(total_profit), 0) as "netProfit"
      FROM bills
      WHERE ${dateFilter} AND payment_status != 'CANCELLED'
    `;
    
    const result = await pool.query(query, values);
    const row = result.rows[0];
    const totalBills = parseInt(row.totalBills, 10);
    const netSales = parseFloat(row.netSales);
    const netProfit = parseFloat(row.netProfit);
    const averageBillValue = totalBills > 0 ? netSales / totalBills : 0;
    
    return {
      totalSales: parseFloat(row.totalSales),
      totalDiscount: parseFloat(row.totalDiscount),
      netSales,
      netProfit,
      totalBills,
      averageBillValue
    };
  }

  /**
   * 2. BILLING REPORT
   */
  static async getBillingReport(pharmacyId: number, params: ReportDateRange & { search?: string }) {
    const values: any[] = [];
    let filter = buildDateFilter(pharmacyId, 'bill_date', params, values);
    
    if (params.search) {
      filter += ` AND (bill_number ILIKE $${values.length + 1} OR customer_name ILIKE $${values.length + 1}) `;
      values.push(`%${params.search}%`);
    }
    
    const query = `
      SELECT id, bill_number as "billNumber", customer_name as "customerName", 
             bill_date as "billDate", subtotal, discount, total, payment_status as "paymentStatus",
             bill_type as "billType", total_profit as "totalProfit"
      FROM bills
      WHERE ${filter}
      ORDER BY bill_date DESC
    `;
    
    const result = await pool.query(query, values);
    return result.rows.map(row => ({
      ...row,
      subtotal: parseFloat(row.subtotal),
      discount: parseFloat(row.discount),
      total: parseFloat(row.total),
      totalProfit: parseFloat(row.totalProfit)
    }));
  }

  /**
   * 3. MEDICINE SALES REPORT
   */
  static async getMedicineSalesReport(pharmacyId: number, params: ReportDateRange & { search?: string, sortBy?: 'quantity' | 'sales' }) {
    const values: any[] = [];
    // Note: bill_items doesn't have pharmacy_id, so we join with bills
    let filter = `b.pharmacy_id = $1`;
    values.push(pharmacyId);
    
    if (params.startDate) {
      filter += ` AND b.bill_date >= $${values.length + 1} `;
      values.push(`${params.startDate}T00:00:00+05:30`);
    }
    if (params.endDate) {
      filter += ` AND b.bill_date <= $${values.length + 1} `;
      values.push(`${params.endDate}T23:59:59.999+05:30`);
    }
    
    if (params.search) {
      filter += ` AND bi.medicine_name ILIKE $${values.length + 1} `;
      values.push(`%${params.search}%`);
    }

    const orderBy = params.sortBy === 'sales' ? '"totalSales" DESC' : '"quantitySold" DESC';
    
    const query = `
      WITH sales AS (
        SELECT 
          bi.medicine_name as "medicineName",
          SUM(bi.quantity) as "quantitySold",
          SUM(bi.line_total) as "totalSales"
        FROM bill_items bi
        JOIN bills b ON bi.bill_id = b.id
        WHERE ${filter} AND b.payment_status != 'CANCELLED'
        GROUP BY bi.medicine_name
      )
      SELECT
        sales.*,
        m.id as "medicineId",
        COALESCE(pd.id, sup."distributorId") as "distributorId",
        COALESCE(ps.id, sup."supplierId") as "supplierId",
        COALESCE(pd.name, ps.supplier_name, sup."distributorName") as "distributorName",
        COALESCE(NULLIF(TRIM(pd.whatsapp_number), ''), NULLIF(TRIM(ps.mobile), ''), sup."distributorPhone") as "distributorPhone",
        sup."lastInvoiceNumber"
      FROM sales
      LEFT JOIN medicines m
        ON m.pharmacy_id = $1
       AND LOWER(TRIM(m.name)) = LOWER(TRIM(SPLIT_PART(sales."medicineName", ' (Loose', 1)))
      LEFT JOIN distributors pd ON pd.id = m.preferred_distributor_id
      LEFT JOIN suppliers ps ON ps.id = m.preferred_supplier_id
      LEFT JOIN LATERAL (
        SELECT
          s.id as "supplierId",
          d.id as "distributorId",
          s.supplier_name as "distributorName",
          COALESCE(NULLIF(TRIM(d.whatsapp_number), ''), NULLIF(TRIM(s.mobile), ''), NULLIF(TRIM(s.alternate_phone), '')) as "distributorPhone",
          p.invoice_number as "lastInvoiceNumber"
        FROM purchase_items pi
        JOIN purchase_invoices p ON pi.purchase_invoice_id = p.id
        JOIN suppliers s ON p.supplier_id = s.id
        LEFT JOIN medicine_batches pmb ON pi.batch_id = pmb.id
        LEFT JOIN medicines med ON med.id = COALESCE(pi.medicine_id, pmb.medicine_id)
        LEFT JOIN distributors d ON d.pharmacy_id = $1 AND LOWER(TRIM(d.name)) = LOWER(TRIM(s.supplier_name))
        WHERE p.pharmacy_id = $1
          AND (
            (m.id IS NOT NULL AND COALESCE(pi.medicine_id, pmb.medicine_id) = m.id)
            OR LOWER(TRIM(COALESCE(med.name, ''))) = LOWER(TRIM(SPLIT_PART(sales."medicineName", ' (Loose', 1)))
          )
        ORDER BY p.invoice_date DESC NULLS LAST, pi.id DESC
        LIMIT 1
      ) sup ON TRUE
      ORDER BY ${orderBy}
    `;
    
    const result = await pool.query(query, values);
    return result.rows.map(row => ({
      ...row,
      medicineId: row.medicineId ? Number(row.medicineId) : null,
      distributorId: row.distributorId ? Number(row.distributorId) : null,
      supplierId: row.supplierId ? Number(row.supplierId) : null,
      distributorName: row.distributorName || null,
      distributorPhone: row.distributorPhone || null,
      lastInvoiceNumber: row.lastInvoiceNumber || null,
      quantitySold: parseInt(row.quantitySold, 10),
      totalSales: parseFloat(row.totalSales)
    }));
  }

  /**
   * 4. MEDICINE REQUEST REPORT
   */
  static async getMedicineRequestReport(pharmacyId: number, params: ReportDateRange) {
    const values: any[] = [];
    const dateFilter = buildDateFilter(pharmacyId, 'created_at', params, values);
    
    const query = `
      SELECT 
        status,
        customer_confirmation as "customerConfirmation",
        COUNT(id) as count
      FROM medicine_requests
      WHERE ${dateFilter}
      GROUP BY status, customer_confirmation
    `;
    
    const result = await pool.query(query, values);
    
    const breakdown = {
      totalRequests: 0,
      waiting: 0,
      available: 0,
      canArrange: 0,
      notAvailable: 0,
      confirmed: 0,
      cancelled: 0
    };
    
    for (const row of result.rows) {
      const count = parseInt(row.count, 10);
      breakdown.totalRequests += count;
      
      if (row.customerConfirmation === 'CONFIRMED') {
        breakdown.confirmed += count;
      } else if (row.customerConfirmation === 'CANCELLED') {
        breakdown.cancelled += count;
      } else {
        if (row.status === 'WAITING') breakdown.waiting += count;
        if (row.status === 'AVAILABLE') breakdown.available += count;
        if (row.status === 'CAN_ARRANGE') breakdown.canArrange += count;
        if (row.status === 'NOT_AVAILABLE') breakdown.notAvailable += count;
      }
    }
    
    return breakdown;
  }

  /**
   * 5. CUSTOMER REPORT
   */
  static async getCustomerReport(pharmacyId: number, params: ReportDateRange & { search?: string }) {
    // Customers are generally users who have bills or medicine requests at this pharmacy.
    // For simplicity, we query the unique users from the bills table.
    // DavaSetu ties pharmacy usage through bills and medicine_requests.
    const values: any[] = [];
    const billDateFilter = buildDateFilter(pharmacyId, 'bill_date', params, values);
    
    // Instead of querying `users` directly since not all customers might be in `users` (walk-in customers),
    // we fetch customers based on billing records.
    let searchFilter = '';
    if (params.search) {
      searchFilter = ` AND customer_name ILIKE $${values.length + 1} `;
      values.push(`%${params.search}%`);
    }

    const query = `
      SELECT 
        customer_name as "customerName",
        customer_phone as "customerPhone",
        MIN(bill_date) as "firstVisit",
        MAX(bill_date) as "lastVisit",
        COUNT(id) as "totalBills",
        SUM(total) as "totalSpent"
      FROM bills
      WHERE ${billDateFilter} ${searchFilter} AND payment_status != 'CANCELLED'
      GROUP BY customer_name, customer_phone
      ORDER BY "totalSpent" DESC
    `;
    
    const result = await pool.query(query, values);
    
    // Basic aggregation
    const totalCustomers = result.rows.length;
    // Defining "new" as first visit being within the date range (approximate depending on range)
    let newCustomers = 0;
    let returningCustomers = 0;
    
    const startDateStr = params.startDate ? new Date(params.startDate).getTime() : 0;

    const customers = result.rows.map(row => {
      const isNew = startDateStr && new Date(row.firstVisit).getTime() >= startDateStr;
      if (isNew) newCustomers++; else returningCustomers++;
      
      return {
        ...row,
        totalBills: parseInt(row.totalBills, 10),
        totalSpent: parseFloat(row.totalSpent)
      };
    });
    
    return {
      summary: {
        totalCustomers,
        newCustomers,
        returningCustomers
      },
      customers
    };
  }

  /**
   * 7. GST REPORT
   */
  static async getGstReport(pharmacyId: number, params: ReportDateRange) {
    const values: any[] = [];
    const filter = buildDateFilter(pharmacyId, 'b.bill_date', params, values, 'b.pharmacy_id');
    
    const query = `
      SELECT 
        bi.gst_rate as "gstRate",
        SUM(bi.taxable_amount) as "taxableAmount",
        SUM(bi.cgst) as "cgst",
        SUM(bi.sgst) as "sgst",
        SUM(bi.igst) as "igst",
        SUM(bi.cgst + bi.sgst + bi.igst) as "totalGst",
        SUM(bi.line_total) as "totalAmount"
      FROM bill_items bi
      JOIN bills b ON bi.bill_id = b.id
      WHERE ${filter} AND b.payment_status != 'CANCELLED'
      GROUP BY bi.gst_rate
      ORDER BY bi.gst_rate ASC
    `;
    
    const result = await pool.query(query, values);
    
    return result.rows.map(row => ({
      gstRate: parseFloat(row.gstRate) || 0,
      taxableAmount: parseFloat(row.taxableAmount) || 0,
      cgst: parseFloat(row.cgst) || 0,
      sgst: parseFloat(row.sgst) || 0,
      igst: parseFloat(row.igst) || 0,
      totalGst: parseFloat(row.totalGst) || 0,
      totalAmount: parseFloat(row.totalAmount) || 0
    }));
  }

  /**
   * 8. CA / TAX FILING REPORT (GSTR-1, GSTR-2 & GSTR-3B)
   */
  static async getCaTaxFilingReport(pharmacyId: number, params: ReportDateRange) {
    // 1. Pharmacy Profile
    const pharmacyRes = await pool.query(
      `SELECT id, name, gstin, state, address, phone FROM pharmacies WHERE id = $1`,
      [pharmacyId]
    );
    const pharmacy = pharmacyRes.rows[0];

    // Mandatory GSTIN check: without a valid GST number, NO reports can be generated
    if (!pharmacy || !pharmacy.gstin || !pharmacy.gstin.trim()) {
      return {
        hasGstin: false,
        message: 'GST Identification Number (GSTIN) is required to generate GST tax filing reports.',
        pharmacy: {
          id: pharmacy?.id || pharmacyId,
          name: pharmacy?.name || 'Pharmacy',
          gstin: null,
          state: pharmacy?.state || '',
          address: pharmacy?.address || '',
          phone: pharmacy?.phone || ''
        }
      };
    }

    // Date filters for sales/bills
    const billValues: any[] = [];
    const billFilter = buildDateFilter(pharmacyId, 'b.bill_date', params, billValues, 'b.pharmacy_id');

    // 2. B2B Sales (Wholesale bills if any exist; retail stores use B2CS below) - GSTR-1
    const b2bQuery = `
      SELECT 
        b.id,
        b.bill_number as "invoiceNumber",
        b.bill_date as "invoiceDate",
        b.customer_name as "receiverName",
        '' as "receiverGstin",
        b.customer_name as "tradeName",
        COALESCE(b.total_taxable_amount, b.subtotal) as "taxableValue",
        COALESCE(b.total_cgst, 0) as "cgst",
        COALESCE(b.total_sgst, 0) as "sgst",
        COALESCE(b.total_igst, 0) as "igst",
        b.total as "invoiceValue",
        b.payment_status as "paymentStatus"
      FROM bills b
      WHERE ${billFilter} 
        AND b.payment_status != 'CANCELLED'
        AND b.bill_type = 'WHOLESALE'
      ORDER BY b.bill_date DESC
    `;
    const b2bRes = await pool.query(b2bQuery, billValues);

    // 3. B2CS (Retail Consumer Sales grouped by GST rate) - GSTR-1
    const b2csQuery = `
      SELECT 
        bi.gst_rate as "rate",
        COALESCE(SUM(bi.taxable_amount), 0) as "taxableValue",
        COALESCE(SUM(bi.cgst), 0) as "cgst",
        COALESCE(SUM(bi.sgst), 0) as "sgst",
        COALESCE(SUM(bi.igst), 0) as "igst",
        COALESCE(SUM(bi.line_total), 0) as "totalValue"
      FROM bill_items bi
      JOIN bills b ON bi.bill_id = b.id
      WHERE ${billFilter}
        AND b.payment_status != 'CANCELLED'
        AND (b.bill_type != 'WHOLESALE' OR b.bill_type IS NULL)
      GROUP BY bi.gst_rate
      ORDER BY bi.gst_rate ASC
    `;
    const b2csRes = await pool.query(b2csQuery, billValues);

    // 4. HSN Summary (Outward medicine supplies grouped by HSN code and GST rate) - GSTR-1
    const hsnQuery = `
      SELECT 
        COALESCE(NULLIF(bi.hsn_code, ''), '3004') as "hsnCode",
        MIN(bi.medicine_name) as "description",
        'NOS' as "uqc",
        SUM(bi.quantity) as "totalQuantity",
        SUM(bi.line_total) as "totalValue",
        SUM(bi.taxable_amount) as "taxableValue",
        bi.gst_rate as "rate",
        SUM(bi.cgst) as "cgst",
        SUM(bi.sgst) as "sgst",
        SUM(bi.igst) as "igst"
      FROM bill_items bi
      JOIN bills b ON bi.bill_id = b.id
      WHERE ${billFilter} AND b.payment_status != 'CANCELLED'
      GROUP BY COALESCE(NULLIF(bi.hsn_code, ''), '3004'), bi.gst_rate
      ORDER BY bi.gst_rate ASC
    `;
    const hsnRes = await pool.query(hsnQuery, billValues);

    // 5. Document Issued Summary - GSTR-1
    const docQuery = `
      SELECT 
        MIN(bill_number) as "fromSerial",
        MAX(bill_number) as "toSerial",
        COUNT(id) as "totalCount",
        COUNT(CASE WHEN payment_status = 'CANCELLED' THEN 1 END) as "cancelledCount"
      FROM bills b
      WHERE ${billFilter}
    `;
    const docRes = await pool.query(docQuery, billValues);

    // 6. Overall Outward Taxable Supplies (GSTR-3B Table 3.1)
    const outwardQuery = `
      SELECT 
        COALESCE(SUM(taxable_amount), 0) as "taxableAmount",
        COALESCE(SUM(cgst), 0) as "cgst",
        COALESCE(SUM(sgst), 0) as "sgst",
        COALESCE(SUM(igst), 0) as "igst",
        COALESCE(SUM(cgst + sgst + igst), 0) as "totalTax",
        COALESCE(SUM(line_total), 0) as "totalAmount"
      FROM bill_items bi
      JOIN bills b ON bi.bill_id = b.id
      WHERE ${billFilter} AND b.payment_status != 'CANCELLED'
    `;
    const outwardRes = await pool.query(outwardQuery, billValues);

    // 7. Inward Purchases Filters (GSTR-2 & GSTR-3B Table 4)
    const purchaseValues: any[] = [];
    let purchaseFilter = ` p.pharmacy_id = $1 `;
    purchaseValues.push(pharmacyId);
    if (params.startDate) {
      purchaseFilter += ` AND (p.invoice_date >= $${purchaseValues.length + 1} OR (p.invoice_date IS NULL AND p.created_at >= $${purchaseValues.length + 1})) `;
      purchaseValues.push(params.startDate);
    }
    if (params.endDate) {
      purchaseFilter += ` AND (p.invoice_date <= $${purchaseValues.length + 1} OR (p.invoice_date IS NULL AND p.created_at <= $${purchaseValues.length + 1})) `;
      purchaseValues.push(params.endDate);
    }

    // GSTR-2 Section 1: Inward B2B Invoices (Purchases from Distributors)
    const gstr2B2bQuery = `
      SELECT 
        p.id,
        p.invoice_number as "invoiceNumber",
        p.invoice_date as "invoiceDate",
        COALESCE(s.supplier_name, 'Direct Distributor') as "supplierName",
        COALESCE(s.gstin, '') as "supplierGstin",
        COALESCE(s.city, '') as "supplierCity",
        COALESCE(s.state, 'Gujarat') as "supplierState",
        COALESCE(p.taxable_amount, 0) as "taxableValue",
        COALESCE(p.cgst_amount, 0) as "cgst",
        COALESCE(p.sgst_amount, 0) as "sgst",
        COALESCE(p.igst_amount, 0) as "igst",
        COALESCE(p.total_tax, 0) as "totalTax",
        COALESCE(p.grand_total, 0) as "invoiceValue",
        'N' as "reverseCharge",
        'Inputs' as "itcEligibility"
      FROM purchase_invoices p
      LEFT JOIN suppliers s ON p.supplier_id = s.id
      WHERE ${purchaseFilter} AND p.payment_status != 'CANCELLED'
      ORDER BY p.invoice_date DESC, p.created_at DESC
    `;
    const gstr2B2bRes = await pool.query(gstr2B2bQuery, purchaseValues);

    // GSTR-2 Section 2: Inward Supplies Grouped by Tax Slab
    const gstr2RateWiseQuery = `
      SELECT 
        COALESCE(pi.gst_rate, 0) as "rate",
        COALESCE(SUM(pi.taxable_amount), 0) as "taxableValue",
        COALESCE(SUM(pi.cgst_amount), 0) as "cgst",
        COALESCE(SUM(pi.sgst_amount), 0) as "sgst",
        COALESCE(SUM(pi.igst_amount), 0) as "igst",
        COALESCE(SUM(pi.cgst_amount + pi.sgst_amount + pi.igst_amount), 0) as "totalTax",
        COALESCE(SUM(pi.total_amount), 0) as "totalValue"
      FROM purchase_items pi
      JOIN purchase_invoices p ON pi.purchase_invoice_id = p.id
      WHERE ${purchaseFilter} AND p.payment_status != 'CANCELLED'
      GROUP BY pi.gst_rate
      ORDER BY pi.gst_rate ASC
    `;
    const gstr2RateWiseRes = await pool.query(gstr2RateWiseQuery, purchaseValues);

    // GSTR-2 Section 3: HSN-wise Inward Supplies (Purchased Medicines)
    const gstr2HsnQuery = `
      SELECT 
        COALESCE(NULLIF(m.hsn_code, ''), '3004') as "hsnCode",
        COALESCE(MIN(m.name), 'Medicine Supplies') as "description",
        'NOS' as "uqc",
        COALESCE(SUM(pi.quantity + pi.free_quantity), 0) as "totalQuantity",
        COALESCE(SUM(pi.total_amount), 0) as "totalValue",
        COALESCE(SUM(pi.taxable_amount), 0) as "taxableValue",
        COALESCE(pi.gst_rate, 0) as "rate",
        COALESCE(SUM(pi.cgst_amount), 0) as "cgst",
        COALESCE(SUM(pi.sgst_amount), 0) as "sgst",
        COALESCE(SUM(pi.igst_amount), 0) as "igst"
      FROM purchase_items pi
      JOIN purchase_invoices p ON pi.purchase_invoice_id = p.id
      LEFT JOIN medicines m ON pi.medicine_id = m.id
      WHERE ${purchaseFilter} AND p.payment_status != 'CANCELLED'
      GROUP BY COALESCE(NULLIF(m.hsn_code, ''), '3004'), pi.gst_rate
      ORDER BY pi.gst_rate ASC
    `;
    const gstr2HsnRes = await pool.query(gstr2HsnQuery, purchaseValues);

    // GSTR-2 Section 4: Supplier / Distributor ITC Summary
    const gstr2SupplierQuery = `
      SELECT 
        COALESCE(s.supplier_name, 'Direct Distributor') as "supplierName",
        COALESCE(s.gstin, '') as "supplierGstin",
        COALESCE(s.city, '') as "supplierCity",
        COUNT(p.id) as "totalInvoices",
        COALESCE(SUM(p.taxable_amount), 0) as "taxableValue",
        COALESCE(SUM(p.cgst_amount), 0) as "cgst",
        COALESCE(SUM(p.sgst_amount), 0) as "sgst",
        COALESCE(SUM(p.igst_amount), 0) as "igst",
        COALESCE(SUM(p.total_tax), 0) as "totalItc",
        COALESCE(SUM(p.grand_total), 0) as "totalPurchases"
      FROM purchase_invoices p
      LEFT JOIN suppliers s ON p.supplier_id = s.id
      WHERE ${purchaseFilter} AND p.payment_status != 'CANCELLED'
      GROUP BY s.supplier_name, s.gstin, s.city
      ORDER BY "totalPurchases" DESC
    `;
    const gstr2SupplierRes = await pool.query(gstr2SupplierQuery, purchaseValues);

    // Overall Eligible Input Tax Credit (ITC) from Purchases (GSTR-3B Table 4)
    const purchaseQuery = `
      SELECT 
        COALESCE(SUM(p.taxable_amount), 0) as "taxableAmount",
        COALESCE(SUM(p.cgst_amount), 0) as "cgst",
        COALESCE(SUM(p.sgst_amount), 0) as "sgst",
        COALESCE(SUM(p.igst_amount), 0) as "igst",
        COALESCE(SUM(p.total_tax), 0) as "totalTax",
        COALESCE(SUM(p.grand_total), 0) as "totalPurchases",
        COUNT(p.id) as "totalInvoices"
      FROM purchase_invoices p
      WHERE ${purchaseFilter} AND p.payment_status != 'CANCELLED'
    `;
    const purchaseRes = await pool.query(purchaseQuery, purchaseValues);

    const outward = {
      taxableAmount: parseFloat(outwardRes.rows[0]?.taxableAmount || 0),
      cgst: parseFloat(outwardRes.rows[0]?.cgst || 0),
      sgst: parseFloat(outwardRes.rows[0]?.sgst || 0),
      igst: parseFloat(outwardRes.rows[0]?.igst || 0),
      totalTax: parseFloat(outwardRes.rows[0]?.totalTax || 0),
      totalAmount: parseFloat(outwardRes.rows[0]?.totalAmount || 0),
    };

    const itc = {
      taxableAmount: parseFloat(purchaseRes.rows[0]?.taxableAmount || 0),
      cgst: parseFloat(purchaseRes.rows[0]?.cgst || 0),
      sgst: parseFloat(purchaseRes.rows[0]?.sgst || 0),
      igst: parseFloat(purchaseRes.rows[0]?.igst || 0),
      totalTax: parseFloat(purchaseRes.rows[0]?.totalTax || 0),
      totalPurchases: parseFloat(purchaseRes.rows[0]?.totalPurchases || 0),
      totalInvoices: parseInt(purchaseRes.rows[0]?.totalInvoices || 0, 10),
    };

    const netCgst = Math.max(0, Number((outward.cgst - itc.cgst).toFixed(2)));
    const netSgst = Math.max(0, Number((outward.sgst - itc.sgst).toFixed(2)));
    const netIgst = Math.max(0, Number((outward.igst - itc.igst).toFixed(2)));
    const netTaxPayable = {
      cgst: netCgst,
      sgst: netSgst,
      igst: netIgst,
      totalTax: Number((netCgst + netSgst + netIgst).toFixed(2)),
    };

    return {
      hasGstin: true,
      pharmacy: {
        id: pharmacy.id,
        name: pharmacy.name,
        gstin: pharmacy.gstin,
        state: pharmacy.state || 'Gujarat',
      },
      gstr1: {
        b2b: b2bRes.rows.map(r => ({
          invoiceNumber: r.invoiceNumber,
          invoiceDate: r.invoiceDate,
          receiverName: r.receiverName,
          receiverGstin: r.receiverGstin,
          tradeName: r.tradeName,
          taxableValue: parseFloat(r.taxableValue || 0),
          cgst: parseFloat(r.cgst || 0),
          sgst: parseFloat(r.sgst || 0),
          igst: parseFloat(r.igst || 0),
          invoiceValue: parseFloat(r.invoiceValue || 0),
        })),
        b2cs: b2csRes.rows.map(r => ({
          rate: parseFloat(r.rate || 0),
          taxableValue: parseFloat(r.taxableValue || 0),
          cgst: parseFloat(r.cgst || 0),
          sgst: parseFloat(r.sgst || 0),
          igst: parseFloat(r.igst || 0),
          totalValue: parseFloat(r.totalValue || 0),
        })),
        hsnSummary: hsnRes.rows.map(r => ({
          hsnCode: r.hsnCode,
          description: r.description,
          uqc: r.uqc,
          totalQuantity: parseInt(r.totalQuantity || 0, 10),
          totalValue: parseFloat(r.totalValue || 0),
          taxableValue: parseFloat(r.taxableValue || 0),
          rate: parseFloat(r.rate || 0),
          cgst: parseFloat(r.cgst || 0),
          sgst: parseFloat(r.sgst || 0),
          igst: parseFloat(r.igst || 0),
        })),
        docSummary: {
          fromSerial: docRes.rows[0]?.fromSerial || 'N/A',
          toSerial: docRes.rows[0]?.toSerial || 'N/A',
          totalCount: parseInt(docRes.rows[0]?.totalCount || 0, 10),
          cancelledCount: parseInt(docRes.rows[0]?.cancelledCount || 0, 10),
        },
      },
      gstr2: {
        b2b: gstr2B2bRes.rows.map(r => ({
          id: r.id,
          invoiceNumber: r.invoiceNumber,
          invoiceDate: r.invoiceDate,
          supplierName: r.supplierName,
          supplierGstin: r.supplierGstin,
          supplierCity: r.supplierCity,
          supplierState: r.supplierState,
          taxableValue: parseFloat(r.taxableValue || 0),
          cgst: parseFloat(r.cgst || 0),
          sgst: parseFloat(r.sgst || 0),
          igst: parseFloat(r.igst || 0),
          totalTax: parseFloat(r.totalTax || 0),
          invoiceValue: parseFloat(r.invoiceValue || 0),
          reverseCharge: r.reverseCharge,
          itcEligibility: r.itcEligibility,
        })),
        rateWise: gstr2RateWiseRes.rows.map(r => ({
          rate: parseFloat(r.rate || 0),
          taxableValue: parseFloat(r.taxableValue || 0),
          cgst: parseFloat(r.cgst || 0),
          sgst: parseFloat(r.sgst || 0),
          igst: parseFloat(r.igst || 0),
          totalTax: parseFloat(r.totalTax || 0),
          totalValue: parseFloat(r.totalValue || 0),
        })),
        hsnSummary: gstr2HsnRes.rows.map(r => ({
          hsnCode: r.hsnCode,
          description: r.description,
          uqc: r.uqc,
          totalQuantity: parseInt(r.totalQuantity || 0, 10),
          totalValue: parseFloat(r.totalValue || 0),
          taxableValue: parseFloat(r.taxableValue || 0),
          rate: parseFloat(r.rate || 0),
          cgst: parseFloat(r.cgst || 0),
          sgst: parseFloat(r.sgst || 0),
          igst: parseFloat(r.igst || 0),
        })),
        supplierSummary: gstr2SupplierRes.rows.map(r => ({
          supplierName: r.supplierName,
          supplierGstin: r.supplierGstin,
          supplierCity: r.supplierCity,
          totalInvoices: parseInt(r.totalInvoices || 0, 10),
          taxableValue: parseFloat(r.taxableValue || 0),
          cgst: parseFloat(r.cgst || 0),
          sgst: parseFloat(r.sgst || 0),
          igst: parseFloat(r.igst || 0),
          totalItc: parseFloat(r.totalItc || 0),
          totalPurchases: parseFloat(r.totalPurchases || 0),
        })),
        summary: {
          totalInvoices: itc.totalInvoices,
          taxableAmount: itc.taxableAmount,
          cgst: itc.cgst,
          sgst: itc.sgst,
          igst: itc.igst,
          totalTax: itc.totalTax,
          totalPurchases: itc.totalPurchases,
          eligibleItc: itc.totalTax
        }
      },
      gstr3b: {
        outwardSupplies: outward,
        eligibleItc: itc,
        netTaxPayable,
      },
    };
  }

  /**
   * 8. DEAD STOCK & SLOW MOVING INVENTORY REPORT
   */
  static async getDeadStockReport(pharmacyId: number, minDays = 30) {
    const query = `
      SELECT 
        m.id,
        m.name,
        m.generic_name as "genericName",
        m.category,
        m.strength,
        m.sku,
        m.barcode,
        m.current_stock as "currentStock",
        m.selling_price as "sellingPrice",
        COALESCE(m.mrp, m.selling_price * 1.15) as "mrp",
        COALESCE(
          (SELECT purchase_price FROM medicine_batches WHERE medicine_id = m.id AND purchase_price > 0 ORDER BY id DESC LIMIT 1),
          m.selling_price * 0.75
        ) as "purchasePrice",
        COALESCE(
          (SELECT MIN(expiry_date) FROM medicine_batches WHERE medicine_id = m.id AND available_quantity > 0),
          m.expiry_date
        ) as "nearestExpiry",
        (SELECT id FROM medicine_batches WHERE medicine_id = m.id AND available_quantity > 0 ORDER BY expiry_date ASC NULLS LAST, id ASC LIMIT 1) as "nearestBatchId",
        (SELECT batch_number FROM medicine_batches WHERE medicine_id = m.id AND available_quantity > 0 ORDER BY expiry_date ASC NULLS LAST, id ASC LIMIT 1) as "nearestBatchNumber",
        COALESCE(ps.id, sup."supplierId") as "supplierId",
        COALESCE(pd.id, sup."distributorId") as "distributorId",
        COALESCE(pd.name, ps.supplier_name, sup."distributorName") as "distributorName",
        COALESCE(NULLIF(TRIM(pd.whatsapp_number), ''), NULLIF(TRIM(ps.mobile), ''), sup."distributorPhone") as "distributorPhone",
        sup."lastInvoiceNumber",
        sup."lastPurchaseDate",
        m.created_at as "createdAt",
        (
          SELECT MAX(b.created_at) 
          FROM bill_items bi 
          JOIN bills b ON bi.bill_id = b.id 
          WHERE LOWER(TRIM(SPLIT_PART(bi.medicine_name, ' (Loose', 1))) = LOWER(TRIM(m.name))
            AND b.pharmacy_id = m.pharmacy_id AND b.payment_status != 'CANCELLED'
        ) as "lastSoldAt",
        (
          SELECT COALESCE(SUM(bi.quantity), 0)
          FROM bill_items bi 
          JOIN bills b ON bi.bill_id = b.id 
          WHERE LOWER(TRIM(SPLIT_PART(bi.medicine_name, ' (Loose', 1))) = LOWER(TRIM(m.name))
            AND b.pharmacy_id = m.pharmacy_id 
            AND b.created_at >= CURRENT_DATE - INTERVAL '90 days'
            AND b.payment_status != 'CANCELLED'
        ) as "soldLast90Days"
      FROM medicines m
      LEFT JOIN distributors pd ON pd.id = m.preferred_distributor_id
      LEFT JOIN suppliers ps ON ps.id = m.preferred_supplier_id
      LEFT JOIN LATERAL (
        SELECT
          s.id as "supplierId",
          d.id as "distributorId",
          s.supplier_name as "distributorName",
          COALESCE(NULLIF(TRIM(d.whatsapp_number), ''), NULLIF(TRIM(s.mobile), ''), NULLIF(TRIM(s.alternate_phone), '')) as "distributorPhone",
          p.invoice_number as "lastInvoiceNumber",
          p.invoice_date as "lastPurchaseDate"
        FROM purchase_items pi
        JOIN purchase_invoices p ON pi.purchase_invoice_id = p.id
        JOIN suppliers s ON p.supplier_id = s.id
        LEFT JOIN medicines med ON pi.medicine_id = med.id
        LEFT JOIN distributors d ON d.pharmacy_id = $1 AND LOWER(TRIM(d.name)) = LOWER(TRIM(s.supplier_name))
        WHERE p.pharmacy_id = $1
          AND (
            pi.medicine_id = m.id
            OR LOWER(TRIM(COALESCE(med.name, ''))) = LOWER(TRIM(m.name))
            OR EXISTS (
              SELECT 1 FROM medicine_batches mb2
              WHERE mb2.medicine_id = m.id
                AND mb2.pharmacy_id = $1
                AND UPPER(TRIM(COALESCE(mb2.batch_number, ''))) = UPPER(TRIM(COALESCE(pi.batch_number, '')))
            )
          )
        ORDER BY
          CASE WHEN pi.medicine_id = m.id THEN 0 ELSE 1 END ASC,
          p.invoice_date DESC NULLS LAST,
          pi.id DESC
        LIMIT 1
      ) sup ON TRUE
      WHERE m.pharmacy_id = $1 
        AND m.current_stock > 0
      ORDER BY m.current_stock DESC;
    `;

    const result = await pool.query(query, [pharmacyId]);
    const now = Date.now();

    const items = result.rows.map(row => {
      const currentStock = parseInt(row.currentStock, 10) || 0;
      const purchasePrice = parseFloat(row.purchasePrice) || 0;
      const sellingPrice = parseFloat(row.sellingPrice) || 0;
      const mrp = parseFloat(row.mrp) || 0;
      const soldLast90 = parseInt(row.soldLast90Days, 10) || 0;

      let lastActiveDate = row.lastSoldAt ? new Date(row.lastSoldAt) : new Date(row.createdAt);
      let daysInactive = Math.max(0, Math.floor((now - lastActiveDate.getTime()) / (1000 * 60 * 60 * 24)));
      const neverSold = !row.lastSoldAt;

      let daysToExpiry = 999;
      let isNearExpiry = false;
      let isExpired = false;
      if (row.nearestExpiry) {
        const expDate = new Date(row.nearestExpiry);
        daysToExpiry = Math.ceil((expDate.getTime() - now) / (1000 * 60 * 60 * 24));
        isNearExpiry = daysToExpiry <= 180 && daysToExpiry > 0;
        isExpired = daysToExpiry <= 0;
      }

      const blockedCapital = currentStock * purchasePrice;
      const retailValue = currentStock * sellingPrice;

      let severity: 'CRITICAL' | 'WARNING' | 'MODERATE' = 'MODERATE';
      if (daysInactive >= 90 || isNearExpiry || isExpired) {
        severity = 'CRITICAL';
      } else if (daysInactive >= 60) {
        severity = 'WARNING';
      }

      return {
        id: row.id,
        name: row.name,
        genericName: row.genericName,
        category: row.category,
        strength: row.strength,
        barcode: row.barcode,
        currentStock,
        purchasePrice,
        sellingPrice,
        mrp,
        blockedCapital,
        retailValue,
        lastSoldAt: row.lastSoldAt,
        createdAt: row.createdAt,
        daysInactive,
        neverSold,
        soldLast90,
        nearestExpiry: row.nearestExpiry,
        daysToExpiry,
        isNearExpiry,
        isExpired,
        severity,
        supplierId: row.supplierId ? Number(row.supplierId) : null,
        distributorId: row.distributorId ? Number(row.distributorId) : null,
        distributorName: row.distributorName || null,
        distributorPhone: row.distributorPhone || null,
        lastInvoiceNumber: row.lastInvoiceNumber || null,
        lastPurchaseDate: row.lastPurchaseDate || null,
        nearestBatchId: row.nearestBatchId ? Number(row.nearestBatchId) : null,
        nearestBatchNumber: row.nearestBatchNumber || null
      };
    }).filter(item => item.daysInactive >= minDays || item.isNearExpiry || item.isExpired);

    const totalBlockedCapital = items.reduce((sum, it) => sum + it.blockedCapital, 0);
    const totalRetailValue = items.reduce((sum, it) => sum + it.retailValue, 0);
    const totalDeadItems = items.length;
    const criticalItemsCount = items.filter(it => it.severity === 'CRITICAL').length;
    const nearExpiryItemsCount = items.filter(it => it.isNearExpiry || it.isExpired).length;
    const nearExpiryBlockedCapital = items.filter(it => it.isNearExpiry || it.isExpired).reduce((sum, it) => sum + it.blockedCapital, 0);

    return {
      summary: {
        totalDeadItems,
        totalBlockedCapital,
        totalRetailValue,
        criticalItemsCount,
        nearExpiryItemsCount,
        nearExpiryBlockedCapital
      },
      items
    };
  }

  /**
   * 9. 3-YEAR GST FILING COMPLIANCE & TAX HISTORY (100% REAL DATA ONLY)
   */
  static async getGstFilingHistory(pharmacyId: number, overrideGstin?: string) {
    await ensureGstHistoryTable();

    const pharmacyRes = await pool.query(
      `SELECT id, name, gstin, state, gst_registered, created_at FROM pharmacies WHERE id = $1`,
      [pharmacyId]
    );
    const pharmacy = pharmacyRes.rows[0];
    const resolvedGstin = (overrideGstin || pharmacy?.gstin || '').trim().toUpperCase();
    const hasGstin = GSTIN_REGEX.test(resolvedGstin);

    const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    const { curYear, curMonth, fyList, windowStart, windowEnd } = getLast3FinancialYears(istNow);
    const liveGspConfigured = Boolean(
      process.env.GSTIN_VERIFY_API_KEY?.trim() && process.env.GSTIN_VERIFY_API_URL?.trim()
    );

    if (!pharmacy || !hasGstin) {
      return {
        hasGstin: false,
        liveGspConfigured,
        pharmacy: {
          id: pharmacy?.id || pharmacyId,
          name: pharmacy?.name || 'Pharmacy',
          gstin: pharmacy?.gstin || null,
          state: pharmacy?.state || 'Gujarat',
        },
        financialYears: fyList.map(fy => ({ label: fy.label, startYear: fy.startYear })),
        months: [],
        summary: {
          monthsTracked: 36,
          gstr1FiledCount: 0,
          gstr3bFiledCount: 0,
          monthsWithPosActivity: 0,
          totalOutwardTaxable3Y: 0,
          totalOutwardTax3Y: 0,
          totalItc3Y: 0,
          totalTaxPaid3Y: 0,
        },
      };
    }

    // Aggregate real POS sales (bills) across 3 financial years by IST month
    const billsMonthlyRes = await pool.query(
      `SELECT
         EXTRACT(YEAR FROM (bill_date AT TIME ZONE 'Asia/Kolkata'))::int AS y,
         EXTRACT(MONTH FROM (bill_date AT TIME ZONE 'Asia/Kolkata'))::int AS m,
         COUNT(*)::int AS bills_count,
         COALESCE(SUM(COALESCE(total_taxable_amount, subtotal)), 0) AS outward_taxable,
         COALESCE(SUM(COALESCE(total_cgst, 0) + COALESCE(total_sgst, 0) + COALESCE(total_igst, 0)), 0) AS outward_tax
       FROM bills
       WHERE pharmacy_id = $1
         AND payment_status != 'CANCELLED'
         AND bill_date >= $2::timestamptz
         AND bill_date <= $3::timestamptz
       GROUP BY y, m`,
      [pharmacyId, `${windowStart}T00:00:00+05:30`, `${windowEnd}T23:59:59.999+05:30`]
    );

    const posSalesByPeriod = new Map<string, { billsCount: number; taxable: number; tax: number }>();
    for (const r of billsMonthlyRes.rows) {
      const rp = `${String(r.m).padStart(2, '0')}${r.y}`;
      posSalesByPeriod.set(rp, {
        billsCount: Number(r.bills_count) || 0,
        taxable: Number(parseFloat(r.outward_taxable || 0).toFixed(2)),
        tax: Number(parseFloat(r.outward_tax || 0).toFixed(2)),
      });
    }

    // Aggregate real distributor purchases (ITC) across 3 financial years
    const purchaseMonthlyRes = await pool.query(
      `SELECT
         EXTRACT(YEAR FROM invoice_date)::int AS y,
         EXTRACT(MONTH FROM invoice_date)::int AS m,
         COUNT(*)::int AS purchase_count,
         COALESCE(SUM(taxable_amount), 0) AS inward_taxable,
         COALESCE(SUM(total_tax), 0) AS itc_tax
       FROM purchase_invoices
       WHERE pharmacy_id = $1
         AND payment_status != 'CANCELLED'
         AND invoice_date >= $2::date
         AND invoice_date <= $3::date
       GROUP BY y, m`,
      [pharmacyId, windowStart, windowEnd]
    );

    const posPurchasesByPeriod = new Map<string, { purchaseCount: number; taxable: number; itc: number }>();
    for (const r of purchaseMonthlyRes.rows) {
      const rp = `${String(r.m).padStart(2, '0')}${r.y}`;
      posPurchasesByPeriod.set(rp, {
        purchaseCount: Number(r.purchase_count) || 0,
        taxable: Number(parseFloat(r.inward_taxable || 0).toFixed(2)),
        itc: Number(parseFloat(r.itc_tax || 0).toFixed(2)),
      });
    }

    // Load real saved GST filing records (imported GSTR JSON / Portal verified / GSP API)
    const savedRes = await pool.query(
      `SELECT * FROM gst_filing_history WHERE pharmacy_id = $1 AND gstin = $2`,
      [pharmacyId, resolvedGstin]
    );
    const savedByPeriod = new Map<string, any>();
    for (const r of savedRes.rows) {
      savedByPeriod.set(r.return_period, r);
    }

    const months: any[] = [];
    let gstr1FiledCount = 0;
    let gstr3bFiledCount = 0;
    let monthsWithPosActivity = 0;
    let totalOutwardTaxable3Y = 0;
    let totalOutwardTax3Y = 0;
    let totalItc3Y = 0;
    let totalTaxPaid3Y = 0;

    for (const fy of fyList) {
      for (const m of fy.months) {
        const isFuture = m.year > curYear || (m.year === curYear && m.month > curMonth);
        const posSales = posSalesByPeriod.get(m.returnPeriod) || { billsCount: 0, taxable: 0, tax: 0 };
        const posPurch = posPurchasesByPeriod.get(m.returnPeriod) || { purchaseCount: 0, taxable: 0, itc: 0 };
        const saved = savedByPeriod.get(m.returnPeriod);

        const hasPosActivity = posSales.billsCount > 0 || posPurch.purchaseCount > 0;
        if (hasPosActivity) monthsWithPosActivity++;

        const gstr1Status: 'FILED' | 'READY' | 'PENDING' | 'UPCOMING' =
          saved?.gstr1_status === 'FILED'
            ? 'FILED'
            : isFuture
            ? 'UPCOMING'
            : posSales.billsCount > 0
            ? 'READY'
            : 'PENDING';

        const gstr3bStatus: 'FILED' | 'READY' | 'PENDING' | 'UPCOMING' =
          saved?.gstr3b_status === 'FILED'
            ? 'FILED'
            : isFuture
            ? 'UPCOMING'
            : hasPosActivity
            ? 'READY'
            : 'PENDING';

        if (gstr1Status === 'FILED') gstr1FiledCount++;
        if (gstr3bStatus === 'FILED') gstr3bFiledCount++;

        const outwardTaxable = Number(saved?.gstr3b_outward_taxable || saved?.gstr1_taxable || 0) > 0
          ? Number(saved?.gstr3b_outward_taxable || saved?.gstr1_taxable)
          : posSales.taxable;
        const outwardTax = Number(saved?.gstr3b_outward_tax || saved?.gstr1_tax || 0) > 0
          ? Number(saved?.gstr3b_outward_tax || saved?.gstr1_tax)
          : posSales.tax;
        const itcAmount = Number(saved?.gstr3b_itc || 0) > 0 ? Number(saved.gstr3b_itc) : posPurch.itc;
        const posNetPayable = Math.max(0, Number((posSales.tax - posPurch.itc).toFixed(2)));
        const taxPaid = Number(saved?.gstr3b_tax_paid || 0);

        totalOutwardTaxable3Y += outwardTaxable;
        totalOutwardTax3Y += outwardTax;
        totalItc3Y += itcAmount;
        totalTaxPaid3Y += taxPaid > 0 ? taxPaid : posNetPayable;

        const firstDay = `${m.year}-${String(m.month).padStart(2, '0')}-01`;
        const lastDateNum = new Date(m.year, m.month, 0).getDate();
        const lastDay = `${m.year}-${String(m.month).padStart(2, '0')}-${String(lastDateNum).padStart(2, '0')}`;

        months.push({
          financialYear: fy.label,
          returnPeriod: m.returnPeriod,
          month: m.month,
          year: m.year,
          label: m.label,
          fromDate: firstDay,
          toDate: lastDay,
          isFuture,
          billsCount: posSales.billsCount,
          purchasesCount: posPurch.purchaseCount,
          posOutwardTaxable: posSales.taxable,
          posOutwardTax: posSales.tax,
          posItcTax: posPurch.itc,
          posNetPayable,
          gstr1Status,
          gstr1FiledDate: saved?.gstr1_filed_date ? String(saved.gstr1_filed_date).slice(0, 10) : null,
          gstr1Arn: saved?.gstr1_arn || null,
          gstr1Taxable: Number(saved?.gstr1_taxable || 0),
          gstr1Tax: Number(saved?.gstr1_tax || 0),
          gstr3bStatus,
          gstr3bFiledDate: saved?.gstr3b_filed_date ? String(saved.gstr3b_filed_date).slice(0, 10) : null,
          gstr3bArn: saved?.gstr3b_arn || null,
          gstr3bOutwardTaxable: Number(saved?.gstr3b_outward_taxable || 0),
          gstr3bOutwardTax: Number(saved?.gstr3b_outward_tax || 0),
          gstr3bItc: Number(saved?.gstr3b_itc || 0),
          gstr3bTaxPaid: taxPaid,
          displayOutwardTaxable: Number(outwardTaxable.toFixed(2)),
          displayOutwardTax: Number(outwardTax.toFixed(2)),
          displayItc: Number(itcAmount.toFixed(2)),
          displayNetOrPaid: taxPaid > 0 ? taxPaid : posNetPayable,
          source: saved?.source || (hasPosActivity ? 'POS_LIVE' : 'NO_DATA'),
          notes: saved?.notes || null,
        });
      }
    }

    return {
      hasGstin: true,
      liveGspConfigured,
      pharmacy: {
        id: pharmacy.id,
        name: pharmacy.name,
        gstin: resolvedGstin,
        state: pharmacy.state || 'Gujarat',
      },
      financialYears: fyList.map(fy => ({ label: fy.label, startYear: fy.startYear })),
      months,
      summary: {
        monthsTracked: months.length,
        gstr1FiledCount,
        gstr3bFiledCount,
        monthsWithPosActivity,
        totalOutwardTaxable3Y: Number(totalOutwardTaxable3Y.toFixed(2)),
        totalOutwardTax3Y: Number(totalOutwardTax3Y.toFixed(2)),
        totalItc3Y: Number(totalItc3Y.toFixed(2)),
        totalTaxPaid3Y: Number(totalTaxPaid3Y.toFixed(2)),
      },
    };
  }

  /**
   * 10. IMPORT REAL OFFICIAL GST PORTAL JSON (GSTR-1 OR GSTR-3B) - ZERO COST
   */
  static async importGstPortalJson(pharmacyId: number, rawPayloads: any[]) {
    await ensureGstHistoryTable();

    const pharmacyRes = await pool.query(`SELECT id, gstin FROM pharmacies WHERE id = $1`, [pharmacyId]);
    const pharmacyGstin = pharmacyRes.rows[0]?.gstin ? String(pharmacyRes.rows[0].gstin).trim().toUpperCase() : null;

    if (!rawPayloads || rawPayloads.length === 0) {
      throw createHttpError('At least one official GST JSON payload is required', 400);
    }

    const parsedList = rawPayloads.map(parseGstPortalJsonObject);
    if (pharmacyGstin) {
      for (const p of parsedList) {
        if (p.gstin !== pharmacyGstin) {
          throw createHttpError(`JSON GSTIN (${p.gstin}) does not match your pharmacy GSTIN (${pharmacyGstin})`, 400);
        }
      }
    }

    const results: Array<{ returnPeriod: string; formType: string; financialYear: string }> = [];
    for (const p of parsedList) {
      if (p.formType === 'GSTR3B') {
        await pool.query(
          `INSERT INTO gst_filing_history (
             pharmacy_id, gstin, financial_year, return_period, period_month, period_year,
             gstr3b_status, gstr3b_filed_date, gstr3b_arn,
             gstr3b_outward_taxable, gstr3b_outward_tax, gstr3b_itc, gstr3b_tax_paid, source, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, 'FILED', $7, $8, $9, $10, $11, $12, 'GSTR_JSON', CURRENT_TIMESTAMP)
           ON CONFLICT (pharmacy_id, gstin, return_period) DO UPDATE
           SET gstr3b_status = 'FILED',
               gstr3b_filed_date = COALESCE(EXCLUDED.gstr3b_filed_date, gst_filing_history.gstr3b_filed_date),
               gstr3b_arn = COALESCE(EXCLUDED.gstr3b_arn, gst_filing_history.gstr3b_arn),
               gstr3b_outward_taxable = EXCLUDED.gstr3b_outward_taxable,
               gstr3b_outward_tax = EXCLUDED.gstr3b_outward_tax,
               gstr3b_itc = EXCLUDED.gstr3b_itc,
               gstr3b_tax_paid = EXCLUDED.gstr3b_tax_paid,
               source = 'GSTR_JSON',
               updated_at = CURRENT_TIMESTAMP`,
          [
            pharmacyId, p.gstin, p.financialYear, p.returnPeriod, p.periodMonth, p.periodYear,
            p.filedDate, p.arn, p.outwardTaxable, p.outwardTax, p.itcAmount, p.taxPaid,
          ]
        );
      } else {
        await pool.query(
          `INSERT INTO gst_filing_history (
             pharmacy_id, gstin, financial_year, return_period, period_month, period_year,
             gstr1_status, gstr1_filed_date, gstr1_arn, gstr1_taxable, gstr1_tax, source, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, 'FILED', $7, $8, $9, $10, 'GSTR_JSON', CURRENT_TIMESTAMP)
           ON CONFLICT (pharmacy_id, gstin, return_period) DO UPDATE
           SET gstr1_status = 'FILED',
               gstr1_filed_date = COALESCE(EXCLUDED.gstr1_filed_date, gst_filing_history.gstr1_filed_date),
               gstr1_arn = COALESCE(EXCLUDED.gstr1_arn, gst_filing_history.gstr1_arn),
               gstr1_taxable = EXCLUDED.gstr1_taxable,
               gstr1_tax = EXCLUDED.gstr1_tax,
               source = 'GSTR_JSON',
               updated_at = CURRENT_TIMESTAMP`,
          [
            pharmacyId, p.gstin, p.financialYear, p.returnPeriod, p.periodMonth, p.periodYear,
            p.filedDate, p.arn, p.outwardTaxable, p.outwardTax,
          ]
        );
      }
      results.push({ returnPeriod: p.returnPeriod, formType: p.formType, financialYear: p.financialYear });
    }

    return { importedCount: results.length, records: results };
  }

  /**
   * 11. SAVE VERIFIED GST PORTAL FILING STATUS / ARN / PAID AMOUNT
   */
  static async upsertGstFilingRecord(
    pharmacyId: number,
    payload: {
      gstin?: string;
      returnPeriod: string;
      gstr1Status?: 'FILED' | 'PENDING';
      gstr1FiledDate?: string | null;
      gstr1Arn?: string | null;
      gstr3bStatus?: 'FILED' | 'PENDING';
      gstr3bFiledDate?: string | null;
      gstr3bArn?: string | null;
      gstr3bTaxPaid?: number;
      notes?: string | null;
    }
  ) {
    await ensureGstHistoryTable();

    const pharmacyRes = await pool.query(`SELECT gstin FROM pharmacies WHERE id = $1`, [pharmacyId]);
    const gstin = String(payload.gstin || pharmacyRes.rows[0]?.gstin || '').trim().toUpperCase();
    if (!GSTIN_REGEX.test(gstin)) {
      throw createHttpError('Valid 15-character GSTIN is required', 400);
    }

    const rp = String(payload.returnPeriod || '').trim();
    if (!/^\d{6}$/.test(rp)) {
      throw createHttpError('Return period must be MMYYYY (e.g. 112026)', 400);
    }
    const periodMonth = parseInt(rp.slice(0, 2), 10);
    const periodYear = parseInt(rp.slice(2, 6), 10);
    if (periodMonth < 1 || periodMonth > 12) {
      throw createHttpError('Invalid month in return period', 400);
    }
    const financialYear = getFyFromMonthYear(periodMonth, periodYear);
    const g1Status = payload.gstr1Status === 'FILED' ? 'FILED' : 'PENDING';
    const g3Status = payload.gstr3bStatus === 'FILED' ? 'FILED' : 'PENDING';
    const g1Date = parsePortalDateToIso(payload.gstr1FiledDate);
    const g3Date = parsePortalDateToIso(payload.gstr3bFiledDate);
    const g1Arn = payload.gstr1Arn ? String(payload.gstr1Arn).trim().toUpperCase() : null;
    const g3Arn = payload.gstr3bArn ? String(payload.gstr3bArn).trim().toUpperCase() : null;
    const taxPaid = Math.max(0, Number(payload.gstr3bTaxPaid) || 0);
    const notes = payload.notes ? String(payload.notes).trim() : null;

    const res = await pool.query(
      `INSERT INTO gst_filing_history (
         pharmacy_id, gstin, financial_year, return_period, period_month, period_year,
         gstr1_status, gstr1_filed_date, gstr1_arn,
         gstr3b_status, gstr3b_filed_date, gstr3b_arn, gstr3b_tax_paid, source, notes, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'PORTAL_MANUAL', $14, CURRENT_TIMESTAMP)
       ON CONFLICT (pharmacy_id, gstin, return_period) DO UPDATE
       SET gstr1_status = EXCLUDED.gstr1_status,
           gstr1_filed_date = EXCLUDED.gstr1_filed_date,
           gstr1_arn = EXCLUDED.gstr1_arn,
           gstr3b_status = EXCLUDED.gstr3b_status,
           gstr3b_filed_date = EXCLUDED.gstr3b_filed_date,
           gstr3b_arn = EXCLUDED.gstr3b_arn,
           gstr3b_tax_paid = EXCLUDED.gstr3b_tax_paid,
           notes = EXCLUDED.notes,
           source = CASE WHEN gst_filing_history.source = 'GSTR_JSON' THEN 'GSTR_JSON' ELSE 'PORTAL_MANUAL' END,
           updated_at = CURRENT_TIMESTAMP
       RETURNING *`,
      [pharmacyId, gstin, financialYear, rp, periodMonth, periodYear, g1Status, g1Date, g1Arn, g3Status, g3Date, g3Arn, taxPaid, notes]
    );
    return res.rows[0];
  }

  /**
   * 12. OPTIONAL LIVE GSP FILING SYNC (NEVER RETURNS FAKE/DUMMY DATA IF NOT CONFIGURED)
   */
  static async syncGstHistoryFromGsp(pharmacyId: number, overrideGstin?: string) {
    await ensureGstHistoryTable();

    const pharmacyRes = await pool.query(`SELECT gstin FROM pharmacies WHERE id = $1`, [pharmacyId]);
    const gstin = String(overrideGstin || pharmacyRes.rows[0]?.gstin || '').trim().toUpperCase();
    if (!GSTIN_REGEX.test(gstin)) {
      throw createHttpError('Valid 15-character GSTIN is required before syncing', 400);
    }

    const customUrl = process.env.GSTIN_VERIFY_API_URL?.trim();
    const customKey = process.env.GSTIN_VERIFY_API_KEY?.trim();
    if (!customUrl || !customKey) {
      return {
        configured: false,
        syncedCount: 0,
        message: 'No live GSP API key is configured on the server. Use "Check on Govt GST Portal" (₹0) or "Upload GSTR-1 / 3B JSON" for real official records.',
      };
    }

    const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    const { fyList } = getLast3FinancialYears(istNow);
    let syncedCount = 0;

    for (const fy of fyList) {
      const fyParam = `${fy.startYear}-${String((fy.startYear + 1) % 100).padStart(2, '0')}`;
      const url = customUrl
        .replace('{gstin}', encodeURIComponent(gstin))
        .replace('{fy}', encodeURIComponent(fyParam));
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const resp = await fetch(url, {
          method: 'GET',
          headers: { 'x-api-key': customKey, Authorization: customKey },
          signal: controller.signal,
        });
        if (!resp.ok) continue;
        const json: any = await resp.json().catch(() => null);
        const list = json?.data?.efiledlist || json?.efiledlist || json?.EFiledlist || [];
        if (!Array.isArray(list)) continue;

        for (const row of list) {
          const rtntype = String(row.rtntype || '').toUpperCase();
          const rp = String(row.ret_prd || '').trim();
          const status = String(row.status || '').toLowerCase() === 'filed' ? 'FILED' : 'PENDING';
          const dof = parsePortalDateToIso(row.dof);
          const arn = row.arn ? String(row.arn).trim() : null;
          if (!/^\d{6}$/.test(rp) || (rtntype !== 'GSTR1' && rtntype !== 'GSTR3B')) continue;

          const periodMonth = parseInt(rp.slice(0, 2), 10);
          const periodYear = parseInt(rp.slice(2, 6), 10);
          const fyLabel = getFyFromMonthYear(periodMonth, periodYear);

          if (rtntype === 'GSTR1') {
            await pool.query(
              `INSERT INTO gst_filing_history (
                 pharmacy_id, gstin, financial_year, return_period, period_month, period_year,
                 gstr1_status, gstr1_filed_date, gstr1_arn, source, updated_at
               )
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'GSP_API', CURRENT_TIMESTAMP)
               ON CONFLICT (pharmacy_id, gstin, return_period) DO UPDATE
               SET gstr1_status = EXCLUDED.gstr1_status,
                   gstr1_filed_date = COALESCE(EXCLUDED.gstr1_filed_date, gst_filing_history.gstr1_filed_date),
                   gstr1_arn = COALESCE(EXCLUDED.gstr1_arn, gst_filing_history.gstr1_arn),
                   source = 'GSP_API',
                   updated_at = CURRENT_TIMESTAMP`,
              [pharmacyId, gstin, fyLabel, rp, periodMonth, periodYear, status, dof, arn]
            );
          } else {
            await pool.query(
              `INSERT INTO gst_filing_history (
                 pharmacy_id, gstin, financial_year, return_period, period_month, period_year,
                 gstr3b_status, gstr3b_filed_date, gstr3b_arn, source, updated_at
               )
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'GSP_API', CURRENT_TIMESTAMP)
               ON CONFLICT (pharmacy_id, gstin, return_period) DO UPDATE
               SET gstr3b_status = EXCLUDED.gstr3b_status,
                   gstr3b_filed_date = COALESCE(EXCLUDED.gstr3b_filed_date, gst_filing_history.gstr3b_filed_date),
                   gstr3b_arn = COALESCE(EXCLUDED.gstr3b_arn, gst_filing_history.gstr3b_arn),
                   source = 'GSP_API',
                   updated_at = CURRENT_TIMESTAMP`,
              [pharmacyId, gstin, fyLabel, rp, periodMonth, periodYear, status, dof, arn]
            );
          }
          syncedCount++;
        }
      } finally {
        clearTimeout(timer);
      }
    }

    return {
      configured: true,
      syncedCount,
      message: syncedCount > 0 ? `Synced ${syncedCount} official filing records.` : 'No additional return filings returned by GSP API.',
    };
  }
}
