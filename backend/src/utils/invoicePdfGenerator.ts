import crypto from 'crypto';
import { env } from '../config/env';

export type PdfInvoiceFormat = 'A4' | '80MM' | '58MM';

export interface PdfBillItem {
  medicineName: string;
  hsnCode?: string;
  quantity: number;
  unitPrice: number;
  taxableAmount?: number;
  gstRate?: number;
  lineTotal: number;
}

export interface PdfBillData {
  id: number;
  billNumber: string;
  pharmacyId: number;
  pharmacyName?: string;
  pharmacyAddress?: string;
  pharmacyPhone?: string;
  pharmacyGstin?: string;
  pharmacyRegNo?: string;
  customerName: string;
  customerPhone?: string;
  doctorName?: string;
  paymentMode?: string;
  paymentStatus?: string;
  createdAt?: string | Date;
  billDate?: string | Date;
  subtotal: number;
  discount: number;
  total: number;
  totalTaxableAmount?: number;
  totalCgst?: number;
  totalSgst?: number;
  totalIgst?: number;
  totalGst?: number;
  items: PdfBillItem[];
}

export const normalizePdfFormat = (raw?: unknown): PdfInvoiceFormat => {
  const s = String(raw || '').trim().toUpperCase();
  if (s === '58MM' || s === 'THERMAL_58MM' || s === '58') return '58MM';
  if (s === '80MM' || s === 'THERMAL_80MM' || s === 'THERMAL' || s === '80') return '80MM';
  return 'A4';
};

const getSigningSecret = (): string => {
  return `${env.JWT_SECRET || 'davasetu-pdf-secret'}::bill-pdf-v1`;
};

export const signBillPdfToken = (billId: number, pharmacyId: number): string => {
  const payload = `${billId}.${pharmacyId}`;
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url')
    .slice(0, 22);
  return `${billId}_${pharmacyId}_${sig}`;
};

export const verifyBillPdfToken = (token: string): { billId: number; pharmacyId: number } | null => {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('_');
  if (parts.length !== 3) return null;

  const billId = Number(parts[0]);
  const pharmacyId = Number(parts[1]);
  const providedSig = parts[2];
  if (!Number.isInteger(billId) || billId <= 0 || !Number.isInteger(pharmacyId) || pharmacyId <= 0 || !providedSig) {
    return null;
  }

  const expected = signBillPdfToken(billId, pharmacyId);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(token.trim(), 'utf8');
  if (expectedBuf.length !== providedBuf.length) return null;
  if (!crypto.timingSafeEqual(expectedBuf, providedBuf)) return null;

  return { billId, pharmacyId };
};

const escapePdfText = (value: unknown): string => {
  const normalized = String(value ?? '')
    .replace(/₹/g, 'Rs.')
    .replace(/•/g, '-')
    .replace(/×/g, 'x')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return normalized
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
};

const truncateText = (value: string, maxLen: number): string => {
  const clean = String(value ?? '').replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 3))}...`;
};

const formatMoney = (value: unknown): string => {
  const n = Number(value || 0);
  return `Rs. ${Number.isFinite(n) ? n.toFixed(2) : '0.00'}`;
};

const formatPlainNum = (value: unknown): string => {
  const n = Number(value || 0);
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
};

const formatIstDate = (raw?: string | Date): string => {
  return new Date(raw || Date.now()).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
};

export type FontKey = 'F1' | 'F2' | 'F3' | 'F4';

export const drawText = (cmds: string[], x: number, y: number, text: unknown, font: FontKey = 'F1', size = 10, rgb = '0.08 0.11 0.17') => {
  cmds.push(`BT /${font} ${size} Tf ${rgb} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${escapePdfText(text)}) Tj ET`);
};

export const drawLine = (cmds: string[], x1: number, y1: number, x2: number, y2: number, width = 0.6, rgb = '0.82 0.85 0.89', dashed = false) => {
  const dashPrefix = dashed ? '[2 2] 0 d ' : '[] 0 d ';
  cmds.push(`${dashPrefix}${width} w ${rgb} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
};

const drawRect = (cmds: string[], x: number, y: number, w: number, h: number, fillRgb: string, strokeRgb?: string) => {
  if (strokeRgb) {
    cmds.push(`[] 0 d ${fillRgb} rg ${strokeRgb} RG 0.7 w ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re B`);
  } else {
    cmds.push(`${fillRgb} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  }
};

const drawRightCourier = (
  cmds: string[],
  rightX: number,
  y: number,
  text: unknown,
  font: 'F3' | 'F4' = 'F3',
  size = 7.5,
  rgb = '0.08 0.11 0.17'
) => {
  const escaped = escapePdfText(text);
  // Courier/Courier-Bold advance width is strictly 600/1000 em per character
  const unescapedLen = String(text ?? '')
    .replace(/₹/g, 'Rs.')
    .replace(/•/g, '-')
    .replace(/×/g, 'x')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim().length;
  const x = Math.max(4, rightX - unescapedLen * size * 0.6);
  cmds.push(`BT /${font} ${size} Tf ${rgb} rg 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${escaped}) Tj ET`);
};

const buildA4Pages = (bill: PdfBillData): { pageW: number; pageH: number; streams: string[] } => {
  const PAGE_W = 595;
  const PAGE_H = 842;
  const LEFT = 40;
  const RIGHT = 555;
  const formattedDate = formatIstDate(bill.createdAt || bill.billDate);
  const pharmacyName = bill.pharmacyName || 'DavaSetu Pharmacy';
  const items = Array.isArray(bill.items) ? bill.items : [];
  const modeLabel = bill.paymentMode === 'CREDIT' ? 'UDHAR' : (bill.paymentMode || 'CASH');

  const streams: string[] = [];
  let cmds: string[] = [];

  const drawHeader = (isContinuation: boolean): number => {
    drawRect(cmds, LEFT, 798, RIGHT - LEFT, 6, '0.02 0.59 0.41');

    // Pharmacy Brand Monogram Badge
    drawRect(cmds, LEFT, 764, 24, 24, '0.02 0.59 0.41');
    drawText(cmds, LEFT + 7.5, 771, 'D', 'F2', 14, '1 1 1');
    drawText(cmds, LEFT + 32, 775, truncateText(pharmacyName, 34), 'F2', 15.5, '0.06 0.09 0.16');
    drawText(cmds, LEFT + 32, 764, 'Chemist & Druggist - GST Retail Tax Invoice', 'F1', 8.5, '0.39 0.45 0.54');

    drawRect(cmds, 424, 772, 131, 18, '0.93 0.99 0.96', '0.53 0.85 0.72');
    drawText(cmds, 434, 777, isContinuation ? 'TAX INVOICE (CONT.)' : 'TAX INVOICE', 'F2', 10.5, '0.02 0.47 0.34');

    let infoY = 750;
    if (bill.pharmacyAddress) {
      drawText(cmds, LEFT, infoY, truncateText(bill.pharmacyAddress, 58), 'F1', 8.5, '0.35 0.41 0.50');
      infoY -= 12;
    }
    const metaParts: string[] = [];
    if (bill.pharmacyPhone) metaParts.push(`Ph: ${bill.pharmacyPhone}`);
    if (bill.pharmacyGstin) metaParts.push(`GSTIN: ${bill.pharmacyGstin}`);
    if (bill.pharmacyRegNo) metaParts.push(`DL No: ${bill.pharmacyRegNo}`);
    if (metaParts.length > 0) {
      drawText(cmds, LEFT, infoY, truncateText(metaParts.join('  |  '), 68), 'F1', 8.5, '0.28 0.33 0.41');
    }

    drawText(cmds, 424, 756, `Bill No: ${bill.billNumber || `#${bill.id}`}`, 'F2', 9.5, '0.08 0.11 0.17');
    drawText(cmds, 424, 743, `Date: ${formattedDate}`, 'F1', 8.5, '0.35 0.41 0.50');
    drawText(cmds, 424, 730, `Status: ${bill.paymentStatus || 'PAID'} (${modeLabel})`, 'F2', 8.5, '0.02 0.47 0.34');

    drawLine(cmds, LEFT, 718, RIGHT, 718, 1, '0.78 0.82 0.88');

    let y = 700;
    if (!isContinuation) {
      drawRect(cmds, LEFT, 666, RIGHT - LEFT, 42, '0.97 0.98 0.99', '0.88 0.90 0.94');
      drawText(cmds, LEFT + 10, 694, 'BILL TO PATIENT / CUSTOMER:', 'F2', 7.5, '0.45 0.50 0.58');
      drawText(cmds, LEFT + 10, 678, truncateText(bill.customerName || 'Walk-in Customer', 34), 'F2', 11, '0.06 0.09 0.16');
      if (bill.customerPhone) {
        drawText(cmds, 255, 678, `Phone: ${bill.customerPhone}`, 'F1', 9.5, '0.28 0.33 0.41');
      }
      if (bill.doctorName) {
        drawText(cmds, 392, 694, 'PRESCRIBED BY:', 'F2', 7.5, '0.45 0.50 0.58');
        drawText(cmds, 392, 678, truncateText(`Dr. ${bill.doctorName.replace(/^Dr\.?\s*/i, '')}`, 24), 'F2', 9.5, '0.08 0.11 0.17');
      }
      y = 648;
    } else {
      y = 700;
    }

    drawRect(cmds, LEFT, y - 6, RIGHT - LEFT, 22, '0.94 0.96 0.98', '0.82 0.85 0.90');
    drawText(cmds, 46, y + 1, 'Sr', 'F2', 9);
    drawText(cmds, 72, y + 1, 'Medicine / Description', 'F2', 9);
    drawText(cmds, 290, y + 1, 'HSN', 'F2', 9);
    drawText(cmds, 344, y + 1, 'Qty', 'F2', 9);
    drawText(cmds, 384, y + 1, 'Rate', 'F2', 9);
    drawText(cmds, 444, y + 1, 'GST%', 'F2', 9);
    drawText(cmds, 494, y + 1, 'Amount', 'F2', 9);

    return y - 24;
  };

  let curY = drawHeader(false);

  if (items.length === 0) {
    drawText(cmds, 72, curY, 'General Medical Supplies', 'F1', 10);
    drawText(cmds, 494, curY, formatMoney(bill.total), 'F2', 10);
    curY -= 20;
  } else {
    items.forEach((item, idx) => {
      if (curY < 205) {
        drawText(cmds, LEFT, 36, 'Continued on next page...', 'F1', 8.5, '0.45 0.50 0.58');
        streams.push(cmds.join('\n'));
        cmds = [];
        curY = drawHeader(true);
      }

      const lineTotal = Number(item.lineTotal ?? (Number(item.quantity || 0) * Number(item.unitPrice || 0)));
      drawText(cmds, 46, curY, String(idx + 1), 'F1', 9.5);
      drawText(cmds, 72, curY, truncateText(item.medicineName || 'Medicine', 36), 'F2', 9.5);
      drawText(cmds, 290, curY, truncateText(item.hsnCode || '-', 10), 'F1', 9);
      drawText(cmds, 346, curY, String(item.quantity || 1), 'F1', 9.5);
      drawText(cmds, 384, curY, formatPlainNum(item.unitPrice), 'F1', 9.5);
      drawText(cmds, 446, curY, `${Number(item.gstRate || 0)}%`, 'F1', 9);
      drawText(cmds, 494, curY, formatPlainNum(lineTotal), 'F2', 9.5);
      drawLine(cmds, LEFT, curY - 7, RIGHT, curY - 7, 0.4, '0.90 0.92 0.95');
      curY -= 20;
    });
  }

  if (curY < 205) {
    drawText(cmds, LEFT, 36, 'Continued on next page...', 'F1', 8.5, '0.45 0.50 0.58');
    streams.push(cmds.join('\n'));
    cmds = [];
    curY = drawHeader(true);
  }

  const boxTop = Math.min(curY - 8, 280);
  const sumLeft = 345;
  drawLine(cmds, LEFT, boxTop + 14, RIGHT, boxTop + 14, 0.8, '0.78 0.82 0.88');

  let sumY = boxTop - 4;
  drawText(cmds, LEFT, sumY, 'GST Tax Summary & Terms:', 'F2', 9, '0.28 0.33 0.41');
  drawText(cmds, LEFT, sumY - 14, '1. Check batch & expiry before leaving counter.', 'F1', 8, '0.45 0.50 0.58');
  drawText(cmds, LEFT, sumY - 26, '2. Return within 7 days with original bill.', 'F1', 8, '0.45 0.50 0.58');
  drawText(cmds, LEFT, sumY - 52, `For ${truncateText(pharmacyName, 30)} - Authorized Signatory`, 'F2', 8.5, '0.28 0.33 0.41');

  drawText(cmds, sumLeft, sumY, 'Subtotal:', 'F1', 9.5, '0.35 0.41 0.50');
  drawText(cmds, 470, sumY, formatMoney(bill.subtotal), 'F1', 9.5);
  sumY -= 16;

  if (Number(bill.discount || 0) > 0) {
    drawText(cmds, sumLeft, sumY, 'Discount:', 'F1', 9.5, '0.82 0.22 0.22');
    drawText(cmds, 470, sumY, `-${formatMoney(bill.discount)}`, 'F1', 9.5, '0.82 0.22 0.22');
    sumY -= 16;
  }

  if (Number(bill.totalTaxableAmount || 0) > 0) {
    drawText(cmds, sumLeft, sumY, 'Taxable Value:', 'F1', 9.5, '0.35 0.41 0.50');
    drawText(cmds, 470, sumY, formatMoney(bill.totalTaxableAmount), 'F1', 9.5);
    sumY -= 16;
  }

  const gstAmt = Number(bill.totalGst || 0);
  if (gstAmt > 0) {
    const cgst = Number(bill.totalCgst || gstAmt / 2);
    const sgst = Number(bill.totalSgst || gstAmt / 2);
    drawText(cmds, sumLeft, sumY, 'CGST + SGST:', 'F1', 9.5, '0.35 0.41 0.50');
    drawText(cmds, 470, sumY, `${formatPlainNum(cgst)} + ${formatPlainNum(sgst)}`, 'F1', 9.5);
    sumY -= 16;
  }

  // Ensure crisp 10pt whitespace gap above the GRAND TOTAL box top (rect top = sumY + 18)
  sumY -= 12;
  drawRect(cmds, sumLeft - 8, sumY - 8, RIGHT - sumLeft + 8, 26, '0.93 0.99 0.96', '0.02 0.59 0.41');
  drawText(cmds, sumLeft, sumY + 1, 'GRAND TOTAL:', 'F2', 11, '0.02 0.47 0.34');
  drawText(cmds, 466, sumY + 1, formatMoney(bill.total), 'F2', 11, '0.02 0.47 0.34');

  drawLine(cmds, LEFT, 54, RIGHT, 54, 0.5, '0.88 0.90 0.94');
  drawText(cmds, LEFT, 38, 'System Generated Tax Invoice  |  Wishing you good health  |  Powered by DavaSetu', 'F1', 8.5, '0.45 0.50 0.58');

  streams.push(cmds.join('\n'));
  return { pageW: PAGE_W, pageH: PAGE_H, streams };
};

const buildThermalPages = (bill: PdfBillData, format: '80MM' | '58MM'): { pageW: number; pageH: number; streams: string[] } => {
  const is58 = format === '58MM';
  const PAGE_W = is58 ? 164 : 227;
  const PAD = is58 ? 8 : 11;
  const RIGHT = PAGE_W - PAD;
  const BODY_SIZE = is58 ? 7 : 7.5;

  const items = Array.isArray(bill.items) ? bill.items : [];
  const formattedDate = formatIstDate(bill.createdAt || bill.billDate);
  const pharmacyName = bill.pharmacyName || 'DavaSetu Pharmacy';
  const modeLabel = bill.paymentMode === 'CREDIT' ? 'UDHAR' : (bill.paymentMode || 'CASH');

  // Render relative to y = 0 moving downward (negative y), then translate by exact computed page height
  const cmds: string[] = [];
  let y = 0;

  // Store Header
  drawText(cmds, PAD, y, truncateText(pharmacyName.toUpperCase(), is58 ? 22 : 28), 'F4', is58 ? 9 : 11, '0.05 0.08 0.14');
  y -= 12;
  if (!is58 && bill.pharmacyAddress) {
    drawText(cmds, PAD, y, truncateText(bill.pharmacyAddress, 35), 'F3', 7.5, '0.35 0.41 0.50');
    y -= 11;
  }
  if (bill.pharmacyPhone) {
    drawText(cmds, PAD, y, `Ph: ${bill.pharmacyPhone}`, 'F3', BODY_SIZE, '0.35 0.41 0.50');
    y -= 11;
  }
  if (bill.pharmacyGstin) {
    drawText(cmds, PAD, y, `GSTIN: ${truncateText(bill.pharmacyGstin, is58 ? 18 : 22)}`, 'F4', BODY_SIZE, '0.20 0.25 0.33');
    y -= 11;
  }
  if (!is58 && bill.pharmacyRegNo) {
    drawText(cmds, PAD, y, `DL: ${truncateText(bill.pharmacyRegNo, 26)}`, 'F3', 7.5, '0.35 0.41 0.50');
    y -= 11;
  }

  y -= 2;
  drawLine(cmds, PAD, y, RIGHT, y, 0.7, '0.50 0.55 0.62', true);
  y -= 13;

  // Bill Metadata
  drawText(cmds, PAD, y, `Bill: ${truncateText(bill.billNumber || `#${bill.id}`, is58 ? 15 : 20)}`, 'F4', is58 ? 7.2 : 8.5);
  drawRightCourier(cmds, RIGHT, y, bill.paymentStatus || 'PAID', 'F4', is58 ? 7.2 : 8.5, '0.02 0.47 0.34');
  y -= 11;
  drawText(cmds, PAD, y, formattedDate, 'F3', is58 ? 6.8 : 7.5, '0.35 0.41 0.50');
  y -= 11;
  drawText(cmds, PAD, y, `Cust: ${truncateText(bill.customerName || 'Walk-in', is58 ? 20 : 28)}`, 'F4', is58 ? 7.2 : 8);
  y -= 11;
  if (bill.doctorName) {
    drawText(cmds, PAD, y, `Dr: ${truncateText(bill.doctorName, is58 ? 20 : 28)}`, 'F3', BODY_SIZE, '0.35 0.41 0.50');
    y -= 11;
  }

  y -= 2;
  drawLine(cmds, PAD, y, RIGHT, y, 0.7, '0.50 0.55 0.62', true);
  y -= 12;

  // Column Headings
  drawText(cmds, PAD, y, 'ITEM / DETAILS', 'F4', BODY_SIZE);
  drawRightCourier(cmds, RIGHT, y, 'AMT(Rs)', 'F4', BODY_SIZE);
  y -= 5;
  drawLine(cmds, PAD, y, RIGHT, y, 0.5, '0.75 0.79 0.84');
  y -= 12;

  // Items
  const renderItems = items.length > 0 ? items : [{ medicineName: 'General Supplies', quantity: 1, unitPrice: bill.total, gstRate: 0, lineTotal: bill.total }];
  renderItems.forEach((item, idx) => {
    const lineTotal = Number(item.lineTotal ?? (Number(item.quantity || 0) * Number(item.unitPrice || 0)));
    drawText(cmds, PAD, y, truncateText(`${idx + 1}. ${item.medicineName || 'Medicine'}`, is58 ? 24 : 33), 'F4', is58 ? 7.2 : 8);
    y -= 11;
    const detailLine = `${item.quantity || 1} x ${formatPlainNum(item.unitPrice)} (GST ${Number(item.gstRate || 0)}%)`;
    drawText(cmds, PAD + 4, y, truncateText(detailLine, is58 ? 19 : 26), 'F3', is58 ? 6.6 : 7.2, '0.35 0.41 0.50');
    drawRightCourier(cmds, RIGHT, y, formatPlainNum(lineTotal), 'F4', is58 ? 7.2 : 8);
    y -= is58 ? 13 : 15;
  });

  drawLine(cmds, PAD, y + 3, RIGHT, y + 3, 0.7, '0.50 0.55 0.62', true);
  y -= 11;

  // Totals
  drawText(cmds, PAD, y, 'Subtotal:', 'F3', BODY_SIZE);
  drawRightCourier(cmds, RIGHT, y, formatMoney(bill.subtotal), 'F3', BODY_SIZE);
  y -= 12;
  if (Number(bill.discount || 0) > 0) {
    drawText(cmds, PAD, y, 'Discount:', 'F3', BODY_SIZE, '0.82 0.22 0.22');
    drawRightCourier(cmds, RIGHT, y, `-${formatMoney(bill.discount)}`, 'F3', BODY_SIZE, '0.82 0.22 0.22');
    y -= 12;
  }
  if (Number(bill.totalGst || 0) > 0) {
    drawText(cmds, PAD, y, 'GST Included:', 'F3', BODY_SIZE, '0.35 0.41 0.50');
    drawRightCourier(cmds, RIGHT, y, formatMoney(bill.totalGst), 'F3', BODY_SIZE);
    y -= 12;
  }

  // Explicit spacing so NET TOTAL box top (y + 13) NEVER touches the previous text baseline
  y -= 11;
  drawRect(cmds, PAD, y - 5, RIGHT - PAD, 18, '0.94 0.96 0.98', '0.20 0.25 0.33');
  drawText(cmds, PAD + 5, y + 1, 'NET TOTAL:', 'F4', is58 ? 7.8 : 9);
  drawRightCourier(cmds, RIGHT - 5, y + 1, formatMoney(bill.total), 'F4', is58 ? 7.8 : 9);
  y -= 20;

  drawText(cmds, PAD, y, `Paid via ${modeLabel}`, 'F3', is58 ? 6.8 : 7.5, '0.35 0.41 0.50');
  y -= 11;
  drawLine(cmds, PAD, y + 3, RIGHT, y + 3, 0.5, '0.75 0.79 0.84', true);
  y -= 10;
  drawText(cmds, PAD, y, is58 ? 'Thank You! - DavaSetu' : 'GET WELL SOON! - Powered by DavaSetu', 'F4', is58 ? 6.8 : 7.2, '0.35 0.41 0.50');

  const TOP_MARGIN = 22;
  const BOTTOM_MARGIN = 20;
  const PAGE_H = Math.ceil(Math.abs(y) + TOP_MARGIN + BOTTOM_MARGIN);
  const topOrigin = PAGE_H - TOP_MARGIN;

  // Apply clean single page translation matrix so all coordinates sit strictly inside [BOTTOM_MARGIN, PAGE_H - TOP_MARGIN]
  const finalStream = [`1 0 0 1 0 ${topOrigin.toFixed(2)} cm`, ...cmds].join('\n');
  return { pageW: PAGE_W, pageH: PAGE_H, streams: [finalStream] };
};

/**
 * Generates a compliant PDF 1.4 Tax Invoice buffer in A4, 80MM POS, or 58MM POS layout.
 */
export const compilePdfFromStreams = (pageW: number, pageH: number, streams: string[]): Buffer => {
  const objects: string[] = [];
  const safeStreams = streams.length > 0 ? streams : [''];
  const pageRefs = safeStreams.map((_, idx) => `${7 + idx * 2} 0 R`);

  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  objects.push(`2 0 obj\n<< /Type /Pages /Kids [${pageRefs.join(' ')}] /Count ${safeStreams.length} >>\nendobj\n`);
  objects.push(`3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n`);
  objects.push(`4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n`);
  objects.push(`5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>\nendobj\n`);
  objects.push(`6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>\nendobj\n`);

  safeStreams.forEach((stream, idx) => {
    const pageObjNum = 7 + idx * 2;
    const contentObjNum = pageObjNum + 1;
    objects.push(
      `${pageObjNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> >> /Contents ${contentObjNum} 0 R >>\nendobj\n`,
    );
    const streamLen = Buffer.byteLength(stream, 'latin1');
    objects.push(
      `${contentObjNum} 0 obj\n<< /Length ${streamLen} >>\nstream\n${stream}\nendstream\nendobj\n`,
    );
  });

  const chunks: string[] = ['%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'];
  const offsets: number[] = [0];
  let byteOffset = Buffer.byteLength(chunks[0], 'latin1');

  for (const obj of objects) {
    offsets.push(byteOffset);
    chunks.push(obj);
    byteOffset += Buffer.byteLength(obj, 'latin1');
  }

  const xrefOffset = byteOffset;
  let xref = `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(xref, trailer);

  return Buffer.from(chunks.join(''), 'latin1');
};

export const generateBillInvoicePdf = (bill: PdfBillData, format: PdfInvoiceFormat = 'A4'): Buffer => {
  const normalized = normalizePdfFormat(format);
  const { pageW, pageH, streams } =
    normalized === 'A4'
      ? buildA4Pages(bill)
      : buildThermalPages(bill, normalized);

  // Obj 1: Catalog, Obj 2: Pages, Obj 3-6: Standard Type1 Fonts, Obj 7+: Page/Content pairs
  const objects: string[] = [];
  const pageObjNums: number[] = [];

  for (let i = 0; i < streams.length; i++) {
    const pageObjNum = 7 + i * 2;
    const contentObjNum = pageObjNum + 1;
    pageObjNums.push(pageObjNum);

    objects[pageObjNum - 1] =
      `${pageObjNum} 0 obj\n` +
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> >> /Contents ${contentObjNum} 0 R >>\nendobj\n`;

    const streamStr = streams[i];
    const streamLen = Buffer.byteLength(streamStr, 'utf8');
    objects[contentObjNum - 1] =
      `${contentObjNum} 0 obj\n<< /Length ${streamLen} >>\nstream\n${streamStr}\nendstream\nendobj\n`;
  }

  objects[0] = `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`;
  objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map(n => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>\nendobj\n`;
  objects[2] = `3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n`;
  objects[3] = `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n`;
  objects[4] = `5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>\nendobj\n`;
  objects[5] = `6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>\nendobj\n`;

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'utf8')];
  const offsets: number[] = [0];
  let bytePos = chunks[0].length;

  for (const objStr of objects) {
    offsets.push(bytePos);
    const buf = Buffer.from(objStr, 'utf8');
    chunks.push(buf);
    bytePos += buf.length;
  }

  const xrefPos = bytePos;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, 'utf8'));

  return Buffer.concat(chunks);
};
