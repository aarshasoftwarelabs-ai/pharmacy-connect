import { Response } from 'express';
import pool from '../config/database';
import { AuthenticatedRequest } from '../middleware/auth';
import { normalizeGstRate } from '../services/medicineService';

export class PurchaseController {
  
  static async getPurchases(req: AuthenticatedRequest, res: Response) {
    try {
      const pharmacyId = req.user!.pharmacyId;
      const result = await pool.query(
        `SELECT p.*, s.supplier_name, s.gstin as supplier_gstin, s.drug_license_number as supplier_dl, 
                s.mobile as supplier_mobile, s.email as supplier_email, s.city as supplier_city,
                s.state as supplier_state, s.address as supplier_address,
                s.bank_name as supplier_bank, s.account_number as supplier_account,
                s.ifsc_code as supplier_ifsc, s.upi_id as supplier_upi
         FROM purchase_invoices p
         JOIN suppliers s ON p.supplier_id = s.id
         WHERE p.pharmacy_id = $1 
         ORDER BY p.invoice_date DESC, p.created_at DESC`,
        [pharmacyId]
      );
      res.json({ success: true, data: result.rows });
    } catch (error: any) {
      console.error('Error fetching purchases:', error);
      res.status(500).json({ success: false, message: 'Server error' });
    }
  }

  static async getPurchaseById(req: AuthenticatedRequest, res: Response) {
    try {
      const pharmacyId = req.user!.pharmacyId;
      const purchaseId = parseInt(req.params.id);
      
      const result = await pool.query(
        `SELECT p.*, s.supplier_name, s.gstin as supplier_gstin, s.drug_license_number as supplier_dl,
                s.mobile as supplier_mobile, s.email as supplier_email, s.city as supplier_city,
                s.state as supplier_state, s.address as supplier_address,
                s.bank_name as supplier_bank, s.account_number as supplier_account,
                s.ifsc_code as supplier_ifsc, s.upi_id as supplier_upi
         FROM purchase_invoices p
         JOIN suppliers s ON p.supplier_id = s.id
         WHERE p.id = $1 AND p.pharmacy_id = $2`,
        [purchaseId, pharmacyId]
      );
      
      if (result.rows.length === 0) {
        return res.status(404).json({ success: false, message: 'Purchase not found' });
      }
      
      res.json({ success: true, data: result.rows[0] });
    } catch (error: any) {
      console.error('Error fetching purchase:', error);
      res.status(500).json({ success: false, message: 'Server error' });
    }
  }

  static async getPurchaseItems(req: AuthenticatedRequest, res: Response) {
    try {
      const pharmacyId = req.user!.pharmacyId;
      const purchaseId = parseInt(req.params.id);
      
      // Verify ownership first
      const pCheck = await pool.query('SELECT id FROM purchase_invoices WHERE id = $1 AND pharmacy_id = $2', [purchaseId, pharmacyId]);
      if (pCheck.rows.length === 0) {
        return res.status(404).json({ success: false, message: 'Purchase not found' });
      }

      const result = await pool.query(
        `SELECT pi.*, COALESCE(m.name, pi.batch_number) as medicine_name, m.hsn_code, m.unit
         FROM purchase_items pi
         LEFT JOIN medicines m ON pi.medicine_id = m.id
         WHERE pi.purchase_invoice_id = $1
         ORDER BY pi.id ASC`,
        [purchaseId]
      );
      
      res.json({ success: true, data: result.rows });
    } catch (error: any) {
      console.error('Error fetching items:', error);
      res.status(500).json({ success: false, message: 'Server error' });
    }
  }

  static async createPurchase(req: AuthenticatedRequest, res: Response) {
    const client = await pool.connect();
    
    try {
      const pharmacyId = req.user!.pharmacyId;
      // stock_movements.created_by / purchase_invoices.created_by references users(id); null for staff logins
      const createdByUserId = req.user!.isStaff ? null : (req.user!.userId ?? null);
      const {
        supplier_id, invoice_number, invoice_date, due_date,
        subtotal, discount, taxable_amount,
        cgst_amount, sgst_amount, igst_amount, total_tax,
        round_off, grand_total, paid_amount, balance_amount, payment_status,
        notes, items
      } = req.body;

      if (!items || items.length === 0) {
        return res.status(400).json({ success: false, message: 'Purchase must contain items' });
      }

      // Check supplier belongs to pharmacy
      const suppResult = await client.query('SELECT id, credit_period_days FROM suppliers WHERE id = $1 AND pharmacy_id = $2 AND status = $3', [supplier_id, pharmacyId, 'ACTIVE']);
      if (suppResult.rows.length === 0) {
        return res.status(400).json({ success: false, message: 'Invalid or inactive supplier' });
      }

      // Duplicate Invoice Check for same supplier (prevents accidental double stock/payable)
      const trimmedInvNo = invoice_number ? String(invoice_number).trim() : '';
      if (trimmedInvNo) {
        const dupCheck = await client.query(
          `SELECT id FROM purchase_invoices
           WHERE pharmacy_id = $1 AND supplier_id = $2 AND LOWER(TRIM(invoice_number)) = LOWER(TRIM($3))
           LIMIT 1`,
          [pharmacyId, supplier_id, trimmedInvNo]
        );
        if (dupCheck.rows.length > 0) {
          return res.status(409).json({
            success: false,
            message: `Invoice #${trimmedInvNo} from this supplier is already recorded. Avoid duplicate stock entry.`,
          });
        }
      }

      // Compute calculated due_date if missing
      const creditDays = suppResult.rows[0].credit_period_days || 21;
      let finalDueDate = due_date;
      if (!finalDueDate && invoice_date) {
        const invD = new Date(invoice_date);
        invD.setDate(invD.getDate() + creditDays);
        finalDueDate = invD.toISOString().split('T')[0];
      }

      await client.query('BEGIN');

      const invSubtotal = Number.isFinite(parseFloat(subtotal)) ? parseFloat(subtotal) : 0;
      const invGrandTotal = grand_total !== undefined && grand_total !== null && !isNaN(parseFloat(grand_total))
        ? parseFloat(grand_total)
        : invSubtotal;
      const invPaid = Number.isFinite(parseFloat(paid_amount)) ? parseFloat(paid_amount) : 0;
      const invBalance = balance_amount !== undefined && balance_amount !== null && !isNaN(parseFloat(balance_amount))
        ? parseFloat(balance_amount)
        : (invGrandTotal - invPaid);
      const invStatus = payment_status || (invBalance <= 0 ? 'PAID' : (invPaid > 0 ? 'PARTIAL' : 'PENDING'));

      // Create purchase invoice
      const invResult = await client.query(
        `INSERT INTO purchase_invoices (
          pharmacy_id, supplier_id, invoice_number, invoice_date, due_date,
          subtotal, discount, taxable_amount,
          cgst_amount, sgst_amount, igst_amount, total_tax,
          round_off, grand_total, paid_amount, balance_amount, payment_status,
          notes, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19) RETURNING *`,
        [
          pharmacyId, supplier_id, invoice_number, invoice_date || new Date().toISOString().split('T')[0], finalDueDate,
          invSubtotal, discount ?? 0, taxable_amount ?? invSubtotal, cgst_amount ?? 0, sgst_amount ?? 0, igst_amount ?? 0, total_tax ?? 0,
          round_off ?? 0, invGrandTotal, invPaid, invBalance, invStatus, notes || null, createdByUserId
        ]
      );
      
      const invoiceId = invResult.rows[0].id;

      // Process items in batched queries (prevents N+1 round-trips over cloud DB)
      const medRes = await client.query(
        'SELECT id, LOWER(TRIM(name)) AS norm_name FROM medicines WHERE pharmacy_id = $1',
        [pharmacyId]
      );
      const ownedMedIds = new Set<number>();
      const medIdByName = new Map<string, number>();
      for (const row of medRes.rows) {
        ownedMedIds.add(row.id);
        if (row.norm_name) medIdByName.set(row.norm_name, row.id);
      }

      const defaultExpiry = new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString().split('T')[0];
      const missingMeds = new Map<string, {
        name: string;
        manufacturer: string;
        hsnCode: string;
        unit: string;
        mrp: number;
        sellingPrice: number;
        gstRate: number;
      }>();

      const rawItemsList: Array<Record<string, any>> = Array.isArray(items) ? items : [];
      const preparedRows = rawItemsList.map((item) => {
        const rawMedId = item.medicine_id ? parseInt(item.medicine_id, 10) : null;
        if (rawMedId && !ownedMedIds.has(rawMedId)) {
          throw new Error(`Medicine ID ${rawMedId} not found in this pharmacy store`);
        }

        const itemName = item.medicine_name ? String(item.medicine_name).trim() : '';
        let resolvedMedId: number | null = rawMedId;
        if (!resolvedMedId && itemName) {
          resolvedMedId = medIdByName.get(itemName.toLowerCase()) || null;
        }
        if (!resolvedMedId && !itemName) {
          throw new Error('Medicine name or valid ID is required for each item');
        }

        const itemQty = parseInt(item.quantity, 10) || 0;
        const freeQty = parseInt(item.free_quantity, 10) || 0;
        const totalQty = itemQty + freeQty;
        if (totalQty <= 0) {
          throw new Error('Total quantity (Quantity + Free) must be greater than 0');
        }

        const pPrice = parseFloat(item.purchase_price) || 0;
        const pMrp = parseFloat(item.mrp) || pPrice;
        const pSelling = parseFloat(item.selling_price) || pMrp;
        const effectivePrice = totalQty > 0 ? Number(((itemQty * pPrice) / totalQty).toFixed(2)) : pPrice;

        if (!resolvedMedId && itemName && !missingMeds.has(itemName.toLowerCase())) {
          missingMeds.set(itemName.toLowerCase(), {
            name: itemName,
            manufacturer: item.manufacturer || 'Pharma Co.',
            hsnCode: item.hsn_code || '30049099',
            unit: item.unit || 'Strip',
            mrp: pMrp,
            sellingPrice: pSelling,
            gstRate: normalizeGstRate(item.gst_rate),
          });
        }

        const parsedItemTotal = parseFloat(item.total_amount);
        const itemTotal = Number.isFinite(parsedItemTotal) ? parsedItemTotal : (pPrice * itemQty);

        return {
          rawMedId: resolvedMedId,
          normName: itemName.toLowerCase(),
          batchNum: (item.batch_number || 'DEFAULT').toUpperCase().trim(),
          expDate: item.expiry_date || defaultExpiry,
          itemQty,
          freeQty,
          totalQty,
          pPrice,
          pMrp,
          pSelling,
          effectivePrice,
          discount: item.discount ?? 0,
          taxableAmount: item.taxable_amount ?? itemTotal,
          itemGst: normalizeGstRate(item.gst_rate),
          cgstAmount: item.cgst_amount ?? 0,
          sgstAmount: item.sgst_amount ?? 0,
          igstAmount: item.igst_amount ?? 0,
          itemTotal,
        };
      });

      if (missingMeds.size > 0) {
        const list = Array.from(missingMeds.values());
        const insMeds = await client.query(
          `INSERT INTO medicines (pharmacy_id, name, manufacturer, hsn_code, unit, mrp, selling_price, gst_rate, current_stock)
           SELECT $1, name, manufacturer, hsn_code, unit, mrp, selling_price, gst_rate, 0
           FROM UNNEST($2::text[], $3::text[], $4::text[], $5::text[], $6::numeric[], $7::numeric[], $8::numeric[])
             AS v(name, manufacturer, hsn_code, unit, mrp, selling_price, gst_rate)
           RETURNING id, LOWER(TRIM(name)) AS norm_name`,
          [
            pharmacyId,
            list.map(x => x.name),
            list.map(x => x.manufacturer),
            list.map(x => x.hsnCode),
            list.map(x => x.unit),
            list.map(x => x.mrp),
            list.map(x => x.sellingPrice),
            list.map(x => x.gstRate),
          ]
        );
        for (const r of insMeds.rows) {
          medIdByName.set(r.norm_name, r.id);
        }
      }

      const resolvedItems = preparedRows.map(r => {
        const medicineId = r.rawMedId || medIdByName.get(r.normName);
        if (!medicineId) throw new Error('Medicine name or valid ID is required for each item');
        return { ...r, medicineId };
      });

      const uniqueMedIds = Array.from(new Set(resolvedItems.map(r => r.medicineId)));
      const existingBatchesRes = await client.query(
        `SELECT id, medicine_id, batch_number, available_quantity
         FROM medicine_batches
         WHERE pharmacy_id = $1 AND medicine_id = ANY($2::int[])
         FOR UPDATE`,
        [pharmacyId, uniqueMedIds]
      );

      const prevBatchQtyMap = new Map<string, number>();
      for (const b of existingBatchesRes.rows) {
        prevBatchQtyMap.set(`${b.medicine_id}|${String(b.batch_number).toUpperCase().trim()}`, b.available_quantity || 0);
      }

      // Collapse duplicate (medicineId, batchNum) rows cleanly before batch upsert
      const batchUpsertMap = new Map<string, {
        medicineId: number;
        batchNum: string;
        expDate: string;
        effectivePrice: number;
        pMrp: number;
        pSelling: number;
        totalQty: number;
      }>();
      const medStockDelta = new Map<number, { totalQty: number; effectivePrice: number }>();

      for (const r of resolvedItems) {
        const bKey = `${r.medicineId}|${r.batchNum}`;
        const prevB = batchUpsertMap.get(bKey);
        if (prevB) {
          prevB.totalQty += r.totalQty;
          prevB.effectivePrice = r.effectivePrice;
          prevB.pMrp = r.pMrp;
          prevB.pSelling = r.pSelling;
          prevB.expDate = r.expDate;
        } else {
          batchUpsertMap.set(bKey, {
            medicineId: r.medicineId,
            batchNum: r.batchNum,
            expDate: r.expDate,
            effectivePrice: r.effectivePrice,
            pMrp: r.pMrp,
            pSelling: r.pSelling,
            totalQty: r.totalQty,
          });
        }

        const prevM = medStockDelta.get(r.medicineId);
        medStockDelta.set(r.medicineId, {
          totalQty: (prevM?.totalQty || 0) + r.totalQty,
          effectivePrice: r.effectivePrice,
        });
      }

      const batchesToUpsert = Array.from(batchUpsertMap.values());
      const upsertedBatchesRes = await client.query(
        `INSERT INTO medicine_batches (
           medicine_id, pharmacy_id, batch_number, expiry_date,
           purchase_price, mrp, selling_price, quantity, available_quantity
         )
         SELECT medicine_id, $1, batch_number, expiry_date,
                purchase_price, mrp, selling_price, total_qty, total_qty
         FROM UNNEST($2::int[], $3::text[], $4::date[], $5::numeric[], $6::numeric[], $7::numeric[], $8::int[])
           AS v(medicine_id, batch_number, expiry_date, purchase_price, mrp, selling_price, total_qty)
         ON CONFLICT (medicine_id, pharmacy_id, batch_number) DO UPDATE
         SET quantity = COALESCE(medicine_batches.quantity, 0) + EXCLUDED.quantity,
             available_quantity = COALESCE(medicine_batches.available_quantity, 0) + EXCLUDED.available_quantity,
             purchase_price = EXCLUDED.purchase_price,
             mrp = EXCLUDED.mrp,
             selling_price = EXCLUDED.selling_price,
             expiry_date = EXCLUDED.expiry_date
         RETURNING id, medicine_id, batch_number`,
        [
          pharmacyId,
          batchesToUpsert.map(b => b.medicineId),
          batchesToUpsert.map(b => b.batchNum),
          batchesToUpsert.map(b => b.expDate),
          batchesToUpsert.map(b => b.effectivePrice),
          batchesToUpsert.map(b => b.pMrp),
          batchesToUpsert.map(b => b.pSelling),
          batchesToUpsert.map(b => b.totalQty),
        ]
      );

      const batchIdMap = new Map<string, number>();
      for (const b of upsertedBatchesRes.rows) {
        batchIdMap.set(`${b.medicine_id}|${String(b.batch_number).toUpperCase().trim()}`, b.id);
      }

      // Single batch UPDATE on medicines
      const medUpdateList = Array.from(medStockDelta.entries());
      await client.query(
        `UPDATE medicines AS m
         SET current_stock = COALESCE(m.current_stock, 0) + v.total_qty,
             purchase_price = v.effective_price,
             updated_at = NOW()
         FROM UNNEST($1::int[], $2::int[], $3::numeric[]) AS v(id, total_qty, effective_price)
         WHERE m.id = v.id AND m.pharmacy_id = $4`,
        [
          medUpdateList.map(([id]) => id),
          medUpdateList.map(([, v]) => v.totalQty),
          medUpdateList.map(([, v]) => v.effectivePrice),
          pharmacyId,
        ]
      );

      // Compute running previous/new quantities cleanly for stock_movements
      const runningPrevMap = new Map<string, number>(prevBatchQtyMap);
      const movBatchIds: number[] = [];
      const movPrevQtys: number[] = [];
      const movNewQtys: number[] = [];
      const piBatchIds: number[] = [];

      for (const r of resolvedItems) {
        const key = `${r.medicineId}|${r.batchNum}`;
        const batchId = batchIdMap.get(key)!;
        const prevQ = runningPrevMap.get(key) || 0;
        const newQ = prevQ + r.totalQty;
        runningPrevMap.set(key, newQ);
        piBatchIds.push(batchId);
        movBatchIds.push(batchId);
        movPrevQtys.push(prevQ);
        movNewQtys.push(newQ);
      }

      await client.query(
        `INSERT INTO stock_movements (
           pharmacy_id, medicine_id, batch_id, movement_type, reference_type,
           reference_id, quantity, previous_quantity, new_quantity, created_by
         )
         SELECT $1, medicine_id, batch_id, 'PURCHASE', 'PURCHASE_INVOICE',
                $2, quantity, prev_qty, new_qty, $3
         FROM UNNEST($4::int[], $5::int[], $6::int[], $7::int[], $8::int[])
           AS v(medicine_id, batch_id, quantity, prev_qty, new_qty)`,
        [
          pharmacyId,
          invoiceId,
          createdByUserId,
          resolvedItems.map(r => r.medicineId),
          movBatchIds,
          resolvedItems.map(r => r.totalQty),
          movPrevQtys,
          movNewQtys,
        ]
      );

      await client.query(
        `INSERT INTO purchase_items (
           purchase_invoice_id, medicine_id, batch_id, batch_number, expiry_date,
           quantity, free_quantity, purchase_price, mrp, selling_price,
           discount, taxable_amount, gst_rate, cgst_amount, sgst_amount, igst_amount, total_amount
         )
         SELECT $1, medicine_id, batch_id, batch_number, expiry_date,
                quantity, free_quantity, purchase_price, mrp, selling_price,
                discount, taxable_amount, gst_rate, cgst_amount, sgst_amount, igst_amount, total_amount
         FROM UNNEST(
           $2::int[], $3::int[], $4::text[], $5::date[],
           $6::int[], $7::int[], $8::numeric[], $9::numeric[], $10::numeric[],
           $11::numeric[], $12::numeric[], $13::numeric[], $14::numeric[], $15::numeric[], $16::numeric[], $17::numeric[]
         ) AS v(
           medicine_id, batch_id, batch_number, expiry_date,
           quantity, free_quantity, purchase_price, mrp, selling_price,
           discount, taxable_amount, gst_rate, cgst_amount, sgst_amount, igst_amount, total_amount
         )`,
        [
          invoiceId,
          resolvedItems.map(r => r.medicineId),
          piBatchIds,
          resolvedItems.map(r => r.batchNum),
          resolvedItems.map(r => r.expDate),
          resolvedItems.map(r => r.itemQty),
          resolvedItems.map(r => r.freeQty),
          resolvedItems.map(r => r.pPrice),
          resolvedItems.map(r => r.pMrp),
          resolvedItems.map(r => r.pSelling),
          resolvedItems.map(r => r.discount),
          resolvedItems.map(r => r.taxableAmount),
          resolvedItems.map(r => r.itemGst),
          resolvedItems.map(r => r.cgstAmount),
          resolvedItems.map(r => r.sgstAmount),
          resolvedItems.map(r => r.igstAmount),
          resolvedItems.map(r => r.itemTotal),
        ]
      );

      // Link purchased medicines permanently to this supplier (and matching distributor) and clear pending restock order
      const purchasedMedIds = resolvedItems.map(r => r.medicineId).filter(id => Number.isInteger(id) && id > 0);
      if (purchasedMedIds.length > 0) {
        await client.query(
          `UPDATE medicines m
           SET preferred_supplier_id = $1,
               preferred_distributor_id = COALESCE(
                 (SELECT d.id FROM distributors d
                  JOIN suppliers s ON LOWER(TRIM(d.name)) = LOWER(TRIM(s.supplier_name))
                  WHERE d.pharmacy_id = $2 AND s.id = $1 LIMIT 1),
                 m.preferred_distributor_id
               ),
               pending_order_qty = NULL,
               pending_order_distributor_id = NULL,
               pending_order_date = NULL,
               updated_at = NOW()
           WHERE m.pharmacy_id = $2 AND m.id = ANY($3::int[])`,
          [supplier_id, pharmacyId, purchasedMedIds]
        );
      }

      // Update supplier outstanding balance in real time
      if (invBalance > 0) {
        await client.query(
          `UPDATE suppliers 
           SET current_balance = COALESCE(current_balance, 0) + $1,
               updated_at = NOW()
           WHERE id = $2 AND pharmacy_id = $3`,
          [invBalance, supplier_id, pharmacyId]
        );
      }

      await client.query('COMMIT');
      res.status(201).json({ success: true, data: invResult.rows[0] });
    } catch (error: any) {
      await client.query('ROLLBACK');
      console.error('Error creating purchase:', error);
      res.status(400).json({ success: false, message: error.message || 'Server error creating purchase' });
    } finally {
      client.release();
    }
  }

  static async recordPayment(req: AuthenticatedRequest, res: Response) {
    const client = await pool.connect();
    try {
      const pharmacyId = req.user!.pharmacyId;
      const purchaseId = parseInt(req.params.id, 10);
      const rawAmount = parseFloat(req.body?.amount);
      const mode = String(req.body?.payment_mode || 'CASH').trim().toUpperCase();
      const reference = req.body?.reference ? String(req.body.reference).trim() : '';

      if (!Number.isFinite(purchaseId) || purchaseId <= 0) {
        return res.status(400).json({ success: false, message: 'Invalid purchase invoice ID' });
      }
      if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
        return res.status(400).json({ success: false, message: 'Payment amount must be greater than 0' });
      }

      await client.query('BEGIN');

      const invRes = await client.query(
        `SELECT id, supplier_id, invoice_number, grand_total, paid_amount, balance_amount, payment_status, notes
         FROM purchase_invoices
         WHERE id = $1 AND pharmacy_id = $2
         FOR UPDATE`,
        [purchaseId, pharmacyId]
      );

      if (invRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: 'Purchase invoice not found' });
      }

      const inv = invRes.rows[0];
      const grandTotal = parseFloat(inv.grand_total || 0);
      const prevPaid = parseFloat(inv.paid_amount || 0);
      const prevBalance = Math.max(0, +(inv.balance_amount !== null && inv.balance_amount !== undefined ? parseFloat(inv.balance_amount) : (grandTotal - prevPaid)).toFixed(2));

      if (prevBalance <= 0.01) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'This invoice is already fully paid' });
      }

      const appliedAmount = Math.min(+rawAmount.toFixed(2), prevBalance);
      let newPaid = +(prevPaid + appliedAmount).toFixed(2);
      let newBalance = Math.max(0, +(prevBalance - appliedAmount).toFixed(2));
      let newStatus = 'PARTIAL';

      if (newBalance <= 0.01) {
        newBalance = 0;
        newPaid = +grandTotal.toFixed(2);
        newStatus = 'PAID';
      }

      const dateLabel = new Date().toISOString().split('T')[0];
      const paymentEntry = `[Paid ₹${appliedAmount.toFixed(2)} via ${mode}${reference ? ` (${reference})` : ''} on ${dateLabel}]`;
      const updatedNotes = inv.notes ? `${inv.notes}\n${paymentEntry}` : paymentEntry;

      const updatedInv = await client.query(
        `UPDATE purchase_invoices
         SET paid_amount = $1,
             balance_amount = $2,
             payment_status = $3,
             notes = $4,
             updated_at = NOW()
         WHERE id = $5 AND pharmacy_id = $6
         RETURNING *`,
        [newPaid, newBalance, newStatus, updatedNotes, purchaseId, pharmacyId]
      );

      if (inv.supplier_id && appliedAmount > 0) {
        await client.query(
          `UPDATE suppliers
           SET current_balance = GREATEST(0, COALESCE(current_balance, 0) - $1),
               updated_at = NOW()
           WHERE id = $2 AND pharmacy_id = $3`,
          [appliedAmount, inv.supplier_id, pharmacyId]
        );
      }

      await client.query('COMMIT');
      return res.json({ success: true, data: updatedInv.rows[0] });
    } catch (error: any) {
      await client.query('ROLLBACK');
      console.error('Error recording purchase payment:', error);
      return res.status(500).json({ success: false, message: error.message || 'Failed to record payment' });
    } finally {
      client.release();
    }
  }

  static async cancelPurchase(_req: AuthenticatedRequest, res: Response) {
    // Left empty, or basic soft delete.
    // The prompt says POST /cancel but also says do not implement dangerous logic.
    res.status(501).json({ success: false, message: 'Cancel purchase not fully implemented in Step 2' });
  }

  static async scanBill(req: AuthenticatedRequest, res: Response) {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, message: 'No bill image provided' });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ success: false, message: 'Gemini API Key is not configured on the server. Please add GEMINI_API_KEY to your backend .env file.' });
      }

      const { GoogleGenerativeAI } = require('@google/generative-ai');
      const genAI = new GoogleGenerativeAI(apiKey);


      const imageParts = [
        {
          inlineData: {
            data: req.file.buffer.toString("base64"),
            mimeType: req.file.mimetype
          }
        }
      ];

      const prompt = `You are a strict, verbatim OCR data-extraction engine for Indian wholesale pharmacy / medical purchase invoices.
Transcribe ONLY the exact text and numbers visibly printed on this bill image and return ONLY a valid JSON object matching this exact schema:
{
  "is_valid_bill": boolean,
  "supplier_name": "string or null",
  "supplier_gstin": "string or null",
  "supplier_dl": "string or null",
  "supplier_phone": "string or null",
  "supplier_email": "string or null",
  "supplier_address": "string or null",
  "place_of_supply": "string or null",
  "invoice_number": "string or null",
  "invoice_date": "YYYY-MM-DD or null",
  "invoice_discount": number,
  "bank_name": "string or null",
  "bank_account": "string or null",
  "ifsc_code": "string or null",
  "upi_id": "string or null",
  "items": [
    {
      "medicine_name": "exact product/medicine name as printed on the line item",
      "hsn_code": "string or null",
      "batch_number": "exact batch/lot number as printed or null",
      "expiry_date": "YYYY-MM-DD or null",
      "quantity": number,
      "free_quantity": number,
      "purchase_price": number,
      "mrp": number,
      "discount": number,
      "gst_rate": number or null,
      "cgst_amount": number,
      "sgst_amount": number,
      "igst_amount": number,
      "line_total": number or null
    }
  ]
}

STRICT ANTI-HALLUCINATION & INDIAN INVOICE RULES:
1. Extract ONLY fields and line items visibly printed on the bill. NEVER invent, guess, or add extra items or batches that are not printed.
2. Preserve "medicine_name" and "batch_number" verbatim as printed on the invoice row (extract ALL rows, never skip the last row).
3. Indian invoice dates are DD-MM-YYYY or DD/MM/YYYY! Convert carefully to YYYY-MM-DD (e.g., "06-02-2026" is 6th Feb 2026 -> "2026-02-06", NEVER swap month & day).
4. If a string/date field is missing or unreadable, return null. Never return "DEFAULT" or placeholder text.
5. For "expiry_date": convert printed MM/YY or MM-YYYY or Mon-YY to "YYYY-MM-01" (e.g., "06/28" -> "2028-06-01"). Return null if missing.
6. CRITICAL QTY RULE: Extract printed "Qty" / "quantity" and "Free" / "free_quantity" separately (if written "10+1", quantity=10 and free_quantity=1). If the invoice table has NO separate Qty column (only Rate, Free, CGST/SGST, Total), compute billed integer quantity from (line_total - tax_amount) / purchase_price rounded to the nearest integer >= 1 (e.g., Rate 120, CGST 5.88, SGST 5.88, Total 246.75 -> taxable ~235 -> quantity=2; Rate 80, Total 252 -> taxable 240 -> quantity=3).
7. CRITICAL GST RULE (PERCENTAGE vs RUPEE AMOUNT):
   - NEVER put rupee tax amounts (like 5.88, 11.76, 13.20, 26.40) into "gst_rate"!
   - Put rupee CGST/SGST/IGST column amounts into "cgst_amount", "sgst_amount", "igst_amount".
   - Put ONLY the GST percentage slab (0, 5, 12, 18, or 28) into "gst_rate". If only rupee tax amounts and line_total are printed without a % column, derive gst_rate = nearest standard slab of ((cgst_amount + sgst_amount + igst_amount) / (line_total - tax)) * 100 (e.g., 11.76/235 -> 5; 26.40/220 -> 12; 12.00/240 -> 5).
8. Extract seller/supplier details (from the top issuer header, NOT "Bill To" buyer): GSTIN, DL No, Phone, Email, Address, Bank Details, UPI ID, Place of Supply, and bottom summary Discount as "invoice_discount" (0 if none).
9. Set "is_valid_bill" to false ONLY if the image is clearly not an invoice/bill.`;

      let result;
      let lastError;
      const PER_MODEL_TIMEOUT_MS = 12000;
      const modelCandidates: Array<{ name: string; disableThinking: boolean }> = [
        { name: 'gemini-3.5-flash-lite', disableThinking: false },
        { name: 'gemini-flash-lite-latest', disableThinking: false },
        { name: 'gemini-3-flash-preview', disableThinking: true },
        { name: 'gemini-flash-latest', disableThinking: true },
      ];

      for (const candidate of modelCandidates) {
        try {
          const generationConfig: any = {
            temperature: 0,
            responseMimeType: 'application/json',
          };
          if (candidate.disableThinking) {
            generationConfig.thinkingConfig = { thinkingBudget: 0 };
          }
          const aiModel = genAI.getGenerativeModel({
            model: candidate.name,
            generationConfig,
          });
          result = await Promise.race([
            aiModel.generateContent([prompt, ...imageParts]),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error(`Model ${candidate.name} timed out after ${PER_MODEL_TIMEOUT_MS}ms`)), PER_MODEL_TIMEOUT_MS)
            ),
          ]);
          break; // Success! Exit the loop
        } catch (err: any) {
          console.log(`Model ${candidate.name} failed:`, err.message);
          lastError = err;
          // Continue to next model in the list
        }
      }
      
      if (!result) {
        throw lastError || new Error('All AI models failed');
      }
      let text = result.response.text();
      
      // Clean up markdown json formatting if present
      text = text.replace(/```json/gi, '').replace(/```/gi, '').trim();
      
      let parsedData;
      try {
        parsedData = JSON.parse(text);
      } catch(e) {
        throw new Error('AI returned invalid JSON: ' + text);
      }

      if (parsedData?.is_valid_bill === false) {
        return res.status(400).json({
          success: false,
          message: 'Uploaded image does not appear to be a valid purchase invoice/bill.',
        });
      }

      const rawItems = Array.isArray(parsedData?.items) ? parsedData.items : [];
      const STANDARD_GST_SLABS = [0, 5, 12, 18, 28];
      const strOrNull = (v: any) => (v && String(v).trim() && String(v).trim().toLowerCase() !== 'null' ? String(v).trim() : null);
      const nonNegNum = (v: any) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);

      const sanitizedData = {
        supplier_name: strOrNull(parsedData?.supplier_name),
        supplier_gstin: strOrNull(parsedData?.supplier_gstin),
        supplier_dl: strOrNull(parsedData?.supplier_dl),
        supplier_phone: strOrNull(parsedData?.supplier_phone),
        supplier_email: strOrNull(parsedData?.supplier_email),
        supplier_address: strOrNull(parsedData?.supplier_address),
        place_of_supply: strOrNull(parsedData?.place_of_supply),
        invoice_number: strOrNull(parsedData?.invoice_number),
        invoice_date: strOrNull(parsedData?.invoice_date),
        invoice_discount: nonNegNum(parsedData?.invoice_discount),
        bank_name: strOrNull(parsedData?.bank_name),
        bank_account: strOrNull(parsedData?.bank_account),
        ifsc_code: strOrNull(parsedData?.ifsc_code),
        upi_id: strOrNull(parsedData?.upi_id),
        items: rawItems
          .filter((item: any) => item && typeof item.medicine_name === 'string' && item.medicine_name.trim().length > 0)
          .map((item: any) => {
            const pPrice = nonNegNum(item.purchase_price);
            const cgstAmt = nonNegNum(item.cgst_amount);
            const sgstAmt = nonNegNum(item.sgst_amount);
            const igstAmt = nonNegNum(item.igst_amount);
            const taxSum = +(cgstAmt + sgstAmt + igstAmt).toFixed(2);
            const lineTotal =
              item.line_total !== null && item.line_total !== undefined && Number.isFinite(Number(item.line_total))
                ? Math.max(0, Number(item.line_total))
                : null;

            let qty = nonNegNum(item.quantity);
            // Rescue missing Qty when invoice omitted a Qty column but printed Rate & Total
            if (qty === 0 && pPrice > 0 && lineTotal !== null && lineTotal > taxSum) {
              const taxableBase = lineTotal - taxSum;
              const derivedQty = Math.round(taxableBase / pPrice);
              if (derivedQty >= 1) {
                qty = derivedQty;
              }
            }

            let gstRate: number | null =
              item.gst_rate !== null && item.gst_rate !== undefined && Number.isFinite(Number(item.gst_rate))
                ? Math.max(0, Number(item.gst_rate))
                : null;

            // Prevent rupee tax amounts (e.g. 11.76, 26.40) from polluting gst_rate %
            if (taxSum > 0 && lineTotal !== null && lineTotal > taxSum) {
              const taxableBase = lineTotal - taxSum;
              const pctFromAmount = (taxSum / taxableBase) * 100;
              const nearestSlab = STANDARD_GST_SLABS.reduce((best, slab) =>
                Math.abs(slab - pctFromAmount) < Math.abs(best - pctFromAmount) ? slab : best
              , STANDARD_GST_SLABS[0]);
              if (gstRate === null || (!STANDARD_GST_SLABS.includes(gstRate) && Math.abs(nearestSlab - pctFromAmount) <= 1.5)) {
                gstRate = nearestSlab;
              }
            }

            return {
              medicine_name: String(item.medicine_name).trim(),
              batch_number: strOrNull(item.batch_number),
              expiry_date: strOrNull(item.expiry_date),
              quantity: qty,
              free_quantity: nonNegNum(item.free_quantity),
              purchase_price: pPrice,
              mrp: nonNegNum(item.mrp),
              discount: nonNegNum(item.discount),
              gst_rate: gstRate,
              cgst_amount: cgstAmt,
              sgst_amount: sgstAmt,
              igst_amount: igstAmt,
              hsn_code: strOrNull(item.hsn_code),
              line_total: lineTotal,
            };
          }),
      };

      return res.json({ success: true, data: sanitizedData });
    } catch (error: any) {
      console.error('AI Scan Error:', error);
      return res.status(500).json({ success: false, message: error.message || 'Failed to scan bill using AI' });
    }
  }
}
