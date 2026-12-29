import type { ErrorRequestHandler, Request, RequestHandler } from "express";
import { parseDeviceToken } from "../lib/deviceTokens";

const isProduction = () => process.env.NODE_ENV === "production";

/**
 * Baseline security headers. A strict Content-Security-Policy is not set here
 * because Clerk loads scripts and styles from its own origins; frame-ancestors
 * is still enforced to prevent clickjacking.
 */
export const securityHeaders: RequestHandler = (req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Content-Security-Policy", "frame-ancestors 'self'");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  res.setHeader(
    "Permissions-Policy",
    "camera=(self), microphone=(), geolocation=(self), payment=(self)",
  );
  if (isProduction()) {
    res.setHeader("Strict-Transport-Security", "max-age=15552000");
  }
  if (req.path === "/api" || req.path.startsWith("/api/")) {
    res.setHeader("Cache-Control", "no-store");
  }
  next();
};

type Bucket = { count: number; resetAt: number };

/**
 * Small in-memory fixed-window limiter for /api. It is per process, which is
 * adequate for a single Railway service; put a shared limiter (e.g. at the
 * edge) in front if the service is scaled to several replicas.
 *
 * API_RATE_LIMIT_PER_MINUTE=0 disables it.
 */
export function apiRateLimit(): RequestHandler {
  const limit = Number(process.env.API_RATE_LIMIT_PER_MINUTE ?? 600);
  if (!Number.isFinite(limit) || limit <= 0) {
    return (_req, _res, next) => next();
  }
  const windowMs = 60_000;
  const buckets = new Map<string, Bucket>();
  const sweeper = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }, windowMs);
  sweeper.unref();

  const keyFor = (req: Request) => req.ip || req.socket.remoteAddress || "unknown";
  // Every kiosk of a station shares one address, so each device gets its own bucket. The id comes from a token that is
  // not checked yet: the address keeps a (wider) limit of its own, or made-up tokens would lift it.
  const DEVICES_PER_ADDRESS = 20;
  const count = (key: string, now: number) => {
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    return bucket;
  };

  return (req, res, next) => {
    if (req.path === "/healthz" || req.path.startsWith("/__clerk")) {
      next();
      return;
    }
    const now = Date.now();
    const address = keyFor(req);
    const credential = req.path.startsWith("/device/") ? parseDeviceToken(req.header("authorization"))?.credentialId : undefined;
    const bucket = count(credential ? `${address} ${credential}` : address, now);
    const crowded = credential !== undefined && count(`${address} devices`, now).count > limit * DEVICES_PER_ADDRESS;
    const remaining = crowded ? 0 : Math.max(0, limit - bucket.count);
    res.setHeader("RateLimit-Limit", String(limit));
    res.setHeader("RateLimit-Remaining", String(remaining));
    res.setHeader("RateLimit-Reset", String(Math.ceil((bucket.resetAt - now) / 1000)));
    if (crowded || bucket.count > limit) {
      res.setHeader("Retry-After", String(Math.ceil((bucket.resetAt - now) / 1000)));
      res.status(429).json({ error: "Too many requests. Please retry shortly.", code: "RATE_LIMITED" });
      return;
    }
    next();
  };
}

export const apiNotFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: "Resource not found.", code: "NOT_FOUND" });
};

/**
 * Final error handler: always answers JSON for /api and never leaks stack
 * traces or internal messages for server errors.
 */
export const finalErrorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  const record = (error ?? {}) as { status?: unknown; statusCode?: unknown; expose?: unknown; message?: unknown; type?: unknown };
  const rawStatus = Number(record.status ?? record.statusCode);
  const status = Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;

  if (status >= 500) {
    req.log?.error({ err: error }, "Unhandled request error");
  } else {
    req.log?.warn({ err: { message: record.message, type: record.type }, status }, "Request rejected");
  }

  const clientMessage =
    status < 500 && record.expose !== false && typeof record.message === "string"
      ? record.message
      : "Internal server error.";
  const code =
    status === 413 ? "PAYLOAD_TOO_LARGE" : status === 400 ? "BAD_REQUEST" : status >= 500 ? "INTERNAL_ERROR" : "REQUEST_ERROR";

  if (req.path === "/api" || req.path.startsWith("/api/") || req.accepts(["json", "html"]) === "json") {
    res.status(status).json({ error: clientMessage, code });
    return;
  }
  res.status(status).type("text/plain").send(clientMessage);
};
