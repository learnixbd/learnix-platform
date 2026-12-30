import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';

const router = Router();

export const PAYMENT_WEBHOOK_META_KEY = 'payment_webhook_config_v1';

export interface PaymentWebhookConfig {
  secret: string;
  strictTrxVerification: boolean;
  requireHmacSignature: boolean;
  updatedAt: string;
}

function deriveDefaultWebhookSecret(): string {
  const envSecret = (process.env.PAYMENT_WEBHOOK_SECRET || '').trim();
  if (envSecret.length >= 24) {
    return envSecret;
  }
  const derived = crypto
    .createHmac('sha256', env.videoSigningSecret)
    .update('learnix-mobile-payment-webhook-secret-v1')
    .digest('hex')
    .slice(0, 48);
  return `lx_pay_${derived}`;
}

export function generateRandomWebhookSecret(): string {
  return `lx_pay_${crypto.randomBytes(24).toString('hex')}`;
}

let cachedWebhookCfg: { value: PaymentWebhookConfig; expiresAt: number } | null = null;

export function invalidatePaymentWebhookConfigCache(): void {
  cachedWebhookCfg = null;
}

export async function getPaymentWebhookConfig(): Promise<PaymentWebhookConfig> {
  const now = Date.now();
  if (cachedWebhookCfg && cachedWebhookCfg.expiresAt > now) {
    return cachedWebhookCfg.value;
  }

  const fallback: PaymentWebhookConfig = {
    secret: deriveDefaultWebhookSecret(),
    strictTrxVerification: true,
    requireHmacSignature: false,
    updatedAt: new Date().toISOString(),
  };

  try {
    const row = await prisma.systemMeta.findUnique({
      where: { key: PAYMENT_WEBHOOK_META_KEY },
    });
    if (row?.value) {
      const parsed = JSON.parse(row.value) as Partial<PaymentWebhookConfig>;
      const merged: PaymentWebhookConfig = {
        secret:
          typeof parsed.secret === 'string' && parsed.secret.trim().length >= 24
            ? parsed.secret.trim()
            : fallback.secret,
        strictTrxVerification:
          typeof parsed.strictTrxVerification === 'boolean'
            ? parsed.strictTrxVerification
            : true,
        requireHmacSignature:
          typeof parsed.requireHmacSignature === 'boolean'
            ? parsed.requireHmacSignature
            : false,
        updatedAt: parsed.updatedAt || row.updatedAt.toISOString(),
      };
      cachedWebhookCfg = { value: merged, expiresAt: now + 10_000 };
      return merged;
    }
  } catch {
    // fallback if DB row not created yet
  }

  cachedWebhookCfg = { value: fallback, expiresAt: now + 10_000 };
  return fallback;
}

export async function savePaymentWebhookConfig(
  patch: Partial<Pick<PaymentWebhookConfig, 'secret' | 'strictTrxVerification' | 'requireHmacSignature'>>
): Promise<PaymentWebhookConfig> {
  const current = await getPaymentWebhookConfig();
  const next: PaymentWebhookConfig = {
    secret:
      typeof patch.secret === 'string' && patch.secret.trim().length >= 24
        ? patch.secret.trim()
        : current.secret,
    strictTrxVerification:
      typeof patch.strictTrxVerification === 'boolean'
        ? patch.strictTrxVerification
        : current.strictTrxVerification,
    requireHmacSignature:
      typeof patch.requireHmacSignature === 'boolean'
        ? patch.requireHmacSignature
        : current.requireHmacSignature,
    updatedAt: new Date().toISOString(),
  };

  await prisma.systemMeta.upsert({
    where: { key: PAYMENT_WEBHOOK_META_KEY },
    update: { value: JSON.stringify(next) },
    create: { key: PAYMENT_WEBHOOK_META_KEY, value: JSON.stringify(next) },
  });

  cachedWebhookCfg = { value: next, expiresAt: Date.now() + 10_000 };
  return next;
}

function timingSafeStringMatch(expected: string, candidate: string): boolean {
  if (!expected || !candidate) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(candidate, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function toAsciiDigits(raw: string): string {
  const bnDigits = '০১২৩৪৫৬৭৮৯';
  let s = raw;
  for (let i = 0; i < bnDigits.length; i++) {
    s = s.split(bnDigits[i]).join(String(i));
  }
  return s;
}

export function normalizeSenderPhone(raw: unknown): string | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const ascii = toAsciiDigits(String(raw).trim());
  if (!ascii) return null;

  // Preserve operator-masked numbers like 017****5678 or +88017****5678
  const maskedMatch = ascii.replace(/[\s()-]/g, '').match(/^(?:\+?88)?(01[3-9][0-9*X]{8})$/i);
  if (maskedMatch) {
    return maskedMatch[1].toUpperCase().replace(/X/g, '*');
  }

  const digits = ascii.replace(/\D+/g, '');
  if (/^01[3-9]\d{8}$/.test(digits)) {
    return digits;
  }
  if (/^8801[3-9]\d{8}$/.test(digits)) {
    return digits.slice(2);
  }
  if (digits.length >= 6 && digits.length <= 15) {
    return digits;
  }
  return null;
}

function normalizeGatewayName(raw: unknown, forcedGateway?: 'BKASH' | 'NAGAD'): 'BKASH' | 'NAGAD' | null {
  if (forcedGateway) return forcedGateway;
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (s.includes('bkash') || s.includes('বিকাশ') || s === '16247') return 'BKASH';
  if (s.includes('nagad') || s.includes('নগদ') || s === '16167') return 'NAGAD';
  return null;
}

function parseAmountTk(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw === 'string') {
    const cleaned = toAsciiDigits(raw)
      .replace(/[৳,$\s]/g, '')
      .replace(/^(tk|bdt)\.?/i, '')
      .trim();
    if (!cleaned) return null;
    const num = Number(cleaned);
    return Number.isFinite(num) && num > 0 ? num : null;
  }
  return null;
}

export interface ParsedIncomingPayment {
  gateway: 'BKASH' | 'NAGAD';
  trxId: string;
  senderNumber: string;
  receiverNumber: string | null;
  amountTk: number;
  amountCents: number;
  rawMessage: string | null;
  deviceLabel: string | null;
}

/**
 * Parses either structured JSON (`trxId`, `senderNumber`, `amount`, `gateway`)
 * OR raw bKash / Nagad SMS / push notification text (`rawSms` / `message`),
 * or a hybrid of both.
 */
export function parseIncomingPaymentPayload(
  payload: Record<string, unknown>,
  forcedGateway?: 'BKASH' | 'NAGAD'
): ParsedIncomingPayment {
  const rawSmsCandidate =
    payload.rawSms ?? payload.rawMessage ?? payload.sms ?? payload.message ?? payload.text ?? payload.body;
  const rawMessage =
    typeof rawSmsCandidate === 'string' && rawSmsCandidate.trim()
      ? rawSmsCandidate.trim().slice(0, 1000)
      : null;

  // 1. Resolve Gateway (BKASH | NAGAD)
  let gateway = normalizeGatewayName(
    payload.gateway ?? payload.provider ?? payload.method ?? payload.app ?? payload.title ?? payload.senderTitle,
    forcedGateway
  );
  if (!gateway && rawMessage) {
    const lowerSms = rawMessage.toLowerCase();
    if (lowerSms.includes('nagad') || lowerSms.includes('নগদ') || lowerSms.includes('txnid')) {
      gateway = 'NAGAD';
    } else if (lowerSms.includes('bkash') || lowerSms.includes('বিকাশ') || lowerSms.includes('trxid')) {
      gateway = 'BKASH';
    }
  }
  if (!gateway) {
    throw Object.assign(
      new Error('Invalid or missing gateway. Pass "gateway": "BKASH" or "NAGAD" (or call /bkash or /nagad).'),
      { status: 400, code: 'INVALID_GATEWAY' }
    );
  }

  // 2. Resolve Transaction ID (trxId)
  const rawTrxField =
    payload.trxId ??
    payload.transactionId ??
    payload.trx_id ??
    payload.transaction_id ??
    payload.txnId ??
    payload.txId;
  let trxId =
    typeof rawTrxField === 'string' || typeof rawTrxField === 'number'
      ? String(rawTrxField).trim().toUpperCase()
      : '';

  if (!trxId && rawMessage) {
    const smsTrxMatch = rawMessage.match(
      /(?:TrxID|TxnID|Trx\s*ID|Txn\s*ID|Transaction\s*ID|Trans\s*ID)\s*[:#-]?\s*([A-Z0-9]{6,28})/i
    );
    if (smsTrxMatch) {
      trxId = smsTrxMatch[1].trim().toUpperCase();
    }
  }

  if (!/^[A-Z0-9_-]{5,40}$/.test(trxId)) {
    throw Object.assign(
      new Error('Invalid or missing trxId (expected 5-40 alphanumeric characters).'),
      { status: 400, code: 'INVALID_TRX_ID' }
    );
  }

  // 3. Resolve Amount (in BDT)
  let amountTk = parseAmountTk(
    payload.amount ?? payload.amountTk ?? payload.amount_tk ?? payload.taka ?? payload.tk ?? payload.paidAmount
  );

  if ((amountTk === null || amountTk <= 0) && rawMessage) {
    const asciiSms = toAsciiDigits(rawMessage);
    const amtMatch =
      asciiSms.match(
        /(?:received|cash\s*in|send\s*money|amount\s*[:#-]?)\s*(?:tk\.?|bdt|৳)?\s*([0-9,]+(?:\.[0-9]{1,2})?)/i
      ) ||
      asciiSms.match(/(?:tk\.?|bdt|৳)\s*([0-9,]+(?:\.[0-9]{1,2})?)/i);
    if (amtMatch) {
      amountTk = parseAmountTk(amtMatch[1]);
    }
  }

  if (amountTk === null || amountTk <= 0 || amountTk > 500_000) {
    throw Object.assign(
      new Error('Invalid or missing amount (pass positive BDT amount, e.g. "amount": 499).'),
      { status: 400, code: 'INVALID_AMOUNT' }
    );
  }

  const amountCents = Math.round(amountTk * 100);

  // 4. Resolve Sender Number
  let senderNumber = normalizeSenderPhone(
    payload.senderNumber ??
      payload.sender ??
      payload.senderPhone ??
      payload.sender_number ??
      payload.from ??
      payload.payerPhone ??
      payload.phone ??
      payload.mobile
  );

  if (!senderNumber && rawMessage) {
    const asciiSms = toAsciiDigits(rawMessage);
    const senderMatch =
      asciiSms.match(/(?:from|sender\s*[:#-]?|account\s*[:#-]?)\s*(\+?8801[3-9][0-9*X]{8}|01[3-9][0-9*X]{8})/i) ||
      asciiSms.match(/\b(\+?8801[3-9][0-9*X]{8}|01[3-9][0-9*X]{8})\b/i);
    if (senderMatch) {
      senderNumber = normalizeSenderPhone(senderMatch[1]);
    }
  }

  if (!senderNumber) {
    throw Object.assign(
      new Error('Invalid or missing senderNumber (pass 11-digit BD number, e.g. "017XXXXXXXX").'),
      { status: 400, code: 'INVALID_SENDER_NUMBER' }
    );
  }

  const receiverNumber = normalizeSenderPhone(
    payload.receiverNumber ?? payload.receiver ?? payload.merchantNumber ?? payload.to
  );

  const rawDevice = payload.deviceLabel ?? payload.deviceId ?? payload.device ?? payload.phoneLabel;
  const deviceLabel =
    typeof rawDevice === 'string' && rawDevice.trim() ? rawDevice.trim().slice(0, 120) : null;

  return {
    gateway,
    trxId,
    senderNumber,
    receiverNumber,
    amountTk: Number((amountCents / 100).toFixed(2)),
    amountCents,
    rawMessage,
    deviceLabel,
  };
}

function extractPresentedSecret(req: Request): string {
  const h1 = String(req.headers['x-learnix-payment-secret'] || '').trim();
  if (h1) return h1;

  const h2 = String(req.headers['x-api-key'] || '').trim();
  if (h2) return h2;

  const auth = String(req.headers.authorization || '').trim();
  if (auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }

  if (req.body && typeof req.body === 'object') {
    const b = req.body as Record<string, unknown>;
    const bodySec = b.apiSecret ?? b.secret;
    if (typeof bodySec === 'string' && bodySec.trim()) {
      return bodySec.trim();
    }
  }

  return '';
}

function verifyOptionalOrRequiredHmac(
  req: Request,
  cfg: PaymentWebhookConfig,
  parsedSample?: ParsedIncomingPayment
): { ok: boolean; error?: string } {
  const sigHeader = String(req.headers['x-learnix-signature'] || '')
    .trim()
    .replace(/^sha256=/i, '')
    .toLowerCase();
  const tsHeader = String(req.headers['x-learnix-timestamp'] || '').trim();

  if (!sigHeader && !cfg.requireHmacSignature) {
    return { ok: true };
  }

  if (!sigHeader || !tsHeader) {
    return {
      ok: false,
      error: 'Missing X-Learnix-Signature or X-Learnix-Timestamp header required by server policy.',
    };
  }

  const tsNum = Number(tsHeader);
  if (!Number.isFinite(tsNum)) {
    return { ok: false, error: 'Invalid X-Learnix-Timestamp header.' };
  }
  const tsMs = tsNum < 1e12 ? tsNum * 1000 : tsNum;
  if (Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
    return { ok: false, error: 'Webhook timestamp expired (>5 minutes clock skew).' };
  }

  const rawBodyJson = JSON.stringify(req.body || {});
  const expectedBodyHmac = crypto
    .createHmac('sha256', cfg.secret)
    .update(`${tsHeader}.${rawBodyJson}`)
    .digest('hex')
    .toLowerCase();

  if (timingSafeStringMatch(expectedBodyHmac, sigHeader)) {
    return { ok: true };
  }

  if (parsedSample) {
    const canonicalFields = `${tsHeader}.${parsedSample.gateway}|${parsedSample.trxId}|${parsedSample.senderNumber}|${parsedSample.amountTk}`;
    const expectedFieldHmac = crypto
      .createHmac('sha256', cfg.secret)
      .update(canonicalFields)
      .digest('hex')
      .toLowerCase();
    if (timingSafeStringMatch(expectedFieldHmac, sigHeader)) {
      return { ok: true };
    }
  }

  return { ok: false, error: 'Invalid X-Learnix-Signature HMAC digest.' };
}

async function authenticateWebhookRequest(req: Request, res: Response): Promise<PaymentWebhookConfig | null> {
  const cfg = await getPaymentWebhookConfig();
  const presented = extractPresentedSecret(req);
  if (!timingSafeStringMatch(cfg.secret, presented)) {
    res.status(401).json({
      ok: false,
      code: 'UNAUTHORIZED_PAYMENT_WEBHOOK',
      error: 'Invalid or missing X-Learnix-Payment-Secret.',
    });
    return null;
  }
  return cfg;
}

export async function storeIncomingPaymentRecord(
  parsed: ParsedIncomingPayment,
  ipAddress: string | null
) {
  const existing = await prisma.mobilePaymentWebhook.findUnique({
    where: {
      gateway_trxId: {
        gateway: parsed.gateway,
        trxId: parsed.trxId,
      },
    },
  });

  if (existing) {
    return { record: existing, duplicate: true };
  }

  const created = await prisma.mobilePaymentWebhook.create({
    data: {
      gateway: parsed.gateway,
      trxId: parsed.trxId,
      senderNumber: parsed.senderNumber,
      receiverNumber: parsed.receiverNumber,
      amountCents: parsed.amountCents,
      amountTk: parsed.amountTk,
      rawMessage: parsed.rawMessage,
      deviceLabel: parsed.deviceLabel,
      ipAddress,
      status: 'UNCLAIMED',
    },
  });

  return { record: created, duplicate: false };
}

/**
 * GET /api/payment-webhook/ping
 * Health & authentication test endpoint for the bKash/Nagad companion Android app.
 */
router.get('/ping', async (req, res, next) => {
  try {
    const cfg = await authenticateWebhookRequest(req, res);
    if (!cfg) return;

    return res.json({
      ok: true,
      service: 'learnix-payment-webhook',
      strictTrxVerification: cfg.strictTrxVerification,
      requireHmacSignature: cfg.requireHmacSignature,
      serverTime: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

async function handleSingleIngest(
  req: Request,
  res: Response,
  forcedGateway?: 'BKASH' | 'NAGAD'
) {
  const cfg = await authenticateWebhookRequest(req, res);
  if (!cfg) return;

  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const parsed = parseIncomingPaymentPayload(body, forcedGateway);

  const hmacCheck = verifyOptionalOrRequiredHmac(req, cfg, parsed);
  if (!hmacCheck.ok) {
    return res.status(401).json({
      ok: false,
      code: 'INVALID_WEBHOOK_SIGNATURE',
      error: hmacCheck.error,
    });
  }

  const ip = (req.ip || req.socket?.remoteAddress || '').slice(0, 64) || null;
  const { record, duplicate } = await storeIncomingPaymentRecord(parsed, ip);

  return res.status(duplicate ? 200 : 201).json({
    ok: true,
    duplicate,
    message: duplicate
      ? `${record.gateway} transaction ${record.trxId} was already recorded.`
      : `${record.gateway} transaction ${record.trxId} (৳${record.amountTk}) recorded successfully.`,
    transaction: {
      id: record.id,
      gateway: record.gateway,
      trxId: record.trxId,
      senderNumber: record.senderNumber,
      amountTk: record.amountTk,
      status: record.status,
      receivedAt: record.receivedAt.toISOString(),
    },
  });
}

/**
 * POST /api/payment-webhook/ingest
 * Unified endpoint accepting bKash or Nagad payment data (`gateway`, `trxId`, `senderNumber`, `amount`, or `rawSms`).
 */
router.post('/ingest', async (req, res, next) => {
  try {
    await handleSingleIngest(req, res);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/payment-webhook/bkash
 * Dedicated bKash payment ingest endpoint (`trxId`, `senderNumber`, `amount`, or `rawSms`).
 */
router.post('/bkash', async (req, res, next) => {
  try {
    await handleSingleIngest(req, res, 'BKASH');
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/payment-webhook/nagad
 * Dedicated Nagad payment ingest endpoint (`trxId`, `senderNumber`, `amount`, or `rawSms`).
 */
router.post('/nagad', async (req, res, next) => {
  try {
    await handleSingleIngest(req, res, 'NAGAD');
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/payment-webhook/ingest-batch
 * Batch sync endpoint when the companion phone reconnects after temporary offline queueing.
 */
router.post('/ingest-batch', async (req, res, next) => {
  try {
    const cfg = await authenticateWebhookRequest(req, res);
    if (!cfg) return;

    const hmacCheck = verifyOptionalOrRequiredHmac(req, cfg);
    if (!hmacCheck.ok) {
      return res.status(401).json({
        ok: false,
        code: 'INVALID_WEBHOOK_SIGNATURE',
        error: hmacCheck.error,
      });
    }

    const rawList = Array.isArray(req.body?.transactions)
      ? req.body.transactions
      : Array.isArray(req.body)
        ? req.body
        : null;

    if (!rawList || rawList.length === 0 || rawList.length > 100) {
      return res.status(400).json({
        ok: false,
        error: 'Pass "transactions": [...] with 1 to 100 payment items.',
      });
    }

    const ip = (req.ip || req.socket?.remoteAddress || '').slice(0, 64) || null;
    let inserted = 0;
    let duplicates = 0;
    const errors: Array<{ index: number; error: string }> = [];

    for (let i = 0; i < rawList.length; i++) {
      try {
        const item =
          rawList[i] && typeof rawList[i] === 'object'
            ? (rawList[i] as Record<string, unknown>)
            : {};
        const parsed = parseIncomingPaymentPayload(item);
        const { duplicate } = await storeIncomingPaymentRecord(parsed, ip);
        if (duplicate) duplicates++;
        else inserted++;
      } catch (e) {
        errors.push({
          index: i,
          error: e instanceof Error ? e.message : 'Invalid transaction item',
        });
      }
    }

    return res.status(200).json({
      ok: true,
      inserted,
      duplicates,
      failed: errors.length,
      errors: errors.slice(0, 20),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
