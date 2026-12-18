import * as XLSX from 'xlsx';
import { DEFAULT_GST_RATE, normalizeGstRate } from './gstUtils';

export interface ParsedMedicineRow {
  name: string;
  genericName?: string;
  category?: string;
  batchNumber?: string;
  expiryDate?: string;
  quantity: number;
  purchasePrice?: number;
  mrp?: number;
  sellingPrice?: number;
  gstRate?: number;
  hsnCode?: string;
  barcode?: string;
  isValid: boolean;
  validationError?: string;
}

export function validateParsedRow(
  row: Omit<ParsedMedicineRow, 'isValid' | 'validationError'>
): ParsedMedicineRow {
  const cleanName = (row.name || '').trim();
  const qty = Number.isFinite(row.quantity) ? row.quantity : 0;
  let isValid = true;
  let validationError = '';

  if (!cleanName || cleanName.length < 2) {
    isValid = false;
    validationError = 'Medicine Name is missing';
  } else if (qty < 0) {
    isValid = false;
    validationError = 'Quantity cannot be negative';
  }

  return {
    ...row,
    quantity: qty >= 0 ? qty : 0,
    isValid,
    validationError,
  };
}

const MONTH_MAP: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

function isValidMonthDay(month: number, day: number): boolean {
  return month >= 1 && month <= 12 && day >= 1 && day <= 31;
}

/**
 * Normalizes spreadsheet Date cells, Excel serial numbers, and Indian pharmacy date strings
 * (YYYY-MM-DD, DD/MM/YYYY, MM/YY, Mon-YY, MMYY) into YYYY-MM-DD.
 */
export function normalizeExpiryDate(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';

  if (raw instanceof Date && !isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const d = String(raw.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Excel date serial (typically 25000..75000 for years ~1968..2105)
    if (raw >= 25000 && raw <= 75000) {
      const parsed = XLSX.SSF.parse_date_code(raw);
      if (parsed && parsed.y >= 2000 && parsed.m >= 1 && parsed.m <= 12 && parsed.d >= 1 && parsed.d <= 31) {
        return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
      }
    }
    raw = String(Math.trunc(raw));
  }

  const clean = String(raw).trim().replace(/^["']|["']$/g, '');
  if (!clean) return '';

  // Standard YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;

  // YYYY/MM/DD
  const ymdSlash = clean.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (ymdSlash) {
    const m = Number(ymdSlash[2]);
    const d = Number(ymdSlash[3]);
    if (isValidMonthDay(m, d)) {
      return `${ymdSlash[1]}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = clean.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    let year = dmyMatch[3];
    if (year.length === 2) year = `20${year}`;
    if (isValidMonthDay(m, d)) {
      return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // MM/YY or MM-YYYY
  const myMatch = clean.match(/^(\d{1,2})[/-](\d{2,4})$/);
  if (myMatch) {
    const m = Number(myMatch[1]);
    let year = myMatch[2];
    if (year.length === 2) year = `20${year}`;
    if (m >= 1 && m <= 12) {
      return `${year}-${String(m).padStart(2, '0')}-28`;
    }
  }

  // Mon-YY or Mon/YYYY (e.g. Nov-26, Dec-2027)
  const monYearMatch = clean.match(/^([a-zA-Z]{3})[/-](\d{2,4})$/);
  if (monYearMatch) {
    const m = MONTH_MAP[monYearMatch[1].toLowerCase()];
    if (m) {
      let year = monYearMatch[2];
      if (year.length === 2) year = `20${year}`;
      return `${year}-${m}-28`;
    }
  }

  // 4-digit numeric MMYY (e.g. 1126)
  if (/^\d{4}$/.test(clean)) {
    const m = Number(clean.slice(0, 2));
    if (m >= 1 && m <= 12) {
      return `20${clean.slice(2, 4)}-${String(m).padStart(2, '0')}-28`;
    }
  }

  return '';
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const values: string[] = [];
  let inQuotes = false;
  let curr = '';
  for (let ch = 0; ch < line.length; ch++) {
    const c = line[ch];
    if (c === '"') {
      if (inQuotes && line[ch + 1] === '"') {
        curr += '"';
        ch++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (c === delimiter && !inQuotes) {
      values.push(curr.trim().replace(/^["']|["']$/g, ''));
      curr = '';
    } else {
      curr += c;
    }
  }
  values.push(curr.trim().replace(/^["']|["']$/g, ''));
  return values;
}

export function parseDelimitedTextToGrid(text: string): string[][] {
  const cleanText = text.replace(/^\uFEFF/, '');
  const lines = cleanText.split(/\r\n|\n|\r/).filter(l => l.trim().length > 0);
  if (lines.length === 0) return [];

  // Detect delimiter from first 5 non-empty lines
  const sample = lines.slice(0, 5).join('\n');
  let delimiter = ',';
  if (sample.includes('\t') && !sample.includes(',')) delimiter = '\t';
  else if (sample.includes(';') && !sample.includes(',')) delimiter = ';';

  return lines.map(line => splitDelimitedLine(line, delimiter));
}

export function parseJsonTextToGrid(text: string): any[][] {
  const clean = text.replace(/^\uFEFF/, '').trim();
  const parsed = JSON.parse(clean);
  const arr = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.items)
    ? parsed.items
    : Array.isArray(parsed?.medicines)
    ? parsed.medicines
    : Array.isArray(parsed?.data)
    ? parsed.data
    : Array.isArray(parsed?.rows)
    ? parsed.rows
    : null;

  if (!arr || arr.length === 0) {
    throw new Error('JSON file must contain an array of medicine objects (e.g. [{"name": "...", "quantity": 10}]).');
  }

  const keySet = new Set<string>();
  for (const obj of arr) {
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      for (const k of Object.keys(obj)) keySet.add(k);
    }
  }
  const headers = Array.from(keySet);
  if (headers.length === 0) {
    throw new Error('JSON rows have no readable fields.');
  }

  const grid: any[][] = [headers];
  for (const obj of arr) {
    if (!obj || typeof obj !== 'object') continue;
    grid.push(headers.map(h => (obj[h] !== undefined && obj[h] !== null ? obj[h] : '')));
  }
  return grid;
}

const NAME_KEYWORDS = [
  'item_name', 'itemname', 'item', 'product_name', 'product', 'particulars',
  'medicine_name', 'medicine', 'desc', 'description', 'name',
];
const SECONDARY_KEYWORDS = [
  'batch', 'exp', 'qty', 'quantity', 'closing', 'mrp', 'prate', 'srate', 'rate', 'gst', 'hsn', 'barcode', 'comp',
];

function findColumnIndices(headers: string[]) {
  const findIndex = (keywords: string[]) =>
    headers.findIndex(h => Boolean(h) && keywords.some(k => h === k || h.includes(k)));

  return {
    idxName: findIndex(NAME_KEYWORDS),
    idxGeneric: findIndex(['generic', 'generic_name', 'composition', 'salt', 'salt_name', 'content', 'formula']),
    idxCategory: findIndex(['comp_name', 'company', 'mfg', 'manufacturer', 'category', 'type', 'brand', 'group']),
    idxBatch: findIndex(['batch_no', 'batchno', 'batch_number', 'batch', 'lot', 'lot_no']),
    idxExpiry: findIndex(['exp_date', 'expdate', 'expiry_date', 'expiry', 'exp', 'exp_dt', 'val_date']),
    idxQty: findIndex(['closing_qty', 'closing_stock', 'closing', 'quantity', 'qty', 'units', 'stock', 'balance', 'bal_qty', 'current_stock', 'on_hand']),
    idxPurchase: findIndex(['prate', 'p_rate', 'purchase_rate', 'purchase_price', 'cost_price', 'cost', 'rate', 'pts', 'p_cost', 'pur_rate']),
    idxMrp: findIndex(['mrp', 'max_retail', 'm_r_p', 'mrp_rate']),
    idxSelling: findIndex(['srate', 's_rate', 'selling_price', 'sale_price', 'retail_price', 'ptr', 'sale_rate', 's_price', 'net_rate']),
    idxGst: findIndex(['gst', 'gst_rate', 'tax', 'vat', 'tax_rate']),
    idxHsn: findIndex(['hsn_code', 'hsncode', 'hsn', 'sac']),
    idxBarcode: findIndex(['barcode', 'ean', 'upc', 'code']),
  };
}

function normalizeHeaderCell(cell: unknown): string {
  return String(cell ?? '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .toLowerCase()
    .replace(/[\s_.-]+/g, '_');
}

function detectHeaderRowIndex(grid: any[][]): number {
  let bestIdx = 0;
  let bestScore = -1;
  const maxScan = Math.min(grid.length, 15);
  for (let r = 0; r < maxScan; r++) {
    const rowHeaders = (grid[r] || []).map(normalizeHeaderCell);
    const hasName = rowHeaders.some(h => h && NAME_KEYWORDS.some(k => h === k || h.includes(k)));
    if (!hasName) continue;
    let score = 10;
    for (const h of rowHeaders) {
      if (h && SECONDARY_KEYWORDS.some(k => h.includes(k))) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = r;
    }
  }
  return bestIdx;
}

function cleanNum(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (val === null || val === undefined || val === '') return 0;
  const cleaned = String(val).replace(/[^0-9.-]/g, '');
  const parsed = parseFloat(cleaned);
  return isNaN(parsed) ? 0 : parsed;
}

export function parseGridToMedicines(grid: any[][]): ParsedMedicineRow[] {
  if (!grid || grid.length < 2) {
    throw new Error('The uploaded file is empty or does not contain data rows.');
  }

  const headerIdx = detectHeaderRowIndex(grid);
  if (headerIdx >= grid.length - 1) {
    throw new Error('The uploaded file does not contain any medicine rows below its headers.');
  }

  const headers = (grid[headerIdx] || []).map(normalizeHeaderCell);
  const cols = findColumnIndices(headers);
  if (cols.idxName === -1) {
    throw new Error(
      'Could not identify a "Medicine / Item Name" column in this file. Please check column headers or use our sample template.'
    );
  }

  const rows: ParsedMedicineRow[] = [];
  const tsPrefix = Date.now().toString().slice(-4);

  for (let i = headerIdx + 1; i < grid.length; i++) {
    const values = grid[i];
    if (!values || values.every(v => String(v ?? '').trim() === '')) continue;

    const rawName = String(values[cols.idxName] ?? '').trim();
    const rawBatch = cols.idxBatch !== -1 ? String(values[cols.idxBatch] ?? '').trim() : '';
    const rawExpVal = cols.idxExpiry !== -1 ? values[cols.idxExpiry] : '';

    // Skip summary/footer rows exported by accounting software (e.g. "Grand Total")
    if (/^(grand\s*total|sub\s*total|total)\s*[:\-]?$/i.test(rawName) && !rawBatch && !rawExpVal) {
      continue;
    }

    const qty = cols.idxQty !== -1 ? Math.floor(cleanNum(values[cols.idxQty])) : 10;
    const purchasePrice = cols.idxPurchase !== -1 ? cleanNum(values[cols.idxPurchase]) : 0;
    const mrp = cols.idxMrp !== -1 ? cleanNum(values[cols.idxMrp]) : 0;
    const parsedSelling = cols.idxSelling !== -1 ? cleanNum(values[cols.idxSelling]) : 0;
    const sellingPrice = parsedSelling > 0 ? parsedSelling : (mrp > 0 ? mrp : purchasePrice * 1.25);
    const gstRate = cols.idxGst !== -1 ? normalizeGstRate(cleanNum(values[cols.idxGst])) : DEFAULT_GST_RATE;
    const expDate = normalizeExpiryDate(rawExpVal);

    rows.push(
      validateParsedRow({
        name: rawName,
        genericName: cols.idxGeneric !== -1 ? String(values[cols.idxGeneric] ?? '').trim() : '',
        category:
          cols.idxCategory !== -1 && String(values[cols.idxCategory] ?? '').trim()
            ? String(values[cols.idxCategory]).trim()
            : 'General Pharma',
        batchNumber: rawBatch || `BAT-${tsPrefix}-${rows.length + 1}`,
        expiryDate: expDate || undefined,
        quantity: qty >= 0 ? qty : 0,
        purchasePrice,
        mrp: mrp > 0 ? mrp : sellingPrice,
        sellingPrice,
        gstRate,
        hsnCode:
          cols.idxHsn !== -1 && String(values[cols.idxHsn] ?? '').trim()
            ? String(values[cols.idxHsn]).trim()
            : '3004',
        barcode: cols.idxBarcode !== -1 ? String(values[cols.idxBarcode] ?? '').trim() || undefined : undefined,
      })
    );
  }

  if (rows.length === 0) {
    throw new Error('No medicine rows found in this file.');
  }

  return rows;
}

export async function parseStockImportFile(file: File): Promise<ParsedMedicineRow[]> {
  const lower = file.name.toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.')) : '';

  if (['.bak', '.dbf', '.zip', '.rar', '.7z'].includes(ext)) {
    throw new Error(
      `Raw "${ext}" backup files cannot be opened directly in the importer. Export Excel (.xlsx/.xls) or CSV from your software, or click "Send Backup on WhatsApp" above for free migration.`
    );
  }
  if (['.pdf', '.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
    throw new Error(
      `"${ext}" image/PDF bills are supported under Purchases -> AI Scan Invoice. For bulk stock import here, please upload Excel (.xlsx/.xls/.ods), CSV, TSV, TXT, or JSON.`
    );
  }

  if (['.xlsx', '.xls', '.xlsm', '.xlsb', '.ods'].includes(ext)) {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
    if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
      throw new Error('The Excel workbook has no readable sheets.');
    }

    // Pick first sheet that has a recognizable medicine name header, or fallback to first sheet
    let chosenGrid: any[][] = [];
    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const grid = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, defval: '', blankrows: false });
      if (grid.length < 2) continue;
      const hdrIdx = detectHeaderRowIndex(grid);
      const hdrCols = findColumnIndices((grid[hdrIdx] || []).map(normalizeHeaderCell));
      if (hdrCols.idxName !== -1) {
        chosenGrid = grid;
        break;
      }
      if (chosenGrid.length === 0) chosenGrid = grid;
    }

    if (chosenGrid.length === 0) {
      throw new Error('No tabular stock data found in the uploaded Excel file.');
    }
    return parseGridToMedicines(chosenGrid);
  }

  const text = await file.text();
  if (ext === '.json' || (text.trim().startsWith('[') || text.trim().startsWith('{'))) {
    return parseGridToMedicines(parseJsonTextToGrid(text));
  }

  return parseGridToMedicines(parseDelimitedTextToGrid(text));
}

export function buildSampleWorkbookBlob(software: 'MARG' | 'BUSY' | 'VYAPAR' | 'EXCEL'): {
  blob: Blob;
  filename: string;
} {
  const rows =
    software === 'MARG'
      ? [
          ['ITEM_NAME', 'BATCH_NO', 'EXP_DATE', 'MRP', 'PRATE', 'SRATE', 'CLOSING_QTY', 'COMP_NAME', 'HSN_CODE', 'BARCODE'],
          ['Dolo 650mg Tablet', 'DL9841', '11/27', 33.6, 24.5, 30.0, 100, 'Micro Labs', '300490', '890103600123'],
          ['Augmentin 625 Duo Tablet', 'AG6251', '08/27', 195.0, 140.0, 180.0, 45, 'GSK Pharma', '300490', '890103600654'],
          ['Pantocid 40mg Tablet', 'PN4021', '12/27', 110.0, 82.0, 105.0, 80, 'Sun Pharma', '300490', '890103600456'],
          ['Azithral 500mg Tablet', 'AZ7710', '11/27', 132.0, 95.0, 125.0, 35, 'Alembic', '300490', '890103600789'],
          ['Montair LC Kid Tab', 'MN3310', '03/28', 145.0, 102.0, 130.0, 60, 'Cipla Ltd', '300490', '890103600890'],
        ]
      : [
          ['Medicine Name', 'Generic Name', 'Category', 'Batch Number', 'Expiry Date', 'Quantity', 'Purchase Rate', 'MRP', 'Selling Price', 'GST %', 'HSN Code', 'Barcode'],
          ['Dolo 650mg Tablet', 'Paracetamol', 'Tablets', 'DL9841', '2027-09-30', 100, 24.5, 33.6, 30.0, 12, '300490', '890103600123'],
          ['Pan 40mg Tablet', 'Pantoprazole', 'Tablets', 'PN4021', '2027-12-31', 60, 82.0, 110.0, 105.0, 12, '300490', '890103600456'],
          ['Azithral 500mg Tablet', 'Azithromycin', 'Tablets', 'AZ7710', '2027-11-30', 40, 95.0, 132.0, 125.0, 12, '300490', '890103600789'],
          ['Cetzine 10mg Tablet', 'Cetirizine', 'Tablets', 'CZ1082', '2028-03-31', 150, 18.0, 24.0, 22.0, 12, '300490', '890103600321'],
          ['Augmentin 625 Duo Tablet', 'Amoxycillin and Clavulanate', 'Tablets', 'AG6251', '2027-08-31', 30, 140.0, 195.0, 180.0, 12, '300490', '890103600654'],
        ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Medicine Stock');
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const filename =
    software === 'MARG'
      ? 'Marg_ERP_Medicine_Stock_Sample.xlsx'
      : 'DavaSetu_Universal_Stock_Import_Template.xlsx';
  return { blob, filename };
}
