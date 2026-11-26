import assert from "node:assert/strict";
import test from "node:test";
import { isCoordinatePairComplete, isValidContactEmail } from "./siteMasterPolicy.ts";

test("site coordinates are optional as a pair, never partial", () => {
  assert.equal(isCoordinatePairComplete(null, null), true);
  assert.equal(isCoordinatePairComplete(undefined, undefined), true);
  assert.equal(isCoordinatePairComplete(10.75, 106.6), true);
  assert.equal(isCoordinatePairComplete(10.75, null), false);
  assert.equal(isCoordinatePairComplete(undefined, 106.6), false);
});

test("contact email accepts blank optional values and rejects malformed addresses", () => {
  assert.equal(isValidContactEmail(""), true);
  assert.equal(isValidContactEmail("  "), true);
  assert.equal(isValidContactEmail("ops@example.vn"), true);
  assert.equal(isValidContactEmail("ops@example"), false);
});
