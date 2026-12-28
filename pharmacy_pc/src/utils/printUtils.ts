import { Bill } from '../types/billing';

export const generateA4PrintHTML = (
  bill: Bill, 
  pharmacyName: string = 'PharmacyConnect', 
  ownerName: string = 'Owner',
  autoPrint: boolean = true
) => {
  const isOnline = bill.billType === 'ONLINE';

  const brandHeader = isOnline 
    ? `
      <div style="display: flex; align-items: center; gap: 10px;">
        <div style="width: 40px; height: 40px; background-color: #10b981; border-radius: 8px; display: flex; align-items: center; justify-content: center; color: white; font-weight: bold; font-size: 24px;">+</div>
        <div>
          <h1 style="margin: 0; color: #064e3b; font-size: 28px;">DavaSetu</h1>
          <p style="margin: 0; color: #059669; font-size: 14px; font-weight: 600;">Trusted Online Pharmacy</p>
        </div>
      </div>
    `
    : `
      <div>
        <h1 style="margin: 0; color: #1e293b; font-size: 28px;">${pharmacyName}</h1>
        <p style="margin: 0; color: #475569; font-size: 14px;">Proprietor: <strong>${ownerName}</strong></p>
        <p style="margin: 0; color: #64748b; font-size: 12px; margin-top: 4px;">Thank you for visiting our store!</p>
      </div>
    `;

  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Invoice - ${bill.billNumber}</title>
      <style>
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
        body {
          font-family: 'Inter', sans-serif;
          margin: 0;
          padding: 0;
          background-color: #f8fafc;
          color: #334155;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
        .a4-container {
          width: 210mm;
          min-height: 297mm;
          padding: 20mm;
          margin: 10mm auto;
          background: white;
          box-shadow: 0 0 10px rgba(0,0,0,0.1);
          box-sizing: border-box;
        }
        .header-section {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          border-bottom: 2px solid #e2e8f0;
          padding-bottom: 20px;
          margin-bottom: 30px;
        }
        .invoice-details {
          text-align: right;
        }
        .invoice-details h2 {
          margin: 0;
          color: #0f172a;
          font-size: 32px;
          letter-spacing: 2px;
          text-transform: uppercase;
        }
        .invoice-details p {
          margin: 4px 0 0 0;
          font-size: 14px;
          color: #64748b;
        }
        .info-section {
          display: flex;
          justify-content: space-between;
          margin-bottom: 40px;
        }
        .bill-to h3 {
          margin: 0 0 10px 0;
          color: #94a3b8;
          font-size: 12px;
          text-transform: uppercase;
          letter-spacing: 1px;
        }
        .bill-to p {
          margin: 2px 0;
          font-size: 15px;
          color: #0f172a;
        }
        .bill-to .customer-name {
          font-weight: 700;
          font-size: 18px;
        }
        .table-container {
          width: 100%;
          margin-bottom: 30px;
        }
        table {
          width: 100%;
          border-collapse: collapse;
        }
        th {
          background-color: #f1f5f9;
          color: #475569;
          font-weight: 600;
          text-align: left;
          padding: 12px 16px;
          font-size: 13px;
          text-transform: uppercase;
        }
        th.text-right {
          text-align: right;
        }
        th.text-center {
          text-align: center;
        }
        td {
          padding: 16px;
          border-bottom: 1px solid #e2e8f0;
          color: #1e293b;
          font-size: 15px;
        }
        td.text-right {
          text-align: right;
        }
        td.text-center {
          text-align: center;
        }
        .summary-section {
          width: 300px;
          margin-left: auto;
          margin-bottom: 50px;
        }
        .summary-row {
          display: flex;
          justify-content: space-between;
          padding: 8px 0;
          color: #475569;
          font-size: 15px;
        }
        .summary-row.total {
          border-top: 2px solid #cbd5e1;
          margin-top: 8px;
          padding-top: 16px;
          font-size: 20px;
          font-weight: 700;
          color: #0f172a;
        }
        .footer {
          text-align: center;
          padding-top: 30px;
          border-top: 1px solid #e2e8f0;
          color: #94a3b8;
          font-size: 13px;
        }
        .footer strong {
          color: #64748b;
        }
        @media print {
          body { background: white; }
          .a4-container { margin: 0; box-shadow: none; padding: 0; width: 100%; }
        }
      </style>
    </head>
    <body>
      <div class="a4-container">
        <!-- Header -->
        <div class="header-section">
          ${brandHeader}
          <div class="invoice-details">
            <h2>${bill.paymentStatus === 'CANCELLED' ? 'CANCELLED BILL' : 'INVOICE'}</h2>
            <p><strong>Bill No:</strong> ${bill.billNumber}</p>
            <p><strong>Date:</strong> ${new Date(bill.createdAt).toLocaleDateString()}</p>
            <p><strong>Type:</strong> ${isOnline ? 'App Order (Online)' : 'Direct Sale (POS)'}</p>
            <p><strong>Status:</strong> ${bill.paymentStatus === 'CANCELLED' ? 'CANCELLED / RETURNED' : (bill.paymentStatus === 'UNPAID' ? 'UNPAID (UDHAR)' : 'PAID')}</p>
          </div>
        </div>

        <!-- Customer Info -->
        <div class="info-section">
          <div class="bill-to">
            <h3>Billed To</h3>
            <p class="customer-name">${bill.customerName}</p>
            ${bill.customerPhone ? `<p>Phone: ${bill.customerPhone}</p>` : ''}
            ${bill.doctorName ? `<p style="margin-top:4px;color:#1e40af;font-weight:600;">Doctor: Dr. ${bill.doctorName.replace(/^Dr\.?\s*/i, '')}</p>` : ''}
          </div>
        </div>

        <!-- Items Table -->
        <div class="table-container">
          <table>
            <thead>
              <tr>
                <th width="5%" class="text-center">Sr.</th>
                <th width="30%">Item Description</th>
                <th width="10%">HSN/SAC</th>
                <th width="10%" class="text-center">Qty</th>
                <th width="10%" class="text-right">Price</th>
                <th width="10%" class="text-right">Taxable</th>
                <th width="10%" class="text-right">CGST</th>
                <th width="10%" class="text-right">SGST</th>
                <th width="15%" class="text-right">Amount (₹)</th>
              </tr>
            </thead>
            <tbody>
              ${(bill.items || []).map((item, index) => `
                <tr>
                  <td class="text-center text-slate-500">${index + 1}</td>
                  <td><strong>${item.medicineName}</strong></td>
                  <td class="text-slate-500" style="font-size: 12px;">${item.hsnCode || '-'}</td>
                  <td class="text-center">${item.quantity}</td>
                  <td class="text-right">${Number(item.unitPrice).toFixed(2)}</td>
                  <td class="text-right">${Number(item.taxableAmount || 0).toFixed(2)}</td>
                  <td class="text-right">${Number(item.cgst || 0).toFixed(2)} <br><span style="font-size:10px;color:#94a3b8">@${(item.gstRate || 0)/2}%</span></td>
                  <td class="text-right">${Number(item.sgst || 0).toFixed(2)} <br><span style="font-size:10px;color:#94a3b8">@${(item.gstRate || 0)/2}%</span></td>
                  <td class="text-right"><strong>${Number(item.lineTotal).toFixed(2)}</strong></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <!-- Totals -->
        <div class="summary-section">
          <div class="summary-row">
            <span>Subtotal:</span>
            <span>₹${Number(bill.subtotal).toFixed(2)}</span>
          </div>
          <div class="summary-row">
            <span>Discount:</span>
            <span style="color: #ef4444;">- ₹${Number(bill.discount).toFixed(2)}</span>
          </div>
          <div class="summary-row">
            <span>Total Taxable Amount:</span>
            <span>₹${Number(bill.totalTaxableAmount || 0).toFixed(2)}</span>
          </div>
          <div class="summary-row">
            <span>Total CGST:</span>
            <span>₹${Number(bill.totalCgst || 0).toFixed(2)}</span>
          </div>
          <div class="summary-row">
            <span>Total SGST:</span>
            <span>₹${Number(bill.totalSgst || 0).toFixed(2)}</span>
          </div>
          <div class="summary-row total">
            <span>Grand Total:</span>
            <span>₹${Number(bill.total).toFixed(2)}</span>
          </div>
        </div>

        <!-- Footer -->
        <div class="footer">
          <p>Thank you for choosing us! We wish you a speedy recovery.</p>
          <p><strong>Powered by DavaSetu</strong></p>
        </div>
      </div>
      ${autoPrint ? `<script>window.onload = () => { setTimeout(() => window.print(), 500); }</script>` : ''}
    </body>
    </html>
  `;
};

export const generateThermalPrintHTML = (
  bill: Bill, 
  pharmacyName: string = 'PharmacyConnect',
  widthType: '58MM' | '80MM' = '80MM',
  autoPrint: boolean = true
) => {
  const isOnline = bill.billType === 'ONLINE';
  const displayName = isOnline ? 'DavaSetu Medicals' : pharmacyName;
  const is58mm = widthType === '58MM';
  const paperWidth = is58mm ? '58mm' : '80mm';
  const bodyWidth = is58mm ? '50mm' : '72mm';
  const fontSize = is58mm ? '10px' : '12px';
  const titleSize = is58mm ? '13px' : '16px';
  
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <title>Thermal Receipt - ${bill.billNumber}</title>
      <style>
        @page {
          size: ${paperWidth} auto;
          margin: 0;
        }
        body { 
          font-family: 'Courier New', Courier, monospace; 
          font-size: ${fontSize}; 
          width: ${bodyWidth}; 
          margin: 0 auto; 
          padding: 2mm; 
          color: #000;
          line-height: 1.25;
        }
        .center { text-align: center; }
        .divider { border-bottom: 1px dashed #000; margin: 4px 0; }
        .double-divider { border-bottom: 2px solid #000; margin: 4px 0; }
        table { width: 100%; border-collapse: collapse; font-size: inherit; }
        td, th { text-align: left; vertical-align: top; padding: 2px 0; }
        .text-right { text-align: right; }
        .bold { font-weight: bold; }
        @media print {
          html, body { width: ${paperWidth}; margin: 0; padding: 2mm 1mm; }
        }
      </style>
    </head>
    <body>
      <div class="center">
        <h2 style="margin: 0; font-size: ${titleSize}; text-transform: uppercase;">${displayName}</h2>
        <p style="margin: 1px 0; font-size: 9px;">${bill.paymentStatus === 'CANCELLED' ? '*** CANCELLED / RETURNED ***' : (is58mm ? 'RETAIL PHARMACY SLIP' : 'RETAIL PHARMACY TAX INVOICE')}</p>
        <p style="margin: 2px 0;">Bill No: <strong>${bill.billNumber}</strong></p>
        <p style="margin: 1px 0;">Date: ${new Date(bill.createdAt).toLocaleDateString()} ${new Date(bill.createdAt).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</p>
        <p style="margin: 1px 0; font-size: 9px;">Status: <strong>${bill.paymentStatus === 'CANCELLED' ? 'CANCELLED' : (bill.paymentStatus === 'UNPAID' ? 'UNPAID (UDHAR)' : 'PAID')}</strong></p>
      </div>

      <div class="divider"></div>
      <p style="margin: 1px 0;">Customer: <strong>${bill.customerName}</strong></p>
      ${bill.customerPhone ? `<p style="margin: 1px 0;">Phone: ${bill.customerPhone}</p>` : ''}
      ${bill.doctorName ? `<p style="margin: 1px 0;">Doctor: <strong>Dr. ${bill.doctorName.replace(/^Dr\.?\s*/i, '')}</strong></p>` : ''}
      <div class="divider"></div>

      <table>
        <thead>
          <tr style="border-bottom: 1px solid #000;">
            <th style="width: 55%;">Item</th>
            <th class="text-right" style="width: 15%;">Qty</th>
            <th class="text-right" style="width: 30%;">Amt</th>
          </tr>
        </thead>
        <tbody>
        ${(bill.items || []).map(item => `
          <tr>
            <td style="word-break: break-word;">
              <strong>${item.medicineName}</strong>
              ${!is58mm && item.hsnCode ? `<br><span style="font-size:9px;color:#555;">HSN:${item.hsnCode}</span>` : ''}
            </td>
            <td class="text-right">${item.quantity}</td>
            <td class="text-right">${Number(item.lineTotal || (item.quantity * item.unitPrice)).toFixed(2)}</td>
          </tr>
        `).join('')}
        </tbody>
      </table>

      <div class="divider"></div>
      <table>
        <tr>
          <td>Subtotal:</td>
          <td class="text-right">₹${Number(bill.subtotal).toFixed(2)}</td>
        </tr>
        ${Number(bill.discount) > 0 ? `
        <tr>
          <td>Discount:</td>
          <td class="text-right">-₹${Number(bill.discount).toFixed(2)}</td>
        </tr>
        ` : ''}
        ${Number(bill.totalGst || 0) > 0 ? `
        <tr>
          <td>GST Included:</td>
          <td class="text-right">₹${Number(bill.totalGst || 0).toFixed(2)}</td>
        </tr>
        ` : ''}
        <tr class="bold" style="font-size: ${titleSize};">
          <td style="padding-top: 4px;">TOTAL:</td>
          <td class="text-right" style="padding-top: 4px;">₹${Number(bill.total).toFixed(2)}</td>
        </tr>
      </table>

      <div class="double-divider"></div>
      <div class="center" style="margin-top: 6px; font-size: 9px;">
        <p style="margin: 1px 0;">Payment: <strong>${bill.paymentStatus || 'PAID'}</strong></p>
        <p style="margin: 2px 0;">Wish you a speedy recovery!</p>
        <p style="margin: 1px 0;">Powered by DavaSetu</p>
      </div>

      ${autoPrint ? `
      <script>
        window.onload = () => {
          setTimeout(() => {
            window.print();
          }, 250);
        };
      </script>
      ` : ''}
    </body>
    </html>
  `;
};

export const generateB2BPrintHTML = (
  bill: Bill, 
  pharmacyName: string = 'PharmacyConnect', 
  ownerName: string = 'Owner',
  autoPrint: boolean = true,
  gstin: string = '',
  dlNo: string = ''
) => {
  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Tax Invoice - ${bill.billNumber}</title>
      <style>
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
        body { font-family: 'Inter', sans-serif; margin: 0; padding: 0; background-color: white; color: #1e293b; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .a4-container { width: 210mm; padding: 15mm; margin: 0 auto; box-sizing: border-box; }
        .text-center { text-align: center; }
        .text-right { text-align: right; }
        .font-bold { font-weight: 700; }
        .border-box { border: 1px solid #cbd5e1; padding: 10px; margin-bottom: 10px; }
        .flex { display: flex; justify-content: space-between; }
        .invoice-title { font-size: 20px; font-weight: bold; text-align: center; text-transform: uppercase; margin: 0 0 15px 0; letter-spacing: 2px; border-bottom: 2px solid #000; padding-bottom: 5px; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 11px; }
        th, td { border: 1px solid #cbd5e1; padding: 6px; }
        th { background-color: #f1f5f9; text-transform: uppercase; }
        .totals { width: 300px; margin-left: auto; margin-top: 10px; font-size: 12px; }
        .totals table { margin: 0; }
        .totals td { padding: 4px 8px; border: none; border-bottom: 1px solid #e2e8f0; }
        .footer { font-size: 10px; text-align: center; margin-top: 40px; color: #64748b; }
        @media print { body { padding: 0; } }
      </style>
    </head>
    <body>
      <div class="a4-container">
        <h1 class="invoice-title">${bill.paymentStatus === 'CANCELLED' ? 'Cancelled / Returned Tax Invoice' : 'Tax Invoice'}</h1>
        
        <div class="flex" style="margin-bottom: 10px;">
          <div style="width: 50%;">
            <div class="border-box">
              <h3 style="margin: 0 0 5px 0; font-size: 14px;">Seller / Pharmacy</h3>
              <p style="margin: 2px 0; font-size: 16px;" class="font-bold">${pharmacyName}</p>
              <p style="margin: 2px 0; font-size: 11px;">Proprietor: ${ownerName}</p>
              ${gstin ? `<p style="margin: 2px 0; font-size: 11px;">GSTIN: <strong>${gstin}</strong></p>` : ''}
              ${dlNo ? `<p style="margin: 2px 0; font-size: 11px;">DL No: <strong>${dlNo}</strong></p>` : ''}
            </div>
          </div>
          <div style="width: 48%;">
            <div class="border-box">
              <h3 style="margin: 0 0 5px 0; font-size: 14px;">Invoice Details</h3>
              <p style="margin: 2px 0; font-size: 12px;">Invoice No: <strong>${bill.billNumber}</strong></p>
              <p style="margin: 2px 0; font-size: 12px;">Date: <strong>${new Date(bill.createdAt).toLocaleDateString()}</strong></p>
              <p style="margin: 2px 0; font-size: 12px;">Status: <strong>${bill.paymentStatus === 'CANCELLED' ? 'CANCELLED / RETURNED' : (bill.paymentStatus === 'UNPAID' ? 'UNPAID (UDHAR)' : 'PAID')}</strong></p>
            </div>
          </div>
        </div>

        <div class="border-box" style="margin-bottom: 15px;">
          <h3 style="margin: 0 0 5px 0; font-size: 12px; color: #64748b; text-transform: uppercase;">Billed To (Buyer)</h3>
          <p style="margin: 2px 0; font-size: 16px;" class="font-bold">${bill.customerName}</p>
          <p style="margin: 2px 0; font-size: 11px;">Phone: ${bill.customerPhone || 'N/A'}</p>
          ${(bill as any).customerGstin ? `<p style="margin: 2px 0; font-size: 11px;">GSTIN: <strong>${(bill as any).customerGstin}</strong></p>` : ''}
          ${(bill as any).customerDlNo ? `<p style="margin: 2px 0; font-size: 11px;">DL No: <strong>${(bill as any).customerDlNo}</strong></p>` : ''}
        </div>

        <table>
          <thead>
            <tr>
              <th width="5%">Sr.</th>
              <th width="35%" style="text-align: left;">Product Description (Medicine)</th>
              <th width="10%">HSN</th>
              <th width="8%">Qty</th>
              <th width="10%" class="text-right">Rate</th>
              <th width="10%" class="text-right">Taxable</th>
              <th width="10%" class="text-right">GST Rate</th>
              <th width="12%" class="text-right">Total (₹)</th>
            </tr>
          </thead>
          <tbody>
            ${(bill.items || []).map((item, index) => `
              <tr>
                <td class="text-center">${index + 1}</td>
                <td><strong>${item.medicineName}</strong></td>
                <td class="text-center">${item.hsnCode || '-'}</td>
                <td class="text-center">${item.quantity}</td>
                <td class="text-right">${Number(item.unitPrice).toFixed(2)}</td>
                <td class="text-right">${Number(item.taxableAmount || 0).toFixed(2)}</td>
                <td class="text-right">${item.gstRate || 0}%</td>
                <td class="text-right font-bold">${Number(item.lineTotal).toFixed(2)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <div class="flex">
          <div style="width: 50%; font-size: 10px; line-height: 1.5; color: #475569;">
            <p><strong>Terms & Conditions:</strong></p>
            <p>1. Goods once sold will not be taken back.<br>
            2. Interest @ 24% p.a. will be charged if payment is delayed.<br>
            3. Subject to local jurisdiction only.</p>
            <p style="margin-top: 30px;">Receiver's Signature / Stamp</p>
          </div>
          <div class="totals">
            <table>
              <tr>
                <td>Subtotal</td>
                <td class="text-right">₹${Number(bill.subtotal).toFixed(2)}</td>
              </tr>
              <tr>
                <td>Discount</td>
                <td class="text-right" style="color: #dc2626;">-₹${Number(bill.discount).toFixed(2)}</td>
              </tr>
              <tr>
                <td>Taxable Amount</td>
                <td class="text-right">₹${Number(bill.totalTaxableAmount || 0).toFixed(2)}</td>
              </tr>
              <tr>
                <td>CGST</td>
                <td class="text-right">₹${Number(bill.totalCgst || 0).toFixed(2)}</td>
              </tr>
              <tr>
                <td>SGST</td>
                <td class="text-right">₹${Number(bill.totalSgst || 0).toFixed(2)}</td>
              </tr>
              <tr>
                <td class="font-bold" style="font-size: 16px;">Grand Total</td>
                <td class="text-right font-bold" style="font-size: 16px;">₹${Number(bill.total).toFixed(2)}</td>
              </tr>
            </table>
            <div class="text-center" style="margin-top: 30px;">
              <p style="margin: 0;">For <strong>${pharmacyName}</strong></p>
              <p style="margin: 40px 0 0 0;">Authorized Signatory</p>
            </div>
          </div>
        </div>

        <div class="footer">
          System Generated Tax Invoice • Powered by DavaSetu
        </div>
      </div>
      ${autoPrint ? `<script>window.onload = () => { setTimeout(() => window.print(), 500); }</script>` : ''}
    </body>
    </html>
  `;
};

export interface PurchaseOrderPrintItem {
  medicineId?: number;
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

export interface PurchaseOrderPrintData {
  poNumber: string;
  orderDate: string;
  status?: string;
  pharmacy: {
    name: string;
    address?: string | null;
    phone?: string | null;
    gstin?: string | null;
    regNo?: string | null;
  };
  distributor: {
    name: string;
    whatsappNumber?: string | null;
    email?: string | null;
    address?: string | null;
  };
  items: PurchaseOrderPrintItem[];
  totalQty: number;
  estimatedTotal: number;
  notes?: string | null;
}

export const resolveMedicinePurchaseRate = (med: {
  purchasePrice?: number | string | null;
  batches?: Array<{ purchasePrice?: number | string | null }>;
}): number => {
  const direct = Number(med?.purchasePrice || 0);
  if (direct > 0) return direct;
  const batchRate = Number(
    med?.batches?.find(b => Number(b?.purchasePrice || 0) > 0)?.purchasePrice || 0,
  );
  return batchRate > 0 ? batchRate : 0;
};

const escapePoHtml = (val: unknown): string =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const generatePurchaseOrderPrintHTML = (po: PurchaseOrderPrintData, autoPrint = false): string => {
  let pharmName = po.pharmacy?.name || 'Pharmacy Store';
  let pharmAddr = po.pharmacy?.address || '';
  let pharmPhone = po.pharmacy?.phone || '';
  let pharmGstin = po.pharmacy?.gstin || '';
  let pharmDl = po.pharmacy?.regNo || '';

  try {
    const raw = localStorage.getItem('pharmacy_profile_data');
    if (raw) {
      const profile = JSON.parse(raw);
      if (!po.pharmacy?.name && profile?.name) pharmName = String(profile.name);
      if (!pharmAddr && profile?.address) pharmAddr = String(profile.address);
      if (!pharmPhone && profile?.phone) pharmPhone = String(profile.phone);
      if (!pharmGstin && profile?.gstin) pharmGstin = String(profile.gstin);
      if (!pharmDl && profile?.regNo) pharmDl = String(profile.regNo);
    }
  } catch {
    // ignore storage read errors
  }

  const orderDateLabel = (() => {
    const d = po.orderDate ? new Date(po.orderDate) : new Date();
    if (Number.isNaN(d.getTime())) return String(po.orderDate || '');
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  })();

  const metaParts = [
    pharmPhone ? `Ph: ${escapePoHtml(pharmPhone)}` : '',
    pharmGstin ? `GSTIN: ${escapePoHtml(pharmGstin)}` : '',
    pharmDl ? `DL: ${escapePoHtml(pharmDl)}` : '',
  ].filter(Boolean);

  const rowsHtml = (po.items || [])
    .map((item, idx) => {
      const subLine = [item.genericName, item.strength].filter(Boolean).join(' • ');
      const mfrPack = [item.manufacturer, item.packSize].filter(Boolean).join(' • ') || '-';
      const rateNum = Number(item.estRate || 0);
      const amtNum = Number(item.estAmount || (rateNum > 0 ? rateNum * item.orderQty : 0));
      const rateTxt = rateNum > 0 ? `₹${rateNum.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : 'TBD';
      const amtTxt = amtNum > 0 ? `₹${amtNum.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : 'TBD';
      return `
        <tr style="background:${idx % 2 === 1 ? '#f8fafc' : '#ffffff'};">
          <td style="text-align:center;font-weight:700;color:#475569;">${String(idx + 1).padStart(2, '0')}</td>
          <td>
            <div style="font-weight:700;color:#0f172a;font-size:12.5px;">${escapePoHtml(item.name)}</div>
            ${subLine ? `<div style="font-size:10.5px;color:#64748b;margin-top:2px;">${escapePoHtml(subLine)}</div>` : ''}
          </td>
          <td style="color:#475569;font-size:11.5px;">${escapePoHtml(mfrPack)}</td>
          <td style="color:#475569;font-size:11.5px;">${escapePoHtml(item.hsnCode || '-')}</td>
          <td style="text-align:right;font-weight:800;color:#047857;">${Number(item.orderQty || 0)} Units</td>
          <td style="text-align:right;color:#334155;">${rateTxt}</td>
          <td style="text-align:right;font-weight:700;color:#0f172a;">${amtTxt}</td>
        </tr>
      `;
    })
    .join('');

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8" />
      <title>Purchase Order - ${escapePoHtml(po.poNumber)}</title>
      <style>
        @page { size: A4; margin: 10mm; }
        * { box-sizing: border-box; }
        body { font-family: 'Segoe UI', Arial, sans-serif; margin: 0; padding: 0; color: #0f172a; background: #fff; }
        .doc { max-width: 794px; min-height: 274mm; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; display: flex; flex-direction: column; }
        .top-accent { height: 7px; background: linear-gradient(90deg, #059669, #0d9488); flex-shrink: 0; }
        .inner { padding: 22px 26px 20px; flex: 1; display: flex; flex-direction: column; }
        .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1.5px solid #e2e8f0; padding-bottom: 14px; margin-bottom: 16px; }
        .badge { display: inline-block; padding: 5px 14px; background: #ecfdf5; border: 1px solid #a7f3d0; color: #047857; font-weight: 800; font-size: 13px; border-radius: 6px; letter-spacing: 0.5px; }
        .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 16px; }
        .card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; }
        .card-lbl { font-size: 10px; font-weight: 800; letter-spacing: 0.6px; text-transform: uppercase; margin-bottom: 5px; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
        th { background: #0f172a; color: #fff; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; padding: 9px 10px; text-align: left; }
        td { border-bottom: 1px solid #e2e8f0; padding: 9px 10px; font-size: 12px; vertical-align: middle; }
        .po-bottom-section { margin-top: auto; padding-top: 18px; page-break-inside: avoid; }
        .bottom-grid { display: grid; grid-template-columns: 1.35fr 1fr; gap: 16px; align-items: stretch; }
        .notes-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; font-size: 11px; color: #475569; line-height: 1.6; display: flex; flex-direction: column; justify-content: center; }
        .summary-box { background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 8px; padding: 12px 16px; display: flex; flex-direction: column; justify-content: space-between; }
        .summary-row { display: flex; justify-content: space-between; align-items: center; font-size: 12px; margin-bottom: 6px; color: #1e293b; }
        .summary-total { border-top: 1px solid #a7f3d0; padding-top: 9px; margin-top: 6px; font-size: 14px; font-weight: 800; color: #065f46; display: flex; justify-content: space-between; align-items: center; }
        .signatory-row { display: flex; justify-content: flex-end; margin-top: 26px; margin-bottom: 14px; }
        .sig-box { width: 210px; text-align: center; padding-top: 30px; }
        .sig-line { border-top: 1px solid #94a3b8; padding-top: 6px; }
        .footer { padding-top: 10px; border-top: 1px solid #e2e8f0; display: flex; justify-content: space-between; align-items: center; font-size: 10.5px; color: #64748b; }
        @media print { body { padding: 0; } .doc { border: none; border-radius: 0; min-height: 274mm; } }
      </style>
    </head>
    <body>
      <div class="doc">
        <div class="top-accent"></div>
        <div class="inner">
          <div class="header">
            <div>
              <h1 style="margin:0 0 4px 0;font-size:20px;color:#0f172a;">${escapePoHtml(pharmName)}</h1>
              ${pharmAddr ? `<div style="font-size:11.5px;color:#475569;max-width:340px;">${escapePoHtml(pharmAddr)}</div>` : ''}
              ${metaParts.length > 0 ? `<div style="font-size:11px;color:#64748b;margin-top:4px;">${metaParts.join(' &nbsp;|&nbsp; ')}</div>` : ''}
            </div>
            <div style="text-align:right;">
              <div class="badge">PURCHASE ORDER</div>
              <div style="font-weight:800;font-size:13px;color:#0f172a;margin-top:8px;">PO #${escapePoHtml(po.poNumber)}</div>
              <div style="font-size:11px;color:#475569;margin-top:2px;">Date: ${escapePoHtml(orderDateLabel)} &nbsp;|&nbsp; Items: ${po.items.length}</div>
              <div style="font-size:10px;font-weight:700;color:#d97706;margin-top:3px;">STATUS: ORDERED • PENDING DISPATCH</div>
            </div>
          </div>

          <div class="grid">
            <div class="card">
              <div class="card-lbl" style="color:#047857;">TO WHOLESALER / AGENCY</div>
              <div style="font-weight:800;font-size:13.5px;color:#0f172a;">${escapePoHtml(po.distributor?.name || 'Distributor')}</div>
              ${po.distributor?.whatsappNumber ? `<div style="font-size:11.5px;color:#475569;margin-top:3px;">WhatsApp / Ph: ${escapePoHtml(po.distributor.whatsappNumber)}</div>` : ''}
              ${po.distributor?.address ? `<div style="font-size:11px;color:#64748b;margin-top:2px;">${escapePoHtml(po.distributor.address)}</div>` : ''}
              ${!po.distributor?.address && po.distributor?.email ? `<div style="font-size:11px;color:#64748b;margin-top:2px;">Email: ${escapePoHtml(po.distributor.email)}</div>` : ''}
            </div>
            <div class="card">
              <div class="card-lbl" style="color:#334155;">DELIVER &amp; BILL TO</div>
              <div style="font-weight:800;font-size:13.5px;color:#0f172a;">${escapePoHtml(pharmName)}</div>
              ${pharmAddr ? `<div style="font-size:11.5px;color:#475569;margin-top:3px;">${escapePoHtml(pharmAddr)}</div>` : ''}
              ${metaParts.length > 0 ? `<div style="font-size:11px;color:#64748b;margin-top:2px;">${metaParts.slice(0, 2).join(' &nbsp;|&nbsp; ')}</div>` : ''}
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th style="width:36px;text-align:center;">Sr.</th>
                <th>Medicine Name &amp; Composition</th>
                <th>Mfr / Pack</th>
                <th>HSN</th>
                <th style="text-align:right;">Order Qty</th>
                <th style="text-align:right;">Est. Rate</th>
                <th style="text-align:right;">Est. Amt</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>

          <div class="po-bottom-section">
            <div class="bottom-grid">
              <div class="notes-box">
                <div style="font-weight:800;color:#0f172a;font-size:11px;margin-bottom:4px;">DISPATCH INSTRUCTIONS</div>
                <div>1. Please supply fresh batches with minimum 9-12 months expiry.</div>
                <div>2. Include Batch No., Expiry Date, HSN &amp; GST breakup on invoice.</div>
                <div>3. ${escapePoHtml(po.notes || 'Inform pharmacy prior to dispatch if any item is unavailable.')}</div>
              </div>
              <div class="summary-box">
                <div>
                  <div class="summary-row"><span>Total Medicines:</span><strong>${po.items.length} Items</strong></div>
                  <div class="summary-row"><span>Total Qty Ordered:</span><strong style="color:#047857;">${po.totalQty} Units</strong></div>
                </div>
                <div class="summary-total"><span>Est. Order Value:</span><span>${po.estimatedTotal > 0 ? `₹${Number(po.estimatedTotal).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : 'As Per Rate'}</span></div>
              </div>
            </div>

            <div class="signatory-row">
              <div class="sig-box">
                <div class="sig-line">
                  <div style="font-weight:700;color:#0f172a;font-size:11.5px;">For ${escapePoHtml(pharmName)}</div>
                  <div style="font-size:10.5px;color:#64748b;margin-top:2px;">Authorized Signatory</div>
                </div>
              </div>
            </div>

            <div class="footer">
              <div>Generated via DavaSetu Pharmacy POS • Official Purchase Order</div>
              <div>Subject to supplier confirmation &amp; availability</div>
            </div>
          </div>
        </div>
      </div>
      ${autoPrint ? `<script>window.onload = () => { setTimeout(() => window.print(), 450); }</script>` : ''}
    </body>
    </html>
  `;
};

export const exportPurchaseOrderPdf = async (
  po: PurchaseOrderPrintData
): Promise<{ success: boolean; filePath?: string; error?: string }> => {
  const html = generatePurchaseOrderPrintHTML(po, false);
  const safePo = String(po.poNumber || 'PO').replace(/[^a-zA-Z0-9_-]/g, '_');
  const ipc = typeof window !== 'undefined' ? (window as any).ipcRenderer : undefined;

  if (ipc && typeof ipc.invoke === 'function') {
    try {
      const res = await ipc.invoke('save-bill-pdf', {
        html,
        filename: `${safePo}.pdf`,
        widthType: 'A4',
      });
      if (res?.success) {
        return { success: true, filePath: res.filePath };
      }
    } catch (err: any) {
      console.warn('Electron Save PO PDF error, using print fallback:', err);
    }
  }

  const win = window.open('', '_blank', 'width=880,height=920');
  if (!win) {
    return { success: false, error: 'Please allow popups to save or print Purchase Order PDF.' };
  }
  win.document.open();
  win.document.write(generatePurchaseOrderPrintHTML(po, true));
  win.document.close();
  return { success: true };
};

export const printBill = async (
  bill: Bill, 
  format: 'A4' | 'THERMAL' | 'THERMAL_80MM' | 'THERMAL_58MM' | 'B2B_A4' = 'THERMAL', 
  defaultPharmacyName = 'DavaSetu Pharmacy', 
  defaultOwnerName = 'Admin'
): Promise<{ success: boolean; silent?: boolean; error?: string }> => {
  let pharmacyName = defaultPharmacyName;
  let ownerName = defaultOwnerName;
  let pharmacyGstin = '';
  let pharmacyDlNo = '';
  
  try {
    const localData = localStorage.getItem('pharmacy_profile_data');
    if (localData) {
      const profile = JSON.parse(localData);
      if (profile.name) pharmacyName = profile.name;
      if (profile.ownerName) ownerName = profile.ownerName;
      if (profile.gstin) pharmacyGstin = String(profile.gstin);
      if (profile.regNo) pharmacyDlNo = String(profile.regNo);
    }
  } catch (e) {}

  // Determine actual format
  let chosenFormat = format;
  if (chosenFormat === 'THERMAL') {
    const saved = localStorage.getItem('default_printer_format');
    if (saved === 'THERMAL_58MM' || saved === 'THERMAL_80MM' || saved === 'A4') {
      chosenFormat = saved as any;
    } else {
      chosenFormat = 'THERMAL_80MM';
    }
  }

  // Check if running inside Electron desktop and silent printing is preferred
  const isElectron = typeof window !== 'undefined' && !!(window as any).ipcRenderer;
  const isSilentPref = localStorage.getItem('silent_printing_enabled') !== 'false';
  const selectedPrinter = localStorage.getItem('selected_printer_name') || '';

  if (isElectron && isSilentPref) {
    let silentHtml = '';
    let widthType: '58MM' | '80MM' | 'A4' = '80MM';

    if (chosenFormat === 'B2B_A4') {
      silentHtml = generateB2BPrintHTML(bill, pharmacyName, ownerName, false, pharmacyGstin, pharmacyDlNo);
      widthType = 'A4';
    } else if (chosenFormat === 'A4') {
      silentHtml = generateA4PrintHTML(bill, pharmacyName, ownerName, false);
      widthType = 'A4';
    } else if (chosenFormat === 'THERMAL_58MM') {
      silentHtml = generateThermalPrintHTML(bill, pharmacyName, '58MM', false);
      widthType = '58MM';
    } else {
      silentHtml = generateThermalPrintHTML(bill, pharmacyName, '80MM', false);
      widthType = '80MM';
    }

    try {
      const result = await (window as any).ipcRenderer.invoke('print-silent', {
        html: silentHtml,
        printerName: selectedPrinter || undefined,
        silent: true,
        widthType
      });

      if (result && result.success) {
        return { success: true, silent: true };
      }
      console.warn('Silent print failed or cancelled in Electron, falling back to window dialog:', result?.error);
    } catch (ipcErr) {
      console.warn('IPC invoke print-silent error, falling back:', ipcErr);
    }
  }

  // Standard browser print window fallback
  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    alert('Please allow popups to print bills.');
    return { success: false, error: 'Popup blocked' };
  }
  
  let html = '';
  if (chosenFormat === 'B2B_A4') {
    html = generateB2BPrintHTML(bill, pharmacyName, ownerName, true, pharmacyGstin, pharmacyDlNo);
  } else if (chosenFormat === 'A4') {
    html = generateA4PrintHTML(bill, pharmacyName, ownerName, true);
  } else if (chosenFormat === 'THERMAL_58MM') {
    html = generateThermalPrintHTML(bill, pharmacyName, '58MM', true);
  } else {
    html = generateThermalPrintHTML(bill, pharmacyName, '80MM', true);
  }
  
  printWindow.document.write(html);
  printWindow.document.close();
  return { success: true, silent: false };
};

export type PdfExportFormat = 'A4' | '80MM' | '58MM';

export const normalizeExportPdfFormat = (format?: string): PdfExportFormat => {
  const s = String(format || '').trim().toUpperCase();
  if (s === '58MM' || s === 'THERMAL_58MM') return '58MM';
  if (s === '80MM' || s === 'THERMAL_80MM' || s === 'THERMAL') return '80MM';
  return 'A4';
};

export const exportBillPdf = async (
  bill: Bill,
  format: 'A4' | '80MM' | '58MM' | 'THERMAL_80MM' | 'THERMAL_58MM' = 'A4',
  defaultPharmacyName = 'DavaSetu Pharmacy',
  defaultOwnerName = 'Admin'
): Promise<{ success: boolean; filePath?: string; error?: string }> => {
  let pharmacyName = defaultPharmacyName;
  let ownerName = defaultOwnerName;

  try {
    const localData = localStorage.getItem('pharmacy_profile_data');
    if (localData) {
      const profile = JSON.parse(localData);
      if (profile.name) pharmacyName = profile.name;
      if (profile.ownerName) ownerName = profile.ownerName;
    }
  } catch (_) {}

  const pdfFormat = normalizeExportPdfFormat(format);
  let exportHtml = '';
  let fallbackPrintFmt: 'A4' | 'THERMAL_80MM' | 'THERMAL_58MM' = 'A4';

  if (pdfFormat === '58MM') {
    exportHtml = generateThermalPrintHTML(bill, pharmacyName, '58MM', false);
    fallbackPrintFmt = 'THERMAL_58MM';
  } else if (pdfFormat === '80MM') {
    exportHtml = generateThermalPrintHTML(bill, pharmacyName, '80MM', false);
    fallbackPrintFmt = 'THERMAL_80MM';
  } else {
    exportHtml = generateA4PrintHTML(bill, pharmacyName, ownerName, false);
    fallbackPrintFmt = 'A4';
  }

  const ipc = typeof window !== 'undefined' ? (window as any).ipcRenderer : undefined;

  if (ipc && typeof ipc.invoke === 'function') {
    try {
      const res = await ipc.invoke('save-bill-pdf', {
        html: exportHtml,
        filename: `Invoice_${bill.billNumber || bill.id}_${pdfFormat}.pdf`,
        widthType: pdfFormat,
      });
      if (res && res.success) {
        return res;
      }
      return { success: false, error: res?.error || 'Could not save PDF file' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'PDF export failed' };
    }
  }

  // Browser fallback when running outside Electron
  return printBill(bill, fallbackPrintFmt, pharmacyName, ownerName);
};

export const testPrintThermalReceipt = async (
  format: '58MM' | '80MM' | 'A4' = '80MM',
  liveBill?: Bill
) => {
  let pharmacyName = 'DavaSetu Pharmacy';
  let ownerName = 'Admin';
  let contactPhone = '';
  try {
    const localData = localStorage.getItem('pharmacy_profile_data');
    if (localData) {
      const profile = JSON.parse(localData);
      if (profile.name) pharmacyName = profile.name;
      if (profile.ownerName) ownerName = profile.ownerName;
      if (profile.phone) contactPhone = profile.phone;
    }
  } catch (e) {}

  const targetBill: Bill = liveBill || {
    id: 'live-' + Date.now(),
    billNumber: 'INV-' + new Date().getFullYear() + '-' + Math.floor(1000 + Math.random() * 9000),
    billType: 'RETAIL',
    customerName: 'Walk-in Patient',
    customerPhone: contactPhone || '',
    items: [
      {
        medicineId: 'dolo650',
        medicineName: 'Paracetamol 650mg Strip',
        quantity: 2,
        unitPrice: 32.50,
        mrp: 35.00,
        lineTotal: 65.00,
        gstRate: 5,
        hsnCode: '300490',
        taxableAmount: 61.90,
        cgst: 1.55,
        sgst: 1.55
      },
      {
        medicineId: 'pantocid40',
        medicineName: 'Pantocid 40mg Tab',
        quantity: 1,
        unitPrice: 95.00,
        mrp: 105.00,
        lineTotal: 95.00,
        gstRate: 5,
        hsnCode: '300490',
        taxableAmount: 90.48,
        cgst: 2.26,
        sgst: 2.26
      }
    ],
    subtotal: 160.00,
    discount: 0,
    totalTaxableAmount: 152.38,
    totalCgst: 3.81,
    totalSgst: 3.81,
    totalGst: 7.62,
    total: 160.00,
    paymentMode: 'CASH',
    paymentStatus: 'PAID',
    createdAt: new Date().toISOString()
  };

  const chosenFmt = format === '58MM' ? 'THERMAL_58MM' : (format === '80MM' ? 'THERMAL_80MM' : 'A4');
  return await printBill(targetBill, chosenFmt, pharmacyName, ownerName);
};

export const printReturnChallan = (challan: any, defaultPharmacyName = 'DavaSetu Pharmacy') => {
  let pharmacyName = defaultPharmacyName;
  let ownerName = 'Admin';
  try {
    const localData = localStorage.getItem('pharmacy_profile_data');
    if (localData) {
      const profile = JSON.parse(localData);
      if (profile.name) pharmacyName = profile.name;
      if (profile.ownerName) ownerName = profile.ownerName;
    }
  } catch (e) {}

  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    alert('Please allow popups to print return challans.');
    return;
  }

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <title>Return Challan - ${challan.challanNumber}</title>
      <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 0; padding: 20px; color: #1e293b; }
        .container { max-width: 800px; margin: 0 auto; border: 1px solid #cbd5e1; padding: 25px; border-radius: 8px; }
        .header { display: flex; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 15px; margin-bottom: 20px; }
        .title { text-align: right; }
        .title h1 { margin: 0; font-size: 24px; color: #0f172a; }
        .details-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 25px; }
        .card { background: #f8fafc; padding: 12px; border-radius: 6px; border: 1px solid #e2e8f0; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 25px; }
        th, td { border: 1px solid #cbd5e1; padding: 10px; text-align: left; font-size: 13px; }
        th { background: #f1f5f9; text-transform: uppercase; font-size: 11px; }
        .text-right { text-align: right; }
        .totals { width: 300px; margin-left: auto; margin-bottom: 30px; }
        .signatures { display: flex; justify-content: space-between; margin-top: 60px; padding-top: 20px; }
        .sig-box { text-align: center; border-top: 1px solid #94a3b8; width: 200px; padding-top: 6px; font-size: 12px; font-weight: bold; }
        @media print { body { padding: 0; } .container { border: none; } }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <div>
            <h2 style="margin: 0; font-size: 20px; color: #0f172a;">${pharmacyName}</h2>
            <p style="margin: 3px 0; font-size: 12px; color: #64748b;">Proprietor: ${ownerName}</p>
            <p style="margin: 3px 0; font-size: 12px; color: #64748b;">Retail Drug Store & Pharmacy</p>
          </div>
          <div class="title">
            <h1>RETURN CHALLAN</h1>
            <p style="margin: 3px 0; font-size: 13px; font-weight: bold; color: #dc2626;">(Expiry / Breakage Debit Note)</p>
            <p style="margin: 3px 0; font-size: 12px;">Challan No: <strong>${challan.challanNumber}</strong></p>
            <p style="margin: 3px 0; font-size: 12px;">Date: ${new Date(challan.returnDate || challan.createdAt).toLocaleDateString()}</p>
            <p style="margin: 3px 0; font-size: 12px;">Status: <strong>${challan.status || 'PENDING'}</strong>${challan.creditNoteNumber ? ` • CN #: <strong>${challan.creditNoteNumber}</strong>` : ''}</p>
          </div>
        </div>

        <div class="details-grid">
          <div class="card">
            <h4 style="margin: 0 0 5px 0; font-size: 12px; text-transform: uppercase; color: #64748b;">Return Given By (Store)</h4>
            <p style="margin: 2px 0; font-weight: bold;">${pharmacyName}</p>
            <p style="margin: 2px 0; font-size: 12px;">Contact: Local Store</p>
          </div>
          <div class="card">
            <h4 style="margin: 0 0 5px 0; font-size: 12px; text-transform: uppercase; color: #64748b;">Distributor / Agency</h4>
            <p style="margin: 2px 0; font-weight: bold;">${challan.distributorName || challan.supplierName || 'General Return'}</p>
            <p style="margin: 2px 0; font-size: 12px;">Reason: <strong>${challan.reason || 'Expired / Near Expiry Return'}</strong></p>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th style="width: 5%;">#</th>
              <th style="width: 35%;">Medicine Description</th>
              <th style="width: 15%;">Batch No</th>
              <th style="width: 15%;">Expiry Date</th>
              <th style="width: 10%;" class="text-right">Qty</th>
              <th style="width: 10%;" class="text-right">Rate (₹)</th>
              <th style="width: 10%;" class="text-right">Total (₹)</th>
            </tr>
          </thead>
          <tbody>
            ${(challan.items || []).map((it: any, idx: number) => `
              <tr>
                <td>${idx + 1}</td>
                <td><strong>${it.medicineName}</strong></td>
                <td>${it.batchNumber || '-'}</td>
                <td>${it.expiryDate ? new Date(it.expiryDate).toLocaleDateString() : '-'}</td>
                <td class="text-right">${it.quantity}</td>
                <td class="text-right">₹${Number(it.purchasePrice || 0).toFixed(2)}</td>
                <td class="text-right font-bold">₹${Number(it.totalAmount || (it.quantity * it.purchasePrice)).toFixed(2)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <div class="totals">
          <table style="margin: 0;">
            <tr>
              <td>Total Returned Quantity</td>
              <td class="text-right font-bold">${challan.totalItems || (challan.items?.reduce((s: any, i: any) => s + i.quantity, 0))} Units</td>
            </tr>
            <tr style="font-size: 15px; font-weight: bold; background: #fef2f2; color: #991b1b;">
              <td>Total Debit Amount</td>
              <td class="text-right">₹${Number(challan.totalAmount).toFixed(2)}</td>
            </tr>
          </table>
        </div>

        <p style="font-size: 11px; color: #64748b; margin-top: 10px;">
          Note: Please credit this debit amount against our pending account or issue Credit Note against these returned expired/damaged items.
        </p>

        <div class="signatures">
          <div class="sig-box">
            Pharmacist Signature / Stamp<br>
            <span style="font-size: 10px; font-weight: normal; color: #64748b;">${pharmacyName}</span>
          </div>
          <div class="sig-box">
            Distributor Receiver Signature<br>
            <span style="font-size: 10px; font-weight: normal; color: #64748b;">Name & Date Received</span>
          </div>
        </div>
      </div>
      <script>
        window.onload = () => { setTimeout(() => window.print(), 350); };
      </script>
    </body>
    </html>
  `;

  printWindow.document.write(html);
  printWindow.document.close();
};
