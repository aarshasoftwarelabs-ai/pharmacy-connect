import crypto from 'crypto';
import { compilePdfFromStreams, drawLine, drawText, FontKey } from './invoicePdfGenerator';

export interface PurchaseOrderPdfItem {
  medicineId: number;
  name: string;
  genericName?: string | null;
  strength?: string | null;
  manufacturer?: string | null;
  packSize?: string | null;
  hsnCode?: string | null;
  orderQty: number;
  estRate?: number | null;
  estAmount?: number | null;
}

export interface PurchaseOrderPdfData {
  id: number;
  poNumber: string;
  orderDate: string | Date;
  status: string;
  pharmacy: {
    id: number;
    name: string;
    address?: string | null;
    phone?: string | null;
    gstin?: string | null;
    regNo?: string | null;
  };
  distributor: {
    id: number;
    name: string;
    whatsappNumber?: string | null;
    email?: string | null;
    address?: string | null;
  };
  items: PurchaseOrderPdfItem[];
  totalQty: number;
  estimatedTotal: number;
  notes?: string | null;
}

const getPoSecret = (): string =>
  process.env.JWT_SECRET || process.env.PDF_TOKEN_SECRET || 'pharmacyconnect_po_pdf_secret';

export const signPurchaseOrderPdfToken = (poId: number, pharmacyId: number): string => {
  const payload = Buffer.from(JSON.stringify({ poId, pharmacyId, v: 1 }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getPoSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
};

export const verifyPurchaseOrderPdfToken = (token: string): { poId: number; pharmacyId: number } | null => {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.', 2);
  if (!payload || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', getPoSecret()).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const poId = Number(parsed?.poId);
    const pharmacyId = Number(parsed?.pharmacyId);
    if (!Number.isFinite(poId) || poId <= 0 || !Number.isFinite(pharmacyId) || pharmacyId <= 0) {
      return null;
    }
    return { poId, pharmacyId };
  } catch {
    return null;
  }
};

const drawFilledRect = (
  cmds: string[],
  x: number,
  y: number,
  w: number,
  h: number,
  fillRgb?: string,
  strokeRgb?: string,
  lineWidth = 0.6,
) => {
  const parts: string[] = [];
  if (fillRgb) parts.push(`${fillRgb} rg`);
  if (strokeRgb) parts.push(`${lineWidth} w ${strokeRgb} RG`);
  const op = fillRgb && strokeRgb ? 'B' : fillRgb ? 'f' : 'S';
  cmds.push(`${parts.join(' ')} ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${op}`);
};

const truncateStr = (value: unknown, maxLen: number): string => {
  const str = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!str) return '';
  return str.length <= maxLen ? str : `${str.slice(0, Math.max(1, maxLen - 3))}...`;
};

const approxWidth = (text: string, size: number, bold = false): number =>
  text.length * size * (bold ? 0.54 : 0.49);

const drawRightAligned = (
  cmds: string[],
  rightX: number,
  y: number,
  text: string,
  font: FontKey,
  size: number,
  rgb = '0.08 0.11 0.17',
) => {
  const isBold = font === 'F2' || font === 'F4';
  const x = rightX - approxWidth(text, size, isBold);
  drawText(cmds, x, y, text, font, size, rgb);
};

const formatRs = (amount: number): string =>
  `Rs. ${Number(amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatPoDate = (dateInput: string | Date): string => {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return String(dateInput || '');
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
};

export const generatePurchaseOrderPdf = (po: PurchaseOrderPdfData): Buffer => {
  const pageW = 595.28; // A4 width pt
  const pageH = 841.89; // A4 height pt
  const left = 36;
  const right = pageW - 36;
  const contentW = right - left;

  const streams: string[] = [];
  let cmds: string[] = [];

  const drawHeader = (pageNum: number) => {
    cmds = [];
    // Top emerald accent bar
    drawFilledRect(cmds, 0, pageH - 8, pageW, 8, '0.02 0.59 0.41');

    // Pharmacy Brand Block (Left)
    let y = pageH - 42;
    drawText(cmds, left, y, truncateStr(po.pharmacy.name || 'Pharmacy Store', 42), 'F2', 16, '0.04 0.12 0.18');
    y -= 15;
    if (po.pharmacy.address) {
      drawText(cmds, left, y, truncateStr(po.pharmacy.address, 64), 'F1', 8.5, '0.32 0.37 0.44');
      y -= 12;
    }
    const contactParts: string[] = [];
    if (po.pharmacy.phone) contactParts.push(`Ph: ${po.pharmacy.phone}`);
    if (po.pharmacy.gstin) contactParts.push(`GSTIN: ${po.pharmacy.gstin}`);
    if (po.pharmacy.regNo) contactParts.push(`DL: ${po.pharmacy.regNo}`);
    if (contactParts.length > 0) {
      drawText(cmds, left, y, truncateStr(contactParts.join('  |  '), 72), 'F1', 8.5, '0.32 0.37 0.44');
    }

    // PO Pill & Metadata (Right)
    drawFilledRect(cmds, right - 150, pageH - 46, 150, 22, '0.92 0.99 0.96', '0.65 0.95 0.82', 0.8);
    drawText(cmds, right - 134, pageH - 39, 'PURCHASE ORDER', 'F2', 11, '0.02 0.47 0.34');
    drawRightAligned(cmds, right, pageH - 61, `PO #${truncateStr(po.poNumber, 26)}`, 'F2', 10, '0.06 0.09 0.16');
    drawRightAligned(cmds, right, pageH - 74, `Date: ${formatPoDate(po.orderDate)}  |  Items: ${po.items.length}`, 'F1', 8.5, '0.35 0.40 0.48');
    drawRightAligned(cmds, right, pageH - 86, pageNum === 1 ? 'STATUS: ORDERED • PENDING DISPATCH' : `PAGE ${pageNum}`, 'F2', 7.5, '0.85 0.47 0.02');

    // Divider line
    drawLine(cmds, left, pageH - 96, right, pageH - 96, 1, '0.85 0.88 0.92');

    if (pageNum === 1) {
      // Party cards: TO WHOLESALER / AGENCY vs DELIVER & BILL TO
      const cardTop = pageH - 108;
      const cardH = 74;
      const gap = 14;
      const cardW = (contentW - gap) / 2;

      // Left Card: Wholesaler
      drawFilledRect(cmds, left, cardTop - cardH, cardW, cardH, '0.97 0.98 0.99', '0.84 0.88 0.93', 0.7);
      drawText(cmds, left + 10, cardTop - 15, 'TO WHOLESALER / AGENCY', 'F2', 7.5, '0.02 0.47 0.34');
      drawText(cmds, left + 10, cardTop - 30, truncateStr(po.distributor.name || 'Distributor', 36), 'F2', 10.5, '0.06 0.09 0.16');
      let ly = cardTop - 44;
      if (po.distributor.whatsappNumber) {
        drawText(cmds, left + 10, ly, `WhatsApp / Ph: ${truncateStr(po.distributor.whatsappNumber, 28)}`, 'F1', 8.2, '0.30 0.35 0.42');
        ly -= 12;
      }
      if (po.distributor.address) {
        drawText(cmds, left + 10, ly, truncateStr(po.distributor.address, 44), 'F1', 8.0, '0.35 0.40 0.48');
      } else if (po.distributor.email) {
        drawText(cmds, left + 10, ly, `Email: ${truncateStr(po.distributor.email, 40)}`, 'F1', 8.0, '0.35 0.40 0.48');
      }

      // Right Card: Deliver & Bill To
      const rX = left + cardW + gap;
      drawFilledRect(cmds, rX, cardTop - cardH, cardW, cardH, '0.97 0.98 0.99', '0.84 0.88 0.93', 0.7);
      drawText(cmds, rX + 10, cardTop - 15, 'DELIVER & BILL TO', 'F2', 7.5, '0.28 0.33 0.41');
      drawText(cmds, rX + 10, cardTop - 30, truncateStr(po.pharmacy.name || 'Pharmacy Store', 36), 'F2', 10.5, '0.06 0.09 0.16');
      let ry = cardTop - 44;
      if (po.pharmacy.address) {
        drawText(cmds, rX + 10, ry, truncateStr(po.pharmacy.address, 44), 'F1', 8.2, '0.30 0.35 0.42');
        ry -= 12;
      }
      if (po.pharmacy.phone || po.pharmacy.gstin) {
        drawText(
          cmds,
          rX + 10,
          ry,
          truncateStr([po.pharmacy.phone ? `Ph: ${po.pharmacy.phone}` : '', po.pharmacy.gstin ? `GST: ${po.pharmacy.gstin}` : ''].filter(Boolean).join(' | '), 44),
          'F1',
          8.0,
          '0.35 0.40 0.48',
        );
      }

      return cardTop - cardH - 16;
    }

    return pageH - 112;
  };

  const drawTableHeader = (yPos: number): number => {
    const hdrH = 22;
    drawFilledRect(cmds, left, yPos - hdrH, contentW, hdrH, '0.07 0.13 0.22');
    drawText(cmds, left + 8, yPos - 14.5, 'SR.', 'F2', 8, '1 1 1');
    drawText(cmds, left + 36, yPos - 14.5, 'MEDICINE NAME & COMPOSITION', 'F2', 8, '1 1 1');
    drawText(cmds, left + 255, yPos - 14.5, 'MFR / PACK', 'F2', 8, '1 1 1');
    drawText(cmds, left + 360, yPos - 14.5, 'HSN', 'F2', 8, '1 1 1');
    drawRightAligned(cmds, left + 432, yPos - 14.5, 'ORDER QTY', 'F2', 8, '1 1 1');
    drawRightAligned(cmds, left + 482, yPos - 14.5, 'RATE', 'F2', 8, '1 1 1');
    drawRightAligned(cmds, right - 8, yPos - 14.5, 'EST. AMT', 'F2', 8, '1 1 1');
    return yPos - hdrH;
  };

  let pageNum = 1;
  let cursorY = drawHeader(pageNum);
  cursorY = drawTableHeader(cursorY);

  po.items.forEach((item, idx) => {
    const hasSubLine = Boolean(item.genericName || item.strength);
    const rowH = hasSubLine ? 30 : 22;
    const minBottom = 145;

    if (cursorY - rowH < minBottom) {
      drawText(cmds, left, 32, `Continued on Page ${pageNum + 1}...`, 'F1', 8.5, '0.45 0.50 0.58');
      streams.push(cmds.join('\n'));
      pageNum += 1;
      cursorY = drawHeader(pageNum);
      cursorY = drawTableHeader(cursorY);
    }

    if (idx % 2 === 1) {
      drawFilledRect(cmds, left, cursorY - rowH, contentW, rowH, '0.98 0.99 1.00');
    }

    const rowMidY = cursorY - 13.5;
    drawText(cmds, left + 10, rowMidY, String(idx + 1).padStart(2, '0'), 'F2', 8.8, '0.35 0.40 0.48');
    drawText(cmds, left + 36, rowMidY, truncateStr(item.name, 42), 'F2', 9.2, '0.06 0.09 0.16');
    if (hasSubLine) {
      const sub = [item.genericName, item.strength].filter(Boolean).join(' • ');
      drawText(cmds, left + 36, rowMidY - 11, truncateStr(sub, 48), 'F1', 7.5, '0.40 0.46 0.54');
    }

    const mfrPack = [item.manufacturer, item.packSize].filter(Boolean).join(' • ') || '-';
    drawText(cmds, left + 255, rowMidY, truncateStr(mfrPack, 22), 'F1', 8.0, '0.30 0.35 0.42');
    drawText(cmds, left + 360, rowMidY, truncateStr(item.hsnCode || '-', 10), 'F1', 8.0, '0.30 0.35 0.42');
    drawRightAligned(cmds, left + 432, rowMidY, `${item.orderQty} Units`, 'F2', 8.8, '0.02 0.47 0.34');

    const hasRate = Number(item.estRate || 0) > 0;
    const rateLabel = hasRate ? formatRs(Number(item.estRate)) : 'TBD';
    const amtLabel = hasRate ? formatRs(Number(item.estAmount || Number(item.estRate) * item.orderQty)) : 'TBD';
    drawRightAligned(cmds, left + 482, rowMidY, rateLabel, 'F1', 8.2, '0.30 0.35 0.42');
    drawRightAligned(cmds, right - 8, rowMidY, amtLabel, 'F2', 8.5, '0.06 0.09 0.16');

    drawLine(cmds, left, cursorY - rowH, right, cursorY - rowH, 0.45, '0.89 0.91 0.94');
    cursorY -= rowH;
  });

  // Ensure space for Totals & Dispatch Instructions cleanly anchored near page bottom
  if (cursorY < 195) {
    streams.push(cmds.join('\n'));
    pageNum += 1;
    cursorY = drawHeader(pageNum);
  }

  const summaryTop = Math.min(cursorY - 14, 198);
  const boxH = 74;
  const leftBoxW = 310;
  const rightBoxW = contentW - leftBoxW - 14;

  // Dispatch Instructions box (Left)
  drawFilledRect(cmds, left, summaryTop - boxH, leftBoxW, boxH, '0.97 0.98 0.99', '0.85 0.88 0.92', 0.6);
  drawText(cmds, left + 10, summaryTop - 15, 'DISPATCH INSTRUCTIONS', 'F2', 8, '0.06 0.09 0.16');
  drawText(cmds, left + 10, summaryTop - 30, '1. Supply fresh batches (min. 9-12 months shelf life).', 'F1', 7.8, '0.32 0.37 0.44');
  drawText(cmds, left + 10, summaryTop - 42, '2. Mention batch no., expiry, HSN & GST breakup on invoice.', 'F1', 7.8, '0.32 0.37 0.44');
  drawText(
    cmds,
    left + 10,
    summaryTop - 54,
    truncateStr(po.notes || '3. Inform before dispatch if any item is short-supplied.', 62),
    'F1',
    7.8,
    '0.32 0.37 0.44',
  );

  // Order Summary Totals box (Right)
  const rx = left + leftBoxW + 14;
  drawFilledRect(cmds, rx, summaryTop - boxH, rightBoxW, boxH, '0.93 0.99 0.96', '0.65 0.95 0.82', 0.8);
  drawText(cmds, rx + 12, summaryTop - 18, 'Total Medicines:', 'F1', 8.5, '0.25 0.30 0.38');
  drawRightAligned(cmds, right - 12, summaryTop - 18, `${po.items.length} Items`, 'F2', 8.8, '0.06 0.09 0.16');
  drawText(cmds, rx + 12, summaryTop - 34, 'Total Qty Ordered:', 'F1', 8.5, '0.25 0.30 0.38');
  drawRightAligned(cmds, right - 12, summaryTop - 34, `${po.totalQty} Units`, 'F2', 8.8, '0.02 0.47 0.34');
  drawLine(cmds, rx + 10, summaryTop - 44, right - 10, summaryTop - 44, 0.5, '0.65 0.95 0.82');
  drawText(cmds, rx + 12, summaryTop - 60, 'Est. Order Value:', 'F2', 9.2, '0.04 0.12 0.18');
  drawRightAligned(
    cmds,
    right - 12,
    summaryTop - 60,
    po.estimatedTotal > 0 ? formatRs(po.estimatedTotal) : 'As Per Rate',
    'F2',
    10.2,
    '0.02 0.47 0.34',
  );

  // Authorized Signatory & Bottom Bar
  drawLine(cmds, right - 155, 76, right, 76, 0.6, '0.58 0.64 0.72');
  drawRightAligned(cmds, right, 64, `For ${truncateStr(po.pharmacy.name || 'Pharmacy', 30)}`, 'F2', 8.5, '0.06 0.09 0.16');
  drawRightAligned(cmds, right, 53, 'Authorized Signatory', 'F1', 7.8, '0.40 0.46 0.54');

  drawLine(cmds, left, 40, right, 40, 0.5, '0.88 0.90 0.93');
  drawText(cmds, left, 27, 'Generated via DavaSetu Pharmacy POS • Official Purchase Order', 'F1', 8, '0.45 0.50 0.58');
  drawRightAligned(cmds, right, 27, 'Subject to supplier confirmation & availability', 'F1', 8, '0.45 0.50 0.58');

  streams.push(cmds.join('\n'));
  return compilePdfFromStreams(pageW, pageH, streams);
};
