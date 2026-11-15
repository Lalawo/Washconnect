import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const KEY_LENGTH = 64;

function deriveKey(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, KEY_LENGTH, (error, key) => {
      if (error) reject(error);
      else resolve(key as Buffer);
    });
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<"valid" | "legacy" | "invalid"> {
  const [algorithm, saltHex, keyHex, extra] = stored.split("$");
  if (algorithm === "scrypt" && saltHex && keyHex && extra === undefined) {
    try {
      const salt = Buffer.from(saltHex, "hex");
      const expected = Buffer.from(keyHex, "hex");
      if (salt.length !== 16 || expected.length !== KEY_LENGTH) return "invalid";
      const actual = await deriveKey(password, salt);
      return timingSafeEqual(actual, expected) ? "valid" : "invalid";
    } catch {
      return "invalid";
    }
  }

  // Upgrade passwords from the previous demo hash after a successful login.
  const legacy = Buffer.from(password).toString("base64");
  const expected = Buffer.from(stored);
  const actual = Buffer.from(legacy);
  return actual.length === expected.length && timingSafeEqual(actual, expected) ? "legacy" : "invalid";
}
