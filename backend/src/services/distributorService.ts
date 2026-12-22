import pool from '../config/database';

export class DistributorService {
  private static async ensureDistributorsTable() {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS distributors (
        id SERIAL PRIMARY KEY,
        pharmacy_id INTEGER NOT NULL REFERENCES pharmacies(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        email VARCHAR(255),
        whatsapp_number VARCHAR(50),
        address TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_distributors_pharmacy ON distributors(pharmacy_id);
    `);
  }

  private static formatSupplierAddress(supplier: any): string | null {
    const parts = [supplier.address, supplier.city, supplier.state]
      .map((v: any) => (v ? String(v).trim() : ''))
      .filter(Boolean);
    return parts.length > 0 ? parts.join(', ') : null;
  }

  static async syncSupplierToDistributor(pharmacyId: number, supplier: any) {
    const name = supplier?.supplier_name ? String(supplier.supplier_name).trim() : '';
    if (!name) return null;

    const email = supplier.email ? String(supplier.email).trim() : null;
    const whatsappNumber = supplier.mobile
      ? String(supplier.mobile).trim()
      : (supplier.alternate_phone ? String(supplier.alternate_phone).trim() : null);
    const address = this.formatSupplierAddress(supplier);

    await this.ensureDistributorsTable();
    const existing = await pool.query(
      `SELECT id FROM distributors WHERE pharmacy_id = $1 AND LOWER(TRIM(name)) = LOWER(TRIM($2)) LIMIT 1`,
      [pharmacyId, name]
    );

    if (existing.rows.length > 0) {
      const updated = await pool.query(
        `UPDATE distributors
         SET name = $1,
             email = COALESCE($2, email),
             whatsapp_number = COALESCE($3, whatsapp_number),
             address = COALESCE($4, address),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $5 AND pharmacy_id = $6
         RETURNING id, name, email, whatsapp_number as "whatsappNumber", address,
                   created_at as "createdAt", updated_at as "updatedAt"`,
        [name, email, whatsappNumber, address, existing.rows[0].id, pharmacyId]
      );
      return updated.rows[0];
    }

    const inserted = await pool.query(
      `INSERT INTO distributors (pharmacy_id, name, email, whatsapp_number, address)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, email, whatsapp_number as "whatsappNumber", address,
                 created_at as "createdAt", updated_at as "updatedAt"`,
      [pharmacyId, name, email, whatsappNumber, address]
    );
    return inserted.rows[0];
  }

  static async syncDistributorToSupplier(pharmacyId: number, distributor: any) {
    const name = distributor?.name ? String(distributor.name).trim() : '';
    if (!name) return;

    const existing = await pool.query(
      `SELECT id FROM suppliers WHERE pharmacy_id = $1 AND LOWER(TRIM(supplier_name)) = LOWER(TRIM($2)) LIMIT 1`,
      [pharmacyId, name]
    );
    if (existing.rows.length > 0) return;

    const email = distributor.email ? String(distributor.email).trim() : null;
    const mobile = distributor.whatsappNumber ? String(distributor.whatsappNumber).trim() : null;
    const address = distributor.address ? String(distributor.address).trim() : null;

    await pool.query(
      `INSERT INTO suppliers (pharmacy_id, supplier_name, mobile, email, address, status)
       VALUES ($1, $2, $3, $4, $5, 'ACTIVE')`,
      [pharmacyId, name, mobile, email, address]
    );
  }

  static async getDistributors(pharmacyId: number) {
    try {
      const missingSuppliersRes = await pool.query(
        `SELECT s.supplier_name, s.email, s.mobile, s.alternate_phone, s.address, s.city, s.state
         FROM suppliers s
         WHERE s.pharmacy_id = $1
           AND s.status = 'ACTIVE'
           AND NOT EXISTS (
             SELECT 1 FROM distributors d
             WHERE d.pharmacy_id = $1 AND LOWER(TRIM(d.name)) = LOWER(TRIM(s.supplier_name))
           )
         ORDER BY s.supplier_name ASC`,
        [pharmacyId]
      );
      if (missingSuppliersRes.rows.length > 0) {
        for (const s of missingSuppliersRes.rows) {
          await this.syncSupplierToDistributor(pharmacyId, s);
        }
      }

      const query = `
        SELECT id, name, email, whatsapp_number as "whatsappNumber", address,
               created_at as "createdAt", updated_at as "updatedAt"
        FROM distributors
        WHERE pharmacy_id = $1
        ORDER BY name ASC;
      `;
      const result = await pool.query(query, [pharmacyId]);
      return result.rows;
    } catch (err: any) {
      if (err.code === '42P01') { // relation does not exist
        await this.ensureDistributorsTable();
        return [];
      }
      console.error('Error in getDistributors:', err);
      return [];
    }
  }

  static async createDistributor(pharmacyId: number, data: any) {
    try {
      const query = `
        INSERT INTO distributors (pharmacy_id, name, email, whatsapp_number, address)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING id, name, email, whatsapp_number as "whatsappNumber", address,
                  created_at as "createdAt", updated_at as "updatedAt";
      `;
      const values = [pharmacyId, data.name, data.email || null, data.whatsappNumber || null, data.address || null];
      const result = await pool.query(query, values);
      try {
        await this.syncDistributorToSupplier(pharmacyId, result.rows[0]);
      } catch (syncErr) {
        console.warn('Non-blocking supplier sync warning:', syncErr);
      }
      return result.rows[0];
    } catch (err: any) {
      if (err.code === '42P01') {
        await this.ensureDistributorsTable();
        const query = `
          INSERT INTO distributors (pharmacy_id, name, email, whatsapp_number, address)
          VALUES ($1, $2, $3, $4, $5)
          RETURNING id, name, email, whatsapp_number as "whatsappNumber", address,
                    created_at as "createdAt", updated_at as "updatedAt";
        `;
        const values = [pharmacyId, data.name, data.email || null, data.whatsappNumber || null, data.address || null];
        const result = await pool.query(query, values);
        return result.rows[0];
      }
      throw err;
    }
  }

  static async updateDistributor(id: number, pharmacyId: number, data: any) {
    try {
      const query = `
        UPDATE distributors
        SET name = COALESCE($1, name),
            email = COALESCE($2, email),
            whatsapp_number = COALESCE($3, whatsapp_number),
            address = COALESCE($4, address),
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $5 AND pharmacy_id = $6
        RETURNING id, name, email, whatsapp_number as "whatsappNumber", address,
                  created_at as "createdAt", updated_at as "updatedAt";
      `;
      const values = [
        data.name !== undefined ? data.name : null,
        data.email !== undefined ? (data.email || null) : null,
        data.whatsappNumber !== undefined ? (data.whatsappNumber || null) : null,
        data.address !== undefined ? (data.address || null) : null,
        id,
        pharmacyId
      ];
      const result = await pool.query(query, values);
      return result.rows[0];
    } catch (err: any) {
      if (err.code === '42P01') {
        await this.ensureDistributorsTable();
        return null;
      }
      throw err;
    }
  }

  static async deleteDistributor(id: number, pharmacyId: number) {
    try {
      const query = `
        DELETE FROM distributors
        WHERE id = $1 AND pharmacy_id = $2
      `;
      await pool.query(query, [id, pharmacyId]);
    } catch (err: any) {
      if (err.code === '42P01') {
        await this.ensureDistributorsTable();
        return;
      }
      throw err;
    }
  }

  // Fetch expiring medicines and batches within specified days, enriched with latest Purchase Distributor / Agency
  static async getExpiringMedicines(pharmacyId: number, days: number = 90) {
    await this.ensureDistributorsTable();
    const query = `
      SELECT 
        m.id as "medicineId",
        m.name as "medicineName",
        m.generic_name as "genericName",
        m.category,
        m.manufacturer,
        m.current_stock as "currentStock",
        COALESCE(mb.id, 0) as "batchId",
        COALESCE(mb.batch_number, 'BATCH-DEF') as "batchNumber",
        COALESCE(mb.expiry_date, m.expiry_date) as "expiryDate",
        COALESCE(mb.available_quantity, m.current_stock) as "quantity",
        COALESCE(mb.purchase_price, m.selling_price * 0.7) as "purchasePrice",
        COALESCE(mb.mrp, m.selling_price) as "mrp",
        COALESCE(mb.selling_price, m.selling_price) as "sellingPrice",
        (COALESCE(mb.expiry_date, m.expiry_date) - CURRENT_DATE) as "daysRemaining",
        CASE 
          WHEN COALESCE(mb.expiry_date, m.expiry_date) < CURRENT_DATE THEN 'EXPIRED'
          WHEN (COALESCE(mb.expiry_date, m.expiry_date) - CURRENT_DATE) <= 30 THEN 'CRITICAL_30'
          WHEN (COALESCE(mb.expiry_date, m.expiry_date) - CURRENT_DATE) <= 60 THEN 'WARNING_60'
          ELSE 'UPCOMING_90'
        END as "expiryStatus",
        COALESCE(ps.id, sup."supplierId") as "supplierId",
        COALESCE(pd.id, sup."distributorId") as "distributorId",
        COALESCE(pd.name, ps.supplier_name, sup."distributorName") as "distributorName",
        COALESCE(NULLIF(TRIM(pd.whatsapp_number), ''), NULLIF(TRIM(ps.mobile), ''), sup."distributorPhone") as "distributorPhone",
        sup."lastInvoiceNumber"
      FROM medicines m
      LEFT JOIN distributors pd ON pd.id = m.preferred_distributor_id
      LEFT JOIN suppliers ps ON ps.id = m.preferred_supplier_id
      LEFT JOIN medicine_batches mb ON mb.medicine_id = m.id AND mb.available_quantity > 0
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
        LEFT JOIN medicines med ON pi.medicine_id = med.id
        LEFT JOIN distributors d ON d.pharmacy_id = $1 AND LOWER(TRIM(d.name)) = LOWER(TRIM(s.supplier_name))
        WHERE p.pharmacy_id = $1
          AND (
            pi.medicine_id = m.id
            OR (mb.id IS NOT NULL AND pi.batch_id = mb.id)
            OR (mb.batch_number IS NOT NULL AND UPPER(TRIM(COALESCE(pi.batch_number, ''))) = UPPER(TRIM(mb.batch_number)))
            OR LOWER(TRIM(COALESCE(med.name, ''))) = LOWER(TRIM(m.name))
          )
        ORDER BY
          CASE
            WHEN mb.id IS NOT NULL AND pi.batch_id = mb.id THEN 0
            WHEN mb.batch_number IS NOT NULL AND UPPER(TRIM(COALESCE(pi.batch_number, ''))) = UPPER(TRIM(mb.batch_number)) THEN 1
            WHEN pi.medicine_id = m.id THEN 2
            ELSE 3
          END ASC,
          p.invoice_date DESC NULLS LAST,
          pi.id DESC
        LIMIT 1
      ) sup ON TRUE
      WHERE m.pharmacy_id = $1
        AND COALESCE(mb.available_quantity, m.current_stock) > 0
        AND COALESCE(mb.expiry_date, m.expiry_date) IS NOT NULL
        AND COALESCE(mb.expiry_date, m.expiry_date) <= (CURRENT_DATE + ($2 * INTERVAL '1 day'))
      ORDER BY COALESCE(mb.expiry_date, m.expiry_date) ASC;
    `;
    const result = await pool.query(query, [pharmacyId, days]);
    return result.rows;
  }

  // Create a Return to Distributor Challan
  static async createReturnChallan(pharmacyId: number, data: {
    distributorId?: number;
    supplierId?: number;
    challanNumber?: string;
    returnDate?: string;
    reason?: string;
    items: Array<{
      medicineId: number;
      batchId?: number;
      medicineName: string;
      batchNumber: string;
      expiryDate: string;
      quantity: number;
      purchasePrice: number;
      reason?: string;
    }>;
  }) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      if (data.distributorId) {
        const dCheck = await client.query('SELECT id FROM distributors WHERE id = $1 AND pharmacy_id = $2', [data.distributorId, pharmacyId]);
        if (dCheck.rows.length === 0) throw new Error('Distributor not found in this pharmacy store');
      }
      if (data.supplierId) {
        const sCheck = await client.query('SELECT id FROM suppliers WHERE id = $1 AND pharmacy_id = $2', [data.supplierId, pharmacyId]);
        if (sCheck.rows.length === 0) throw new Error('Supplier not found in this pharmacy store');
      }

      const challanNumber = data.challanNumber || `RET-${Date.now().toString().slice(-6)}`;
      const returnDate = data.returnDate || new Date().toISOString().split('T')[0];
      const totalItems = data.items.reduce((sum, it) => sum + Math.max(0, Number(it.quantity) || 0), 0);
      const totalAmount = data.items.reduce((sum, it) => sum + (Math.max(0, Number(it.quantity) || 0) * Math.max(0, Number(it.purchasePrice) || 0)), 0);

      const returnRes = await client.query(`
        INSERT INTO distributor_returns (
          pharmacy_id, distributor_id, supplier_id, challan_number, return_date, 
          total_items, total_amount, status, reason
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING', $8)
        RETURNING *
      `, [
        pharmacyId,
        data.distributorId || null,
        data.supplierId || null,
        challanNumber,
        returnDate,
        totalItems,
        totalAmount,
        data.reason || 'EXPIRED_OR_NEAR_EXPIRY'
      ]);

      const createdReturn = returnRes.rows[0];

      // Insert items and adjust stock
      const insertedItems = [];
      for (const item of data.items) {
        const returnQty = Math.max(0, Number(item.quantity) || 0);
        if (returnQty <= 0) throw new Error('Return item quantity must be positive');
        const lineTotal = returnQty * Math.max(0, Number(item.purchasePrice) || 0);
        const itemRes = await client.query(`
          INSERT INTO distributor_return_items (
            return_id, medicine_id, medicine_name, batch_number, expiry_date, quantity, purchase_price, total_amount, reason
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
          RETURNING *
        `, [
          createdReturn.id,
          item.medicineId || null,
          item.medicineName,
          item.batchNumber,
          item.expiryDate,
          returnQty,
          Math.max(0, Number(item.purchasePrice) || 0),
          lineTotal,
          item.reason || data.reason || 'EXPIRED'
        ]);
        insertedItems.push(itemRes.rows[0]);

        // Decrement stock from batch (by batchId, batchNumber, or FEFO across active batches)
        if (item.batchId && item.batchId > 0) {
          await client.query(`
            UPDATE medicine_batches 
            SET quantity = GREATEST(0, quantity - $1),
                available_quantity = GREATEST(0, available_quantity - $1)
            WHERE id = $2 AND pharmacy_id = $3
          `, [returnQty, item.batchId, pharmacyId]);
        } else if (item.medicineId && item.batchNumber && item.batchNumber !== 'ALL-BATCHES' && item.batchNumber !== 'BATCH-DEF') {
          await client.query(`
            UPDATE medicine_batches 
            SET quantity = GREATEST(0, quantity - $1),
                available_quantity = GREATEST(0, available_quantity - $1)
            WHERE medicine_id = $2 AND pharmacy_id = $3 AND UPPER(TRIM(batch_number)) = UPPER(TRIM($4))
          `, [returnQty, item.medicineId, pharmacyId, item.batchNumber]);
        } else if (item.medicineId) {
          let remainingToDeduct = returnQty;
          const activeBatches = await client.query(
            `SELECT id, available_quantity FROM medicine_batches
             WHERE medicine_id = $1 AND pharmacy_id = $2 AND available_quantity > 0
             ORDER BY expiry_date ASC NULLS LAST, id ASC`,
            [item.medicineId, pharmacyId]
          );
          for (const b of activeBatches.rows) {
            if (remainingToDeduct <= 0) break;
            const avail = Number(b.available_quantity || 0);
            const take = Math.min(avail, remainingToDeduct);
            if (take > 0) {
              await client.query(
                `UPDATE medicine_batches
                 SET quantity = GREATEST(0, quantity - $1),
                     available_quantity = GREATEST(0, available_quantity - $1)
                 WHERE id = $2 AND pharmacy_id = $3`,
                [take, b.id, pharmacyId]
              );
              remainingToDeduct -= take;
            }
          }
        }

        // Decrement stock from medicines table
        if (item.medicineId) {
          await client.query(`
            UPDATE medicines
            SET current_stock = GREATEST(0, current_stock - $1)
            WHERE id = $2 AND pharmacy_id = $3
          `, [returnQty, item.medicineId, pharmacyId]);
        }
      }

      await client.query('COMMIT');
      return {
        ...createdReturn,
        items: insertedItems
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  // Get past return challans
  static async getReturnChallans(pharmacyId: number) {
    const query = `
      SELECT 
        dr.id, dr.challan_number as "challanNumber", dr.return_date as "returnDate",
        dr.total_items as "totalItems", dr.total_amount as "totalAmount", dr.status,
        dr.credit_note_number as "creditNoteNumber", dr.reason, dr.created_at as "createdAt",
        d.name as "distributorName",
        s.supplier_name as "supplierName",
        COALESCE(NULLIF(TRIM(d.whatsapp_number), ''), NULLIF(TRIM(s.mobile), ''), NULLIF(TRIM(s.alternate_phone), '')) as "distributorPhone",
        (
          SELECT COALESCE(json_agg(
            json_build_object(
              'id', dri.id,
              'medicineName', dri.medicine_name,
              'batchNumber', dri.batch_number,
              'expiryDate', dri.expiry_date,
              'quantity', dri.quantity,
              'purchasePrice', dri.purchase_price,
              'totalAmount', dri.total_amount,
              'reason', dri.reason
            )
          ), '[]'::json)
          FROM distributor_return_items dri
          WHERE dri.return_id = dr.id
        ) as items
      FROM distributor_returns dr
      LEFT JOIN distributors d ON d.id = dr.distributor_id
      LEFT JOIN suppliers s ON s.id = dr.supplier_id
      WHERE dr.pharmacy_id = $1
      ORDER BY dr.created_at DESC;
    `;
    const result = await pool.query(query, [pharmacyId]);
    return result.rows;
  }

  // Update return challan status (PENDING -> PICKED_UP -> CREDITED / SETTLED) & optional Credit Note number
  static async updateReturnChallanStatus(
    pharmacyId: number,
    returnId: number,
    data: { status: string; creditNoteNumber?: string }
  ) {
    const allowed = new Set(['PENDING', 'PICKED_UP', 'CREDITED', 'SETTLED']);
    const nextStatus = String(data.status || '').trim().toUpperCase();
    if (!allowed.has(nextStatus)) {
      const err: any = new Error('Invalid status. Allowed: PENDING, PICKED_UP, CREDITED, SETTLED');
      err.statusCode = 400;
      throw err;
    }

    const hasCn = data.creditNoteNumber !== undefined;
    const cnVal = hasCn && data.creditNoteNumber ? data.creditNoteNumber.trim() || null : null;

    const result = await pool.query(
      `UPDATE distributor_returns
       SET status = $1,
           credit_note_number = CASE WHEN $2::boolean THEN $3 ELSE credit_note_number END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $4 AND pharmacy_id = $5
       RETURNING id, challan_number as "challanNumber", return_date as "returnDate",
                 total_items as "totalItems", total_amount as "totalAmount", status,
                 credit_note_number as "creditNoteNumber", reason, created_at as "createdAt",
                 updated_at as "updatedAt"`,
      [nextStatus, hasCn, cnVal, returnId, pharmacyId]
    );

    if (result.rows.length === 0) return null;
    return result.rows[0];
  }
}
