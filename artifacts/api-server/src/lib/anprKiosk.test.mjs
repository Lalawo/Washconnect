import assert from "node:assert/strict";
import { test } from "node:test";
import { confirmThreshold, displayPlate, maskName, maskPhone, plateKey } from "./anprKiosk.ts";

test("plate key and display format", () => {
  assert.equal(plateKey(" 51a-123.45 "), "51A12345");
  assert.equal(displayPlate("51A12345"), "51A-123.45");
  assert.equal(displayPlate("51A1234"), "51A-1234");
  assert.equal(displayPlate("51LD12345"), "51LD-123.45");
  assert.equal(displayPlate("59X112345"), "59X1-123.45");
  assert.equal(displayPlate("ABC"), "ABC");
});

test("masking keeps customer identity private", () => {
  assert.equal(maskName("Nguyễn Văn An"), "Nguyễn V. A.");
  assert.equal(maskName(""), "Khách hàng");
  assert.equal(maskPhone("0901234567"), "090****567");
  assert.equal(maskPhone("123"), null);
});

test("confirmation threshold comes from kiosk configuration", () => {
  assert.equal(confirmThreshold(null), 90);
  assert.equal(confirmThreshold({ kiosk: { anprConfirmBelow: 75 } }), 75);
  assert.equal(confirmThreshold({ kiosk: { anprConfirmBelow: 300 } }), 90);
});
