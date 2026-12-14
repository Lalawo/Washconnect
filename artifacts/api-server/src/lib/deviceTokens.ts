import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Device tokens look like `wcd_<credentialId>_<secret>`.
 * The credential id is the row's UUID without dashes, so lookup is a primary
 * key read; only the SHA-256 hash of the secret is stored.
 */
const TOKEN_PATTERN = /^wcd_([0-9a-f]{32})_([A-Za-z0-9_-]{32,128})$/;

export function hashDeviceSecret(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

export function newDeviceSecret(): string {
  return randomBytes(32).toString("base64url");
}

export function formatDeviceToken(credentialId: string, secret: string): string {
  return `wcd_${credentialId.replaceAll("-", "")}_${secret}`;
}

export function tokenPrefix(token: string): string {
  return token.slice(0, 12);
}

export function parseDeviceToken(header: string | undefined): { credentialId: string; secret: string } | null {
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  const token = match?.[1];
  if (!token) return null;
  const parts = TOKEN_PATTERN.exec(token);
  if (!parts) return null;
  const hex = parts[1]!;
  const credentialId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  return { credentialId, secret: parts[2]! };
}

export function secretMatches(secret: string, storedHash: string): boolean {
  const actual = Buffer.from(hashDeviceSecret(secret), "hex");
  const expected = Buffer.from(storedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
