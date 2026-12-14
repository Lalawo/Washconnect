import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Balance-change gateways (SePay, Casso) push one notification per bank
 * transaction. This module only authenticates and normalises them; matching
 * money to visits lives in kioskPayments.ts.
 */
export type BankProvider = "sepay" | "casso";

export type IncomingBankTransfer = {
  providerTransactionId: string;
  amount: number;
  content: string;
  accountNumber: string | null;
  transferredAt: Date | null;
  direction: "in" | "out";
  raw: Record<string, unknown>;
};

export type WebhookSecrets = {
  sepayApiKey?: string;
  sepayHmacSecret?: string;
  cassoSecret?: string;
};

export function webhookSecretsFromEnv(env: NodeJS.ProcessEnv = process.env): WebhookSecrets {
  return {
    sepayApiKey: env.SEPAY_WEBHOOK_API_KEY?.trim() || undefined,
    sepayHmacSecret: env.SEPAY_WEBHOOK_HMAC_SECRET?.trim() || undefined,
    cassoSecret: env.CASSO_WEBHOOK_SECRET?.trim() || undefined,
  };
}

export function isBankProvider(value: string): value is BankProvider {
  return value === "sepay" || value === "casso";
}

export function providerConfigured(provider: BankProvider, secrets: WebhookSecrets): boolean {
  return provider === "sepay"
    ? Boolean(secrets.sepayApiKey || secrets.sepayHmacSecret)
    : Boolean(secrets.cassoSecret);
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function header(headers: Record<string, string | string[] | undefined>, name: string): string | undefined {
  const value = headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

const MAX_SIGNATURE_AGE_MS = 15 * 60 * 1000;

/** Casso Webhook V2: sort keys recursively, sign `${t}.${JSON}` with HMAC-SHA512. */
export function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value === null || typeof value !== "object") return value;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    sorted[key] = sortKeysDeep((value as Record<string, unknown>)[key]);
  }
  return sorted;
}

export function cassoSignature(secret: string, timestamp: string, body: unknown): string {
  return createHmac("sha512", secret).update(`${timestamp}.${JSON.stringify(sortKeysDeep(body))}`).digest("hex");
}

export function sepaySignature(secret: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

export function verifyWebhook(
  provider: BankProvider,
  input: {
    headers: Record<string, string | string[] | undefined>;
    body: unknown;
    rawBody?: string;
    now?: number;
  },
  secrets: WebhookSecrets,
  options: { checkTimestamp?: boolean } = {},
): boolean {
  const now = input.now ?? Date.now();
  const checkTimestamp = options.checkTimestamp ?? true;
  if (provider === "sepay") {
    if (secrets.sepayHmacSecret) {
      const signature = header(input.headers, "x-sepay-signature");
      const timestamp = header(input.headers, "x-sepay-timestamp");
      if (signature && timestamp && input.rawBody !== undefined) {
        if (checkTimestamp && Math.abs(now - Number(timestamp) * 1000) > MAX_SIGNATURE_AGE_MS) return false;
        const expected = `sha256=${sepaySignature(secrets.sepayHmacSecret, timestamp, input.rawBody)}`;
        if (safeEqual(signature, expected)) return true;
      }
    }
    if (secrets.sepayApiKey) {
      const authorization = header(input.headers, "authorization")?.trim();
      const match = authorization && /^Apikey\s+(.+)$/i.exec(authorization);
      if (match && safeEqual(match[1]!.trim(), secrets.sepayApiKey)) return true;
    }
    return false;
  }
  if (!secrets.cassoSecret) return false;
  const signatureHeader = header(input.headers, "x-casso-signature");
  const match = signatureHeader && /t=(\d+),v1=([a-f0-9]+)/.exec(signatureHeader);
  if (!match) return false;
  const [, timestamp, signature] = match;
  if (checkTimestamp && Math.abs(now - Number(timestamp)) > MAX_SIGNATURE_AGE_MS) return false;
  return safeEqual(signature!, cassoSignature(secrets.cassoSecret, timestamp!, input.body));
}

/** Both gateways send Vietnam local time "YYYY-MM-DD HH:mm:ss". */
function parseVietnamTime(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const date = new Date(`${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}+07:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
}

/** Returns the transfers in a notification, or null when the payload is not understood. */
export function parseWebhook(provider: BankProvider, body: unknown): IncomingBankTransfer[] | null {
  const root = asRecord(body);
  if (!root) return null;
  if (provider === "sepay") {
    const id = text(root.id);
    const amount = Number(root.transferAmount);
    if (!id || !Number.isFinite(amount)) return null;
    return [{
      providerTransactionId: id,
      amount: Math.abs(amount),
      content: [text(root.content), text(root.description)].filter(Boolean).join(" | "),
      accountNumber: text(root.accountNumber) || null,
      transferredAt: parseVietnamTime(root.transactionDate),
      direction: root.transferType === "out" ? "out" : "in",
      raw: root,
    }];
  }
  if (Number(root.error ?? 0) !== 0) return [];
  const items = Array.isArray(root.data) ? root.data : [root.data];
  const transfers: IncomingBankTransfer[] = [];
  for (const item of items) {
    const record = asRecord(item);
    if (!record) return null;
    const id = text(record.id);
    const amount = Number(record.amount);
    if (!id || !Number.isFinite(amount)) return null;
    transfers.push({
      providerTransactionId: id,
      amount: Math.abs(amount),
      content: text(record.description),
      accountNumber: text(record.accountNumber) || null,
      transferredAt: parseVietnamTime(record.transactionDateTime),
      direction: amount < 0 ? "out" : "in",
      raw: record,
    });
  }
  return transfers;
}

/**
 * Finds the visit code (`WC<visitId>`) in a bank memo. Banks often upper-case,
 * strip punctuation or glue words together, so match loosely but require the
 * code not to be part of a longer number.
 */
export function visitIdFromTransferContent(content: string): number | null {
  const matches = [...content.toUpperCase().matchAll(/(?:^|[^A-Z0-9])WC\s?(\d{1,10})(?!\d)/g)];
  const glued = matches.length ? matches : [...content.toUpperCase().matchAll(/WC(\d{1,10})(?!\d)/g)];
  const ids = [...new Set(glued.map((match) => Number(match[1])))].filter((id) => Number.isSafeInteger(id) && id > 0);
  return ids.length === 1 ? ids[0]! : null;
}
