import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calculateFranchiseFeeAmounts,
  dateIsValid,
  periodMatchesCadence,
} from "./franchiseFeePolicy.ts";

test("royalty is based only on completed service value and the configured rate", () => {
  assert.deepEqual(calculateFranchiseFeeAmounts({
    feeType: "royalty",
    serviceValueBase: 1_234_567.89,
    royaltyRatePercent: 3.25,
    annualFeePerSite: 500_000,
    siteCount: 4,
  }), {
    serviceValueBase: 1_234_567.89,
    royaltyRatePercent: 3.25,
    royaltyAmount: 40_123.46,
    annualFeePerSite: 0,
    siteCount: 0,
    fixedFeeAmount: 0,
    totalAmount: 40_123.46,
  });
});

test("annual fixed fee uses the configured price and captured active-site count", () => {
  assert.deepEqual(calculateFranchiseFeeAmounts({
    feeType: "annual_site_fee",
    serviceValueBase: 1_000_000,
    royaltyRatePercent: 4,
    annualFeePerSite: 250_000,
    siteCount: 5,
  }), {
    serviceValueBase: 0,
    royaltyRatePercent: 0,
    royaltyAmount: 0,
    annualFeePerSite: 250_000,
    siteCount: 5,
    fixedFeeAmount: 1_250_000,
    totalAmount: 1_250_000,
  });
});

test("billing periods match configured monthly, quarterly, and annual cadence", () => {
  assert.equal(periodMatchesCadence("2024-02-01", "2024-02-29", "monthly"), true);
  assert.equal(periodMatchesCadence("2025-04-01", "2025-06-30", "quarterly"), true);
  assert.equal(periodMatchesCadence("2025-01-01", "2025-12-31", "annual"), true);
  assert.equal(periodMatchesCadence("2025-02-01", "2025-02-28", "quarterly"), false);
  assert.equal(periodMatchesCadence("2025-01-02", "2025-12-31", "annual"), false);
});

test("invalid calendar dates cannot be billed", () => {
  assert.equal(dateIsValid("2024-02-29"), true);
  assert.equal(dateIsValid("2025-02-29"), false);
  assert.equal(dateIsValid("2025-13-01"), false);
});
