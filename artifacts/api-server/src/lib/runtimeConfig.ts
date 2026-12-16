import { logger } from "./logger";

/**
 * Startup checks for hosted (production-like) environments.
 *
 * The development portal bypass in access-control.ts grants unauthenticated
 * portal access whenever NODE_ENV === "development". That is intended for
 * local work only, so a hosted deployment must never start in that mode.
 */

function isHostedRuntime() {
  return Boolean(
    process.env.RAILWAY_ENVIRONMENT_NAME ||
      process.env.RAILWAY_PROJECT_ID ||
      process.env.RAILWAY_SERVICE_ID ||
      process.env.REPLIT_DEPLOYMENT ||
      process.env.K_SERVICE ||
      process.env.FLY_APP_NAME ||
      process.env.RENDER ||
      // Set by deploy/vibe/start.mjs for every release build (Vibe/Dokploy, Docker).
      process.env.WASHCONNECT_RELEASE_RUNTIME,
  );
}

export function validateRuntimeConfig() {
  const nodeEnv = process.env.NODE_ENV;
  const errors: string[] = [];
  const warnings: string[] = [];

  if (
    nodeEnv === "development" &&
    isHostedRuntime() &&
    process.env.ALLOW_DEVELOPMENT_MODE_ON_HOSTED !== "true"
  ) {
    errors.push(
      "NODE_ENV=development is not allowed on a hosted deployment: it enables the passwordless development portal. Set NODE_ENV=production.",
    );
  }

  const publishable = process.env.CLERK_PUBLISHABLE_KEY?.trim();
  if (publishable && !/^pk_(test|live)_/.test(publishable)) {
    errors.push("CLERK_PUBLISHABLE_KEY must start with pk_test_ or pk_live_ (it is sent to browsers; never put the sk_ secret key there).");
  }
  const proxyUrl = process.env.CLERK_PROXY_URL?.trim();
  if (proxyUrl && !/^https:\/\/[^/]+\/api\/__clerk\/?$/.test(proxyUrl)) {
    errors.push("CLERK_PROXY_URL must look like https://your-domain/api/__clerk (it is sent to browsers; never put a secret there). Remove it if you have no domain yet.");
  }

  if (nodeEnv === "production") {
    for (const name of ["DATABASE_URL", "CLERK_SECRET_KEY", "CLERK_PUBLISHABLE_KEY"]) {
      if (!process.env[name]?.trim()) errors.push(`${name} is required in production.`);
    }

    const secretKey = process.env.CLERK_SECRET_KEY?.trim() ?? "";
    const publishableKey = process.env.CLERK_PUBLISHABLE_KEY?.trim() ?? "";
    if (secretKey.startsWith("sk_test_") || publishableKey.startsWith("pk_test_")) {
      warnings.push(
        "Clerk development keys (sk_test_/pk_test_) are configured. Use a Clerk production instance for go-live.",
      );
    }
    if (!process.env.PLATFORM_ADMIN_EMAIL?.trim()) {
      warnings.push(
        "PLATFORM_ADMIN_EMAIL is not set; the first Super Admin cannot be claimed until it is configured.",
      );
    }
    // Wallet providers default to their sandbox endpoints; a merchant key without
    // the production endpoint would take test payments in a live deployment.
    for (const [provider, keyVar, endpointVar] of [
      ["MoMo", "MOMO_PARTNER_CODE", "MOMO_ENDPOINT"],
      ["ZaloPay", "ZALOPAY_APP_ID", "ZALOPAY_ENDPOINT"],
      ["VNPay", "VNPAY_TMN_CODE", "VNPAY_PAYMENT_URL"],
    ] as const) {
      if (process.env[keyVar]?.trim() && !process.env[endpointVar]?.trim()) {
        warnings.push(`${provider} credentials are set but ${endpointVar} is not: payments go to the ${provider} sandbox. Set ${endpointVar} to the production URL from the merchant contract.`);
      }
    }
    if (!process.env.PRIVATE_OBJECT_DIR?.trim()) {
      warnings.push("PRIVATE_OBJECT_DIR is not set; private document upload/download will fail.");
    }
    if (
      !process.env.GCS_SERVICE_ACCOUNT_JSON?.trim() &&
      !process.env.REPLIT_DEPLOYMENT &&
      !process.env.GOOGLE_APPLICATION_CREDENTIALS
    ) {
      warnings.push(
        "GCS_SERVICE_ACCOUNT_JSON is not set; object storage will rely on ambient Google credentials.",
      );
    }
  } else if (nodeEnv !== "development") {
    warnings.push(
      `NODE_ENV is "${nodeEnv ?? ""}". Set NODE_ENV=production for hosted deployments.`,
    );
  }

  for (const warning of warnings) logger.warn(warning);
  if (errors.length) {
    for (const error of errors) logger.error(error);
    throw new Error(`Invalid runtime configuration:\n- ${errors.join("\n- ")}`);
  }
}
