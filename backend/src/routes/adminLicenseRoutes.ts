import crypto from 'crypto';
import { Request, Response, Router } from 'express';
import { env } from '../config/env';
import { strictAuthLimiter } from '../middleware/auth';
import {
  PLAN_AMOUNTS_INR,
  PLAN_NAMES,
  PharmacyService,
} from '../services/pharmacyService';

const router = Router();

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

function renderPortalPage(options: {
  bannerHtml?: string;
  pharmacyId?: string;
  plan?: string;
  durationMonths?: string;
  amountPaid?: string;
  paymentReference?: string;
  adminConfigured: boolean;
}): string {
  const {
    bannerHtml = '',
    pharmacyId = '',
    plan = 'MOBILE_YEARLY',
    durationMonths = '',
    amountPaid = '',
    paymentReference = '',
    adminConfigured,
  } = options;

  const planOptions = Object.keys(PLAN_NAMES)
    .map((key) => {
      const selected = key === plan ? ' selected' : '';
      const price = PLAN_AMOUNTS_INR[key];
      const label = `${PLAN_NAMES[key]} (${key}) - Rs.${price ?? 0}`;
      return `<option value="${escapeHtml(key)}"${selected}>${escapeHtml(label)}</option>`;
    })
    .join('\n');

  const unconfiguredAlert = adminConfigured
    ? ''
    : `<div class="alert error">
        <strong>ADMIN_ACCESS_KEY is not configured on this server.</strong><br/>
        Set <code>ADMIN_ACCESS_KEY</code> in your Render Environment Variables and redeploy before activating licenses.
      </div>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>DavaSetu Admin | License Activation</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f1f5f9;
      color: #0f172a;
      line-height: 1.5;
      padding: 20px 14px 48px;
    }
    .wrap {
      max-width: 520px;
      margin: 0 auto;
    }
    .header {
      background: linear-gradient(135deg, #0d9488, #0f766e);
      color: #fff;
      border-radius: 16px;
      padding: 20px;
      margin-bottom: 16px;
      box-shadow: 0 8px 24px rgba(13, 148, 136, 0.22);
    }
    .badge {
      display: inline-block;
      background: rgba(255,255,255,0.18);
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.4px;
      text-transform: uppercase;
      margin-bottom: 8px;
    }
    h1 {
      margin: 0 0 4px;
      font-size: 20px;
    }
    .sub {
      margin: 0;
      font-size: 13px;
      opacity: 0.92;
    }
    .card {
      background: #fff;
      border-radius: 16px;
      padding: 20px;
      border: 1px solid #e2e8f0;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.05);
    }
    label {
      display: block;
      font-size: 13px;
      font-weight: 600;
      color: #334155;
      margin: 14px 0 6px;
    }
    label:first-of-type { margin-top: 0; }
    input, select {
      width: 100%;
      padding: 11px 12px;
      border: 1px solid #cbd5e1;
      border-radius: 10px;
      font-size: 15px;
      background: #f8fafc;
      color: #0f172a;
    }
    input:focus, select:focus {
      outline: none;
      border-color: #0d9488;
      background: #fff;
    }
    .hint {
      font-size: 12px;
      color: #64748b;
      margin-top: 4px;
    }
    .row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }
    button {
      width: 100%;
      margin-top: 20px;
      padding: 13px 16px;
      background: #0d9488;
      color: #fff;
      border: none;
      border-radius: 12px;
      font-size: 15px;
      font-weight: 700;
      cursor: pointer;
    }
    button:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
    .alert {
      border-radius: 12px;
      padding: 14px 16px;
      margin-bottom: 16px;
      font-size: 14px;
      border: 1px solid transparent;
    }
    .alert.success {
      background: #ecfdf5;
      border-color: #6ee7b7;
      color: #065f46;
    }
    .alert.error {
      background: #fef2f2;
      border-color: #fca5a5;
      color: #991b1b;
    }
    code {
      background: rgba(15, 23, 42, 0.08);
      padding: 2px 6px;
      border-radius: 6px;
      font-size: 12px;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="header">
      <div class="badge">DavaSetu Super Admin</div>
      <h1>Store License Activation</h1>
      <p class="sub">Activate a pharmacy subscription directly using its Store ID from mobile or desktop browser.</p>
    </div>

    ${unconfiguredAlert}
    ${bannerHtml}

    <div class="card">
      <form method="POST" action="/admin/license">
        <label for="adminKey">Admin Access Key</label>
        <input id="adminKey" name="adminKey" type="password" required autocomplete="current-password" placeholder="Enter ADMIN_ACCESS_KEY" />

        <label for="pharmacyId">Store ID (Numeric ID from Store Profile)</label>
        <input id="pharmacyId" name="pharmacyId" type="number" min="1" required value="${escapeHtml(pharmacyId)}" placeholder="e.g. 2" />
        <div class="hint">Ask customer to check Store Profile &rarr; Store ID #...</div>

        <label for="plan">Subscription Plan</label>
        <select id="plan" name="plan" required>
          ${planOptions}
        </select>

        <div class="row">
          <div>
            <label for="durationMonths">Months (Optional)</label>
            <input id="durationMonths" name="durationMonths" type="number" min="1" max="120" value="${escapeHtml(durationMonths)}" placeholder="Default for plan" />
          </div>
          <div>
            <label for="amountPaid">Amount INR (Optional)</label>
            <input id="amountPaid" name="amountPaid" type="number" min="0" step="0.01" value="${escapeHtml(amountPaid)}" placeholder="Default price" />
          </div>
        </div>

        <label for="paymentReference">UPI / Cash / Bank Reference (Optional)</label>
        <input id="paymentReference" name="paymentReference" type="text" maxlength="120" value="${escapeHtml(paymentReference)}" placeholder="e.g. UPI-43290188" />

        <button type="submit"${adminConfigured ? '' : ' disabled'}>Activate Store License</button>
      </form>
    </div>
  </div>
</body>
</html>`;
}

router.get('/admin/license', (_req: Request, res: Response) => {
  const adminConfigured = Boolean(env.ADMIN_ACCESS_KEY?.trim());
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(renderPortalPage({ adminConfigured }));
});

router.post('/admin/license', strictAuthLimiter, async (req: Request, res: Response) => {
  const configuredKey = env.ADMIN_ACCESS_KEY?.trim() || '';
  const adminConfigured = Boolean(configuredKey);

  const providedKey = typeof req.body?.adminKey === 'string' ? req.body.adminKey.trim() : '';
  const pharmacyIdRaw = typeof req.body?.pharmacyId === 'string' ? req.body.pharmacyId.trim() : '';
  const planRaw = typeof req.body?.plan === 'string' ? req.body.plan.trim().toUpperCase() : 'MOBILE_YEARLY';
  const durationRaw = typeof req.body?.durationMonths === 'string' ? req.body.durationMonths.trim() : '';
  const amountRaw = typeof req.body?.amountPaid === 'string' ? req.body.amountPaid.trim() : '';
  const paymentReference = typeof req.body?.paymentReference === 'string' ? req.body.paymentReference.trim() : '';

  const renderError = (statusCode: number, message: string) => {
    res.status(statusCode).setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(
      renderPortalPage({
        adminConfigured,
        pharmacyId: pharmacyIdRaw,
        plan: planRaw,
        durationMonths: durationRaw,
        amountPaid: amountRaw,
        paymentReference,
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

  try {
    const result = await PharmacyService.activatePlanForStore(pharmacyId, {
      planType: planRaw,
      durationMonths: parsedDuration,
      amount: parsedAmount,
      paymentMethod: 'ADMIN_PORTAL',
      transactionId: paymentReference || undefined,
      agentNote: paymentReference ? `Activated via /admin/license (${paymentReference})` : 'Activated via /admin/license',
    });

    if (!result) {
      renderError(404, `Store ID #${pharmacyId} not found.`);
      return;
    }

    const { pharmacy, summary } = result;
    const validTill = summary.subscriptionEndDate ? summary.subscriptionEndDate.split('T')[0] : 'Lifetime';
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(
      renderPortalPage({
        adminConfigured,
        plan: planRaw,
        bannerHtml: `<div class="alert success">
          <strong>License Activated Successfully!</strong><br/>
          Store: <strong>${escapeHtml(pharmacy.name)}</strong> (Store ID #${pharmacy.id})<br/>
          Plan: <strong>${escapeHtml(summary.planName)}</strong> (${escapeHtml(summary.status)})<br/>
          Valid Till: <strong>${escapeHtml(validTill)}</strong><br/>
          Ask customer to tap <em>License Details &rarr; Refresh License Status</em> in the mobile app.
        </div>`,
      })
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to activate license.';
    renderError(400, message);
  }
});

export default router;
