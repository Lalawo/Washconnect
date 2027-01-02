import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Direct wallet payments (MoMo, ZaloPay, VNPay-QR) for kiosk visits.
 * Each provider is enabled only when its merchant credentials are set:
 *
 *   MOMO_PARTNER_CODE, MOMO_ACCESS_KEY, MOMO_SECRET_KEY, [MOMO_ENDPOINT]
 *   ZALOPAY_APP_ID, ZALOPAY_KEY1, ZALOPAY_KEY2, [ZALOPAY_ENDPOINT]
 *   VNPAY_TMN_CODE, VNPAY_HASH_SECRET, [VNPAY_PAYMENT_URL]
 *
 * Endpoints default to each provider's sandbox; set them to the production
 * URLs from the merchant contract when going live. A hosted deployment does not
 * offer a wallet that still points at the sandbox, because a test payment would
 * mark a wash as paid; a staging server opts in with PAYMENT_SANDBOX=true.
 */
export type WalletProvider = "momo" | "zalopay" | "vnpay";

export const WALLET_DEFAULT_ENDPOINTS: Record<WalletProvider, string> = {
  momo: "https://test-payment.momo.vn/v2/gateway/api/create",
  zalopay: "https://sb-openapi.zalopay.vn/v2/create",
  vnpay: "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html",
};

export type WalletPaymentRequest = {
  /** Our reference, e.g. `WC123-LX3K`; providers that need a special format derive theirs from it. */
  reference: string;
  amount: number;
  description: string;
  expiresAt: Date;
  callbackBaseUrl: string;
  clientIp: string;
  now?: Date;
};

export type WalletPaymentResponse = {
  providerOrderId: string;
  qrString: string | null;
  deeplink: string | null;
  providerRef: string | null;
  raw: Record<string, unknown>;
};

export type WalletCallback = {
  providerOrderId: string;
  providerTransactionId: string;
  amount: number;
  success: boolean;
  raw: Record<string, unknown>;
};

export class WalletProviderError extends Error {}

type Fetcher = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
let fetcher: Fetcher = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
/** Tests stub the outbound HTTP call. */
export function setWalletFetcherForTests(next: Fetcher | null) {
  fetcher = next ?? ((url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(30_000) }));
}

function env(name: string, source: NodeJS.ProcessEnv) {
  return source[name]?.trim() || undefined;
}

export function walletConfig(source: NodeJS.ProcessEnv = process.env) {
  return {
    momo: env("MOMO_PARTNER_CODE", source) && env("MOMO_ACCESS_KEY", source) && env("MOMO_SECRET_KEY", source)
      ? {
        partnerCode: env("MOMO_PARTNER_CODE", source)!,
        accessKey: env("MOMO_ACCESS_KEY", source)!,
        secretKey: env("MOMO_SECRET_KEY", source)!,
        endpoint: env("MOMO_ENDPOINT", source) ?? WALLET_DEFAULT_ENDPOINTS.momo,
      }
      : null,
    zalopay: env("ZALOPAY_APP_ID", source) && env("ZALOPAY_KEY1", source) && env("ZALOPAY_KEY2", source)
      ? {
        appId: env("ZALOPAY_APP_ID", source)!,
        key1: env("ZALOPAY_KEY1", source)!,
        key2: env("ZALOPAY_KEY2", source)!,
        endpoint: env("ZALOPAY_ENDPOINT", source) ?? WALLET_DEFAULT_ENDPOINTS.zalopay,
      }
      : null,
    vnpay: env("VNPAY_TMN_CODE", source) && env("VNPAY_HASH_SECRET", source)
      ? {
        tmnCode: env("VNPAY_TMN_CODE", source)!,
        hashSecret: env("VNPAY_HASH_SECRET", source)!,
        paymentUrl: env("VNPAY_PAYMENT_URL", source) ?? WALLET_DEFAULT_ENDPOINTS.vnpay,
      }
      : null,
  };
}

/** True when a wallet still points at the provider's test gateway: what customers pay there is not money. */
export function isSandboxWallet(provider: WalletProvider, source: NodeJS.ProcessEnv = process.env) {
  const config = walletConfig(source), endpoint = { momo: config.momo?.endpoint, zalopay: config.zalopay?.endpoint, vnpay: config.vnpay?.paymentUrl }[provider];
  return endpoint === WALLET_DEFAULT_ENDPOINTS[provider];
}

export function enabledWalletMethods(source: NodeJS.ProcessEnv = process.env): WalletProvider[] {
  const config = walletConfig(source);
  const testAllowed = source.NODE_ENV !== "production" || source.PAYMENT_SANDBOX === "true";
  return (["momo", "zalopay", "vnpay"] as const).filter((provider) => config[provider] !== null && (testAllowed || !isSandboxWallet(provider, source)));
}

const hmacHex = (algorithm: "sha256" | "sha512", key: string, data: string) =>
  createHmac(algorithm, key).update(data, "utf8").digest("hex");

function safeEqualHex(a: string, b: string) {
  const left = Buffer.from(a.toLowerCase());
  const right = Buffer.from(b.toLowerCase());
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Vietnam wall-clock parts (GMT+7), independent of the server's time zone. */
function vnParts(date: Date) {
  const shifted = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return {
    yy: pad(shifted.getUTCFullYear() % 100),
    yyyy: String(shifted.getUTCFullYear()),
    MM: pad(shifted.getUTCMonth() + 1),
    dd: pad(shifted.getUTCDate()),
    HH: pad(shifted.getUTCHours()),
    mm: pad(shifted.getUTCMinutes()),
    ss: pad(shifted.getUTCSeconds()),
  };
}

// ---------------------------------------------------------------------------
// MoMo (captureWallet, API v2)
// ---------------------------------------------------------------------------

const MOMO_CREATE_FIELDS = ["accessKey", "amount", "extraData", "ipnUrl", "orderId", "orderInfo", "partnerCode", "redirectUrl", "requestId", "requestType"];
const MOMO_IPN_FIELDS = ["accessKey", "amount", "extraData", "message", "orderId", "orderInfo", "orderType", "partnerCode", "payType", "requestId", "responseTime", "resultCode", "transId"];

export function momoSignature(secretKey: string, values: Record<string, unknown>, fields: string[]) {
  const raw = fields.map((field) => `${field}=${values[field] ?? ""}`).join("&");
  return hmacHex("sha256", secretKey, raw);
}

async function createMomo(config: NonNullable<ReturnType<typeof walletConfig>["momo"]>, request: WalletPaymentRequest): Promise<WalletPaymentResponse> {
  const orderId = request.reference;
  const values: Record<string, unknown> = {
    accessKey: config.accessKey,
    amount: Math.round(request.amount),
    extraData: "",
    ipnUrl: `${request.callbackBaseUrl}/api/payment-callbacks/momo`,
    orderId,
    orderInfo: request.description,
    partnerCode: config.partnerCode,
    redirectUrl: `${request.callbackBaseUrl}/`,
    requestId: orderId,
    requestType: "captureWallet",
  };
  const body = {
    partnerCode: config.partnerCode,
    requestId: orderId,
    amount: values.amount,
    orderId,
    orderInfo: request.description,
    redirectUrl: values.redirectUrl,
    ipnUrl: values.ipnUrl,
    requestType: "captureWallet",
    extraData: "",
    lang: "vi",
    signature: momoSignature(config.secretKey, values, MOMO_CREATE_FIELDS),
  };
  const response = await fetcher(config.endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok || Number(json.resultCode) !== 0) {
    throw new WalletProviderError(`MoMo từ chối tạo thanh toán: ${String(json.message ?? response.status)}`);
  }
  return {
    providerOrderId: orderId,
    qrString: (json.qrCodeUrl as string | undefined) ?? (json.payUrl as string | undefined) ?? null,
    deeplink: (json.deeplink as string | undefined) ?? null,
    providerRef: (json.payUrl as string | undefined) ?? null,
    raw: json,
  };
}

function momoCallback(config: NonNullable<ReturnType<typeof walletConfig>["momo"]>, body: Record<string, unknown>): WalletCallback | null {
  const signature = typeof body.signature === "string" ? body.signature : "";
  const expected = momoSignature(config.secretKey, { ...body, accessKey: config.accessKey }, MOMO_IPN_FIELDS);
  if (!signature || !safeEqualHex(signature, expected) || body.partnerCode !== config.partnerCode) return null;
  return {
    providerOrderId: String(body.orderId ?? ""),
    providerTransactionId: String(body.transId ?? ""),
    amount: Number(body.amount),
    success: Number(body.resultCode) === 0,
    raw: body,
  };
}

// ---------------------------------------------------------------------------
// ZaloPay (API v2 create order)
// ---------------------------------------------------------------------------

export function zalopayOrderMac(key1: string, values: { app_id: string; app_trans_id: string; app_user: string; amount: number; app_time: number; embed_data: string; item: string }) {
  return hmacHex("sha256", key1, [values.app_id, values.app_trans_id, values.app_user, values.amount, values.app_time, values.embed_data, values.item].join("|"));
}

async function createZalopay(config: NonNullable<ReturnType<typeof walletConfig>["zalopay"]>, request: WalletPaymentRequest): Promise<WalletPaymentResponse> {
  const now = request.now ?? new Date();
  const parts = vnParts(now);
  const appTransId = `${parts.yy}${parts.MM}${parts.dd}_${request.reference.replace(/[^A-Za-z0-9]/g, "")}`.slice(0, 40);
  const values = {
    app_id: config.appId,
    app_trans_id: appTransId,
    app_user: "kiosk",
    amount: Math.round(request.amount),
    app_time: now.getTime(),
    embed_data: "{}",
    item: "[]",
  };
  const expireSeconds = Math.max(300, Math.ceil((request.expiresAt.getTime() - now.getTime()) / 1000));
  const form = new URLSearchParams({
    ...Object.fromEntries(Object.entries(values).map(([key, value]) => [key, String(value)])),
    description: request.description,
    bank_code: "",
    callback_url: `${request.callbackBaseUrl}/api/payment-callbacks/zalopay`,
    expire_duration_seconds: String(expireSeconds),
    mac: zalopayOrderMac(config.key1, values),
  });
  const response = await fetcher(config.endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok || Number(json.return_code) !== 1) {
    throw new WalletProviderError(`ZaloPay từ chối tạo thanh toán: ${String(json.sub_return_message ?? json.return_message ?? response.status)}`);
  }
  return {
    providerOrderId: appTransId,
    qrString: (json.qr_code as string | undefined) ?? (json.order_url as string | undefined) ?? null,
    deeplink: (json.order_url as string | undefined) ?? null,
    providerRef: (json.zp_trans_token as string | undefined) ?? null,
    raw: json,
  };
}

function zalopayCallback(config: NonNullable<ReturnType<typeof walletConfig>["zalopay"]>, body: Record<string, unknown>): WalletCallback | null {
  const data = typeof body.data === "string" ? body.data : "";
  const mac = typeof body.mac === "string" ? body.mac : "";
  if (!data || !mac || !safeEqualHex(mac, hmacHex("sha256", config.key2, data))) return null;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(data) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (String(parsed.app_id) !== config.appId) return null;
  return {
    providerOrderId: String(parsed.app_trans_id ?? ""),
    providerTransactionId: String(parsed.zp_trans_id ?? ""),
    amount: Number(parsed.amount),
    // ZaloPay only calls back for successful payments.
    success: true,
    raw: parsed,
  };
}

// ---------------------------------------------------------------------------
// VNPay (payment URL 2.1.0; shown as a QR the customer opens on their phone)
// ---------------------------------------------------------------------------

/** VNPay signs `k=v&...` over sorted keys with values URL-encoded and spaces as '+'. */
export function vnpayQuery(params: Record<string, string>) {
  return Object.keys(params)
    .sort()
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key]!).replace(/%20/g, "+")}`)
    .join("&");
}

export function vnpaySignature(hashSecret: string, params: Record<string, string>) {
  return hmacHex("sha512", hashSecret, vnpayQuery(params));
}

function createVnpay(config: NonNullable<ReturnType<typeof walletConfig>["vnpay"]>, request: WalletPaymentRequest): WalletPaymentResponse {
  const now = request.now ?? new Date();
  const created = vnParts(now);
  const expires = vnParts(request.expiresAt);
  const txnRef = request.reference.replace(/[^A-Za-z0-9]/g, "").slice(0, 100);
  const params: Record<string, string> = {
    vnp_Version: "2.1.0",
    vnp_Command: "pay",
    vnp_TmnCode: config.tmnCode,
    vnp_Amount: String(Math.round(request.amount) * 100),
    vnp_CurrCode: "VND",
    vnp_TxnRef: txnRef,
    vnp_OrderInfo: request.description,
    vnp_OrderType: "other",
    vnp_Locale: "vn",
    vnp_ReturnUrl: `${request.callbackBaseUrl}/`,
    vnp_IpAddr: request.clientIp,
    vnp_CreateDate: `${created.yyyy}${created.MM}${created.dd}${created.HH}${created.mm}${created.ss}`,
    vnp_ExpireDate: `${expires.yyyy}${expires.MM}${expires.dd}${expires.HH}${expires.mm}${expires.ss}`,
  };
  const url = `${config.paymentUrl}?${vnpayQuery(params)}&vnp_SecureHash=${vnpaySignature(config.hashSecret, params)}`;
  return { providerOrderId: txnRef, qrString: url, deeplink: url, providerRef: null, raw: { ...params } };
}

function vnpayCallback(config: NonNullable<ReturnType<typeof walletConfig>["vnpay"]>, query: Record<string, unknown>): WalletCallback | null {
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(query)) {
    if (key.startsWith("vnp_") && key !== "vnp_SecureHash" && key !== "vnp_SecureHashType" && typeof value === "string") params[key] = value;
  }
  const hash = typeof query.vnp_SecureHash === "string" ? query.vnp_SecureHash : "";
  if (!hash || !safeEqualHex(hash, vnpaySignature(config.hashSecret, params))) return null;
  if (params.vnp_TmnCode !== config.tmnCode) return null;
  return {
    providerOrderId: params.vnp_TxnRef ?? "",
    providerTransactionId: params.vnp_TransactionNo ?? params.vnp_TxnRef ?? "",
    amount: Number(params.vnp_Amount) / 100,
    success: params.vnp_ResponseCode === "00" && params.vnp_TransactionStatus === "00",
    raw: { ...params },
  };
}

// ---------------------------------------------------------------------------

export async function createWalletPayment(provider: WalletProvider, request: WalletPaymentRequest): Promise<WalletPaymentResponse> {
  const config = walletConfig();
  if (provider === "momo" && config.momo) return createMomo(config.momo, request);
  if (provider === "zalopay" && config.zalopay) return createZalopay(config.zalopay, request);
  if (provider === "vnpay" && config.vnpay) return createVnpay(config.vnpay, request);
  throw new WalletProviderError(`${provider} chưa được cấu hình.`);
}

/** Verifies and normalises a provider callback; null means reject (bad signature). */
export function parseWalletCallback(provider: WalletProvider, payload: Record<string, unknown>, source: NodeJS.ProcessEnv = process.env): WalletCallback | null {
  const config = walletConfig(source);
  if (provider === "momo" && config.momo) return momoCallback(config.momo, payload);
  if (provider === "zalopay" && config.zalopay) return zalopayCallback(config.zalopay, payload);
  if (provider === "vnpay" && config.vnpay) return vnpayCallback(config.vnpay, payload);
  return null;
}

export function isWalletProvider(value: string): value is WalletProvider {
  return value === "momo" || value === "zalopay" || value === "vnpay";
}
