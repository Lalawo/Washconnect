import assert from "node:assert/strict";
import test from "node:test";
import {
  canTransitionFranchiseApplication,
  franchiseDateRangesOverlap,
  franchiseTerritoriesOverlap,
  isValidCalendarDate,
  isValidFranchiseDateRange,
  territoryConflictIsExclusive,
} from "./franchisePolicy.ts";

test("application review allows only explicit review transitions", () => {
  assert.equal(canTransitionFranchiseApplication("draft", "submitted"), true);
  assert.equal(canTransitionFranchiseApplication("submitted", "needs_information"), true);
  assert.equal(canTransitionFranchiseApplication("needs_information", "submitted"), true);
  assert.equal(canTransitionFranchiseApplication("submitted", "approved"), true);
  assert.equal(canTransitionFranchiseApplication("approved", "rejected"), false);
});

test("territory overlap respects province, district, and ward hierarchy", () => {
  const province = { scopeLevel: "province", provinceId: "p1", districtId: null, wardId: null };
  const district = { scopeLevel: "district", provinceId: "p1", districtId: "d1", wardId: null };
  const ward = { scopeLevel: "ward", provinceId: "p1", districtId: "d1", wardId: "w1" };
  const otherDistrict = { scopeLevel: "district", provinceId: "p1", districtId: "d2", wardId: null };
  const otherProvinceWard = { scopeLevel: "ward", provinceId: "p2", districtId: "d1", wardId: "w1" };
  assert.equal(franchiseTerritoriesOverlap(province, ward), true);
  assert.equal(franchiseTerritoriesOverlap(district, ward), true);
  assert.equal(franchiseTerritoriesOverlap(ward, { ...ward, wardId: "w2" }), false);
  assert.equal(franchiseTerritoriesOverlap(district, otherDistrict), false);
  assert.equal(franchiseTerritoriesOverlap(ward, otherProvinceWard), false);
});

test("effective dates detect intersecting and disjoint territory periods", () => {
  assert.equal(franchiseDateRangesOverlap(
    { effectiveFrom: "2026-01-01", effectiveTo: "2026-12-31" },
    { effectiveFrom: "2026-06-01", effectiveTo: null },
  ), true);
  assert.equal(franchiseDateRangesOverlap(
    { effectiveFrom: "2026-01-01", effectiveTo: "2026-03-31" },
    { effectiveFrom: "2026-04-01", effectiveTo: null },
  ), false);
  assert.equal(isValidCalendarDate("2026-02-28"), true);
  assert.equal(isValidCalendarDate("2026-02-30"), false);
  assert.equal(isValidFranchiseDateRange("2026-04-01", "2026-03-31"), false);
});

test("exclusive territory overlap is flagged for explicit review", () => {
  assert.equal(territoryConflictIsExclusive("exclusive", "open"), true);
  assert.equal(territoryConflictIsExclusive("non_exclusive", "requires_approval"), false);
});
