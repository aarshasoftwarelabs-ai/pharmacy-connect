import pool from '../config/database';
import { lookupMasterMedicineByBarcode, lookupMasterMedicineByName } from '../data/masterMedicines';
import { liveScanService } from './liveScanService';
import { getIo } from '../socket';
import {
  generatePurchaseOrderPdf,
  PurchaseOrderPdfData,
  PurchaseOrderPdfItem,
  signPurchaseOrderPdfToken,
} from '../utils/purchaseOrderPdfGenerator';

const ALLOWED_CATEGORIES = ['Tablets', 'Capsules', 'Syrups', 'Injections', 'Ointments', 'Drops', 'Inhalers', 'Others'] as const;
const ALLOWED_GST_RATES = [5, 12, 18] as const;
const GEMINI_FLASH_MODELS = [
  'gemini-3-flash-preview',
  'gemini-3.8-flash',
  'gemini-flash-lite-latest',
  'gemini-flash-latest'
];
const SCHEDULE_H1_SALT_REGEX = /\b(alprazolam|balofloxacin|bedaquiline|buprenorphine|capreomycin|cefdinir|cefditoren|cefepime|cefixime|cefotaxime|cefpodoxime|ceftazidime|ceftriaxone|chlordiazepoxide|clofazimine|clobazam|clonazepam|clorazepate|cycloserine|delamanid|diazepam|diphenoxylate|doripenem|ertapenem|ethambutol|ethionamide|faropenem|flurazepam|gemifloxacin|imipenem|isoniazid|ketamine|levofloxacin|linezolid|lorazepam|meropenem|midazolam|moxifloxacin|nitrazepam|oxazepam|pentazocine|pyrazinamide|rifabutin|rifampicin|rifapentine|sparfloxacin|streptomycin|tigecycline|tramadol|zolpidem)\b/i;

const autofillCache = new Map<string, { data: any; expiresAt: number }>();

function normalizeCategory(raw: any): string {
  const clean = String(raw || '').trim().toLowerCase();
  const matched = ALLOWED_CATEGORIES.find(c => c.toLowerCase() === clean);
  if (matched) return matched;
  if (clean.includes('cap')) return 'Capsules';
  if (clean.includes('syr') || clean.includes('susp') || clean.includes('liq') || clean.includes('sol')) return 'Syrups';
  if (clean.includes('inj') || clean.includes('vial') || clean.includes('amp')) return 'Injections';
  if (clean.includes('oint') || clean.includes('cream') || clean.includes('gel')) return 'Ointments';
  if (clean.includes('drop')) return 'Drops';
  if (clean.includes('inhal') || clean.includes('rotacap') || clean.includes('resp')) return 'Inhalers';
  if (clean.includes('tab')) return 'Tablets';
  return 'Others';
}

export function normalizeGstRate(raw: any): number {
  const num = Number(raw);
  if (num === 18 || num === 28) return 18;
  if (num === 12) return 12;
  return 5;
}

async function generateWithGeminiFlash(
  contentParts: any[],
  options: { timeoutMs?: number; jsonMode?: boolean } = {}
): Promise<{ text: string; modelUsed: string } | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Gemini API key is not configured on server.');
  }

  const { GoogleGenerativeAI } = require('@google/generative-ai');
  const genAI = new GoogleGenerativeAI(apiKey);
  const timeoutMs = options.timeoutMs ?? 8000;

  for (const modelName of GEMINI_FLASH_MODELS) {
    try {
      const modelConfig: any = { model: modelName };
      if (options.jsonMode) {
        modelConfig.generationConfig = { responseMimeType: 'application/json', temperature: 0.1 };
      }
      const aiModel = genAI.getGenerativeModel(modelConfig);
      const generatePromise = aiModel.generateContent(contentParts);
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`Timeout on model ${modelName}`)), timeoutMs)
      );
      const result: any = await Promise.race([generatePromise, timeoutPromise]);
      const text = result?.response?.text?.();
      if (text && String(text).trim().length > 0) {
        return { text: String(text).replace(/```json/gi, '').replace(/```/gi, '').trim(), modelUsed: modelName };
      }
    } catch (err: any) {
      console.warn(`[Gemini Flash] Model ${modelName} failed:`, err?.message || err);
    }
  }
  return null;
}

export function parseExpiryDate(dateStr: any): string {
  if (!dateStr || String(dateStr).trim() === '') {
    const future = new Date();
    future.setFullYear(future.getFullYear() + 3);
    return `${future.getFullYear()}-12-31`;
  }
  const clean = String(dateStr).trim();
  const mmYyyy = clean.match(/^(\d{1,2})\/(\d{4})$/);
  if (mmYyyy) {
    const month = mmYyyy[1].padStart(2, '0');
    const year = mmYyyy[2];
    return `${year}-${month}-01`;
  }
  const mmYy = clean.match(/^(\d{1,2})\/(\d{2})$/);
  if (mmYy) {
    const month = mmYy[1].padStart(2, '0');
    const year = `20${mmYy[2]}`;
    return `${year}-${month}-01`;
  }
  const ddMmYyyy = clean.match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})$/);
  if (ddMmYyyy) {
    const day = ddMmYyyy[1].padStart(2, '0');
    const month = ddMmYyyy[2].padStart(2, '0');
    const year = ddMmYyyy[3];
    return `${year}-${month}-${day}`;
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(clean)) {
    return clean.split('T')[0];
  }
  const d = new Date(clean);
  if (!isNaN(d.getTime())) {
    return d.toISOString().split('T')[0];
  }
  const future = new Date();
  future.setFullYear(future.getFullYear() + 3);
  return `${future.getFullYear()}-12-31`;
}

function isPrivateOrDisallowedHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return true;
  if (host === 'localhost' || host === '::1' || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  const parts = host.split('.').map(Number);
  if (parts.length === 4 && parts.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) {
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

async function resolveUrlMedicineName(urlStr: string): Promise<string | null> {
  try {
    const parsed = new URL(urlStr);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || isPrivateOrDisallowedHost(parsed.hostname)) {
      return null;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(parsed.toString(), {
      signal: controller.signal,
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const text = await res.text();

    const isRealTitle = (t: string) => {
      const lower = t.toLowerCase().trim();
      return !lower.includes('giant qr') &&
             !lower.includes('me-qr') &&
             !lower.includes('qr code generator') &&
             !lower.includes('view qr') &&
             !lower.includes('free qr') &&
             !lower.includes('dynamic qr') &&
             !lower.includes('url / link') &&
             !lower.includes('qr scanner') &&
             lower.length > 0;
    };

    // 1. Check ALL twitter:title tags (ME-QR stores page default at top, and user custom title lower down)
    const twMatches = [
      ...Array.from(text.matchAll(/<meta[^>]*name=["']twitter:title["'][^>]*content=["']([^"']+)["']/gi)),
      ...Array.from(text.matchAll(/<meta[^>]*content=["']([^"']+)["'][^>]*name=["']twitter:title["']/gi))
    ];
    for (const match of twMatches) {
      if (match && match[1] && isRealTitle(match[1])) {
        return match[1].trim();
      }
    }

    // 2. Check ALL og:title tags
    const ogMatches = [
      ...Array.from(text.matchAll(/<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/gi)),
      ...Array.from(text.matchAll(/<meta[^>]*content=["']([^"']+)["'][^>]*property=["']og:title["']/gi))
    ];
    for (const match of ogMatches) {
      if (match && match[1] && isRealTitle(match[1])) {
        return match[1].trim();
      }
    }

    // 3. Check <title>
    const tm = text.match(/<title[^>]*>([^<]+)<\/title>/i);
    if (tm && isRealTitle(tm[1])) return tm[1].trim();
  } catch (_) {}
  return null;
}

export class MedicineService {
  static async getMedicines(pharmacyId: number) {
    const query = `
      SELECT m.id, m.pharmacy_id as "pharmacyId", m.name, m.generic_name as "genericName", 
             m.category, m.strength, m.sku, m.barcode, m.current_stock as "currentStock", 
             m.minimum_stock as "minimumStock", m.selling_price as "sellingPrice",
             COALESCE(
               NULLIF(m.purchase_price, 0),
               (SELECT mbp.purchase_price FROM medicine_batches mbp WHERE mbp.medicine_id = m.id AND mbp.pharmacy_id = $1 AND mbp.purchase_price > 0 ORDER BY mbp.id DESC LIMIT 1),
               (SELECT pi2.purchase_price FROM purchase_items pi2 JOIN purchase_invoices p2 ON p2.id = pi2.purchase_invoice_id WHERE p2.pharmacy_id = $1 AND pi2.medicine_id = m.id AND pi2.purchase_price > 0 ORDER BY pi2.id DESC LIMIT 1),
               0
             ) as "purchasePrice",
             COALESCE(m.mrp, m.selling_price) as "mrp",
             m.image_url as "imageUrl", m.hsn_code as "hsnCode", m.gst_rate as "gstRate",
             m.pack_size as "packSize", m.mfg_date as "mfgDate",
             m.manufacturer, m.expiry_date as "expiryDate", m.created_at as "createdAt", m.updated_at as "updatedAt",
             COALESCE(m.preferred_distributor_id, m.pending_order_distributor_id, sup."distributorId") as "preferredDistributorId",
             m.preferred_supplier_id as "preferredSupplierId",
             COALESCE(pd.name, ps.supplier_name, pod.name, sup."distributorName") as "distributorName",
             m.pending_order_qty as "pendingOrderQty",
             m.pending_order_distributor_id as "pendingOrderDistributorId",
             m.pending_order_date as "pendingOrderDate",
             pod.name as "pendingOrderDistributorName",
             COALESCE(mb_agg.batches, '[]'::json) as batches
      FROM medicines m
      LEFT JOIN distributors pd ON pd.id = m.preferred_distributor_id
      LEFT JOIN suppliers ps ON ps.id = m.preferred_supplier_id
      LEFT JOIN distributors pod ON pod.id = m.pending_order_distributor_id
      LEFT JOIN LATERAL (
        SELECT
          d.id as "distributorId",
          s.supplier_name as "distributorName"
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
      LEFT JOIN (
        SELECT mb.medicine_id,
               json_agg(
                 json_build_object(
                   'id', mb.id,
                   'batchNumber', mb.batch_number,
                   'expiryDate', mb.expiry_date,
                   'quantity', mb.quantity,
                   'availableQuantity', mb.available_quantity,
                   'purchasePrice', mb.purchase_price,
                   'mrp', mb.mrp,
                   'sellingPrice', mb.selling_price,
                   'barcode', mb.barcode
                 ) ORDER BY mb.expiry_date ASC
               ) as batches
        FROM medicine_batches mb
        WHERE mb.pharmacy_id = $1
        GROUP BY mb.medicine_id
      ) mb_agg ON mb_agg.medicine_id = m.id
      WHERE m.pharmacy_id = $1
      ORDER BY m.name ASC;
    `;
    const result = await pool.query(query, [pharmacyId]);
    return result.rows;
  }

  /**
   * Find in-stock substitute medicines with the same generic salt / composition
   */
  static async getSubstitutes(pharmacyId: number, genericName: string, excludeId?: number | string, strength?: string) {
    const cleanGeneric = (genericName || '').trim();
    if (!cleanGeneric || cleanGeneric.toLowerCase() === 'general formulation') {
      return [];
    }

    const query = `
      SELECT m.id, m.pharmacy_id as "pharmacyId", m.name, m.generic_name as "genericName", 
             m.category, m.strength, m.sku, m.barcode, m.current_stock as "currentStock", 
             m.minimum_stock as "minimumStock", m.selling_price as "sellingPrice",
             COALESCE(
               NULLIF(m.purchase_price, 0),
               (SELECT mbp.purchase_price FROM medicine_batches mbp WHERE mbp.medicine_id = m.id AND mbp.pharmacy_id = $1 AND mbp.purchase_price > 0 ORDER BY mbp.id DESC LIMIT 1),
               (SELECT pi2.purchase_price FROM purchase_items pi2 JOIN purchase_invoices p2 ON p2.id = pi2.purchase_invoice_id WHERE p2.pharmacy_id = $1 AND pi2.medicine_id = m.id AND pi2.purchase_price > 0 ORDER BY pi2.id DESC LIMIT 1),
               0
             ) as "purchasePrice",
             COALESCE(m.mrp, m.selling_price) as "mrp",
             m.manufacturer, m.expiry_date as "expiryDate"
      FROM medicines m
      WHERE m.pharmacy_id = $1 
        AND m.current_stock > 0
        AND ($2::text IS NULL OR $2::text = '' OR m.id::text <> $2::text)
        AND (
          LOWER(TRIM(m.generic_name)) = LOWER(TRIM($3))
          OR LOWER(m.generic_name) ILIKE '%' || LOWER(TRIM($3)) || '%'
          OR LOWER(TRIM($3)) ILIKE '%' || LOWER(m.generic_name) || '%'
        )
      ORDER BY 
        CASE WHEN $4::text IS NOT NULL AND LOWER(TRIM(COALESCE(m.strength, ''))) = LOWER(TRIM($4)) THEN 0 ELSE 1 END,
        m.current_stock DESC,
        m.selling_price ASC
      LIMIT 10;
    `;

    const result = await pool.query(query, [
      pharmacyId, 
      excludeId ? String(excludeId) : null, 
      cleanGeneric,
      strength ? String(strength).trim() : null
    ]);
    return result.rows;
  }

  /**
   * Get medicines below minimum stock limit (Auto Shortage / Kammi-Book)
   */
  static async getShortageMedicines(pharmacyId: number) {
    const query = `
      SELECT m.id, m.pharmacy_id as "pharmacyId", m.name, m.generic_name as "genericName", 
             m.category, m.strength, m.sku, m.barcode, m.current_stock as "currentStock", 
             m.minimum_stock as "minimumStock", m.selling_price as "sellingPrice",
             m.purchase_price as "purchasePrice",
             COALESCE(m.mrp, m.selling_price) as "mrp",
             m.manufacturer, m.expiry_date as "expiryDate",
             GREATEST(10, (m.minimum_stock * 2) - m.current_stock) as "suggestedReorderQty"
      FROM medicines m
      WHERE m.pharmacy_id = $1 
        AND m.current_stock <= m.minimum_stock
      ORDER BY m.current_stock ASC, m.name ASC;
    `;
    const result = await pool.query(query, [pharmacyId]);
    return result.rows;
  }

  static async lookupBarcode(pharmacyId: number, barcode: string) {
    const clean = (barcode || '').trim();
    if (!clean) return { found: false, message: 'Barcode is empty' };

    // 1. Check in pharmacy's own medicines
    const ownRes = await pool.query(
      `SELECT m.*, COALESCE(m.mrp, m.selling_price) as mrp
       FROM medicines m 
       WHERE m.pharmacy_id = $1 AND (m.barcode = $2 OR m.sku = $2)
       LIMIT 1`,
      [pharmacyId, clean]
    );
    if (ownRes.rows.length > 0) {
      const row = ownRes.rows[0];
      return {
        found: true,
        isExistingInPharmacy: true,
        medicine: {
          id: row.id,
          name: row.name,
          genericName: row.generic_name,
          category: row.category,
          strength: row.strength,
          mrp: Number(row.mrp) || Number(row.selling_price),
          sellingPrice: Number(row.selling_price),
          currentStock: row.current_stock,
          barcode: row.barcode,
          manufacturer: row.manufacturer,
          hsnCode: row.hsn_code,
          gstRate: row.gst_rate,
          expiryDate: row.expiry_date ? String(row.expiry_date).split('T')[0] : '2028-12-31'
        }
      };
    }

    // 2. Check in MASTER_MEDICINES (shared public reference catalog; do NOT leak other pharmacies' DB records)
    const master = lookupMasterMedicineByBarcode(clean);
    if (master) {
      return {
        found: true,
        isExistingInPharmacy: false,
        medicine: {
          name: master.name,
          genericName: master.genericName,
          category: master.category,
          strength: master.strength,
          dosageForm: master.dosageForm,
          packSize: master.packSize,
          manufacturer: master.manufacturer,
          mrp: master.mrp,
          sellingPrice: master.sellingPrice,
          purchasePrice: Math.round(master.sellingPrice * 0.75 * 100) / 100,
          currentStock: 20,
          barcode: clean,
          hsnCode: master.hsnCode,
          gstRate: master.gstRate,
          expiryDate: '2028-12-31'
        }
      };
    }

    // 4. If barcode is an HTTP/HTTPS URL, resolve real title dynamically (e.g. ME-QR medicine box QR codes)
    if (clean.startsWith('http://') || clean.startsWith('https://')) {
      const resolvedName = await resolveUrlMedicineName(clean);
      if (resolvedName) {
        return {
          found: true,
          isExistingInPharmacy: false,
          medicine: {
            name: resolvedName,
            genericName: '',
            category: 'Tablets',
            strength: '',
            dosageForm: 'Tablet',
            packSize: '10 tablets',
            manufacturer: '',
            mrp: 0.0,
            sellingPrice: 0.0,
            purchasePrice: 0.0,
            currentStock: 10,
            barcode: clean,
            hsnCode: '30049099',
            gstRate: 5,
            expiryDate: ''
          }
        };
      }
    }

    // 5. Unknown barcode: do NOT return fake dummy values
    return {
      found: false,
      isExistingInPharmacy: false,
      barcode: clean,
      message: 'Barcode not found in database or master catalog'
    };
  }

  static async createMedicine(pharmacyId: number, data: any) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // 1. Resolve valid pharmacyId: strictly require an existing authenticated store ID
      const targetPharmacyId = Number(pharmacyId);
      if (!Number.isInteger(targetPharmacyId) || targetPharmacyId <= 0) {
        throw new Error('Authenticated pharmacy store context is required');
      }
      const pharmCheck = await client.query(`SELECT id FROM pharmacies WHERE id = $1`, [targetPharmacyId]);
      if (pharmCheck.rows.length === 0) {
        throw new Error('Registered pharmacy store not found');
      }

      const cleanBarcode = data.barcode && String(data.barcode).trim() !== '' 
        ? String(data.barcode).trim() 
        : `890${String(targetPharmacyId).padStart(3, '0').slice(-3)}${String(Math.floor(Math.random() * 900000) + 100000)}`;

      const sellingPrice = Number(data.sellingPrice) || 0;
      const mrp = Number(data.mrp) || (sellingPrice > 0 ? Math.round(sellingPrice * 1.15) : 0);
      const currentStock = Math.max(0, Number(data.currentStock) || 0);
      const minimumStock = data.minimumStock !== undefined && data.minimumStock !== null ? Number(data.minimumStock) : 10;
      const gstRate = normalizeGstRate(data.gstRate);
      const parsedExpiry = parseExpiryDate(data.expiryDate);

      // Safe unique SKU so constraint never fails
      const cleanSku = data.sku && String(data.sku).trim() !== '' 
        ? String(data.sku).trim() 
        : `SKU-${targetPharmacyId}-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 900 + 100)}`;

      // 2. Check if a medicine with this barcode already exists in this pharmacy
      const existingMed = await client.query(
        `SELECT id, current_stock, selling_price, mrp FROM medicines WHERE pharmacy_id = $1 AND barcode = $2 LIMIT 1`,
        [targetPharmacyId, cleanBarcode]
      );
      if (existingMed.rows.length > 0) {
        const exMed = existingMed.rows[0];
        const newStock = exMed.current_stock + currentStock;
        const updateRes = await client.query(
          `UPDATE medicines 
           SET current_stock = $1, 
               selling_price = COALESCE(NULLIF($2, 0), selling_price), 
               mrp = COALESCE(NULLIF($3, 0), mrp), 
               expiry_date = COALESCE($5, expiry_date),
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $4
           RETURNING id, pharmacy_id as "pharmacyId", name, generic_name as "genericName", 
                     category, strength, sku, barcode, current_stock as "currentStock", 
                     minimum_stock as "minimumStock", COALESCE(mrp, selling_price) as "mrp", selling_price as "sellingPrice",
                     image_url as "imageUrl", hsn_code as "hsnCode", gst_rate as "gstRate",
                     manufacturer, expiry_date as "expiryDate", created_at as "createdAt", updated_at as "updatedAt"`,
          [newStock, sellingPrice, mrp, exMed.id, parsedExpiry]
        );

        if (currentStock > 0) {
          const batchNum = data.batchNumber ? String(data.batchNumber).trim() : null;
          try {
            if (batchNum) {
              const purchasePrice = Number(data.purchasePrice) || Math.round(mrp * 0.75 * 100) / 100;
              await client.query(
                `INSERT INTO medicine_batches (
                  pharmacy_id, medicine_id, batch_number, expiry_date,
                  quantity, available_quantity, stock, purchase_price, mrp, selling_price, barcode
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
                ON CONFLICT (medicine_id, pharmacy_id, batch_number) DO UPDATE
                SET quantity = medicine_batches.quantity + EXCLUDED.quantity,
                    available_quantity = medicine_batches.available_quantity + EXCLUDED.available_quantity,
                    stock = medicine_batches.stock + EXCLUDED.stock,
                    expiry_date = COALESCE(EXCLUDED.expiry_date, medicine_batches.expiry_date),
                    updated_at = CURRENT_TIMESTAMP`,
                [
                  targetPharmacyId, exMed.id, batchNum, parsedExpiry,
                  currentStock, currentStock, currentStock, purchasePrice, mrp, sellingPrice, cleanBarcode
                ]
              );
            } else {
              await client.query(
                `UPDATE medicine_batches 
                 SET stock = stock + $1, available_quantity = available_quantity + $1, quantity = quantity + $1, updated_at = CURRENT_TIMESTAMP 
                 WHERE id = (
                   SELECT id FROM medicine_batches
                   WHERE medicine_id = $2 AND pharmacy_id = $3
                   ORDER BY expiry_date ASC, id ASC LIMIT 1
                 )`,
                [currentStock, exMed.id, targetPharmacyId]
              );
            }
          } catch (bErr) {
            console.warn('Batch stock update note:', bErr);
          }
        }

        await client.query('COMMIT');
        return updateRes.rows[0];
      }

    const preferredDistributorId = data.preferredDistributorId ? Number(data.preferredDistributorId) : null;
    const preferredSupplierId = data.preferredSupplierId ? Number(data.preferredSupplierId) : null;

      const query = `
        INSERT INTO medicines (
          pharmacy_id, name, generic_name, category, strength, sku, barcode, 
          current_stock, minimum_stock, mrp, selling_price, image_url, hsn_code, gst_rate, manufacturer, expiry_date,
          preferred_distributor_id, preferred_supplier_id
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
        RETURNING id, pharmacy_id as "pharmacyId", name, generic_name as "genericName", 
                  category, strength, sku, barcode, current_stock as "currentStock", 
                  minimum_stock as "minimumStock", COALESCE(mrp, selling_price) as "mrp", selling_price as "sellingPrice",
                  image_url as "imageUrl", hsn_code as "hsnCode", gst_rate as "gstRate",
                  manufacturer, expiry_date as "expiryDate",
                  preferred_distributor_id as "preferredDistributorId", preferred_supplier_id as "preferredSupplierId",
                  created_at as "createdAt", updated_at as "updatedAt"
      `;

      const values = [
        targetPharmacyId, 
        data.name ? String(data.name).trim() : 'Unnamed Medicine', 
        data.genericName ? String(data.genericName).trim() : null, 
        data.category || 'General', 
        data.strength || null, 
        cleanSku, 
        cleanBarcode,
        currentStock, 
        minimumStock, 
        mrp,
        sellingPrice,
        data.imageUrl || null, 
        data.hsnCode || '30049099', 
        gstRate,
        data.manufacturer || null, 
        parsedExpiry,
        Number.isInteger(preferredDistributorId) && preferredDistributorId! > 0 ? preferredDistributorId : null,
        Number.isInteger(preferredSupplierId) && preferredSupplierId! > 0 ? preferredSupplierId : null
      ];

      const result = await client.query(query, values);
      const createdMed = result.rows[0];

      // If opening stock exists, automatically create an initial batch in medicine_batches
      if (currentStock > 0) {
        const batchNumber = data.batchNumber || cleanSku || `B-${Date.now().toString().slice(-6)}`;
        const purchasePrice = Number(data.purchasePrice) || Math.round(mrp * 0.75 * 100) / 100;

        try {
          await client.query(
            `INSERT INTO medicine_batches (
              pharmacy_id, medicine_id, batch_number, expiry_date,
              quantity, available_quantity, stock, purchase_price, mrp, selling_price, barcode
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            ON CONFLICT (medicine_id, pharmacy_id, batch_number) DO UPDATE
            SET quantity = EXCLUDED.quantity, available_quantity = EXCLUDED.available_quantity, stock = EXCLUDED.stock`,
            [
              targetPharmacyId, createdMed.id, batchNumber, parsedExpiry,
              currentStock, currentStock, currentStock, purchasePrice, mrp, sellingPrice, cleanBarcode
            ]
          );
        } catch (batchErr) {
          console.warn('Initial batch creation notice:', batchErr);
        }
      }

      await client.query('COMMIT');
      return createdMed;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  static async updateMedicine(id: number, pharmacyId: number, data: any) {
    const fields: string[] = [];
    const values: any[] = [];
    let queryIndex = 1;

    if (data.name !== undefined) {
      fields.push(`name = $${queryIndex++}`);
      values.push(data.name);
    }
    if (data.genericName !== undefined) {
      fields.push(`generic_name = $${queryIndex++}`);
      values.push(data.genericName);
    }
    if (data.category !== undefined) {
      fields.push(`category = $${queryIndex++}`);
      values.push(data.category);
    }
    if (data.strength !== undefined) {
      fields.push(`strength = $${queryIndex++}`);
      values.push(data.strength === '' ? null : data.strength);
    }
    if (data.sku !== undefined) {
      fields.push(`sku = $${queryIndex++}`);
      values.push(data.sku === '' ? null : data.sku);
    }
    if (data.barcode !== undefined) {
      fields.push(`barcode = $${queryIndex++}`);
      values.push(data.barcode === '' ? null : data.barcode);
    }
    if (data.currentStock !== undefined) {
      fields.push(`current_stock = $${queryIndex++}`);
      values.push(data.currentStock);
    }
    if (data.minimumStock !== undefined) {
      fields.push(`minimum_stock = $${queryIndex++}`);
      values.push(data.minimumStock);
    }
    if (data.mrp !== undefined) {
      fields.push(`mrp = $${queryIndex++}`);
      values.push(Number(data.mrp) || 0);
    }
    if (data.sellingPrice !== undefined) {
      fields.push(`selling_price = $${queryIndex++}`);
      values.push(data.sellingPrice);
    }
    if (data.imageUrl !== undefined) {
      fields.push(`image_url = $${queryIndex++}`);
      values.push(data.imageUrl === '' ? null : data.imageUrl);
    }
    if (data.hsnCode !== undefined) {
      fields.push(`hsn_code = $${queryIndex++}`);
      values.push(data.hsnCode === '' ? null : data.hsnCode);
    }
    if (data.gstRate !== undefined) {
      fields.push(`gst_rate = $${queryIndex++}`);
      values.push(normalizeGstRate(data.gstRate));
    }
    if (data.manufacturer !== undefined) {
      fields.push(`manufacturer = $${queryIndex++}`);
      values.push(data.manufacturer === '' ? null : data.manufacturer);
    }
    if (data.expiryDate !== undefined) {
      fields.push(`expiry_date = $${queryIndex++}`);
      values.push(data.expiryDate === '' ? null : parseExpiryDate(data.expiryDate));
    }
    if (data.preferredDistributorId !== undefined) {
      const distIdNum = Number(data.preferredDistributorId);
      fields.push(`preferred_distributor_id = $${queryIndex++}`);
      values.push(Number.isInteger(distIdNum) && distIdNum > 0 ? distIdNum : null);
    }
    if (data.preferredSupplierId !== undefined) {
      const supIdNum = Number(data.preferredSupplierId);
      fields.push(`preferred_supplier_id = $${queryIndex++}`);
      values.push(Number.isInteger(supIdNum) && supIdNum > 0 ? supIdNum : null);
    }

    if (fields.length === 0) {
      // Nothing to update
      const res = await pool.query(`SELECT *, COALESCE(mrp, selling_price) as mrp FROM medicines WHERE id = $1 AND pharmacy_id = $2`, [id, pharmacyId]);
      return res.rows[0];
    }

    fields.push(`updated_at = CURRENT_TIMESTAMP`);
    values.push(id, pharmacyId);

    const query = `
      UPDATE medicines
      SET ${fields.join(', ')}
      WHERE id = $${queryIndex++} AND pharmacy_id = $${queryIndex++}
      RETURNING id, pharmacy_id as "pharmacyId", name, generic_name as "genericName", 
                category, strength, sku, barcode, current_stock as "currentStock", 
                minimum_stock as "minimumStock", COALESCE(mrp, selling_price) as "mrp", selling_price as "sellingPrice",
                image_url as "imageUrl", hsn_code as "hsnCode", gst_rate as "gstRate",
                manufacturer, expiry_date as "expiryDate",
                preferred_distributor_id as "preferredDistributorId", preferred_supplier_id as "preferredSupplierId",
                created_at as "createdAt", updated_at as "updatedAt"
    `;
    const result = await pool.query(query, values);
    const updated = result.rows[0];

    // Sync batches if batchNumber or currentStock was updated
    if (updated && (data.batchNumber !== undefined || data.currentStock !== undefined)) {
      try {
        const batchNum = data.batchNumber ? String(data.batchNumber).trim() : null;
        if (batchNum) {
          const parsedExp = parseExpiryDate(data.expiryDate ?? updated.expiryDate);
          const mrp = Number(updated.mrp) || 0;
          const sp = Number(updated.sellingPrice) || 0;
          const purchasePrice = Number(data.purchasePrice) || Math.round(mrp * 0.75 * 100) / 100;
          const stockVal = data.currentStock !== undefined ? Number(data.currentStock) : (Number(updated.currentStock) || 0);

          await pool.query(
            `INSERT INTO medicine_batches (
              pharmacy_id, medicine_id, batch_number, expiry_date,
              quantity, available_quantity, stock, purchase_price, mrp, selling_price, barcode
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            ON CONFLICT (medicine_id, pharmacy_id, batch_number) DO UPDATE
            SET stock = EXCLUDED.stock,
                quantity = EXCLUDED.quantity,
                available_quantity = EXCLUDED.available_quantity,
                expiry_date = COALESCE(EXCLUDED.expiry_date, medicine_batches.expiry_date),
                updated_at = CURRENT_TIMESTAMP`,
            [
              pharmacyId, id, batchNum, parsedExp,
              stockVal, stockVal, stockVal, purchasePrice, mrp, sp, updated.barcode
            ]
          );
        } else if (data.currentStock !== undefined) {
          await pool.query(
            `UPDATE medicine_batches 
             SET stock = $1, available_quantity = $1, quantity = $1, updated_at = CURRENT_TIMESTAMP 
             WHERE id = (
               SELECT id FROM medicine_batches
               WHERE medicine_id = $2 AND pharmacy_id = $3
               ORDER BY expiry_date ASC, id ASC LIMIT 1
             )`,
            [data.currentStock, id, pharmacyId]
          );
        }
      } catch (bErr) {
        console.warn('Batch stock sync note:', bErr);
      }
    }

    return updated;
  }

  static async deleteMedicine(id: number, pharmacyId: number) {
    if (!Number.isFinite(id) || id <= 0) return false;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const existsRes = await client.query(
        `SELECT id FROM medicines WHERE id = $1 AND pharmacy_id = $2`,
        [id, pharmacyId]
      );
      if (existsRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return false;
      }

      // Safely detach/cleanup dependent rows inside savepoints so optional tables or strict FKs never block delete
      const runOptionalCleanup = async (sql: string, params: any[], fallbackAlterSqls: string[] = []) => {
        await client.query('SAVEPOINT del_med_sp');
        try {
          await client.query(sql, params);
          await client.query('RELEASE SAVEPOINT del_med_sp');
        } catch (err: any) {
          await client.query('ROLLBACK TO SAVEPOINT del_med_sp');
          // Self-heal legacy NOT NULL constraints lazily without taking ACCESS EXCLUSIVE locks on normal deletes
          if (err?.code === '23502' && fallbackAlterSqls.length > 0) {
            await client.query('SAVEPOINT del_med_sp');
            try {
              for (const alterSql of fallbackAlterSqls) {
                await client.query(alterSql);
              }
              await client.query(sql, params);
              await client.query('RELEASE SAVEPOINT del_med_sp');
              return;
            } catch (retryErr: any) {
              await client.query('ROLLBACK TO SAVEPOINT del_med_sp');
              if (retryErr?.code === '42P01' || retryErr?.code === '42703') return;
              throw retryErr;
            }
          }
          // Ignore undefined table/column errors for optional modules; rethrow unexpected DB failures
          if (err?.code !== '42P01' && err?.code !== '42703') {
            throw err;
          }
        }
      };

      // Preserve bill & purchase invoice history by detaching medicine_id / batch_id links
      await runOptionalCleanup(
        `UPDATE purchase_items
         SET medicine_id = NULL,
             batch_id = CASE
               WHEN batch_id IN (SELECT id FROM medicine_batches WHERE medicine_id = $1 AND pharmacy_id = $2)
               THEN NULL ELSE batch_id
             END
         WHERE medicine_id = $1
            OR batch_id IN (SELECT id FROM medicine_batches WHERE medicine_id = $1 AND pharmacy_id = $2)`,
        [id, pharmacyId],
        [
          `ALTER TABLE purchase_items ALTER COLUMN medicine_id DROP NOT NULL`,
          `ALTER TABLE purchase_items ALTER COLUMN batch_id DROP NOT NULL`
        ]
      );

      await runOptionalCleanup(
        `UPDATE bill_item_batches
         SET batch_id = NULL
         WHERE batch_id IN (SELECT id FROM medicine_batches WHERE medicine_id = $1 AND pharmacy_id = $2)`,
        [id, pharmacyId],
        [`ALTER TABLE bill_item_batches ALTER COLUMN batch_id DROP NOT NULL`]
      );

      await runOptionalCleanup(`UPDATE distributor_return_items SET medicine_id = NULL WHERE medicine_id = $1`, [id]);
      await runOptionalCleanup(`UPDATE schedule_h1_register SET medicine_id = NULL WHERE medicine_id = $1`, [id]);
      await runOptionalCleanup(`UPDATE schemes SET medicine_id = NULL WHERE medicine_id = $1`, [id]);
      await runOptionalCleanup(`DELETE FROM stock_movements WHERE medicine_id = $1 AND pharmacy_id = $2`, [id, pharmacyId]);
      await runOptionalCleanup(`DELETE FROM customer_refill_reminders WHERE medicine_id = $1`, [id]);
      await runOptionalCleanup(`DELETE FROM medicine_batches WHERE medicine_id = $1 AND pharmacy_id = $2`, [id, pharmacyId]);

      const delRes = await client.query(
        `DELETE FROM medicines WHERE id = $1 AND pharmacy_id = $2 RETURNING id`,
        [id, pharmacyId]
      );

      await client.query('COMMIT');
      return delRes.rows.length > 0;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  // Bulk Import medicines and batches from Distributor CSV / Excel
  static async bulkImportMedicines(
    pharmacyId: number,
    items: Array<{
      name: string;
      genericName?: string;
      category?: string;
      strength?: string;
      batchNumber?: string;
      expiryDate?: string;
      quantity: number;
      purchasePrice?: number;
      mrp?: number;
      sellingPrice?: number;
      gstRate?: number;
      hsnCode?: string;
      barcode?: string;
      sku?: string;
      manufacturer?: string;
    }>,
    duplicateMode: 'add' | 'skip' | 'replace' = 'add',
    distributorId: number | null = null
  ) {
    const client = await pool.connect();
    let importedCount = 0;
    let totalStockAdded = 0;
    let skippedCount = 0;
    let createdCount = 0;
    let updatedCount = 0;

    const normalizeExact = (val: string) =>
      String(val || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const normalizeCanonical = (val: string) =>
      normalizeExact(val)
        .replace(/(\d+)\s*(mg|mcg|gm|g|ml)\b/gi, '$1$2')
        .replace(/\b(tablets?|tabs?|capsules?|caps?)\b/gi, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .replace(/\s+/g, ' ');

    try {
      const preparedItems: Array<{
        medName: string;
        normName: string;
        canonName: string;
        genericName: string | null;
        category: string;
        strength: string | null;
        sku: string;
        barcode: string | null;
        qty: number;
        purchasePrice: number;
        mrp: number;
        sellingPrice: number;
        hsnCode: string;
        gstRate: number;
        manufacturer: string | null;
        parsedExpDate: string;
        batchNo: string;
        normBatch: string;
      }> = [];

      const seenInBatch = new Set<string>();
      const tsSuffix = Date.now().toString().slice(-4);
      for (const item of items) {
        if (!item.name || !item.name.trim()) continue;
        const medName = item.name.trim();
        const normName = normalizeExact(medName);
        const canonName = normalizeCanonical(medName) || normName;
        const batchNo = item.batchNumber ? item.batchNumber.trim() : '';
        const normBatch = batchNo.toLowerCase();

        // Prevent identical medicine + batch rows inside the same uploaded file from doubling in skip/replace mode
        const inFileKey = `${canonName}|${normBatch}`;
        if (duplicateMode !== 'add' && seenInBatch.has(inFileKey)) {
          skippedCount++;
          continue;
        }
        seenInBatch.add(inFileKey);

        const qty = Math.max(0, Number(item.quantity) || 0);
        const purchasePrice = Math.max(0, Number(item.purchasePrice) || 0);
        const mrp = Number(item.mrp) || Number(item.sellingPrice) || purchasePrice * 1.25;
        const sellingPrice = Number(item.sellingPrice) || mrp;
        const gstRate = item.gstRate !== undefined && item.gstRate !== null && !isNaN(Number(item.gstRate))
          ? normalizeGstRate(item.gstRate)
          : 12;
        const parsedExpDate = item.expiryDate ? parseExpiryDate(item.expiryDate) : parseExpiryDate(null);
        const barcode = item.barcode ? item.barcode.trim() : null;
        const sku = item.sku ? item.sku.trim() : `SKU-${tsSuffix}-${Math.floor(Math.random() * 900 + 100)}`;

        preparedItems.push({
          medName,
          normName,
          canonName,
          genericName: item.genericName || null,
          category: item.category || 'Pharmaceutical',
          strength: item.strength || null,
          sku,
          barcode,
          qty,
          purchasePrice,
          mrp,
          sellingPrice,
          hsnCode: item.hsnCode || '3004',
          gstRate,
          manufacturer: item.manufacturer || null,
          parsedExpDate,
          batchNo,
          normBatch,
        });
      }

      if (preparedItems.length === 0) {
        return {
          success: true,
          importedCount: 0,
          totalStockAdded: 0,
          skippedCount,
          createdCount: 0,
          updatedCount: 0,
          message: skippedCount > 0 ? `Skipped ${skippedCount} duplicate rows.` : 'No valid medicines to import.',
        };
      }

      await client.query('BEGIN');

      // 1. Pre-load existing medicine IDs (exact name, canonical name, barcode, current_stock) & existing batches
      const existingRes = await client.query(
        `SELECT id, LOWER(TRIM(name)) AS norm_name, barcode, COALESCE(current_stock, 0) AS current_stock
         FROM medicines
         WHERE pharmacy_id = $1`,
        [pharmacyId]
      );
      const medIdByName = new Map<string, number>();
      const medIdByCanon = new Map<string, number>();
      const medIdByBarcode = new Map<string, number>();
      const medStockById = new Map<number, number>();
      for (const row of existingRes.rows) {
        if (row.norm_name) {
          const exact = normalizeExact(row.norm_name);
          medIdByName.set(exact, row.id);
          const canon = normalizeCanonical(row.norm_name);
          if (canon && !medIdByCanon.has(canon)) {
            medIdByCanon.set(canon, row.id);
          }
        }
        if (row.barcode && String(row.barcode).trim().length >= 6) {
          medIdByBarcode.set(String(row.barcode).trim(), row.id);
        }
        medStockById.set(row.id, Number(row.current_stock) || 0);
      }

      const existingBatchesRes = await client.query(
        `SELECT medicine_id, LOWER(TRIM(batch_number)) AS norm_batch, COALESCE(available_quantity, quantity, 0) AS avail_qty
         FROM medicine_batches
         WHERE pharmacy_id = $1`,
        [pharmacyId]
      );
      const existingBatchQtyMap = new Map<string, number>();
      for (const b of existingBatchesRes.rows) {
        if (b.medicine_id && b.norm_batch) {
          existingBatchQtyMap.set(`${b.medicine_id}|${b.norm_batch}`, Number(b.avail_qty) || 0);
        }
      }

      // 2. Resolve matches & apply duplicateMode ('skip' | 'add' | 'replace') cleanly
      const activeItems: Array<typeof preparedItems[0] & { resolvedExistingId?: number }> = [];
      const existingAgg = new Map<number, { stockDelta: number; sellingPrice: number; mrp: number; barcode: string | null }>();
      const newMedMap = new Map<string, typeof preparedItems[0] & { totalQty: number }>();

      for (const p of preparedItems) {
        const matchedByBarcode = p.barcode && p.barcode.length >= 6 ? medIdByBarcode.get(p.barcode) : undefined;
        const matchedByExact = medIdByName.get(p.normName);
        const matchedByCanon = medIdByCanon.get(p.canonName);
        const existingId = matchedByExact ?? matchedByBarcode ?? matchedByCanon;

        if (existingId) {
          const batchKey = p.normBatch ? `${existingId}|${p.normBatch}` : '';
          const hasExistingBatch = batchKey ? existingBatchQtyMap.has(batchKey) : false;

          // Skip if batch already exists OR if row has no batch and medicine already exists
          if (duplicateMode === 'skip' && (hasExistingBatch || !p.normBatch)) {
            skippedCount++;
            continue;
          }

          let stockDelta = p.qty;
          if (duplicateMode === 'replace') {
            if (batchKey && hasExistingBatch) {
              const oldBatchQty = existingBatchQtyMap.get(batchKey) || 0;
              stockDelta = p.qty - oldBatchQty;
              existingBatchQtyMap.set(batchKey, p.qty);
            } else if (!p.normBatch) {
              const oldMedStock = medStockById.get(existingId) || 0;
              stockDelta = p.qty - oldMedStock;
              medStockById.set(existingId, p.qty);
            }
          }

          const prev = existingAgg.get(existingId);
          existingAgg.set(existingId, {
            stockDelta: (prev?.stockDelta || 0) + stockDelta,
            sellingPrice: p.sellingPrice > 0 ? p.sellingPrice : (prev?.sellingPrice || 0),
            mrp: p.mrp > 0 ? p.mrp : (prev?.mrp || 0),
            barcode: p.barcode || prev?.barcode || null,
          });
          activeItems.push({ ...p, resolvedExistingId: existingId });
          importedCount++;
          totalStockAdded += p.qty;
        } else {
          const prevNew = newMedMap.get(p.canonName);
          if (prevNew) {
            prevNew.totalQty += p.qty;
            if (p.sellingPrice > 0) prevNew.sellingPrice = p.sellingPrice;
            if (p.mrp > 0) prevNew.mrp = p.mrp;
            if (p.barcode) prevNew.barcode = p.barcode;
          } else {
            newMedMap.set(p.canonName, { ...p, totalQty: p.qty });
          }
          activeItems.push(p);
          importedCount++;
          totalStockAdded += p.qty;
        }
      }

      // 3. Single batch UPDATE for all existing medicines
      if (existingAgg.size > 0) {
        const ids: number[] = [];
        const deltas: number[] = [];
        const sellings: number[] = [];
        const mrps: number[] = [];
        const barcodes: Array<string | null> = [];
        for (const [id, v] of existingAgg.entries()) {
          ids.push(id);
          deltas.push(v.stockDelta);
          sellings.push(v.sellingPrice);
          mrps.push(v.mrp);
          barcodes.push(v.barcode);
          updatedCount++;
        }
        await client.query(
          `UPDATE medicines AS m
           SET current_stock = GREATEST(0, COALESCE(m.current_stock, 0) + v.delta),
               selling_price = COALESCE(NULLIF(v.selling_price, 0), m.selling_price),
               mrp = COALESCE(NULLIF(v.mrp, 0), m.mrp),
               barcode = COALESCE(m.barcode, v.barcode),
               preferred_distributor_id = COALESCE(m.preferred_distributor_id, $7),
               updated_at = CURRENT_TIMESTAMP
           FROM UNNEST($1::int[], $2::int[], $3::numeric[], $4::numeric[], $5::text[])
             AS v(id, delta, selling_price, mrp, barcode)
           WHERE m.id = v.id AND m.pharmacy_id = $6`,
          [ids, deltas, sellings, mrps, barcodes, pharmacyId, distributorId && distributorId > 0 ? distributorId : null]
        );
      }

      // 4. Single batch INSERT for all new medicines
      if (newMedMap.size > 0) {
        const list = Array.from(newMedMap.values());
        createdCount = list.length;
        const insertMedRes = await client.query(
          `INSERT INTO medicines (
            pharmacy_id, name, generic_name, category, strength, sku, barcode,
            current_stock, minimum_stock, mrp, selling_price, hsn_code, gst_rate, manufacturer, expiry_date, preferred_distributor_id
          )
          SELECT $1, name, generic_name, category, strength, sku, barcode,
                 qty, 10, mrp, selling_price, hsn_code, gst_rate, manufacturer, expiry_date, $15
          FROM UNNEST(
            $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[],
            $8::int[], $9::numeric[], $10::numeric[], $11::text[], $12::numeric[], $13::text[], $14::date[]
          ) AS v(name, generic_name, category, strength, sku, barcode, qty, mrp, selling_price, hsn_code, gst_rate, manufacturer, expiry_date)
          RETURNING id, LOWER(TRIM(name)) AS norm_name`,
          [
            pharmacyId,
            list.map(x => x.medName),
            list.map(x => x.genericName),
            list.map(x => x.category),
            list.map(x => x.strength),
            list.map(x => x.sku),
            list.map(x => x.barcode),
            list.map(x => x.totalQty),
            list.map(x => x.mrp),
            list.map(x => x.sellingPrice),
            list.map(x => x.hsnCode),
            list.map(x => x.gstRate),
            list.map(x => x.manufacturer),
            list.map(x => x.parsedExpDate),
            distributorId && distributorId > 0 ? distributorId : null,
          ]
        );
        for (const row of insertMedRes.rows) {
          medIdByName.set(normalizeExact(row.norm_name), row.id);
          const canon = normalizeCanonical(row.norm_name);
          if (canon) medIdByCanon.set(canon, row.id);
        }
      }

      // 5. Collapse duplicate (medicineId, batchNo) rows and batch upsert into medicine_batches
      const batchMap = new Map<string, {
        medicineId: number;
        batchNo: string;
        expiryDate: string;
        qty: number;
        purchasePrice: number;
        mrp: number;
        sellingPrice: number;
        barcode: string | null;
      }>();

      for (const p of activeItems) {
        const medicineId = p.resolvedExistingId ?? medIdByName.get(p.normName) ?? medIdByCanon.get(p.canonName);
        if (!medicineId || !p.batchNo || p.qty <= 0) continue;
        const key = `${medicineId}|${p.batchNo}`;
        const existingBatch = batchMap.get(key);
        if (existingBatch) {
          existingBatch.qty = duplicateMode === 'replace' ? p.qty : existingBatch.qty + p.qty;
          existingBatch.purchasePrice = p.purchasePrice;
          existingBatch.mrp = p.mrp;
          existingBatch.sellingPrice = p.sellingPrice;
          existingBatch.expiryDate = p.parsedExpDate;
          if (p.barcode) existingBatch.barcode = p.barcode;
        } else {
          batchMap.set(key, {
            medicineId,
            batchNo: p.batchNo,
            expiryDate: p.parsedExpDate,
            qty: p.qty,
            purchasePrice: p.purchasePrice,
            mrp: p.mrp,
            sellingPrice: p.sellingPrice,
            barcode: p.barcode,
          });
        }
      }

      if (batchMap.size > 0) {
        const batches = Array.from(batchMap.values());
        const batchConflictUpdate =
          duplicateMode === 'replace'
            ? `SET quantity = EXCLUDED.quantity,
                   available_quantity = EXCLUDED.available_quantity,
                   stock = EXCLUDED.stock,
                   expiry_date = COALESCE(EXCLUDED.expiry_date, medicine_batches.expiry_date),
                   updated_at = CURRENT_TIMESTAMP`
            : `SET quantity = medicine_batches.quantity + EXCLUDED.quantity,
                   available_quantity = medicine_batches.available_quantity + EXCLUDED.available_quantity,
                   stock = COALESCE(medicine_batches.stock, 0) + EXCLUDED.stock,
                   expiry_date = COALESCE(EXCLUDED.expiry_date, medicine_batches.expiry_date),
                   updated_at = CURRENT_TIMESTAMP`;

        await client.query(
          `INSERT INTO medicine_batches (
            pharmacy_id, medicine_id, batch_number, expiry_date,
            quantity, available_quantity, stock, purchase_price, mrp, selling_price, barcode
          )
          SELECT $1, medicine_id, batch_number, expiry_date,
                 qty, qty, qty, purchase_price, mrp, selling_price, barcode
          FROM UNNEST(
            $2::int[], $3::text[], $4::date[], $5::int[], $6::numeric[], $7::numeric[], $8::numeric[], $9::text[]
          ) AS v(medicine_id, batch_number, expiry_date, qty, purchase_price, mrp, selling_price, barcode)
          ON CONFLICT (medicine_id, pharmacy_id, batch_number) DO UPDATE
          ${batchConflictUpdate}`,
          [
            pharmacyId,
            batches.map(b => b.medicineId),
            batches.map(b => b.batchNo),
            batches.map(b => b.expiryDate),
            batches.map(b => b.qty),
            batches.map(b => b.purchasePrice),
            batches.map(b => b.mrp),
            batches.map(b => b.sellingPrice),
            batches.map(b => b.barcode),
          ]
        );
      }

      await client.query('COMMIT');
      return {
        success: true,
        importedCount,
        totalStockAdded,
        skippedCount,
        createdCount,
        updatedCount,
        message: skippedCount > 0
          ? `Imported ${importedCount} items (${createdCount} new, ${updatedCount} updated) and skipped ${skippedCount} duplicates.`
          : `Successfully imported ${importedCount} medicines (${totalStockAdded} total stock units)`
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  static async generateMissingBarcodes(pharmacyId: number) {
    const medicinesRes = await pool.query(
      `SELECT id, name FROM medicines WHERE pharmacy_id = $1 AND (barcode IS NULL OR TRIM(barcode) = '')`,
      [pharmacyId]
    );

    let updatedCount = 0;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const med of medicinesRes.rows) {
        const barcode = `890${String(pharmacyId).padStart(3, '0').slice(-3)}${String(med.id).padStart(5, '0').slice(-5)}${Math.floor(Math.random() * 10)}`;
        await client.query(
          `UPDATE medicines SET barcode = $1 WHERE id = $2`,
          [barcode, med.id]
        );
        // Also update batches if batch barcode is missing
        await client.query(
          `UPDATE medicine_batches SET barcode = $1 WHERE medicine_id = $2 AND (barcode IS NULL OR TRIM(barcode) = '')`,
          [barcode, med.id]
        );
        updatedCount++;
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }

    return {
      success: true,
      updatedCount,
      message: `Generated barcodes for ${updatedCount} medicines.`
    };
  }

  static async scanMedicineBox(
    buffer: Buffer,
    mimeType: string,
    pharmacyId: number,
    syncToPc: boolean = false,
    backImage?: { buffer: Buffer; mimeType: string } | null
  ) {
    const imageParts: any[] = [
      {
        inlineData: {
          data: buffer.toString('base64'),
          mimeType: mimeType || 'image/jpeg'
        }
      }
    ];
    if (backImage?.buffer) {
      imageParts.push({
        inlineData: {
          data: backImage.buffer.toString('base64'),
          mimeType: backImage.mimeType || 'image/jpeg'
        }
      });
    }

    const prompt = `Analyze ${backImage ? 'these medicine box / strip images (front & back)' : 'this medicine box / strip / flap image'} for an Indian pharmacy inventory system.
IMPORTANT LAYOUT RULES FOR INDIAN MEDICINE PACKAGING:
1. Read both dot-matrix inkjet stamps AND printed text, even if rotated, skewed, or stamped in two columns.
2. Bilingual labels (English + Hindi such as बैच नं., उत्पादन तिथि, समाप्ति तिथि, अधिकतम खुदरा मूल्य) are often on the LEFT while dot-matrix stamped values (like SAE26057, 07/2026, 06/2028, 360.00) are shifted vertically on the RIGHT.
3. Never rely purely on strict horizontal row alignment when misaligned — match values by sequence AND data type:
   - Alphanumeric code (e.g. SAE26057, T260241, CO92604) -> "batch_number"
   - Earlier date (MM/YYYY or MM/YY) -> "mfg_date"
   - Later date (MM/YYYY or MM/YY) -> "expiry_date" (expiry MUST be later than mfg_date)
   - Retail price number (e.g. 360.00, 74.99, 120) -> "mrp" (NEVER treat a decimal price like 360.00 as a date or batch!)
4. STRICT TRUTHFULNESS: Only extract "medicine_name", "generic_name", "strength", "manufacturer", "pack_size" if actually printed/visible in the image. If this is only a side flap showing Batch/Mfg/Exp/MRP, set "medicine_name": null (do NOT invent or guess a name).

Return ONLY a valid JSON object matching this exact schema:
{
  "medicine_name": "string or null",
  "generic_name": "string or null",
  "strength": "string or null (e.g. 500 mg, 650 mg, 100 ml)",
  "batch_number": "string or null",
  "mfg_date": "string or null (strictly normalized as MM/YYYY e.g. 07/2026)",
  "expiry_date": "string or null (strictly normalized as MM/YYYY e.g. 06/2028)",
  "mrp": number (float in INR, or 0 if not visible),
  "pack_size": "string or null (e.g. 10 Tablets, 15 Capsules, 100 ml)",
  "mfg_lic_no": "string or null (e.g. G/25/1820)",
  "manufacturer": "string or null",
  "confidence": number (0.0 to 1.0)
}`;

    let extracted: any;
    const aiResponse = await generateWithGeminiFlash([prompt, ...imageParts], { timeoutMs: 12000, jsonMode: true });

    if (!aiResponse) {
      console.warn('[OCR Box Scan] Vision model did not return a response.');
      extracted = {
        medicine_name: null,
        generic_name: null,
        strength: null,
        batch_number: null,
        mfg_date: null,
        expiry_date: null,
        mrp: 0,
        pack_size: null,
        manufacturer: null,
        confidence: 0.0
      };
    } else {
      try {
        extracted = JSON.parse(aiResponse.text);
      } catch (e) {
        console.warn('[OCR Box Scan] Failed to parse OCR response as JSON:', aiResponse.text);
        extracted = {
          medicine_name: null,
          generic_name: null,
          strength: null,
          batch_number: null,
          mfg_date: null,
          expiry_date: null,
          mrp: 0,
          pack_size: null,
          manufacturer: null,
          confidence: 0.0
        };
      }
    }

    const normalizeMonthYear = (val: any): string | null => {
      if (!val) return null;
      const clean = String(val).trim().replace(/[-.]/g, '/');
      const mY = clean.match(/^(\d{1,2})\/(\d{4})$/);
      if (mY) return `${mY[1].padStart(2, '0')}/${mY[2]}`;
      const mYy = clean.match(/^(\d{1,2})\/(\d{2})$/);
      if (mYy) return `${mYy[1].padStart(2, '0')}/20${mYy[2]}`;
      const dMY = clean.match(/^\d{1,2}\/(\d{1,2})\/(\d{2,4})$/);
      if (dMY) return `${dMY[1].padStart(2, '0')}/${dMY[2].length === 2 ? '20' + dMY[2] : dMY[2]}`;
      return clean || null;
    };

    const parseMonthYearSortable = (mmYyyy: string | null): number | null => {
      if (!mmYyyy) return null;
      const m = mmYyyy.match(/^(\d{2})\/(\d{4})$/);
      if (!m) return null;
      return Number(m[2]) * 12 + Number(m[1]);
    };

    // Clean and normalize fields
    const batchNumber = extracted.batch_number ? String(extracted.batch_number).trim().toUpperCase() : null;
    let mfgDate = normalizeMonthYear(extracted.mfg_date);
    let rawExpDate = normalizeMonthYear(extracted.expiry_date);

    // Ensure mfg_date <= expiry_date chronologically if both present
    const mfgRank = parseMonthYearSortable(mfgDate);
    const expRank = parseMonthYearSortable(rawExpDate);
    if (mfgRank !== null && expRank !== null && mfgRank > expRank) {
      const tmp = mfgDate;
      mfgDate = rawExpDate;
      rawExpDate = tmp;
    }

    const normalizedExpiry = rawExpDate ? parseExpiryDate(rawExpDate) : null;
    const rawMrpNum = Number(String(extracted.mrp ?? '0').replace(/[^0-9.]/g, ''));
    const mrp = !isNaN(rawMrpNum) && rawMrpNum > 0 ? Math.round(rawMrpNum * 100) / 100 : 0;
    const medicineName = extracted.medicine_name ? String(extracted.medicine_name).trim() : null;
    const genericName = extracted.generic_name ? String(extracted.generic_name).trim() : null;
    const strength = extracted.strength ? String(extracted.strength).trim() : null;
    const packSize = extracted.pack_size ? String(extracted.pack_size).trim() : null;
    const mfgLicNo = extracted.mfg_lic_no ? String(extracted.mfg_lic_no).trim() : null;
    const manufacturer = extracted.manufacturer ? String(extracted.manufacturer).trim() : null;

    // Check expiry health
    let expiryStatus: 'HEALTHY' | 'NEAR_EXPIRY' | 'EXPIRED' = 'HEALTHY';
    let daysUntilExpiry = 999;
    if (normalizedExpiry) {
      const expD = new Date(normalizedExpiry);
      const now = new Date();
      daysUntilExpiry = Math.ceil((expD.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
      if (daysUntilExpiry <= 0) {
        expiryStatus = 'EXPIRED';
      } else if (daysUntilExpiry <= 90) {
        expiryStatus = 'NEAR_EXPIRY';
      }
    }

    // Database lookup for matched medicine in pharmacy inventory
    let matchedMedicine: any = null;
    try {
      if (batchNumber) {
        const batchRes = await pool.query(
          `SELECT m.id, m.name, m.generic_name as "genericName", m.category, m.selling_price as "sellingPrice",
                  m.mrp, m.current_stock as "currentStock", m.barcode, mb.batch_number as "batchNumber", mb.expiry_date as "expiryDate"
           FROM medicines m
           JOIN medicine_batches mb ON mb.medicine_id = m.id
           WHERE m.pharmacy_id = $1 AND LOWER(mb.batch_number) = LOWER($2)
           LIMIT 1`,
          [pharmacyId, batchNumber]
        );
        if (batchRes.rows.length > 0) {
          matchedMedicine = batchRes.rows[0];
        }
      }

      if (!matchedMedicine && medicineName && medicineName.length >= 3) {
        const cleanName = medicineName.replace(/[^a-zA-Z0-9]/g, '%');
        const medRes = await pool.query(
          `SELECT id, name, generic_name as "genericName", category, selling_price as "sellingPrice",
                  mrp, current_stock as "currentStock", barcode
           FROM medicines
           WHERE pharmacy_id = $1 AND name ILIKE $2
           LIMIT 1`,
          [pharmacyId, `%${cleanName}%`]
        );
        if (medRes.rows.length > 0) {
          matchedMedicine = medRes.rows[0];
        }
      }
    } catch (dbErr) {
      console.warn('Medicine lookup error:', dbErr);
    }

    // Live sync to PC if requested
    let syncedItem: any = null;
    if (syncToPc) {
      try {
        const itemToPush = {
          pharmacyId,
          medicineName: matchedMedicine ? matchedMedicine.name : (medicineName || (batchNumber ? `Batch ${batchNumber}` : 'Scanned Medicine')),
          quantity: 1,
          unitPrice: mrp > 0 ? mrp : (matchedMedicine?.sellingPrice || 0),
          mrp: mrp > 0 ? mrp : (matchedMedicine?.mrp || 0),
          batchNumber: batchNumber || undefined,
          expiryDate: normalizedExpiry || undefined,
          mfgDate: mfgDate || undefined,
          packSize: packSize || undefined,
          mfgLicNo: mfgLicNo || undefined,
          isOcrScan: true,
          scannedBy: 'AI Box OCR Scanner'
        };

        syncedItem = liveScanService.addScan(itemToPush);

        const io = getIo();
        if (io) {
          io.to(`pharmacy_${pharmacyId}`).emit('mobile_item_scanned', syncedItem);
          io.to(`pharmacy_${pharmacyId}`).emit('mobile_box_ocr_scanned', syncedItem);
        }
      } catch (syncErr) {
        console.warn('Live sync error:', syncErr);
      }
    }

    return {
      medicine_name: medicineName,
      generic_name: genericName,
      strength: strength,
      batch_number: batchNumber,
      mfg_date: mfgDate,
      expiry_date: normalizedExpiry,
      raw_expiry: rawExpDate,
      days_until_expiry: daysUntilExpiry,
      expiry_status: expiryStatus,
      mrp: mrp,
      pack_size: packSize,
      mfg_lic_no: mfgLicNo,
      manufacturer: manufacturer,
      confidence: extracted.confidence !== undefined && extracted.confidence !== null ? Number(extracted.confidence) : 0,
      matched_medicine: matchedMedicine,
      synced_item: syncedItem
    };
  }

  /**
   * 3-Step Hybrid Smart Auto-fill:
   * 1) Pharmacy's own verified DB catalog
   * 2) Built-in verified MASTER_MEDICINES catalog
   * 3) Google Gemini Flash AI (real Indian pharma metadata; never fabricates MRP/stock)
   */
  static async smartAutofillMedicine(pharmacyId: number, rawName: string) {
    const cleanName = String(rawName || '').trim();
    if (cleanName.length < 2) {
      return { found: false, message: 'Please enter at least 2 characters of medicine name.' };
    }

    // 1. Store's own DB match
    try {
      const dbRes = await pool.query(
        `SELECT name, generic_name as "genericName", category, strength, dosage_form as "dosageForm",
                pack_size as "packSize", manufacturer, hsn_code as "hsnCode", gst_rate as "gstRate",
                is_prescription_required as "prescriptionRequired", is_schedule_h1 as "isScheduleH1"
         FROM medicines
         WHERE pharmacy_id = $1 AND (LOWER(name) = LOWER($2) OR LOWER(name) ILIKE $3)
         ORDER BY CASE WHEN LOWER(name) = LOWER($2) THEN 0 ELSE 1 END, id DESC
         LIMIT 1`,
        [pharmacyId, cleanName, `%${cleanName}%`]
      );
      if (dbRes.rows.length > 0) {
        const row = dbRes.rows[0];
        return {
          found: true,
          source: 'STORE_DB',
          aiGenerated: false,
          medicine: {
            genericName: row.genericName || '',
            category: normalizeCategory(row.category),
            strength: row.strength || '',
            dosageForm: row.dosageForm || 'Tablet',
            packSize: row.packSize || '',
            manufacturer: row.manufacturer || '',
            hsnCode: row.hsnCode || '30049099',
            gstRate: normalizeGstRate(row.gstRate ?? 5),
            prescriptionRequired: Boolean(row.prescriptionRequired),
            isScheduleH1: Boolean(row.isScheduleH1),
          }
        };
      }
    } catch (dbErr) {
      console.warn('[SmartAutofill] Store DB lookup note:', dbErr);
    }

    // 2. Verified Master Catalog match
    const master = lookupMasterMedicineByName(cleanName);
    if (master) {
      const h1 = SCHEDULE_H1_SALT_REGEX.test(master.genericName) || SCHEDULE_H1_SALT_REGEX.test(master.name);
      return {
        found: true,
        source: 'MASTER_CATALOG',
        aiGenerated: false,
        medicine: {
          genericName: master.genericName,
          category: normalizeCategory(master.category),
          strength: master.strength,
          dosageForm: master.dosageForm,
          packSize: master.packSize,
          manufacturer: master.manufacturer,
          hsnCode: master.hsnCode || '30049099',
          gstRate: normalizeGstRate(master.gstRate),
          prescriptionRequired: Boolean(master.prescriptionRequired) || h1,
          isScheduleH1: h1,
        }
      };
    }

    // 3. Cache check before calling Gemini AI
    const cacheKey = cleanName.toLowerCase();
    const cached = autofillCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    if (!process.env.GEMINI_API_KEY) {
      return {
        found: false,
        source: 'UNAVAILABLE',
        message: 'Gemini API key is not configured on server. Please enter details manually.'
      };
    }

    const prompt = `You are an Indian retail pharmacy reference assistant. Given an Indian medicine brand or generic name: "${cleanName}"
Return ONLY a valid JSON object (no markdown) with accurate pharmacological metadata used in Indian medical stores:
{
  "recognized": boolean (true ONLY if "${cleanName}" is a real medicine, supplement, syrup, ointment, inhaler, drops, injection, or medical product; false if random gibberish/non-medicine),
  "genericName": "string (exact active chemical salt composition, e.g. 'Telmisartan (40mg) + Amlodipine (5mg)')",
  "manufacturer": "string (official Indian or global manufacturer company name, e.g. 'Glenmark Pharmaceuticals Ltd', or '')",
  "category": "Tablets" | "Capsules" | "Syrups" | "Injections" | "Ointments" | "Drops" | "Inhalers" | "Others",
  "strength": "string (e.g. '650 mg', '40mg + 5mg', '100 ml', or '')",
  "dosageForm": "string (e.g. 'Tablet', 'Capsule', 'Syrup', 'Cream', 'Injection')",
  "packSize": "string (standard retail strip/pack size in India, e.g. '10 tablets', '15 tablets', '1 bottle', or '')",
  "hsnCode": "string (Indian GST HSN code, usually '30049099', '30041010', '30042099', or '21069099' for nutraceuticals)",
  "gstRate": 5 | 12 (supported Indian GST slabs in DavaSetu: 5 for standard medicines/pharma, 12 for nutraceuticals/cosmeceuticals/supplements/special pharma),
  "prescriptionRequired": boolean (true for Schedule H/H1/antibiotics/cardiac/chronic Rx drugs, false for OTC),
  "isScheduleH1": boolean (true ONLY for Indian CDSCO Schedule H1 antibiotics/anti-TB/habit-forming drugs like Azithromycin, Cefixime, Levofloxacin, Alprazolam, Tramadol, Zolpidem, etc.)
}`;

    const aiResponse = await generateWithGeminiFlash([prompt], { jsonMode: true, timeoutMs: 8500 });
    if (!aiResponse) {
      return {
        found: false,
        source: 'GEMINI_AI',
        message: 'AI lookup temporarily busy. Please fill medicine details manually or retry.'
      };
    }

    let parsed: any = null;
    try {
      parsed = JSON.parse(aiResponse.text);
    } catch {
      const jsonMatch = aiResponse.text.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          parsed = JSON.parse(jsonMatch[0]);
        } catch {
          parsed = null;
        }
      }
    }

    if (!parsed || parsed.recognized === false || !parsed.genericName) {
      return {
        found: false,
        source: 'GEMINI_AI',
        aiGenerated: true,
        message: `"${cleanName}" was not recognized as a known medicine. Please enter details manually.`
      };
    }

    const genericName = String(parsed.genericName || '').trim();
    const isH1 = Boolean(parsed.isScheduleH1) || SCHEDULE_H1_SALT_REGEX.test(genericName) || SCHEDULE_H1_SALT_REGEX.test(cleanName);
    const resultPayload = {
      found: true,
      source: 'GEMINI_AI',
      aiGenerated: true,
      model: aiResponse.modelUsed,
      disclaimer: 'AI suggested metadata — please verify Salt, GST & Strip MRP before saving.',
      medicine: {
        genericName,
        manufacturer: String(parsed.manufacturer || '').trim(),
        category: normalizeCategory(parsed.category),
        strength: String(parsed.strength || '').trim(),
        dosageForm: String(parsed.dosageForm || 'Tablet').trim(),
        packSize: String(parsed.packSize || '').trim(),
        hsnCode: String(parsed.hsnCode || '30049099').trim(),
        gstRate: normalizeGstRate(parsed.gstRate),
        prescriptionRequired: Boolean(parsed.prescriptionRequired) || isH1,
        isScheduleH1: isH1,
      }
    };

    if (autofillCache.size >= 500) {
      const firstKey = autofillCache.keys().next().value;
      if (firstKey) autofillCache.delete(firstKey);
    }
    autofillCache.set(cacheKey, { data: resultPayload, expiresAt: Date.now() + 24 * 60 * 60 * 1000 });
    return resultPayload;
  }

  /**
   * Permanently links a medicine (by ID or name) to a preferred Distributor / Agency
   * so Medicine Sales, Expiry & Return, and Dead Stock always display its Agency.
   */
  static async assignMedicineDistributor(
    pharmacyId: number,
    data: { medicineId?: number | null; medicineName?: string | null; distributorId?: number | null }
  ) {
    const cleanDistId = data.distributorId && Number(data.distributorId) > 0 ? Number(data.distributorId) : null;
    let resolvedDistributorName: string | null = null;
    let resolvedDistributorPhone: string | null = null;
    let resolvedSupplierId: number | null = null;

    if (cleanDistId) {
      const distRes = await pool.query(
        `SELECT id, name, whatsapp_number FROM distributors WHERE id = $1 AND pharmacy_id = $2 LIMIT 1`,
        [cleanDistId, pharmacyId]
      );
      if (distRes.rows.length === 0) {
        const err: any = new Error('Distributor not found in this pharmacy store');
        err.statusCode = 404;
        throw err;
      }
      resolvedDistributorName = distRes.rows[0].name;
      resolvedDistributorPhone = distRes.rows[0].whatsapp_number || null;

      const supRes = await pool.query(
        `SELECT id FROM suppliers WHERE pharmacy_id = $1 AND LOWER(TRIM(supplier_name)) = LOWER(TRIM($2)) LIMIT 1`,
        [pharmacyId, resolvedDistributorName]
      );
      if (supRes.rows.length > 0) {
        resolvedSupplierId = Number(supRes.rows[0].id);
      }
    }

    const medIdNum = data.medicineId && Number(data.medicineId) > 0 ? Number(data.medicineId) : null;
    const baseName = data.medicineName ? String(data.medicineName).split(' (Loose')[0].trim() : '';

    let updateRes;
    if (medIdNum) {
      updateRes = await pool.query(
        `UPDATE medicines
         SET preferred_distributor_id = $1,
             preferred_supplier_id = $2,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $3 AND pharmacy_id = $4
         RETURNING id, name`,
        [cleanDistId, resolvedSupplierId, medIdNum, pharmacyId]
      );
    } else if (baseName) {
      updateRes = await pool.query(
        `UPDATE medicines
         SET preferred_distributor_id = $1,
             preferred_supplier_id = $2,
             updated_at = CURRENT_TIMESTAMP
         WHERE pharmacy_id = $3 AND LOWER(TRIM(name)) = LOWER(TRIM($4))
         RETURNING id, name`,
        [cleanDistId, resolvedSupplierId, pharmacyId, baseName]
      );
    } else {
      const err: any = new Error('Either medicineId or medicineName is required');
      err.statusCode = 400;
      throw err;
    }

    return {
      updatedCount: updateRes.rows.length,
      medicineId: updateRes.rows[0]?.id ? Number(updateRes.rows[0].id) : medIdNum,
      distributorId: cleanDistId,
      supplierId: resolvedSupplierId,
      distributorName: resolvedDistributorName,
      distributorPhone: resolvedDistributorPhone,
    };
  }

  /**
   * Records a pending restock order WITHOUT inflating current_stock before delivery arrives.
   */
  static async placeMedicineOrder(
    pharmacyId: number,
    medicineId: number,
    data: { quantity: number; distributorId?: number | null }
  ) {
    const qty = Math.floor(Number(data.quantity || 0));
    const cleanDistId = data.distributorId && Number(data.distributorId) > 0 ? Number(data.distributorId) : null;

    if (cleanDistId) {
      const distRes = await pool.query(
        `SELECT id FROM distributors WHERE id = $1 AND pharmacy_id = $2 LIMIT 1`,
        [cleanDistId, pharmacyId]
      );
      if (distRes.rows.length === 0) {
        const err: any = new Error('Distributor not found in this pharmacy store');
        err.statusCode = 404;
        throw err;
      }
    }

    const res = qty > 0
      ? await pool.query(
          `UPDATE medicines
           SET pending_order_qty = $1,
               pending_order_distributor_id = $2,
               pending_order_date = CURRENT_TIMESTAMP,
               preferred_distributor_id = COALESCE(preferred_distributor_id, $2),
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $3 AND pharmacy_id = $4
           RETURNING id, name, current_stock as "currentStock", pending_order_qty as "pendingOrderQty",
                     pending_order_distributor_id as "pendingOrderDistributorId", pending_order_date as "pendingOrderDate"`,
          [qty, cleanDistId, medicineId, pharmacyId]
        )
      : await pool.query(
          `UPDATE medicines
           SET pending_order_qty = NULL,
               pending_order_distributor_id = NULL,
               pending_order_date = NULL,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND pharmacy_id = $2
           RETURNING id, name, current_stock as "currentStock", pending_order_qty as "pendingOrderQty",
                     pending_order_distributor_id as "pendingOrderDistributorId", pending_order_date as "pendingOrderDate"`,
          [medicineId, pharmacyId]
        );

    if (res.rows.length === 0) {
      const err: any = new Error('Medicine not found');
      err.statusCode = 404;
      throw err;
    }

    return res.rows[0];
  }

  /**
   * Marks physical delivery received: increments current_stock by actual delivered qty,
   * clears pending order status, and creates/updates batch details if provided.
   */
  static async receiveMedicineOrder(
    pharmacyId: number,
    medicineId: number,
    data: { quantity: number; batchNumber?: string | null; expiryDate?: string | null }
  ) {
    const qty = Math.floor(Number(data.quantity || 0));
    if (!Number.isFinite(qty) || qty <= 0) {
      const err: any = new Error('Delivered quantity must be greater than 0');
      err.statusCode = 400;
      throw err;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const medCheck = await client.query(
        `SELECT id, name, current_stock, purchase_price, mrp, selling_price, expiry_date
         FROM medicines WHERE id = $1 AND pharmacy_id = $2 FOR UPDATE`,
        [medicineId, pharmacyId]
      );
      if (medCheck.rows.length === 0) {
        const err: any = new Error('Medicine not found');
        err.statusCode = 404;
        throw err;
      }

      const medRow = medCheck.rows[0];
      const prevStock = Number(medRow.current_stock || 0);
      const nextStock = prevStock + qty;
      const cleanBatch = data.batchNumber ? String(data.batchNumber).trim() : '';
      const cleanExpiry = data.expiryDate ? String(data.expiryDate).trim() : '';

      const updMed = await client.query(
        `UPDATE medicines
         SET current_stock = COALESCE(current_stock, 0) + $1,
             expiry_date = COALESCE($2::date, expiry_date),
             pending_order_qty = NULL,
             pending_order_distributor_id = NULL,
             pending_order_date = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $3 AND pharmacy_id = $4
         RETURNING id, name, current_stock as "currentStock", expiry_date as "expiryDate"`,
        [qty, cleanExpiry || null, medicineId, pharmacyId]
      );

      let batchId: number | null = null;
      if (cleanBatch || cleanExpiry) {
        const effBatch = cleanBatch || `RCV-${Date.now().toString().slice(-6)}`;
        const effExpiry = cleanExpiry || (medRow.expiry_date ? new Date(medRow.expiry_date).toISOString().split('T')[0] : new Date(Date.now() + 365 * 86400000).toISOString().split('T')[0]);
        const batchRes = await client.query(
          `INSERT INTO medicine_batches (
             medicine_id, pharmacy_id, batch_number, expiry_date,
             quantity, available_quantity, purchase_price, mrp, selling_price
           ) VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8)
           ON CONFLICT (medicine_id, batch_number) DO UPDATE
           SET quantity = medicine_batches.quantity + EXCLUDED.quantity,
               available_quantity = medicine_batches.available_quantity + EXCLUDED.available_quantity,
               expiry_date = COALESCE(EXCLUDED.expiry_date, medicine_batches.expiry_date)
           RETURNING id`,
          [
            medicineId,
            pharmacyId,
            effBatch,
            effExpiry,
            qty,
            Number(medRow.purchase_price || 0),
            Number(medRow.mrp || medRow.selling_price || 0),
            Number(medRow.selling_price || 0),
          ]
        );
        batchId = batchRes.rows[0]?.id || null;
      }

      await client.query(
        `INSERT INTO stock_movements (
           pharmacy_id, medicine_id, batch_id, movement_type, reference_type, quantity, previous_stock, new_stock
         ) VALUES ($1, $2, $3, 'PURCHASE', 'ORDER_RECEIVE', $4, $5, $6)`,
        [pharmacyId, medicineId, batchId, qty, prevStock, nextStock]
      ).catch(() => {});

      await client.query('COMMIT');
      return updMed.rows[0];
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  static async createPurchaseOrderBatch(
    pharmacyId: number,
    payload: {
      distributorId?: number | null;
      notes?: string | null;
      items: Array<{ medicineId: number; quantity: number }>;
    },
  ) {
    const rawItems = Array.isArray(payload?.items) ? payload.items : [];
    const normalizedMap = new Map<number, number>();
    for (const item of rawItems) {
      const medId = Number(item?.medicineId);
      const qty = Math.round(Number(item?.quantity));
      if (Number.isFinite(medId) && medId > 0 && Number.isFinite(qty) && qty > 0) {
        normalizedMap.set(medId, (normalizedMap.get(medId) || 0) + qty);
      }
    }
    if (normalizedMap.size === 0) {
      throw Object.assign(new Error('Select at least one medicine with valid order quantity.'), { statusCode: 400 });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const pharmRes = await client.query(
        `SELECT id, name, address, phone, gstin, reg_no
         FROM pharmacies
         WHERE id = $1`,
        [pharmacyId],
      );
      if (pharmRes.rows.length === 0) {
        throw Object.assign(new Error('Pharmacy store not found.'), { statusCode: 404 });
      }
      const pharmRow = pharmRes.rows[0];

      const medIds = Array.from(normalizedMap.keys());
      const medRes = await client.query(
        `SELECT m.id, m.name, m.generic_name, m.strength, m.manufacturer, m.pack_size, m.hsn_code,
                COALESCE(
                  NULLIF(m.purchase_price, 0),
                  (SELECT mbp.purchase_price FROM medicine_batches mbp WHERE mbp.medicine_id = m.id AND mbp.pharmacy_id = $1 AND mbp.purchase_price > 0 ORDER BY mbp.id DESC LIMIT 1),
                  (SELECT pi2.purchase_price FROM purchase_items pi2 JOIN purchase_invoices p2 ON p2.id = pi2.purchase_invoice_id WHERE p2.pharmacy_id = $1 AND pi2.medicine_id = m.id AND pi2.purchase_price > 0 ORDER BY pi2.id DESC LIMIT 1),
                  0
                ) as purchase_price,
                m.mrp, m.selling_price, m.preferred_distributor_id
         FROM medicines m
         WHERE m.pharmacy_id = $1 AND m.id = ANY($2::int[])
         ORDER BY m.name ASC`,
        [pharmacyId, medIds],
      );
      if (medRes.rows.length === 0) {
        throw Object.assign(new Error('No valid medicines found for this store.'), { statusCode: 404 });
      }

      const resolvedDistId =
        payload?.distributorId && Number(payload.distributorId) > 0
          ? Number(payload.distributorId)
          : medRes.rows.find((r: any) => Number(r.preferred_distributor_id) > 0)?.preferred_distributor_id || null;

      if (!resolvedDistId) {
        throw Object.assign(
          new Error('Please assign or select a Distributor / Agency for this Purchase Order.'),
          { statusCode: 400 },
        );
      }

      const distRes = await client.query(
        `SELECT id, name, whatsapp_number, email, address
         FROM distributors
         WHERE id = $1 AND pharmacy_id = $2`,
        [resolvedDistId, pharmacyId],
      );
      if (distRes.rows.length === 0) {
        throw Object.assign(new Error('Selected Distributor / Agency not found.'), { statusCode: 404 });
      }
      const distRow = distRes.rows[0];

      // Preserve caller item order or alphabetical fallback
      const medRowById = new Map<number, any>(medRes.rows.map((r: any) => [Number(r.id), r]));
      const poItems: PurchaseOrderPdfItem[] = [];
      for (const [medId, orderQty] of normalizedMap.entries()) {
        const med = medRowById.get(medId);
        if (!med) continue;
        const rateNum = Number(med.purchase_price || 0);
        const estRate = rateNum > 0 ? Number(rateNum.toFixed(2)) : null;
        const estAmount = estRate ? Number((estRate * orderQty).toFixed(2)) : null;
        poItems.push({
          medicineId: medId,
          name: String(med.name),
          genericName: med.generic_name || null,
          strength: med.strength || null,
          manufacturer: med.manufacturer || null,
          packSize: med.pack_size || null,
          hsnCode: med.hsn_code || null,
          orderQty,
          estRate,
          estAmount,
        });
      }

      if (poItems.length === 0) {
        throw Object.assign(new Error('No valid medicines matched your store inventory.'), { statusCode: 404 });
      }

      const totalQty = poItems.reduce((sum, it) => sum + it.orderQty, 0);
      const estimatedTotal = Number(
        poItems.reduce((sum, it) => sum + Number(it.estAmount || 0), 0).toFixed(2),
      );

      // Update 2-step pending order status on every ordered medicine without modifying current_stock
      const updatedMedicines: any[] = [];
      for (const it of poItems) {
        const updRes = await client.query(
          `UPDATE medicines
           SET pending_order_qty = $1,
               pending_order_distributor_id = $2,
               pending_order_date = CURRENT_TIMESTAMP,
               updated_at = CURRENT_TIMESTAMP
           WHERE id = $3 AND pharmacy_id = $4
           RETURNING *`,
          [it.orderQty, resolvedDistId, it.medicineId, pharmacyId],
        );
        if (updRes.rows[0]) {
          updatedMedicines.push(updRes.rows[0]);
        }
      }

      const now = new Date();
      const ymd = now.toISOString().slice(0, 10).replace(/-/g, '');
      const tempPoNumber = `PO-${ymd}-${String(Math.floor(1000 + Math.random() * 9000))}`;

      const insertRes = await client.query(
        `INSERT INTO purchase_orders (
           pharmacy_id, distributor_id, po_number, distributor_name, distributor_whatsapp,
           distributor_email, distributor_address, items, total_items, total_qty,
           estimated_total, notes, status
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,'ORDERED')
         RETURNING *`,
        [
          pharmacyId,
          resolvedDistId,
          tempPoNumber,
          distRow.name,
          distRow.whatsapp_number || null,
          distRow.email || null,
          distRow.address || null,
          JSON.stringify(poItems),
          poItems.length,
          totalQty,
          estimatedTotal,
          payload?.notes || null,
        ],
      );

      const poRow = insertRes.rows[0];
      const finalPoNumber = `PO-${ymd}-${String(poRow.id).padStart(3, '0')}`;
      await client.query(`UPDATE purchase_orders SET po_number = $1 WHERE id = $2`, [finalPoNumber, poRow.id]);
      poRow.po_number = finalPoNumber;

      await client.query('COMMIT');

      const pdfToken = signPurchaseOrderPdfToken(Number(poRow.id), pharmacyId);
      const poData: PurchaseOrderPdfData = {
        id: Number(poRow.id),
        poNumber: finalPoNumber,
        orderDate: poRow.created_at || now,
        status: 'ORDERED',
        pharmacy: {
          id: Number(pharmRow.id),
          name: pharmRow.name,
          address: pharmRow.address,
          phone: pharmRow.phone,
          gstin: pharmRow.gstin,
          regNo: pharmRow.reg_no,
        },
        distributor: {
          id: Number(distRow.id),
          name: distRow.name,
          whatsappNumber: distRow.whatsapp_number,
          email: distRow.email,
          address: distRow.address,
        },
        items: poItems,
        totalQty,
        estimatedTotal,
        notes: payload?.notes || null,
      };

      return {
        purchaseOrder: poData,
        updatedMedicines,
        pdfToken,
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  static async getPublicPurchaseOrderPdf(poId: number, pharmacyId: number): Promise<{ poNumber: string; buffer: Buffer } | null> {
    const res = await pool.query(
      `SELECT po.*, p.name AS pharm_name, p.address AS pharm_address, p.phone AS pharm_phone,
              p.gstin AS pharm_gstin, p.reg_no AS pharm_reg_no
       FROM purchase_orders po
       JOIN pharmacies p ON p.id = po.pharmacy_id
       WHERE po.id = $1 AND po.pharmacy_id = $2`,
      [poId, pharmacyId],
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    const items: PurchaseOrderPdfItem[] = Array.isArray(row.items)
      ? row.items
      : typeof row.items === 'string'
        ? JSON.parse(row.items)
        : [];

    const pdfData: PurchaseOrderPdfData = {
      id: Number(row.id),
      poNumber: String(row.po_number),
      orderDate: row.created_at,
      status: String(row.status || 'ORDERED'),
      pharmacy: {
        id: Number(row.pharmacy_id),
        name: row.pharm_name || 'Pharmacy Store',
        address: row.pharm_address || null,
        phone: row.pharm_phone || null,
        gstin: row.pharm_gstin || null,
        regNo: row.pharm_reg_no || null,
      },
      distributor: {
        id: Number(row.distributor_id || 0),
        name: row.distributor_name || 'Distributor Agency',
        whatsappNumber: row.distributor_whatsapp || null,
        email: row.distributor_email || null,
        address: row.distributor_address || null,
      },
      items,
      totalQty: Number(row.total_qty || 0),
      estimatedTotal: Number(row.estimated_total || 0),
      notes: row.notes || null,
    };

    const buffer = generatePurchaseOrderPdf(pdfData);
    return {
      poNumber: pdfData.poNumber,
      buffer,
    };
  }
}
