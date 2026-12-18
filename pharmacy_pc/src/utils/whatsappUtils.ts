import { Bill } from '../types/billing';
import { BillingService } from '../services/billingService';
import { exportBillPdf, normalizeExportPdfFormat } from './printUtils';

export const sanitizeIndianPhoneNumber = (phone: string): string => {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits;
  }
  return digits;
};

export const generateWhatsAppBillText = (
  bill: Bill,
  pharmacyName: string = 'DavaSetu Pharmacy',
  pdfUrl?: string
): string => {
  const billNo = bill.billNumber || `#${bill.id}`;
  const amount = Number(bill.total || 0).toFixed(2);
  if (pdfUrl) {
    return (
      `*${pharmacyName}* - Tax Invoice *${billNo}* (₹${amount})\n` +
      `📄 Download PDF Bill: ${pdfUrl}`
    );
  }
  return `*${pharmacyName}* - Tax Invoice *${billNo}* (₹${amount})`;
};

export const openExternalLink = (url: string) => {
  try {
    const ipc = (window as any).ipcRenderer;
    if (ipc && typeof ipc.invoke === 'function') {
      ipc.invoke('open-external', url).catch(() => {
        window.open(url, '_blank');
      });
      return;
    }
  } catch (e) {
    console.warn('IPC invoke error, using window.open fallback', e);
  }
  window.open(url, '_blank');
};

export const sendWhatsAppBill = async (
  bill: Bill,
  recipientPhone?: string,
  pharmacyName: string = 'DavaSetu Pharmacy',
  format: 'A4' | '80MM' | '58MM' | 'THERMAL_80MM' | 'THERMAL_58MM' = 'A4'
): Promise<boolean> => {
  let targetPhone = recipientPhone || bill.customerPhone || '';
  targetPhone = sanitizeIndianPhoneNumber(targetPhone);

  if (!targetPhone || targetPhone.length < 10) {
    let inputPhone: string | null = null;
    try {
      const isElectron = typeof (window as any).ipcRenderer !== 'undefined';
      if (!isElectron && typeof window.prompt === 'function') {
        inputPhone = window.prompt('Enter customer WhatsApp Mobile Number (10 digits):', '');
      }
    } catch {
      inputPhone = null;
    }
    if (!inputPhone) {
      alert('Please enter customer phone number on the bill before sharing on WhatsApp.');
      return false;
    }
    targetPhone = sanitizeIndianPhoneNumber(inputPhone);
  }

  if (targetPhone.length < 10) {
    alert('Please provide a valid 10-digit mobile number.');
    return false;
  }

  const pdfFormat = normalizeExportPdfFormat(format);

  // Try signed public PDF URL first so customer opens genuine Tax Invoice PDF in 1 click
  let pdfUrl = '';
  const billIdNum = Number(bill.id);
  if (Number.isInteger(billIdNum) && billIdNum > 0) {
    try {
      pdfUrl = await BillingService.getBillPdfLink(billIdNum, pdfFormat);
    } catch (err) {
      console.warn('Could not fetch public PDF URL, exporting local PDF fallback:', err);
    }
  }

  if (pdfUrl && /^https?:\/\//i.test(pdfUrl)) {
    const messageText = generateWhatsAppBillText(bill, pharmacyName, pdfUrl);
    const waUrl = `https://api.whatsapp.com/send?phone=${targetPhone}&text=${encodeURIComponent(messageText)}`;
    openExternalLink(waUrl);
    return true;
  }

  // Offline / fallback: generate real local .pdf file & open WhatsApp chat directly to attach/drag
  await exportBillPdf(bill, pdfFormat, pharmacyName);
  openExternalLink(`https://api.whatsapp.com/send?phone=${targetPhone}`);
  return true;
};
