import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Passwords of cameras and controllers. They are needed in clear text by the station gateway, so they are encrypted,
 * not hashed: AES-256-GCM with the key in DEVICE_CREDENTIALS_KEY (32 bytes, base64). Without the key nothing is stored.
 */
function key() {
  const value = Buffer.from(process.env.DEVICE_CREDENTIALS_KEY ?? "", "base64");
  return value.length === 32 ? value : null;
}
export const canStoreDeviceSecrets = () => key() !== null;

/** The device id is authenticated with the text, so a secret copied to another device cannot be read. */
export function encryptDeviceSecret(deviceId: number, secret: string) {
  const secretKey = key();
  if (!secretKey) throw new Error("DEVICE_CREDENTIALS_KEY is not configured.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secretKey, iv).setAAD(Buffer.from(`device:${deviceId}`));
  const body = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), body.toString("base64")].join(".");
}

export function decryptDeviceSecret(deviceId: number, stored: string) {
  const secretKey = key();
  const [version, iv, tag, body] = stored.split(".");
  if (!secretKey || version !== "v1" || !iv || !tag || body === undefined) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", secretKey, Buffer.from(iv, "base64"), { authTagLength: 16 }).setAAD(Buffer.from(`device:${deviceId}`));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64")), decipher.final()]).toString("utf8");
  } catch { return null; }
}
