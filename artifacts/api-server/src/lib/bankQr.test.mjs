import test from "node:test";
import assert from "node:assert/strict";
import { vietQrPayload } from "./bankQr.ts";

test("VietQR payload is EMVCo-shaped with fixed amount, memo and a valid CRC", () => {
  const payload = vietQrPayload({ bankBin: "970436", accountNumber: "0011001234567", accountName: "Tram A" }, 50000, "WC123");
  assert.match(payload, /^000201010212/);
  assert.ok(payload.includes("0010A000000727"));
  assert.ok(payload.includes("0006970436"));
  assert.ok(payload.includes("01130011001234567"));
  assert.ok(payload.includes("540550000"));
  assert.ok(payload.includes("62090805WC123"));
  assert.match(payload, /6304[0-9A-F]{4}$/);
  // CRC-16/CCITT-FALSE of "123456789" is 29B1; recompute on the payload body.
  const body = payload.slice(0, -4);
  let crc = 0xffff;
  for (const byte of Buffer.from(body)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i += 1) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  assert.equal(payload.slice(-4), crc.toString(16).toUpperCase().padStart(4, "0"));
});
