import assert from "node:assert/strict";
import test from "node:test";
import {
  canTransitionFranchiseLocationProposal,
  isFutureOrToday,
  territoryIncludesProposedLocation,
  validMilestonePlan,
} from "./franchiseLocationDevelopmentPolicy.ts";

test("only Super Admin can approve or request information from submitted proposals", () => {
  assert.equal(canTransitionFranchiseLocationProposal("submitted", "approved", true), true);
  assert.equal(canTransitionFranchiseLocationProposal("submitted", "needs_information", true), true);
  assert.equal(canTransitionFranchiseLocationProposal("submitted", "approved", false), false);
  assert.equal(canTransitionFranchiseLocationProposal("approved", "submitted", true), false);
});

test("a partner can resubmit only a proposal that needs information", () => {
  assert.equal(canTransitionFranchiseLocationProposal("needs_information", "submitted", false), true);
  assert.equal(canTransitionFranchiseLocationProposal("rejected", "submitted", false), false);
});

test("territory rights cover only their own province and assigned geographic depth", () => {
  const proposed = { provinceId: "p1", districtId: "d1", wardId: "w1" };
  assert.equal(territoryIncludesProposedLocation({
    scopeLevel: "province", provinceId: "p1", districtId: null, wardId: null,
  }, proposed), true);
  assert.equal(territoryIncludesProposedLocation({
    scopeLevel: "district", provinceId: "p1", districtId: "d1", wardId: null,
  }, proposed), true);
  assert.equal(territoryIncludesProposedLocation({
    scopeLevel: "ward", provinceId: "p1", districtId: "d1", wardId: "w2",
  }, proposed), false);
  assert.equal(territoryIncludesProposedLocation({
    scopeLevel: "province", provinceId: "p2", districtId: null, wardId: null,
  }, proposed), false);
});

test("opening dates must be valid and not in the past", () => {
  assert.equal(isFutureOrToday("2027-01-01", "2026-12-01"), true);
  assert.equal(isFutureOrToday("2026-12-01", "2026-12-01"), true);
  assert.equal(isFutureOrToday("2026-02-30", "2026-01-01"), false);
  assert.equal(isFutureOrToday("2026-11-30", "2026-12-01"), false);
});

test("milestones need unique names, valid dates, and precede the planned opening", () => {
  assert.equal(validMilestonePlan([
    { name: "Ký thuê mặt bằng", plannedDate: "2027-02-01" },
    { name: "Lắp đặt thiết bị", plannedDate: "2027-03-01" },
  ], "2027-04-01"), true);
  assert.equal(validMilestonePlan([
    { name: "Thi công", plannedDate: "2027-05-01" },
  ], "2027-04-01"), false);
  assert.equal(validMilestonePlan([
    { name: "Thi công", plannedDate: "2027-03-01" },
    { name: " thi công ", plannedDate: "2027-03-15" },
  ], "2027-04-01"), false);
});
