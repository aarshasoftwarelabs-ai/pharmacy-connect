import crypto from 'crypto';
import { Request, Response, Router } from 'express';
import { env } from '../config/env';
import { strictAuthLimiter } from '../middleware/auth';
import {
  PLAN_AMOUNTS_INR,
  PLAN_DURATIONS_MONTHS,
  PLAN_NAMES,
  PharmacyService,
} from '../services/pharmacyService';

const router = Router();

interface ActivationPopupData {
  storeId: number;
  storeName: string;
  phone: string;
  planType: string;
  planName: string;
  status: string;
  validTill: string;
  amount: number;
  reference: string;
  receiptNumber: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function timingSafeKeyMatch(provided: string, expected: string): boolean {
  const providedDigest = crypto.createHash('sha256').update(provided).digest();
  const expectedDigest = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

function extractAdminKey(req: Request): string {
  const headerKey = req.headers['x-admin-key'];
  if (typeof headerKey === 'string' && headerKey.trim()) {
    return headerKey.trim();
  }
  if (typeof req.body?.adminKey === 'string') {
    return req.body.adminKey.trim();
  }
  return '';
}

function formatValidTill(isoDate: string | null, planType: string): string {
  if (planType === 'LIFETIME' || !isoDate) return 'Lifetime';
  return isoDate.split('T')[0];
}

function formatAdminStorePayload(pharmacy: any, summary: any) {
  return {
    id: pharmacy.id,
    name: pharmacy.name,
    ownerName: pharmacy.ownerName || '',
    phone: pharmacy.phone || '',
    address: pharmacy.address || '',
    state: pharmacy.state || '',
    planType: summary.planType,
    planName: summary.planName,
    status: summary.status,
    canBill: summary.canBill,
    daysRemaining: summary.daysRemaining,
    validTill: formatValidTill(summary.subscriptionEndDate, summary.planType),
  };
}

function verifyAdminRequest(req: Request, res: Response): boolean {
  const configuredKey = env.ADMIN_ACCESS_KEY?.trim() || '';
  if (!configuredKey) {
    res.status(503).json({ success: false, message: 'Server ADMIN_ACCESS_KEY is not configured.' });
    return false;
  }
  const providedKey = extractAdminKey(req);
  if (!providedKey || !timingSafeKeyMatch(providedKey, configuredKey)) {
    res.status(401).json({ success: false, message: 'Invalid Admin Access Key.' });
    return false;
  }
  return true;
}

function renderPortalPage(options: {
  nonce: string;
  bannerHtml?: string;
  pharmacyId?: string;
  plan?: string;
  durationMonths?: string;
  amountPaid?: string;
  paymentReference?: string;
  referredBy?: string;
  adminConfigured: boolean;
  initialPopup?: ActivationPopupData | null;
}): string {
  const {
    nonce,
    bannerHtml = '',
    pharmacyId = '',
    plan = 'YEARLY',
    durationMonths = '',
    amountPaid = '',
    paymentReference = '',
    referredBy = '',
    adminConfigured,
    initialPopup = null,
  } = options;

  const planCatalog = [
    { key: 'MONTHLY', cardTitle: 'Monthly Pro', tag: 'Starter', periodLabel: '/ month', accessLabel: 'PC + Mobile POS' },
    { key: 'HALF_YEARLY', cardTitle: 'Half-Yearly Pro', tag: '6 Months', periodLabel: '/ 6 months', accessLabel: 'PC + Mobile POS' },
    { key: 'YEARLY', cardTitle: 'Yearly Pro', tag: 'Most Popular', periodLabel: '/ year', accessLabel: 'PC + Mobile POS' },
    { key: 'LIFETIME', cardTitle: 'Founder Lifetime', tag: 'One-Time', periodLabel: 'lifetime', accessLabel: 'PC + Mobile POS' },
    { key: 'MOBILE_YEARLY', cardTitle: 'Mobile-Only Pro', tag: 'App Only', periodLabel: '/ year', accessLabel: 'Mobile App Only' },
  ].map((item) => ({
    key: item.key,
    cardTitle: item.cardTitle,
    tag: item.tag,
    periodLabel: item.periodLabel,
    accessLabel: item.accessLabel,
    name: PLAN_NAMES[item.key] || item.cardTitle,
    months: PLAN_DURATIONS_MONTHS[item.key] ?? (item.key === 'LIFETIME' ? 120 : 1),
    price: PLAN_AMOUNTS_INR[item.key] ?? 0,
  }));

  const planSelectOptions = planCatalog
    .map((p) => {
      const selected = p.key === plan ? ' selected' : '';
      return `<option value="${escapeHtml(p.key)}"${selected}>${escapeHtml(p.name)} (${escapeHtml(p.key)}) - Rs.${p.price}</option>`;
    })
    .join('\n');

  const unconfiguredAlert = adminConfigured
    ? ''
    : `<div class="alert error">
        <strong>ADMIN_ACCESS_KEY is not configured on this server.</strong>
        Set <code>ADMIN_ACCESS_KEY</code> in Render Environment Variables and redeploy before activating licenses.
      </div>`;

  const bootPayload = JSON.stringify({
    plans: planCatalog,
    selectedPlan: plan in PLAN_AMOUNTS_INR ? plan : 'YEARLY',
    initialPopup,
    adminConfigured,
  }).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>DavaSetu Super Admin | Store License Portal</title>
  <style nonce="${nonce}">
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      background: #ffffff;
      color: #0f172a;
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
    }
    .page {
      width: 100%;
      max-width: 1520px;
      margin: 0 auto;
      padding: 16px 22px 48px;
    }
    .hero {
      background: linear-gradient(125deg, #059669 0%, #0d9488 58%, #0f766e 100%);
      color: #ffffff;
      border-radius: 20px;
      padding: 22px 24px;
      box-shadow: 0 10px 28px rgba(5, 150, 105, 0.18);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 18px;
    }
    .hero-badge {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 4px 11px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.18);
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.5px;
      text-transform: uppercase;
      margin-bottom: 6px;
    }
    .hero-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #a7f3d0;
    }
    .hero h1 {
      margin: 0 0 4px;
      font-size: 22px;
      font-weight: 800;
      letter-spacing: -0.3px;
    }
    .hero p {
      margin: 0;
      font-size: 13px;
      color: #ecfdf5;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(76px, 1fr));
      gap: 8px;
    }
    .kpi-tile {
      background: rgba(255, 255, 255, 0.14);
      border: 1px solid rgba(255, 255, 255, 0.24);
      border-radius: 14px;
      padding: 9px 12px;
      text-align: center;
    }
    .kpi-val {
      font-size: 18px;
      font-weight: 800;
      line-height: 1.15;
    }
    .kpi-lbl {
      font-size: 11px;
      color: #d1fae5;
      margin-top: 2px;
    }
    .layout {
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    @media (max-width: 900px) {
      .kpi-grid { grid-template-columns: repeat(2, 1fr); width: 100%; }
    }
    .card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 20px;
      padding: 20px;
      box-shadow: 0 4px 18px rgba(15, 23, 42, 0.04);
    }
    .section-title {
      font-size: 11px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: #475569;
      margin: 0 0 8px;
    }
    .row-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
    }
    .row-4 {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 12px;
    }
    @media (max-width: 900px) {
      .row-4 { grid-template-columns: repeat(2, 1fr); }
    }
    @media (max-width: 600px) {
      .row-2, .row-4 { grid-template-columns: 1fr; }
    }
    label.field-lbl {
      display: block;
      font-size: 12px;
      font-weight: 700;
      color: #334155;
      margin-bottom: 5px;
    }
    input, select {
      width: 100%;
      padding: 10px 12px;
      border: 1px solid #cbd5e1;
      border-radius: 11px;
      background: #f8fafc;
      color: #0f172a;
      font-size: 14px;
      font-weight: 600;
      transition: border-color 0.15s, background-color 0.15s, box-shadow 0.15s;
    }
    input:focus, select:focus {
      outline: none;
      background: #ffffff;
      border-color: #059669;
      box-shadow: 0 0 0 3px rgba(5, 150, 105, 0.14);
    }
    .input-wrap {
      position: relative;
      display: flex;
      gap: 8px;
      align-items: center;
    }
    .btn-inline {
      position: absolute;
      right: 8px;
      top: 50%;
      transform: translateY(-50%);
      border: none;
      background: transparent;
      color: #059669;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      padding: 4px 6px;
    }
    .btn-outline {
      padding: 10px 13px;
      border-radius: 11px;
      border: 1px solid #a7f3d0;
      background: #ecfdf5;
      color: #047857;
      font-size: 12px;
      font-weight: 800;
      cursor: pointer;
      white-space: nowrap;
      transition: background-color 0.15s;
    }
    .btn-outline:hover { background: #d1fae5; }
    .btn-danger-outline {
      padding: 6px 11px;
      border-radius: 9px;
      border: 1px solid #fecaca;
      background: #fef2f2;
      color: #b91c1c;
      font-size: 11px;
      font-weight: 800;
      cursor: pointer;
    }
    .btn-danger-outline:hover { background: #fee2e2; }
    .store-preview {
      margin: 14px 0;
      border-radius: 14px;
      border: 1px solid #e2e8f0;
      background: #f8fafc;
      padding: 12px 14px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .store-preview.verified {
      border-color: #a7f3d0;
      background: #f0fdf4;
    }
    .store-id-pill {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 7px;
      background: #059669;
      color: #ffffff;
      font-size: 11px;
      font-weight: 800;
      margin-right: 6px;
    }
    .store-name {
      font-size: 14px;
      font-weight: 800;
      color: #0f172a;
    }
    .store-meta {
      font-size: 12px;
      color: #64748b;
      margin-top: 3px;
    }
    .status-pill {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 800;
      border: 1px solid transparent;
      white-space: nowrap;
    }
    .st-active { background: #ecfdf5; color: #047857; border-color: #a7f3d0; }
    .st-trial { background: #eff6ff; color: #1d4ed8; border-color: #bfdbfe; }
    .st-expiring { background: #fffbeb; color: #b45309; border-color: #fde68a; }
    .st-expired { background: #fef2f2; color: #b91c1c; border-color: #fecaca; }
    .plan-grid {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 12px;
      margin-bottom: 16px;
    }
    @media (max-width: 1100px) {
      .plan-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    }
    @media (max-width: 680px) {
      .plan-grid { grid-template-columns: 1fr; }
    }
    .plan-card {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-height: 126px;
      text-align: left;
      padding: 14px 15px;
      border-radius: 14px;
      border: 1px solid #e2e8f0;
      background: #ffffff;
      cursor: pointer;
      transition: border-color 0.15s, background-color 0.15s, box-shadow 0.15s;
    }
    .plan-card:hover {
      border-color: #6ee7b7;
      background: #f8fafc;
    }
    .plan-card.active {
      border-color: #059669;
      background: #ecfdf5;
      box-shadow: 0 0 0 2px rgba(5, 150, 105, 0.2);
    }
    .plan-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .plan-name {
      font-size: 13px;
      font-weight: 800;
      color: #0f172a;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .plan-tag {
      font-size: 10px;
      font-weight: 800;
      padding: 3px 8px;
      border-radius: 999px;
      background: #ecfdf5;
      color: #047857;
      border: 1px solid #a7f3d0;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .plan-card.active .plan-tag {
      background: #059669;
      color: #ffffff;
      border-color: #059669;
    }
    .plan-price-row {
      display: flex;
      align-items: baseline;
      gap: 5px;
      margin-top: 10px;
    }
    .plan-price {
      font-size: 21px;
      font-weight: 800;
      color: #0f172a;
      letter-spacing: -0.3px;
      line-height: 1.1;
    }
    .plan-period {
      font-size: 12px;
      font-weight: 600;
      color: #64748b;
      white-space: nowrap;
    }
    .plan-foot {
      margin-top: 10px;
      padding-top: 8px;
      border-top: 1px solid #f1f5f9;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 11px;
      font-weight: 600;
      color: #64748b;
    }
    .plan-card.active .plan-foot {
      border-top-color: #bbf7d0;
      color: #065f46;
    }
    .plan-code {
      font-size: 10px;
      font-weight: 700;
      color: #64748b;
      background: #f1f5f9;
      padding: 2px 6px;
      border-radius: 6px;
      white-space: nowrap;
    }
    .plan-card.active .plan-code {
      background: #d1fae5;
      color: #047857;
    }
    .btn-primary {
      width: 100%;
      margin-top: 16px;
      padding: 13px 18px;
      border: none;
      border-radius: 13px;
      background: linear-gradient(135deg, #059669, #0d9488);
      color: #ffffff;
      font-size: 15px;
      font-weight: 800;
      cursor: pointer;
      box-shadow: 0 8px 18px rgba(5, 150, 105, 0.22);
      transition: transform 0.1s, opacity 0.15s;
    }
    .btn-primary:hover { opacity: 0.95; }
    .btn-primary:active { transform: scale(0.99); }
    .btn-primary:disabled { opacity: 0.55; cursor: not-allowed; }
    .tabs {
      display: flex;
      gap: 6px;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 10px;
      margin-bottom: 12px;
    }
    .tab-btn {
      padding: 7px 12px;
      border-radius: 10px;
      border: 1px solid transparent;
      background: transparent;
      color: #64748b;
      font-size: 12px;
      font-weight: 800;
      cursor: pointer;
    }
    .tab-btn.active {
      background: #ecfdf5;
      color: #047857;
      border-color: #a7f3d0;
    }
    .dir-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-height: 460px;
      overflow-y: auto;
      margin-top: 10px;
    }
    .dir-item {
      width: 100%;
      text-align: left;
      padding: 10px 12px;
      border-radius: 12px;
      border: 1px solid #e2e8f0;
      background: #ffffff;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      transition: border-color 0.15s, background-color 0.15s;
    }
    .dir-item:hover {
      border-color: #34d399;
      background: #f0fdf4;
    }
    .dir-name {
      font-size: 13px;
      font-weight: 800;
      color: #0f172a;
    }
    .dir-sub {
      font-size: 11px;
      color: #64748b;
      margin-top: 2px;
    }
    .dir-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 12px;
    }
    .filter-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .filter-pill {
      padding: 6px 11px;
      border-radius: 999px;
      border: 1px solid #e2e8f0;
      background: #ffffff;
      color: #475569;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
    }
    .filter-pill.active {
      background: #059669;
      color: #ffffff;
      border-color: #059669;
    }
    .table-wrap {
      width: 100%;
      overflow-x: auto;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
    }
    table.dir-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
      text-align: left;
    }
    table.dir-table th {
      background: #f8fafc;
      color: #475569;
      font-size: 11px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      padding: 10px 12px;
      border-bottom: 1px solid #e2e8f0;
      white-space: nowrap;
    }
    table.dir-table td {
      padding: 11px 12px;
      border-bottom: 1px solid #f1f5f9;
      vertical-align: middle;
    }
    table.dir-table tbody tr:last-child td { border-bottom: none; }
    table.dir-table tbody tr:hover { background: #f0fdf4; }
    .btn-select-row {
      padding: 6px 12px;
      border-radius: 9px;
      border: 1px solid #a7f3d0;
      background: #ecfdf5;
      color: #047857;
      font-size: 12px;
      font-weight: 800;
      cursor: pointer;
      white-space: nowrap;
    }
    .btn-select-row:hover { background: #059669; color: #ffffff; border-color: #059669; }
    .empty-box {
      border: 1px dashed #cbd5e1;
      border-radius: 14px;
      padding: 22px 14px;
      text-align: center;
      font-size: 12px;
      color: #64748b;
      background: #f8fafc;
    }
    .alert {
      border-radius: 13px;
      padding: 12px 15px;
      margin-bottom: 14px;
      font-size: 13px;
      border: 1px solid transparent;
    }
    .alert.error {
      background: #fef2f2;
      border-color: #fecaca;
      color: #991b1b;
    }
    .alert.success {
      background: #ecfdf5;
      border-color: #a7f3d0;
      color: #065f46;
    }
    .hidden { display: none !important; }
    .modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 999;
      background: rgba(15, 23, 42, 0.45);
      backdrop-filter: blur(4px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }
    @keyframes popIn {
      0% { opacity: 0; transform: scale(0.84) translateY(14px); }
      65% { opacity: 1; transform: scale(1.02) translateY(-2px); }
      100% { opacity: 1; transform: scale(1) translateY(0); }
    }
    @keyframes ringDraw {
      from { stroke-dashoffset: 166; }
      to { stroke-dashoffset: 0; }
    }
    @keyframes checkDraw {
      from { stroke-dashoffset: 48; }
      to { stroke-dashoffset: 0; }
    }
    @keyframes pulseGlow {
      0%, 100% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.35); }
      50% { box-shadow: 0 0 0 14px rgba(16, 185, 129, 0); }
    }
    @keyframes confettiFall {
      0% { opacity: 1; transform: translateY(-10px) rotate(0deg); }
      100% { opacity: 0; transform: translateY(120px) rotate(320deg); }
    }
    .modal-card {
      position: relative;
      overflow: hidden;
      width: 100%;
      max-width: 430px;
      background: #ffffff;
      border: 1px solid #a7f3d0;
      border-radius: 24px;
      padding: 24px;
      box-shadow: 0 24px 60px rgba(15, 23, 42, 0.22);
      animation: popIn 0.38s cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }
    .confetti-layer {
      pointer-events: none;
      position: absolute;
      inset: 0 0 auto 0;
      height: 130px;
      overflow: hidden;
    }
    .confetti-piece {
      position: absolute;
      width: 8px;
      height: 8px;
      border-radius: 2px;
      animation: confettiFall 1.3s ease-out forwards;
    }
    .check-circle-wrap {
      width: 76px;
      height: 76px;
      margin: 4px auto 12px;
      border-radius: 50%;
      background: #ecfdf5;
      border: 1px solid #a7f3d0;
      display: flex;
      align-items: center;
      justify-content: center;
      animation: pulseGlow 1.8s ease-in-out infinite;
    }
    .circle-stroke {
      stroke-dasharray: 166;
      stroke-dashoffset: 166;
      animation: ringDraw 0.55s ease-out 0.08s forwards;
    }
    .check-stroke {
      stroke-dasharray: 48;
      stroke-dashoffset: 48;
      animation: checkDraw 0.35s ease-out 0.45s forwards;
    }
    .modal-receipt {
      margin: 16px 0;
      border-radius: 16px;
      border: 1px solid #e2e8f0;
      background: #f8fafc;
      padding: 14px;
      font-size: 13px;
    }
    .receipt-row {
      display: flex;
      justify-content: space-between;
      gap: 10px;
      padding: 4px 0;
    }
    .receipt-lbl { color: #64748b; }
    .receipt-val { font-weight: 800; color: #0f172a; text-align: right; }
    .modal-actions { display: flex; flex-direction: column; gap: 8px; }
    .btn-wa {
      width: 100%;
      padding: 11px 14px;
      border: none;
      border-radius: 12px;
      background: #059669;
      color: #ffffff;
      font-size: 13px;
      font-weight: 800;
      cursor: pointer;
    }
    .btn-wa:hover { background: #047857; }
    .btn-done {
      width: 100%;
      padding: 10px 14px;
      border: 1px solid #cbd5e1;
      border-radius: 12px;
      background: #ffffff;
      color: #334155;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
    }
    .btn-done:hover { background: #f8fafc; }
    .center { text-align: center; }
    .sr-only-select { display: none; }
  </style>
</head>
<body>
  <div class="page">
    <div class="hero">
      <div>
        <div class="hero-badge"><span class="hero-dot"></span>DavaSetu Super Admin Console</div>
        <h1>Store License Activation & Renewal</h1>
        <p>Verify Store ID, activate PC + Mobile subscriptions, and track expiring pharmacies in real time.</p>
      </div>
      <div class="kpi-grid">
        <div class="kpi-tile">
          <div class="kpi-val" id="kpiTotal">--</div>
          <div class="kpi-lbl">Total Stores</div>
        </div>
        <div class="kpi-tile">
          <div class="kpi-val" id="kpiPaid">--</div>
          <div class="kpi-lbl">Paid Active</div>
        </div>
        <div class="kpi-tile">
          <div class="kpi-val" id="kpiExpiring">--</div>
          <div class="kpi-lbl">Expiring</div>
        </div>
        <div class="kpi-tile">
          <div class="kpi-val" id="kpiLocked">--</div>
          <div class="kpi-lbl">Locked</div>
        </div>
      </div>
    </div>

    ${unconfiguredAlert}
    <div id="liveErrorAlert" class="alert error hidden"></div>
    ${bannerHtml}

    <div class="layout">
      <!-- Left: Activation Form -->
      <div class="card">
        <form id="licenseForm" method="POST" action="/admin/license">
          <div class="row-2">
            <div>
              <label class="field-lbl" for="adminKey">Admin Access Key</label>
              <div class="input-wrap">
                <input id="adminKey" name="adminKey" type="password" required autocomplete="current-password" placeholder="Enter ADMIN_ACCESS_KEY" />
                <button type="button" id="toggleKeyBtn" class="btn-inline">Show</button>
              </div>
            </div>
            <div>
              <label class="field-lbl" for="pharmacyId">Store ID (Numeric ID)</label>
              <div class="input-wrap">
                <input id="pharmacyId" name="pharmacyId" type="number" min="1" required value="${escapeHtml(pharmacyId)}" placeholder="e.g. 2" />
                <button type="button" id="verifyStoreBtn" class="btn-outline">Verify ID</button>
              </div>
            </div>
          </div>

          <div id="storePreviewBox" class="store-preview">
            <div>
              <div>
                <span class="store-id-pill" id="previewIdBadge">Store ID #${escapeHtml(pharmacyId || '?')}</span>
                <span class="store-name" id="previewStoreName">Enter Store ID & click Verify ID</span>
              </div>
              <div class="store-meta" id="previewStoreMeta">Unlock directory with Admin Key to inspect store owner, phone & current expiry.</div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="status-pill st-trial" id="previewStatusBadge">Pending Check</span>
              <button type="button" id="extendGraceBtn" class="btn-outline hidden" style="padding:6px 11px;font-size:11px;border-radius:9px;">+7d Free Extend</button>
              <button type="button" id="lockStoreBtn" class="btn-danger-outline hidden">Lock Store</button>
            </div>
          </div>

          <p class="section-title">Select Subscription Plan</p>
          <select id="planSelect" name="plan" class="sr-only-select">${planSelectOptions}</select>
          <div class="plan-grid" id="planGrid"></div>

          <div class="row-4">
            <div>
              <label class="field-lbl" for="durationMonths">Months (Override)</label>
              <input id="durationMonths" name="durationMonths" type="number" min="1" max="120" value="${escapeHtml(durationMonths)}" placeholder="Default" />
            </div>
            <div>
              <label class="field-lbl" for="amountPaid">Amount INR</label>
              <input id="amountPaid" name="amountPaid" type="number" min="0" step="0.01" value="${escapeHtml(amountPaid)}" placeholder="Default price" />
            </div>
            <div>
              <label class="field-lbl" for="paymentReference">UPI / Cash / Bank Ref</label>
              <input id="paymentReference" name="paymentReference" type="text" maxlength="120" value="${escapeHtml(paymentReference)}" placeholder="e.g. UPI-43290188" />
            </div>
            <div>
              <label class="field-lbl" for="referredBy">Partner / CA Note (Optional)</label>
              <input id="referredBy" name="referredBy" type="text" maxlength="100" value="${escapeHtml(referredBy)}" placeholder="e.g. CA Patel (10%)" />
            </div>
          </div>

          <button id="submitBtn" type="submit" class="btn-primary"${adminConfigured ? '' : ' disabled'}>
            Activate Store License Now &rarr;
          </button>
        </form>
      </div>

      <!-- Bottom Full-Width Section: Store Directory & Recent Activations -->
      <div class="card">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px;">
          <div>
            <div style="font-size:16px;font-weight:800;">Live Store Directory &amp; Activations</div>
            <div style="font-size:12px;color:#64748b;">Search any pharmacy, check expiry status, or click Select to fill Store ID above</div>
          </div>
          <button type="button" id="loadDirectoryBtn" class="btn-outline">Load Stores</button>
        </div>

        <div class="tabs">
          <button type="button" id="tabStores" class="tab-btn active">Pharmacies</button>
          <button type="button" id="tabPayments" class="tab-btn">Recent Activations</button>
        </div>

        <div id="storesPane">
          <div class="dir-toolbar">
            <div class="filter-pills" id="statusFilterGroup">
              <button type="button" class="filter-pill active" data-status-filter="ALL">All Stores</button>
              <button type="button" class="filter-pill" data-status-filter="ACTIVE">Active</button>
              <button type="button" class="filter-pill" data-status-filter="TRIAL">Trial</button>
              <button type="button" class="filter-pill" data-status-filter="EXPIRING">Expiring / Grace</button>
              <button type="button" class="filter-pill" data-status-filter="EXPIRED">Expired</button>
            </div>
            <div style="min-width:260px;flex:1;max-width:360px;">
              <input id="storeSearchInput" name="storeDirectoryFilter" type="search" autocomplete="off" placeholder="Search store name, ID, city, or phone..." />
            </div>
          </div>
          <div id="storeDirList">
            <div class="empty-box">
              Enter your <strong>ADMIN_ACCESS_KEY</strong> above and click <strong>Load Stores</strong> to view all pharmacies &amp; expiry status.
            </div>
          </div>
        </div>

        <div id="paymentsPane" class="hidden">
          <div id="paymentsDirList">
            <div class="empty-box">Click <strong>Load Stores</strong> to view recent license activations.</div>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- Animated Pure White Success Popup -->
  <div id="successModal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="modalHeading">
    <div class="modal-card">
      <div id="confettiLayer" class="confetti-layer"></div>
      <div class="center">
        <div class="check-circle-wrap">
          <svg width="52" height="52" viewBox="0 0 52 52" fill="none">
            <circle class="circle-stroke" cx="26" cy="26" r="24" stroke="#10b981" stroke-width="3.5" fill="none" />
            <path class="check-stroke" d="M14 27L22 35L38 18" stroke="#10b981" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" fill="none" />
          </svg>
        </div>
        <span class="status-pill st-active">License Unlocked</span>
        <h2 id="modalHeading" style="margin:8px 0 4px;font-size:20px;font-weight:800;">Activation Successful!</h2>
        <p style="margin:0;font-size:12px;color:#64748b;">Customer can click <strong>Refresh License Status</strong> in DavaSetu PC Settings or Mobile App.</p>
      </div>

      <div class="modal-receipt">
        <div class="receipt-row"><span class="receipt-lbl">Pharmacy</span><span class="receipt-val" id="mStore">--</span></div>
        <div class="receipt-row"><span class="receipt-lbl">Plan</span><span class="receipt-val" style="color:#047857;" id="mPlan">--</span></div>
        <div class="receipt-row"><span class="receipt-lbl">Valid Till</span><span class="receipt-val" id="mValid">--</span></div>
        <div class="receipt-row"><span class="receipt-lbl">Amount & Ref</span><span class="receipt-val" id="mAmount">--</span></div>
        <div class="receipt-row"><span class="receipt-lbl">Receipt No</span><span class="receipt-val" id="mReceipt">--</span></div>
      </div>

      <div class="modal-actions">
        <button type="button" id="copyWaBtn" class="btn-wa">Copy WhatsApp Confirmation</button>
        <button type="button" id="openWaBtn" class="btn-outline" style="width:100%;padding:10px 14px;">Open WhatsApp Message</button>
        <button type="button" id="closeModalBtn" class="btn-done">Done — Activate Another Store</button>
      </div>
      <div id="waCopiedNote" class="center hidden" style="margin-top:8px;font-size:12px;font-weight:700;color:#047857;">
        WhatsApp message copied to clipboard!
      </div>
    </div>
  </div>

  <script nonce="${nonce}">
    (function () {
      const BOOT = ${bootPayload};
      const STORAGE_KEY = 'davasetu_admin_session_key';

      const adminKeyEl = document.getElementById('adminKey');
      const toggleKeyBtn = document.getElementById('toggleKeyBtn');
      const pharmacyIdEl = document.getElementById('pharmacyId');
      const verifyStoreBtn = document.getElementById('verifyStoreBtn');
      const extendGraceBtn = document.getElementById('extendGraceBtn');
      const lockStoreBtn = document.getElementById('lockStoreBtn');
      const planSelectEl = document.getElementById('planSelect');
      const planGridEl = document.getElementById('planGrid');
      const durationEl = document.getElementById('durationMonths');
      const amountEl = document.getElementById('amountPaid');
      const refEl = document.getElementById('paymentReference');
      const referredByEl = document.getElementById('referredBy');
      const submitBtn = document.getElementById('submitBtn');
      const licenseForm = document.getElementById('licenseForm');
      const liveErrorEl = document.getElementById('liveErrorAlert');

      const previewBox = document.getElementById('storePreviewBox');
      const previewIdBadge = document.getElementById('previewIdBadge');
      const previewStoreName = document.getElementById('previewStoreName');
      const previewStoreMeta = document.getElementById('previewStoreMeta');
      const previewStatusBadge = document.getElementById('previewStatusBadge');

      const loadDirectoryBtn = document.getElementById('loadDirectoryBtn');
      const storeSearchEl = document.getElementById('storeSearchInput');
      const statusFilterGroup = document.getElementById('statusFilterGroup');
      const storeDirList = document.getElementById('storeDirList');
      const paymentsDirList = document.getElementById('paymentsDirList');
      const tabStoresBtn = document.getElementById('tabStores');
      const tabPaymentsBtn = document.getElementById('tabPayments');
      const storesPane = document.getElementById('storesPane');
      const paymentsPane = document.getElementById('paymentsPane');

      const successModal = document.getElementById('successModal');
      const confettiLayer = document.getElementById('confettiLayer');
      const copyWaBtn = document.getElementById('copyWaBtn');
      const openWaBtn = document.getElementById('openWaBtn');
      const closeModalBtn = document.getElementById('closeModalBtn');
      const waCopiedNote = document.getElementById('waCopiedNote');

      let selectedPlan = BOOT.selectedPlan || 'YEARLY';
      let selectedStatusFilter = 'ALL';
      let cachedStores = [];
      let cachedPayments = [];
      let lastPopupData = null;
      let activeStorePhone = '';

      function escapeText(str) {
        return String(str == null ? '' : str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }

      function showError(msg) {
        if (!msg) {
          liveErrorEl.classList.add('hidden');
          liveErrorEl.textContent = '';
          return;
        }
        liveErrorEl.textContent = msg;
        liveErrorEl.classList.remove('hidden');
      }

      function statusClass(status) {
        if (status === 'ACTIVE') return 'st-active';
        if (status === 'EXPIRING_SOON' || status === 'GRACE_PERIOD') return 'st-expiring';
        if (status === 'EXPIRED') return 'st-expired';
        return 'st-trial';
      }

      function renderPlans() {
        planGridEl.innerHTML = BOOT.plans.map(function (p) {
          const active = p.key === selectedPlan;
          return '<button type="button" data-plan="' + p.key + '" class="plan-card' + (active ? ' active' : '') + '">'
            + '<div class="plan-top">'
            + '<span class="plan-name">' + escapeText(p.cardTitle || p.name) + '</span>'
            + '<span class="plan-tag">' + escapeText(p.tag) + '</span>'
            + '</div>'
            + '<div class="plan-price-row">'
            + '<span class="plan-price">&#8377;' + Number(p.price).toLocaleString('en-IN') + '</span>'
            + '<span class="plan-period">' + escapeText(p.periodLabel || '') + '</span>'
            + '</div>'
            + '<div class="plan-foot">'
            + '<span>' + escapeText(p.accessLabel || 'PC + Mobile POS') + '</span>'
            + '<span class="plan-code">' + escapeText(p.key) + '</span>'
            + '</div>'
            + '</button>';
        }).join('');
      }

      function selectPlan(key, fillInputs) {
        selectedPlan = key;
        planSelectEl.value = key;
        const p = BOOT.plans.find(function (x) { return x.key === key; });
        if (p && fillInputs) {
          durationEl.value = p.key === 'LIFETIME' ? '' : String(p.months);
          amountEl.value = String(p.price);
        }
        renderPlans();
      }

      function setPreviewStore(store) {
        if (!store) return;
        activeStorePhone = store.phone || '';
        previewBox.classList.add('verified');
        previewIdBadge.textContent = 'Store ID #' + store.id;
        previewStoreName.textContent = store.name || ('Store #' + store.id);
        const infoParts = [store.ownerName, store.state || store.address, store.phone, store.planName + (store.validTill ? ' (Till ' + store.validTill + ')' : '')].filter(Boolean);
        previewStoreMeta.textContent = infoParts.join(' • ');
        previewStatusBadge.textContent = store.status;
        previewStatusBadge.className = 'status-pill ' + statusClass(store.status);
        if (store.planType !== 'LIFETIME') {
          extendGraceBtn.classList.remove('hidden');
        } else {
          extendGraceBtn.classList.add('hidden');
        }
        if (store.canBill) {
          lockStoreBtn.classList.remove('hidden');
        } else {
          lockStoreBtn.classList.add('hidden');
        }
      }

      function renderDirectory() {
        const q = (storeSearchEl.value || '').trim().toLowerCase();
        const filtered = cachedStores.filter(function (s) {
          const matchesFilter = selectedStatusFilter === 'ALL'
            || (selectedStatusFilter === 'EXPIRING' ? (s.status === 'EXPIRING_SOON' || s.status === 'GRACE_PERIOD') : s.status === selectedStatusFilter);
          if (!matchesFilter) return false;
          if (!q) return true;
          return String(s.id).includes(q)
            || (s.name || '').toLowerCase().includes(q)
            || (s.ownerName || '').toLowerCase().includes(q)
            || (s.phone || '').toLowerCase().includes(q)
            || (s.state || '').toLowerCase().includes(q);
        });
        if (!cachedStores.length) {
          storeDirList.innerHTML = '<div class="empty-box">No stores loaded yet.</div>';
          return;
        }
        if (!filtered.length) {
          storeDirList.innerHTML = '<div class="empty-box">No pharmacies match your search/filter.</div>';
          return;
        }
        const rows = filtered.map(function (s) {
          const daysInfo = s.planType === 'LIFETIME' ? 'Lifetime' : (s.daysRemaining + 'd left');
          const subLine = [s.ownerName, s.state || s.address].filter(Boolean).join(' • ');
          return '<tr>'
            + '<td><span class="store-id-pill">#' + s.id + '</span></td>'
            + '<td><div class="dir-name">' + escapeText(s.name) + '</div>' + (subLine ? '<div class="dir-sub">' + escapeText(subLine) + '</div>' : '') + '</td>'
            + '<td>' + escapeText(s.phone || '--') + '</td>'
            + '<td>' + escapeText(s.planName) + '</td>'
            + '<td><div>' + escapeText(s.validTill || '--') + '</div><div class="dir-sub">' + escapeText(daysInfo) + '</div></td>'
            + '<td><span class="status-pill ' + statusClass(s.status) + '">' + escapeText(s.status) + '</span></td>'
            + '<td style="text-align:right;"><button type="button" class="btn-select-row" data-pick-id="' + s.id + '">Select</button></td>'
            + '</tr>';
        }).join('');
        storeDirList.innerHTML = '<div class="table-wrap"><table class="dir-table">'
          + '<thead><tr><th>ID</th><th>Pharmacy &amp; Owner</th><th>Phone</th><th>Current Plan</th><th>Validity</th><th>Status</th><th style="text-align:right;">Action</th></tr></thead>'
          + '<tbody>' + rows + '</tbody></table></div>';
      }

      function renderPayments() {
        if (!cachedPayments.length) {
          paymentsDirList.innerHTML = '<div class="empty-box">No recent license transactions recorded yet.</div>';
          return;
        }
        const rows = cachedPayments.map(function (p) {
          const dt = (p.paidAt || p.createdAt || '').toString().split('T')[0];
          const ref = p.transactionId || p.receiptNumber || p.paymentMethod || '--';
          return '<tr>'
            + '<td><span class="store-id-pill">#' + escapeText(p.pharmacyId) + '</span></td>'
            + '<td><div class="dir-name">' + escapeText(p.pharmacyName || 'Pharmacy') + '</div></td>'
            + '<td>' + escapeText(p.planType || '--') + '</td>'
            + '<td><span class="status-pill st-active">Rs. ' + Number(p.amount || 0).toLocaleString('en-IN') + '</span></td>'
            + '<td>' + escapeText(ref) + (p.agentNote ? '<div class="dir-sub">' + escapeText(p.agentNote) + '</div>' : '') + '</td>'
            + '<td>' + escapeText(dt || '--') + '</td>'
            + '</tr>';
        }).join('');
        paymentsDirList.innerHTML = '<div class="table-wrap"><table class="dir-table">'
          + '<thead><tr><th>ID</th><th>Pharmacy</th><th>Plan</th><th>Amount</th><th>Reference / Note</th><th>Date</th></tr></thead>'
          + '<tbody>' + rows + '</tbody></table></div>';
      }

      async function loadOverview(silent) {
        const key = (adminKeyEl.value || '').trim();
        if (!key) {
          if (!silent) showError('Please enter ADMIN_ACCESS_KEY first.');
          return false;
        }
        if (!silent) showError('');
        loadDirectoryBtn.disabled = true;
        loadDirectoryBtn.textContent = 'Loading...';
        try {
          const resp = await fetch('/admin/license/api/overview', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-admin-key': key },
            body: JSON.stringify({}),
          });
          const data = await resp.json();
          if (!resp.ok || !data.success) {
            if (!silent) showError(data.message || 'Failed to load store directory.');
            return false;
          }
          try { sessionStorage.setItem(STORAGE_KEY, key); } catch (e) {}
          cachedStores = data.stores || [];
          cachedPayments = data.recentPayments || [];
          document.getElementById('kpiTotal').textContent = String(data.stats.totalStores);
          document.getElementById('kpiPaid').textContent = String(data.stats.paidStores);
          document.getElementById('kpiExpiring').textContent = String(data.stats.expiringOrGrace);
          document.getElementById('kpiLocked').textContent = String(data.stats.expiredStores);
          renderDirectory();
          renderPayments();
          const currentId = Number(pharmacyIdEl.value);
          const match = cachedStores.find(function (s) { return s.id === currentId; });
          if (match) setPreviewStore(match);
          return true;
        } catch (err) {
          if (!silent) showError('Network error while loading stores.');
          return false;
        } finally {
          loadDirectoryBtn.disabled = false;
          loadDirectoryBtn.textContent = 'Refresh Stores';
        }
      }

      async function verifySingleStore() {
        const key = (adminKeyEl.value || '').trim();
        const id = Number(pharmacyIdEl.value);
        if (!key) { showError('Enter ADMIN_ACCESS_KEY to verify Store ID.'); return; }
        if (!Number.isInteger(id) || id <= 0) { showError('Enter a valid positive numeric Store ID.'); return; }
        showError('');
        verifyStoreBtn.disabled = true;
        verifyStoreBtn.textContent = 'Checking...';
        try {
          const resp = await fetch('/admin/license/api/store/' + id, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-admin-key': key },
            body: JSON.stringify({}),
          });
          const data = await resp.json();
          if (!resp.ok || !data.success) {
            previewBox.classList.remove('verified');
            lockStoreBtn.classList.add('hidden');
            showError(data.message || ('Store ID #' + id + ' not found.'));
            return;
          }
          try { sessionStorage.setItem(STORAGE_KEY, key); } catch (e) {}
          setPreviewStore(data.store);
        } catch (err) {
          showError('Failed to verify Store ID.');
        } finally {
          verifyStoreBtn.disabled = false;
          verifyStoreBtn.textContent = 'Verify ID';
        }
      }

      function buildWhatsAppText(p) {
        return 'Namaste! Tamaro DavaSetu POS License (' + p.storeName + ' - Store ID #' + p.storeId + ') activate thai gayo che.\\n'
          + 'Plan: ' + p.planName + '\\n'
          + 'Valid Till: ' + p.validTill + '\\n'
          + (p.receiptNumber ? 'Receipt: ' + p.receiptNumber + '\\n' : '')
          + 'DavaSetu PC Settings ke Mobile App ma "Refresh License Status" par click kari do.';
      }

      function openSuccessModal(p) {
        lastPopupData = p;
        document.getElementById('mStore').textContent = p.storeName + ' (#' + p.storeId + ')';
        document.getElementById('mPlan').textContent = p.planName + ' (' + p.status + ')';
        document.getElementById('mValid').textContent = p.validTill;
        document.getElementById('mAmount').textContent = 'Rs. ' + Number(p.amount || 0).toLocaleString('en-IN') + (p.reference ? ' • ' + p.reference : '');
        document.getElementById('mReceipt').textContent = p.receiptNumber || 'Confirmed';
        waCopiedNote.classList.add('hidden');
        successModal.classList.remove('hidden');

        const colors = ['#10b981', '#14b8a6', '#f59e0b', '#3b82f6', '#ec4899'];
        confettiLayer.innerHTML = Array.from({ length: 18 }).map(function (_, i) {
          const left = 6 + ((i * 5.2) % 88);
          const delay = (i % 5) * 0.08;
          return '<span class="confetti-piece" style="left:' + left + '%;background:' + colors[i % colors.length] + ';animation-delay:' + delay + 's"></span>';
        }).join('');
      }

      toggleKeyBtn.addEventListener('click', function () {
        const isPwd = adminKeyEl.type === 'password';
        adminKeyEl.type = isPwd ? 'text' : 'password';
        toggleKeyBtn.textContent = isPwd ? 'Hide' : 'Show';
      });

      planGridEl.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-plan]');
        if (!btn) return;
        selectPlan(btn.getAttribute('data-plan'), true);
      });

      storeDirList.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-pick-id]');
        if (!btn) return;
        const id = Number(btn.getAttribute('data-pick-id'));
        pharmacyIdEl.value = String(id);
        const found = cachedStores.find(function (s) { return s.id === id; });
        if (found) setPreviewStore(found);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });

      statusFilterGroup.addEventListener('click', function (e) {
        const pill = e.target.closest('[data-status-filter]');
        if (!pill) return;
        selectedStatusFilter = pill.getAttribute('data-status-filter') || 'ALL';
        statusFilterGroup.querySelectorAll('.filter-pill').forEach(function (el) {
          el.classList.toggle('active', el === pill);
        });
        renderDirectory();
      });

      storeSearchEl.addEventListener('input', renderDirectory);
      loadDirectoryBtn.addEventListener('click', function () { loadOverview(false); });
      verifyStoreBtn.addEventListener('click', verifySingleStore);

      tabStoresBtn.addEventListener('click', function () {
        tabStoresBtn.classList.add('active');
        tabPaymentsBtn.classList.remove('active');
        storesPane.classList.remove('hidden');
        paymentsPane.classList.add('hidden');
      });
      tabPaymentsBtn.addEventListener('click', function () {
        tabPaymentsBtn.classList.add('active');
        tabStoresBtn.classList.remove('active');
        paymentsPane.classList.remove('hidden');
        storesPane.classList.add('hidden');
      });

      extendGraceBtn.addEventListener('click', async function () {
        const key = (adminKeyEl.value || '').trim();
        const id = Number(pharmacyIdEl.value);
        if (!key || !id) return;
        if (!window.confirm('Extend Store ID #' + id + ' free access by +7 days (plus 7-day grace)?')) return;
        showError('');
        try {
          const resp = await fetch('/admin/license/api/extend-grace', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-admin-key': key },
            body: JSON.stringify({ pharmacyId: id, days: 7 }),
          });
          const data = await resp.json();
          if (!resp.ok || !data.success) {
            showError(data.message || 'Failed to extend trial.');
            return;
          }
          setPreviewStore(data.store);
          loadOverview(true);
        } catch (err) {
          showError('Network error while extending trial.');
        }
      });

      lockStoreBtn.addEventListener('click', async function () {
        const key = (adminKeyEl.value || '').trim();
        const id = Number(pharmacyIdEl.value);
        if (!key || !id) return;
        if (!window.confirm('Put Store ID #' + id + ' into Read-Only (EXPIRED) mode immediately?')) return;
        showError('');
        try {
          const resp = await fetch('/admin/license/api/lock', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-admin-key': key },
            body: JSON.stringify({ pharmacyId: id }),
          });
          const data = await resp.json();
          if (!resp.ok || !data.success) {
            showError(data.message || 'Failed to lock store.');
            return;
          }
          setPreviewStore(data.store);
          loadOverview(true);
        } catch (err) {
          showError('Network error while locking store.');
        }
      });

      licenseForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        if (!BOOT.adminConfigured) return;
        const key = (adminKeyEl.value || '').trim();
        const pharmacyId = Number(pharmacyIdEl.value);
        if (!key) { showError('Please enter ADMIN_ACCESS_KEY.'); return; }
        if (!Number.isInteger(pharmacyId) || pharmacyId <= 0) { showError('Please enter a valid positive Store ID.'); return; }

        showError('');
        submitBtn.disabled = true;
        submitBtn.textContent = 'Activating License...';
        try {
          const resp = await fetch('/admin/license/api/activate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-admin-key': key },
            body: JSON.stringify({
              pharmacyId: pharmacyId,
              plan: selectedPlan,
              durationMonths: durationEl.value.trim() || undefined,
              amountPaid: amountEl.value.trim() || undefined,
              paymentReference: refEl.value.trim() || undefined,
              referredBy: referredByEl.value.trim() || undefined,
            }),
          });
          const data = await resp.json();
          if (!resp.ok || !data.success) {
            showError(data.message || 'Activation failed.');
            return;
          }
          try { sessionStorage.setItem(STORAGE_KEY, key); } catch (err) {}
          activeStorePhone = data.popup.phone || activeStorePhone;
          openSuccessModal(data.popup);
          if (data.store) setPreviewStore(data.store);
          loadOverview(true);
        } catch (err) {
          showError('Network error while activating license. Please retry.');
        } finally {
          submitBtn.disabled = false;
          submitBtn.innerHTML = 'Activate Store License Now &rarr;';
        }
      });

      copyWaBtn.addEventListener('click', function () {
        if (!lastPopupData) return;
        const txt = buildWhatsAppText(lastPopupData);
        if (navigator.clipboard) navigator.clipboard.writeText(txt).catch(function () {});
        waCopiedNote.classList.remove('hidden');
      });

      openWaBtn.addEventListener('click', function () {
        if (!lastPopupData) return;
        const txt = encodeURIComponent(buildWhatsAppText(lastPopupData));
        const digits = (lastPopupData.phone || activeStorePhone || '').replace(/\\D/g, '');
        const waNum = digits.length === 10 ? ('91' + digits) : digits;
        const url = waNum ? ('https://wa.me/' + waNum + '?text=' + txt) : ('https://wa.me/?text=' + txt);
        window.open(url, '_blank', 'noopener,noreferrer');
      });

      closeModalBtn.addEventListener('click', function () {
        successModal.classList.add('hidden');
      });
      successModal.addEventListener('click', function (e) {
        if (e.target === successModal) successModal.classList.add('hidden');
      });

      // Boot
      selectPlan(selectedPlan, false);
      try {
        const saved = sessionStorage.getItem(STORAGE_KEY);
        if (saved) {
          adminKeyEl.value = saved;
          loadOverview(true);
        }
      } catch (e) {}
      if (BOOT.initialPopup) {
        openSuccessModal(BOOT.initialPopup);
      }
    })();
  </script>
</body>
</html>`;
}

function setPortalHeaders(res: Response, nonce: string) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'`
  );
}

router.get('/admin/license', (_req: Request, res: Response) => {
  const adminConfigured = Boolean(env.ADMIN_ACCESS_KEY?.trim());
  const nonce = crypto.randomBytes(16).toString('base64');
  setPortalHeaders(res, nonce);
  res.send(renderPortalPage({ nonce, adminConfigured }));
});

router.post('/admin/license/api/overview', strictAuthLimiter, async (req: Request, res: Response) => {
  if (!verifyAdminRequest(req, res)) return;
  try {
    const [overview, recentPayments] = await Promise.all([
      PharmacyService.getAdminStoresOverview(),
      PharmacyService.getRecentSubscriptionPayments(15),
    ]);
    res.json({
      success: true,
      stats: overview.stats,
      stores: overview.stores,
      recentPayments,
    });
  } catch (err) {
    console.error('Admin overview error:', err);
    res.status(500).json({ success: false, message: 'Failed to load store overview.' });
  }
});

router.post('/admin/license/api/store/:id', strictAuthLimiter, async (req: Request, res: Response) => {
  if (!verifyAdminRequest(req, res)) return;
  const pharmacyId = Number(req.params.id);
  if (!Number.isInteger(pharmacyId) || pharmacyId <= 0) {
    res.status(400).json({ success: false, message: 'Invalid Store ID.' });
    return;
  }
  const pharmacy = await PharmacyService.getPharmacyById(pharmacyId);
  if (!pharmacy) {
    res.status(404).json({ success: false, message: `Store ID #${pharmacyId} not found.` });
    return;
  }
  const summary = PharmacyService.computeSubscriptionSummary(pharmacy);
  res.json({
    success: true,
    store: formatAdminStorePayload(pharmacy, summary),
  });
});

router.post('/admin/license/api/activate', strictAuthLimiter, async (req: Request, res: Response) => {
  if (!verifyAdminRequest(req, res)) return;

  const pharmacyId = Number(req.body?.pharmacyId);
  const planRaw = typeof req.body?.plan === 'string' ? req.body.plan.trim().toUpperCase() : 'YEARLY';
  const durationRaw = req.body?.durationMonths !== undefined ? String(req.body.durationMonths).trim() : '';
  const amountRaw = req.body?.amountPaid !== undefined ? String(req.body.amountPaid).trim() : '';
  const paymentReference = typeof req.body?.paymentReference === 'string' ? req.body.paymentReference.trim() : '';
  const referredBy = typeof req.body?.referredBy === 'string' ? req.body.referredBy.trim() : '';

  if (!Number.isInteger(pharmacyId) || pharmacyId <= 0) {
    res.status(400).json({ success: false, message: 'Please enter a valid positive numeric Store ID.' });
    return;
  }
  if (!(planRaw in PLAN_AMOUNTS_INR)) {
    res.status(400).json({ success: false, message: 'Invalid subscription plan selected.' });
    return;
  }

  const parsedDuration = durationRaw ? Number(durationRaw) : undefined;
  if (parsedDuration !== undefined && (!Number.isInteger(parsedDuration) || parsedDuration <= 0)) {
    res.status(400).json({ success: false, message: 'Duration months must be a positive whole number.' });
    return;
  }

  const parsedAmount = amountRaw ? Number(amountRaw) : undefined;
  if (parsedAmount !== undefined && (!Number.isFinite(parsedAmount) || parsedAmount < 0)) {
    res.status(400).json({ success: false, message: 'Amount paid must be a valid non-negative number.' });
    return;
  }

  const noteParts = ['Activated via /admin/license'];
  if (paymentReference) noteParts.push(`Ref: ${paymentReference}`);
  if (referredBy) noteParts.push(`Partner: ${referredBy}`);

  try {
    const result = await PharmacyService.activatePlanForStore(pharmacyId, {
      planType: planRaw,
      durationMonths: parsedDuration,
      amount: parsedAmount,
      paymentMethod: 'ADMIN_PORTAL',
      transactionId: paymentReference || undefined,
      agentNote: noteParts.join(' | '),
    });

    if (!result) {
      res.status(404).json({ success: false, message: `Store ID #${pharmacyId} not found.` });
      return;
    }

    const { pharmacy, payment, summary } = result;
    const validTill = formatValidTill(summary.subscriptionEndDate, summary.planType);
    const effectiveAmount = parsedAmount ?? PLAN_AMOUNTS_INR[planRaw] ?? 0;

    res.json({
      success: true,
      popup: {
        storeId: pharmacy.id,
        storeName: pharmacy.name,
        phone: pharmacy.phone || '',
        planType: summary.planType,
        planName: summary.planName,
        status: summary.status,
        validTill,
        amount: effectiveAmount,
        reference: paymentReference || 'ADMIN_PORTAL',
        receiptNumber: payment?.receipt_number || `DS-${pharmacy.id}-${Date.now().toString().slice(-4)}`,
      } satisfies ActivationPopupData,
      store: formatAdminStorePayload(pharmacy, summary),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to activate license.';
    res.status(400).json({ success: false, message });
  }
});

router.post('/admin/license/api/lock', strictAuthLimiter, async (req: Request, res: Response) => {
  if (!verifyAdminRequest(req, res)) return;
  const pharmacyId = Number(req.body?.pharmacyId);
  if (!Number.isInteger(pharmacyId) || pharmacyId <= 0) {
    res.status(400).json({ success: false, message: 'Invalid Store ID.' });
    return;
  }
  const result = await PharmacyService.lockStoreLicense(pharmacyId);
  if (!result) {
    res.status(404).json({ success: false, message: `Store ID #${pharmacyId} not found.` });
    return;
  }
  const { pharmacy, summary } = result;
  res.json({
    success: true,
    store: formatAdminStorePayload(pharmacy, summary),
  });
});

router.post('/admin/license/api/extend-grace', strictAuthLimiter, async (req: Request, res: Response) => {
  if (!verifyAdminRequest(req, res)) return;
  const pharmacyId = Number(req.body?.pharmacyId);
  const days = req.body?.days !== undefined ? Number(req.body.days) : 7;
  if (!Number.isInteger(pharmacyId) || pharmacyId <= 0) {
    res.status(400).json({ success: false, message: 'Invalid Store ID.' });
    return;
  }
  const result = await PharmacyService.extendTrialDaysForStore(pharmacyId, Number.isFinite(days) ? days : 7);
  if (!result) {
    res.status(404).json({ success: false, message: `Store ID #${pharmacyId} not found.` });
    return;
  }
  const { pharmacy, summary } = result;
  res.json({
    success: true,
    store: formatAdminStorePayload(pharmacy, summary),
  });
});

// Fallback standard form submission route (also opens the animated success popup!)
router.post('/admin/license', strictAuthLimiter, async (req: Request, res: Response) => {
  const configuredKey = env.ADMIN_ACCESS_KEY?.trim() || '';
  const adminConfigured = Boolean(configuredKey);
  const nonce = crypto.randomBytes(16).toString('base64');

  const providedKey = typeof req.body?.adminKey === 'string' ? req.body.adminKey.trim() : '';
  const pharmacyIdRaw = typeof req.body?.pharmacyId === 'string' ? req.body.pharmacyId.trim() : '';
  const planRaw = typeof req.body?.plan === 'string' ? req.body.plan.trim().toUpperCase() : 'YEARLY';
  const durationRaw = typeof req.body?.durationMonths === 'string' ? req.body.durationMonths.trim() : '';
  const amountRaw = typeof req.body?.amountPaid === 'string' ? req.body.amountPaid.trim() : '';
  const paymentReference = typeof req.body?.paymentReference === 'string' ? req.body.paymentReference.trim() : '';
  const referredBy = typeof req.body?.referredBy === 'string' ? req.body.referredBy.trim() : '';

  const renderError = (statusCode: number, message: string) => {
    res.status(statusCode);
    setPortalHeaders(res, nonce);
    res.send(
      renderPortalPage({
        nonce,
        adminConfigured,
        pharmacyId: pharmacyIdRaw,
        plan: planRaw,
        durationMonths: durationRaw,
        amountPaid: amountRaw,
        paymentReference,
        referredBy,
        bannerHtml: `<div class="alert error">${escapeHtml(message)}</div>`,
      })
    );
  };

  if (!adminConfigured) {
    renderError(503, 'Server ADMIN_ACCESS_KEY is not configured.');
    return;
  }

  if (!providedKey || !timingSafeKeyMatch(providedKey, configuredKey)) {
    renderError(401, 'Invalid Admin Access Key.');
    return;
  }

  const pharmacyId = Number(pharmacyIdRaw);
  if (!Number.isInteger(pharmacyId) || pharmacyId <= 0) {
    renderError(400, 'Please enter a valid positive numeric Store ID.');
    return;
  }

  if (!(planRaw in PLAN_AMOUNTS_INR)) {
    renderError(400, 'Invalid subscription plan selected.');
    return;
  }

  const parsedDuration = durationRaw ? Number(durationRaw) : undefined;
  if (parsedDuration !== undefined && (!Number.isInteger(parsedDuration) || parsedDuration <= 0)) {
    renderError(400, 'Duration months must be a positive whole number.');
    return;
  }

  const parsedAmount = amountRaw ? Number(amountRaw) : undefined;
  if (parsedAmount !== undefined && (!Number.isFinite(parsedAmount) || parsedAmount < 0)) {
    renderError(400, 'Amount paid must be a valid non-negative number.');
    return;
  }

  const noteParts = ['Activated via /admin/license'];
  if (paymentReference) noteParts.push(`Ref: ${paymentReference}`);
  if (referredBy) noteParts.push(`Partner: ${referredBy}`);

  try {
    const result = await PharmacyService.activatePlanForStore(pharmacyId, {
      planType: planRaw,
      durationMonths: parsedDuration,
      amount: parsedAmount,
      paymentMethod: 'ADMIN_PORTAL',
      transactionId: paymentReference || undefined,
      agentNote: noteParts.join(' | '),
    });

    if (!result) {
      renderError(404, `Store ID #${pharmacyId} not found.`);
      return;
    }

    const { pharmacy, payment, summary } = result;
    const validTill = formatValidTill(summary.subscriptionEndDate, summary.planType);
    const effectiveAmount = parsedAmount ?? PLAN_AMOUNTS_INR[planRaw] ?? 0;

    setPortalHeaders(res, nonce);
    res.send(
      renderPortalPage({
        nonce,
        adminConfigured,
        plan: planRaw,
        initialPopup: {
          storeId: pharmacy.id,
          storeName: pharmacy.name,
          phone: pharmacy.phone || '',
          planType: summary.planType,
          planName: summary.planName,
          status: summary.status,
          validTill,
          amount: effectiveAmount,
          reference: paymentReference || 'ADMIN_PORTAL',
          receiptNumber: payment?.receipt_number || `DS-${pharmacy.id}`,
        },
      })
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to activate license.';
    renderError(400, message);
  }
});

export default router;
