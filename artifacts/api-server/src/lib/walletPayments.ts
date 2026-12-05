export type WalletProvider = "momo" | "zalopay" | "vnpay";

export type WalletPaymentRequest = {
  orderId: string;
  amount: number;
  description: string;
  expiresAt: Date;
  callbackBaseUrl: string;
  clientIp: string;
};

export type WalletPaymentResponse = {
  qrString: string | null;
  deeplink: string | null;
  providerRef: string | null;
  raw: Record<string, unknown>;
};

export class WalletProviderError extends Error {}

export function enabledWalletMethods(_env: NodeJS.ProcessEnv = process.env): WalletProvider[] {
  return [];
}

export async function createWalletPayment(
  provider: WalletProvider,
  _request: WalletPaymentRequest,
): Promise<WalletPaymentResponse> {
  throw new WalletProviderError(`${provider} is not configured`);
}
