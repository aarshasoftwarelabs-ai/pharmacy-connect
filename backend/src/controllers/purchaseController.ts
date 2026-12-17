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
                s.mobile as supplier_mobile, s.city as supplier_city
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
                s.mobile as supplier_mobile, s.city as supplier_city, s.address as supplier_address,
                s.bank_name as supplier_bank, s.account_number as supplier_account, s.ifsc_code as supplier_ifsc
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

      // Process items
      for (const item of items) {
        let medicineId = item.medicine_id ? parseInt(item.medicine_id) : null;

        if (medicineId) {
          const ownMedCheck = await client.query(
            'SELECT id FROM medicines WHERE id = $1 AND pharmacy_id = $2',
            [medicineId, pharmacyId]
          );
          if (ownMedCheck.rows.length === 0) {
            throw new Error(`Medicine ID ${medicineId} not found in this pharmacy store`);
          }
        }

        // Auto find or create medicine if needed
        if (!medicineId && item.medicine_name) {
          const medFind = await client.query(
            'SELECT id FROM medicines WHERE pharmacy_id = $1 AND LOWER(TRIM(name)) = LOWER(TRIM($2))',
            [pharmacyId, item.medicine_name]
          );
          if (medFind.rows.length > 0) {
            medicineId = medFind.rows[0].id;
          } else {
            const autoPPrice = parseFloat(item.purchase_price) || 0;
            const autoMrp = parseFloat(item.mrp) || autoPPrice;
            const autoSelling = parseFloat(item.selling_price) || autoMrp;
            const autoGst = normalizeGstRate(item.gst_rate);
            const medInsert = await client.query(
              `INSERT INTO medicines (pharmacy_id, name, manufacturer, hsn_code, unit, mrp, selling_price, gst_rate, current_stock)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0) RETURNING id`,
              [pharmacyId, item.medicine_name.trim(), item.manufacturer || 'Pharma Co.', item.hsn_code || '30049099', item.unit || 'Strip', autoMrp, autoSelling, autoGst]
            );
            medicineId = medInsert.rows[0].id;
          }
        }

        if (!medicineId) {
          throw new Error(`Medicine name or valid ID is required for each item`);
        }

        const itemQty = parseInt(item.quantity) || 0;
        const freeQty = parseInt(item.free_quantity) || 0;
        const totalQty = itemQty + freeQty;

        if (totalQty <= 0) {
          throw new Error('Total quantity (Quantity + Free) must be greater than 0');
        }

        const batchNum = (item.batch_number || 'DEFAULT').toUpperCase().trim();
        const expDate = item.expiry_date || new Date(Date.now() + 365*24*3600*1000).toISOString().split('T')[0];
        const pPrice = parseFloat(item.purchase_price) || 0;
        const pMrp = parseFloat(item.mrp) || pPrice;
        const pSelling = parseFloat(item.selling_price) || pMrp;

        // Effective Landed Cost: If scheme free units exist (e.g. 10 + 1 Free Scheme),
        // weighted net purchase price per unit = (itemQty * pPrice) / totalQty
        const effectivePrice = totalQty > 0 ? Number(((itemQty * pPrice) / totalQty).toFixed(2)) : pPrice;

        let previousQuantity = 0;
        let batchId;
        
        const batchCheck = await client.query(
          'SELECT id, quantity, available_quantity FROM medicine_batches WHERE medicine_id = $1 AND batch_number = $2 AND pharmacy_id = $3 FOR UPDATE',
          [medicineId, batchNum, pharmacyId]
        );

        if (batchCheck.rows.length > 0) {
          batchId = batchCheck.rows[0].id;
          previousQuantity = batchCheck.rows[0].available_quantity || 0;
          await client.query(
            `UPDATE medicine_batches 
             SET quantity = quantity + $1, 
                 available_quantity = available_quantity + $1,
                 purchase_price = $2,
                 mrp = $3,
                 selling_price = $4,
                 expiry_date = $5
             WHERE id = $6 AND pharmacy_id = $7`,
            [totalQty, effectivePrice, pMrp, pSelling, expDate, batchId, pharmacyId]
          );
        } else {
          const newBatch = await client.query(
            `INSERT INTO medicine_batches (
              medicine_id, pharmacy_id, batch_number, expiry_date,
              purchase_price, mrp, selling_price, quantity, available_quantity
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
            [
              medicineId, pharmacyId, batchNum, expDate,
              effectivePrice, pMrp, pSelling, totalQty, totalQty
            ]
          );
          batchId = newBatch.rows[0].id;
        }

        // Update medicine current_stock and purchase_price with effective scheme price
        await client.query(
          `UPDATE medicines 
           SET current_stock = COALESCE(current_stock, 0) + $1,
               purchase_price = $2,
               updated_at = NOW()
           WHERE id = $3 AND pharmacy_id = $4`,
          [totalQty, effectivePrice, medicineId, pharmacyId]
        );

        // Record stock movement
        await client.query(
          `INSERT INTO stock_movements (
            pharmacy_id, medicine_id, batch_id, movement_type, reference_type, 
            reference_id, quantity, previous_quantity, new_quantity, created_by
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            pharmacyId, medicineId, batchId, 'PURCHASE', 'PURCHASE_INVOICE',
            invoiceId, totalQty, previousQuantity, previousQuantity + totalQty, createdByUserId
          ]
        );

        // Insert purchase item
        const parsedItemTotal = parseFloat(item.total_amount);
        const itemTotal = Number.isFinite(parsedItemTotal) ? parsedItemTotal : (pPrice * itemQty);
        const itemGst = normalizeGstRate(item.gst_rate);
        await client.query(
          `INSERT INTO purchase_items (
            purchase_invoice_id, medicine_id, batch_id, batch_number, expiry_date,
            quantity, free_quantity, purchase_price, mrp, selling_price,
            discount, taxable_amount, gst_rate, cgst_amount, sgst_amount, igst_amount, total_amount
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
          [
            invoiceId, medicineId, batchId, batchNum, expDate,
            itemQty, freeQty, pPrice, pMrp, pSelling,
            item.discount ?? 0, item.taxable_amount ?? itemTotal, itemGst,
            item.cgst_amount ?? 0, item.sgst_amount ?? 0, item.igst_amount ?? 0, itemTotal
          ]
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
  "invoice_number": "string or null",
  "invoice_date": "YYYY-MM-DD or null",
  "items": [
    {
      "medicine_name": "exact product/medicine name as printed on the line item",
      "batch_number": "exact batch/lot number as printed or null",
      "expiry_date": "YYYY-MM-DD or null",
      "quantity": number,
      "free_quantity": number,
      "purchase_price": number,
      "mrp": number,
      "discount": number,
      "gst_rate": number or null,
      "hsn_code": "string or null",
      "line_total": number or null
    }
  ]
}

STRICT ANTI-HALLUCINATION RULES:
1. Extract ONLY fields and line items visibly printed on the bill. NEVER invent, guess, autocomplete, or add extra items, medicines, batches, rates, discounts, or taxes that are not printed.
2. Preserve "medicine_name" and "batch_number" verbatim as printed on the invoice row (keep exact spelling/strength/pack suffix shown; do NOT correct or substitute names).
3. If a string/date field ("supplier_name", "invoice_number", "invoice_date", "batch_number", "expiry_date", "hsn_code") is missing or unreadable, return null. Never return "DEFAULT" or placeholder values.
4. For "expiry_date": convert printed MM/YY or MM-YYYY or Mon-YY to "YYYY-MM-01" (for example "08/27" -> "2027-08-01"). If not printed or unreadable, return null.
5. For numbers ("quantity", "free_quantity", "purchase_price", "mrp", "discount"): extract the exact printed numeric value. If absent/blank, return 0. Do NOT default quantity to 1, and do NOT copy purchase_price into mrp when mrp is blank. If qty is written like "10+1", set quantity=10 and free_quantity=1.
6. For "gst_rate": extract the total GST percentage printed for that row (if CGST% + SGST% are shown separately, sum them; if IGST% is shown, use it). If no GST percentage is printed on the row, return null.
7. Set "is_valid_bill" to false if the image is NOT a purchase invoice/bill (e.g., blank page, random photo, selfie).`;

      let result;
      let lastError;
      const PER_MODEL_TIMEOUT_MS = 15000;
      const modelCandidates: Array<{ name: string; disableThinking: boolean }> = [
        { name: 'gemini-3-flash-preview', disableThinking: true },
        { name: 'gemini-3.5-flash-lite', disableThinking: false },
        { name: 'gemini-flash-lite-latest', disableThinking: false },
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
      const sanitizedData = {
        supplier_name: parsedData?.supplier_name ? String(parsedData.supplier_name).trim() : null,
        invoice_number: parsedData?.invoice_number ? String(parsedData.invoice_number).trim() : null,
        invoice_date: parsedData?.invoice_date ? String(parsedData.invoice_date).trim() : null,
        items: rawItems
          .filter((item: any) => item && typeof item.medicine_name === 'string' && item.medicine_name.trim().length > 0)
          .map((item: any) => ({
            medicine_name: String(item.medicine_name).trim(),
            batch_number: item.batch_number ? String(item.batch_number).trim() : null,
            expiry_date: item.expiry_date ? String(item.expiry_date).trim() : null,
            quantity: Number.isFinite(Number(item.quantity)) ? Math.max(0, Number(item.quantity)) : 0,
            free_quantity: Number.isFinite(Number(item.free_quantity)) ? Math.max(0, Number(item.free_quantity)) : 0,
            purchase_price: Number.isFinite(Number(item.purchase_price)) ? Math.max(0, Number(item.purchase_price)) : 0,
            mrp: Number.isFinite(Number(item.mrp)) ? Math.max(0, Number(item.mrp)) : 0,
            discount: Number.isFinite(Number(item.discount)) ? Math.max(0, Number(item.discount)) : 0,
            gst_rate:
              item.gst_rate !== null && item.gst_rate !== undefined && Number.isFinite(Number(item.gst_rate))
                ? Math.max(0, Number(item.gst_rate))
                : null,
            hsn_code: item.hsn_code ? String(item.hsn_code).trim() : null,
            line_total:
              item.line_total !== null && item.line_total !== undefined && Number.isFinite(Number(item.line_total))
                ? Math.max(0, Number(item.line_total))
                : null,
          })),
      };

      return res.json({ success: true, data: sanitizedData });
    } catch (error: any) {
      console.error('AI Scan Error:', error);
      return res.status(500).json({ success: false, message: error.message || 'Failed to scan bill using AI' });
    }
  }
}
